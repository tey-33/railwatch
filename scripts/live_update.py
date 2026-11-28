"""RailWatch live update: process new Sentinel-1 passes on Copernicus Data Space.

1. Find Sentinel-1 SLC acquisitions of relative orbit 102 (ascending) over the
   area of interest in the CDSE catalogue (no login needed for search).
2. For every consecutive 6-day pair not yet in data/live/catalog.json, run the
   ESA APEx openEO process `sentinel1_sar_interferogram` for each IW1 burst
   over Larissa (one batch job per burst, all new pairs at once).
3. Mosaic the bursts onto the 0.001 degree RailWatch grid: unwrapped phase is
   averaged per cell, each burst is aligned to its neighbour by the median
   offset in their overlap, and converted to line-of-sight centimetres
   (positive toward the satellite). Coherence is averaged per cell.
4. Write data/live/<pair>/los.tif (int16, 0.01 cm) and coh.tif (uint8, 1-255)
   and update the catalogue. Summaries per railway are added afterwards by
   scripts/summarize-live.mjs.

Auth: OPENEO_CLIENT_ID / OPENEO_CLIENT_SECRET (CI) or a stored refresh token.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import re
import sys
import tempfile
import time
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np
import openeo
import rasterio
from rasterio.transform import from_origin

ROOT = Path(__file__).resolve().parent.parent
LIVE = ROOT / "data" / "live"
CATALOG = LIVE / "catalog.json"

AOI = dict(w=21.66, e=22.88, s=39.10, n=40.12)
STEP = 0.001
NX = round((AOI["e"] - AOI["w"]) / STEP)
NY = round((AOI["n"] - AOI["s"]) / STEP)
TRACK = 102
BURSTS = [217172, 217173, 217174, 217175, 217176]
SWATH = "IW1"
POL = "VV"
WAVELENGTH_CM = 5.5465763
# SNAP unwrapped phase -> LOS (positive toward the satellite). Verified against
# COMET LiCSAR for 3-9 March 2021 (see README).
SIGN = float(os.environ.get("RAILWATCH_PHASE_SIGN", "-1"))
RAD_TO_CM = SIGN * WAVELENGTH_CM / (4 * math.pi)

BACKEND = "https://openeo.dataspace.copernicus.eu"
NAMESPACE = (
    "https://raw.githubusercontent.com/ESA-APEx/apex_algorithms/refs/heads/main/"
    "algorithm_catalog/eurac/sentinel1_sar_interferogram/openeo_udp/sentinel1_sar_interferogram.json"
)
ODATA = "https://catalogue.dataspace.copernicus.eu/odata/v1/Products"


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def acquisitions(start: str) -> list[str]:
    poly = f"POLYGON(({AOI['w']} {AOI['s']},{AOI['e']} {AOI['s']},{AOI['e']} {AOI['n']},{AOI['w']} {AOI['n']},{AOI['w']} {AOI['s']}))"
    flt = (
        "Collection/Name eq 'SENTINEL-1' and contains(Name,'_IW_SLC__') "
        f"and ContentDate/Start ge {start}T00:00:00.000Z "
        "and Attributes/OData.CSC.IntegerAttribute/any(a:a/Name eq 'relativeOrbitNumber' "
        f"and a/OData.CSC.IntegerAttribute/Value eq {TRACK}) "
        f"and OData.CSC.Intersects(area=geography'SRID=4326;{poly}')"
    )
    url = ODATA + "?" + urllib.parse.urlencode({"$filter": flt, "$top": "1000", "$orderby": "ContentDate/Start asc"})
    with urllib.request.urlopen(url, timeout=120) as r:
        items = json.load(r)["value"]
    return sorted({it["ContentDate"]["Start"][:10] for it in items})


def connect():
    con = openeo.connect(BACKEND)
    cid, sec = os.environ.get("OPENEO_CLIENT_ID"), os.environ.get("OPENEO_CLIENT_SECRET")
    if cid and sec:
        con.authenticate_oidc_client_credentials(client_id=cid, client_secret=sec)
    else:
        con.authenticate_oidc_refresh_token()
    return con


def retry(fn, tries=8):
    """Call fn, backing off on CDSE rate limits (HTTP 429) and transient 5xx errors."""
    for k in range(tries):
        try:
            return fn()
        except openeo.rest.OpenEoApiPlainError as exc:  # noqa: PERF203
            if exc.http_status_code not in (429, 500, 502, 503, 504) or k == tries - 1:
                raise
            wait = 5 * (2 ** k)
            log(f"   CDSE {exc.http_status_code}, retrying in {wait}s")
            time.sleep(wait)
        except openeo.rest.OpenEoApiError as exc:
            if getattr(exc, "http_status_code", 0) not in (429, 500, 502, 503, 504) or k == tries - 1:
                raise
            time.sleep(5 * (2 ** k))


def run_jobs(con, pairs: list[list[str]], workdir: Path) -> dict[int, Path]:
    existing = {j.get("title"): j for j in retry(con.list_jobs)}
    jobs = {}
    for b in BURSTS:
        title = f"railwatch {b} {SWATH} {pairs[0][0]}..{pairs[-1][1]} ({len(pairs)} pairs)"
        prev = existing.get(title)
        if prev and prev.get("status") in ("created", "queued", "running", "finished"):
            job = con.job(prev["id"])
            if prev.get("status") == "created":
                retry(job.start_job)
            log("reusing", b, job.job_id, prev.get("status"))
        else:
            cube = con.datacube_from_process(
                "sentinel1_sar_interferogram", namespace=NAMESPACE,
                InSAR_pairs=pairs, burst_id=b, sub_swath=SWATH, polarization=POL,
                n_az_looks=1, n_rg_looks=4, coherence_window_az=2, coherence_window_rg=10,
            )
            job = retry(lambda: cube.create_job(title=title))
            time.sleep(3)
            retry(job.start_job)
            log("started", b, job.job_id)
        jobs[b] = job
        time.sleep(5)
    done: dict[int, Path] = {}
    while len(done) < len(jobs):
        time.sleep(30)
        for b, job in jobs.items():
            if b in done:
                continue
            try:
                st = retry(job.status)
            except Exception as exc:  # noqa: BLE001
                log("status check failed", b, exc)
                continue
            if st == "finished":
                out = workdir / str(b)
                retry(lambda: job.get_results().download_files(out))
                done[b] = out
                log("finished", b, job.job_id)
            elif st in ("error", "canceled"):
                log("FAILED", b, job.job_id, st)
                try:
                    for e in job.logs(level="error")[:5]:
                        log("  ", e.get("message", "")[:300])
                except Exception:  # noqa: BLE001
                    pass
                done[b] = None
    return done


def to_grid(path: Path):
    """Average a burst result onto the RailWatch grid. Returns (unw rad, coh, count)."""
    with rasterio.open(path) as d:
        names = list(d.descriptions)
        iu = next(i for i, n in enumerate(names) if n and n.lower().startswith("unw")) + 1
        ic = next(i for i, n in enumerate(names) if n and n.lower().startswith("coh")) + 1
        unw, coh = d.read(iu), d.read(ic)
        T = d.transform
    rows, cols = np.indices(unw.shape)
    lon = T.c + (cols + 0.5) * T.a
    lat = T.f + (rows + 0.5) * T.e
    gx = np.floor((lon - AOI["w"]) / STEP).astype(np.int64)
    gy = np.floor((AOI["n"] - lat) / STEP).astype(np.int64)
    inside = (gx >= 0) & (gx < NX) & (gy >= 0) & (gy < NY)
    finite = np.isfinite(coh) & np.isfinite(unw) & inside
    idx = gy * NX + gx
    n = np.bincount(idx[finite], minlength=NX * NY).astype(np.float64)
    csum = np.bincount(idx[finite], weights=coh[finite], minlength=NX * NY)
    good = finite & (coh >= 0.2)
    ng = np.bincount(idx[good], minlength=NX * NY).astype(np.float64)
    usum = np.bincount(idx[good], weights=unw[good], minlength=NX * NY)
    with np.errstate(invalid="ignore", divide="ignore"):
        c = np.where(n >= 4, csum / n, np.nan)
        u = np.where(ng >= 4, usum / ng, np.nan)
    return u.reshape(NY, NX), c.reshape(NY, NX)


def mosaic(parts):
    """parts: list of (unw, coh) grids ordered south to north."""
    U = np.full((NY, NX), np.nan)
    C = np.full((NY, NX), np.nan)
    W = np.zeros((NY, NX))
    for k, (u, c) in enumerate(parts):
        if k > 0:
            both = np.isfinite(U) & np.isfinite(u) & (C >= 0.3) & (c >= 0.3)
            if both.sum() >= 50:
                off = np.median(u[both] - U[both])
                u = u - off
                log(f"   burst {k}: aligned by {off:+.3f} rad over {int(both.sum())} cells")
            else:
                log(f"   burst {k}: overlap too small ({int(both.sum())} cells), not aligned")
        # Average in overlaps, fill elsewhere.
        m = np.isfinite(u)
        U = np.where(m & np.isfinite(U), (U * W + u) / (W + 1), np.where(m, u, U))
        W = W + m
        C = np.where(np.isfinite(c) & np.isfinite(C), np.maximum(C, c), np.where(np.isfinite(c), c, C))
    return U, C


def write_pair(pid: str, U, C):
    out = LIVE / pid
    out.mkdir(parents=True, exist_ok=True)
    los = U * RAD_TO_CM
    los_i = np.where(np.isfinite(los), np.clip(np.round(los * 100), -32767, 32767), -32768).astype(np.int16)
    coh_b = np.where(np.isfinite(C), np.clip(np.round(C * 255), 1, 255), 0).astype(np.uint8)
    prof = dict(driver="GTiff", width=NX, height=NY, count=1, crs="EPSG:4326",
                transform=from_origin(AOI["w"], AOI["n"], STEP, STEP), compress="deflate", predictor=2,
                tiled=False, blockysize=8)
    with rasterio.open(out / "los.tif", "w", dtype="int16", nodata=-32768, **prof) as d:
        d.write(los_i, 1)
    with rasterio.open(out / "coh.tif", "w", dtype="uint8", nodata=0, **prof) as d:
        d.write(coh_b, 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", default=os.environ.get("RAILWATCH_START", "2026-09-01"))
    ap.add_argument("--max-pairs", type=int, default=int(os.environ.get("RAILWATCH_MAX_PAIRS", "16")))
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--check-auth", action="store_true", help="only test the CDSE login and exit")
    ap.add_argument("--workdir", help="keep raw openEO results here instead of a temporary folder")
    ap.add_argument("--from-raw", help="skip openEO and mosaic results already downloaded to this folder")
    args = ap.parse_args()

    if args.check_auth:
        con = connect()
        log("CDSE login OK; credits used by this account are tracked by CDSE.", "user", con.describe_account().get("user_id", "?")[:8] + "…")
        return 0

    cat = json.loads(CATALOG.read_text()) if CATALOG.exists() else {"pairs": [], "summaries": {}}
    have = {p["id"] for p in cat["pairs"]}
    dates = acquisitions(args.start)
    log("acquisitions:", ", ".join(dates))
    pairs = [(a, b) for a, b in zip(dates, dates[1:])]
    todo = [p for p in pairs if (p[0].replace("-", "") + "_" + p[1].replace("-", "")) not in have]
    todo = todo[-args.max_pairs:]  # newest first if there is a backlog
    log("new pairs:", todo)
    if not todo or args.dry_run:
        return 0

    with tempfile.TemporaryDirectory() as tmp:
        if args.from_raw:
            results = {b: Path(args.from_raw) / str(b) for b in BURSTS if (Path(args.from_raw) / str(b)).exists()}
        else:
            work = Path(args.workdir) if args.workdir else Path(tmp)
            results = run_jobs(connect(), [list(p) for p in todo], work)
        for a, b in todo:
            pid = a.replace("-", "") + "_" + b.replace("-", "")
            parts, used = [], []
            for burst in BURSTS:
                d = results.get(burst)
                if not d:
                    continue
                f = next((x for x in Path(d).rglob("*.tif") if re.search(a.replace("-", "") + r"T\d+_" + b.replace("-", ""), x.name)), None)
                if f is None:
                    continue
                parts.append(to_grid(f))
                used.append(burst)
            if not parts:
                log("no output for", pid)
                continue
            log("mosaic", pid, "bursts", used)
            U, C = mosaic(parts)
            write_pair(pid, U, C)
            cat["pairs"] = [p for p in cat["pairs"] if p["id"] != pid] + [{
                "id": pid, "bursts": used, "track": TRACK, "swath": SWATH, "pol": POL,
                "processed": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            }]
    cat["pairs"].sort(key=lambda p: p["id"])
    cat["updated"] = dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")
    cat["source"] = "Copernicus Sentinel-1, CDSE openEO sentinel1_sar_interferogram (ESA APEx), track 102 IW1"
    LIVE.mkdir(parents=True, exist_ok=True)
    CATALOG.write_text(json.dumps(cat, indent=1))
    log("catalog:", len(cat["pairs"]), "pairs")
    return 0


if __name__ == "__main__":
    sys.exit(main())
