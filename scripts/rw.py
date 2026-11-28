"""RailWatch pipeline for railways anywhere in the world.

    python scripts/rw.py run          # intake requests, schedule jobs, collect results
    python scripts/rw.py intake       # only read new requests and create sites
    python scripts/rw.py add LAT LON  # create a site for the railway nearest to a point
    python scripts/rw.py check-auth   # test the Copernicus Data Space login

State lives in the repository so a scheduled GitHub Actions run can pick up
where the previous one stopped:

    data/state.json                  requests seen, jobs in flight, credits used
    data/sites/index.json            list of sites shown on the world map
    data/sites/<id>/site.json        area, Sentinel-1 track and bursts, railway lines
    data/sites/<id>/catalog.json     processed pairs (summaries added by summarize.mjs)
    data/sites/<id>/pairs/<pair>/    los.tif (int16, 0.01 cm) and coh.tif (uint8)

Every interferogram is computed on Copernicus Data Space Ecosystem with the ESA
APEx openEO process `sentinel1_sar_interferogram`.
"""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import io
import json
import math
import os
import re
import sys
import tempfile
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
SITES = DATA / "sites"
STATE = DATA / "state.json"

REQUESTS_CSV = os.environ.get(
    "RAILWATCH_REQUESTS_CSV",
    "https://docs.google.com/spreadsheets/d/e/2PACX-1vQVZ7W4Zcfi27O33zJxZASsZ57_x5BNKtREMhFw3p5qee8WEixKG0c775t8ufGPgx2u8Wo66JEnfSV7/pub?output=csv",
)
OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter"]
NOMINATIM = "https://nominatim.openstreetmap.org/reverse"
ODATA = "https://catalogue.dataspace.copernicus.eu/odata/v1"
UA = "RailWatch/1.0 (+https://github.com/tey-33/railwatch)"

BACKEND = "https://openeo.dataspace.copernicus.eu"
NAMESPACE = (
    "https://raw.githubusercontent.com/ESA-APEx/apex_algorithms/refs/heads/main/"
    "algorithm_catalog/eurac/sentinel1_sar_interferogram/openeo_udp/sentinel1_sar_interferogram.json"
)
STEP = 0.001
WAVELENGTH_CM = 5.5465763
RAD_TO_CM = -WAVELENGTH_CM / (4 * math.pi)  # verified against COMET LiCSAR (README)
MONTHLY_BUDGET = int(os.environ.get("RAILWATCH_MONTHLY_BUDGET", "9500"))
CREDITS_PER_BURST_PAIR = 10
MAX_NEW_SITES = int(os.environ.get("RAILWATCH_MAX_NEW_SITES", "3"))
MAX_BURSTS = 8
HALF_LENGTH_KM = 30
INITIAL_PAIRS = 4  # one event pair plus three controls


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def now_iso():
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def load(path: Path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def save(path: Path, obj):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, indent=1), encoding="utf-8")


def http_json(url, data=None, timeout=120):
    req = urllib.request.Request(url, data=data, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.load(r)


# --------------------------------------------------------------- geometry

def hav(a, b):
    R, r = 6371008.8, math.pi / 180
    dlat, dlon = (b[1] - a[1]) * r, (b[0] - a[0]) * r
    s = math.sin(dlat / 2) ** 2 + math.cos(a[1] * r) * math.cos(b[1] * r) * math.sin(dlon / 2) ** 2
    return 2 * R * math.asin(math.sqrt(s))


def seg_dist(p, a, b):
    """Approximate distance in metres from point p to segment ab."""
    k = math.cos(math.radians(p[1]))
    ax, ay, bx, by, px, py = a[0] * k, a[1], b[0] * k, b[1], p[0] * k, p[1]
    dx, dy = bx - ax, by - ay
    t = 0 if dx == dy == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)))
    q = ((ax + t * dx) / k, ay + t * dy)
    return hav(p, q)


def length_m(pts):
    return sum(hav(pts[i - 1], pts[i]) for i in range(1, len(pts)))


def point_in_poly(p, poly):
    x, y, inside = p[0], p[1], False
    for i in range(len(poly)):
        x1, y1 = poly[i]
        x2, y2 = poly[i - 1]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            inside = not inside
    return inside


def resample(pts, step):
    out, cum = [pts[0]], 0.0
    nxt = step
    for i in range(1, len(pts)):
        a, b = pts[i - 1], pts[i]
        d = hav(a, b)
        while d > 0 and cum + d >= nxt:
            f = (nxt - cum) / d
            out.append((a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f))
            nxt += step
        cum += d
    return out


def slug(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:40] or "line"


# --------------------------------------------------------------- OpenStreetMap

def overpass(query):
    last = None
    for k in range(6):
        url = OVERPASS[k % len(OVERPASS)]
        try:
            data = urllib.parse.urlencode({"data": query}).encode()
            return http_json(url, data=data, timeout=200)
        except Exception as exc:  # noqa: BLE001
            last = exc
            time.sleep(10 * (k + 1))
    raise RuntimeError(f"Overpass unavailable: {last}")


RAIL = '["railway"~"^(rail|narrow_gauge|light_rail|construction|preserved)$"]["service"!~"."]'


def find_line(lat, lon):
    """Return (geometry [[lon,lat],...], tags) of the railway nearest to the point."""
    near = overpass(f"[out:json][timeout:90];way{RAIL}(around:3000,{lat},{lon});out tags geom;")["elements"]
    near = [w for w in near if w.get("geometry")]
    if not near:
        raise ValueError("no railway within 3 km of the requested point")
    p = (lon, lat)

    def dist(w):
        g = [(q["lon"], q["lat"]) for q in w["geometry"]]
        return min(seg_dist(p, g[i - 1], g[i]) for i in range(1, len(g)))

    first = min(near, key=dist)
    tags = first.get("tags", {})
    dlat = HALF_LENGTH_KM / 111 + 0.05
    dlon = dlat / max(0.2, math.cos(math.radians(lat)))
    box = f"{lat - dlat},{lon - dlon},{lat + dlat},{lon + dlon}"
    ways = overpass(f"[out:json][timeout:150];way{RAIL}({box});out tags geom;")["elements"]
    ways = [w for w in ways if w.get("geometry")]
    same = lambda w: (tags.get("ref") and w.get("tags", {}).get("ref") == tags.get("ref")) or (
        tags.get("name") and w.get("tags", {}).get("name") == tags.get("name"))
    pool = [w for w in ways if same(w)] if (tags.get("ref") or tags.get("name")) else []
    if len(pool) < 2:
        pool = ways
    segs = {w["id"]: [(q["lon"], q["lat"]) for q in w["geometry"]] for w in pool}
    segs[first["id"]] = [(q["lon"], q["lat"]) for q in first["geometry"]]
    key = lambda q: (round(q[0], 7), round(q[1], 7))
    nodes = {}  # every node, so junctions in the middle of a way are found too
    for wid, g in segs.items():
        for i, q in enumerate(g):
            nodes.setdefault(key(q), []).append((wid, i))

    def heading(a, b):
        return math.atan2(b[1] - a[1], (b[0] - a[0]) * math.cos(math.radians(a[1])))

    def grow(chain, used, at_end):
        limit = HALF_LENGTH_KM * 1000 * 1.6
        grown = 0.0
        while grown < limit:
            tip, prev = (chain[-1], chain[-2]) if at_end else (chain[0], chain[1])
            h0 = heading(prev, tip)
            best, best_turn = None, 1e9
            for wid, i in nodes.get(key(tip), []):
                g = segs[wid]
                for part in (g[i:], g[i::-1]):
                    if len(part) < 2 or (wid, part[1] == g[min(i + 1, len(g) - 1)]) in used:
                        continue
                    if key(part[1]) in {key(q) for q in (chain[-3:] if at_end else chain[:3])}:
                        continue
                    turn = abs((heading(part[0], part[1]) - h0 + math.pi) % (2 * math.pi) - math.pi)
                    if turn < best_turn:
                        best, best_turn = (wid, part, part[1] == g[min(i + 1, len(g) - 1)]), turn
            if not best or best_turn > math.radians(50):
                break
            wid, part, forward = best
            used.add((wid, forward))
            used.add((wid, not forward))
            grown += length_m(part)
            chain = chain + part[1:] if at_end else part[::-1][:-1] + chain
        return chain

    used = {(first["id"], True), (first["id"], False)}
    chain = list(segs[first["id"]])
    chain = grow(chain, used, True)
    chain = grow(chain, used, False)
    # Trim to HALF_LENGTH_KM on each side of the requested point.
    cum = [0.0]
    for i in range(1, len(chain)):
        cum.append(cum[-1] + hav(chain[i - 1], chain[i]))
    j = min(range(len(chain)), key=lambda i: hav(p, chain[i]))
    lo, hi = cum[j] - HALF_LENGTH_KM * 1000, cum[j] + HALF_LENGTH_KM * 1000
    chain = [q for q, c in zip(chain, cum) if lo <= c <= hi]
    if length_m(chain) < 3000:
        raise ValueError("the railway near this point is shorter than 3 km")
    if chain[0][1] > chain[-1][1]:
        chain.reverse()
    return [[round(x, 5), round(y, 5)] for x, y in chain], tags


def place_name(lat, lon):
    try:
        q = urllib.parse.urlencode({"lat": lat, "lon": lon, "format": "jsonv2", "zoom": 10, "accept-language": "en"})
        j = http_json(f"{NOMINATIM}?{q}", timeout=60)
        a = j.get("address", {})
        town = a.get("city") or a.get("town") or a.get("village") or a.get("county") or a.get("state") or ""
        return town, a.get("country", ""), a.get("country_code", "").upper()
    except Exception:  # noqa: BLE001
        return "", "", ""


# --------------------------------------------------------------- Sentinel-1 catalogue

def poly_wkt(aoi):
    w, e, s, n = aoi["w"], aoi["e"], aoi["s"], aoi["n"]
    return f"POLYGON(({w} {s},{e} {s},{e} {n},{w} {n},{w} {s}))"


def odata(path, flt, top=1000, orderby="ContentDate/Start desc"):
    q = urllib.parse.urlencode({"$filter": flt, "$top": str(top), "$orderby": orderby})
    return http_json(f"{ODATA}/{path}?{q}", timeout=180)["value"]


def choose_bursts(line, aoi):
    since = (dt.date.today() - dt.timedelta(days=40)).isoformat()
    flt = (f"ContentDate/Start ge {since}T00:00:00.000Z and "
           f"OData.CSC.Intersects(area=geography'SRID=4326;{poly_wkt(aoi)}')")
    items = odata("Bursts", flt)
    if not items:
        raise ValueError("no Sentinel-1 IW bursts over this area in the last 40 days")
    pts = resample([tuple(q) for q in line], 500)
    groups = {}
    for b in items:
        pol = "VV" if "VV" in (b.get("PolarisationChannels") or "") else ("HH" if "HH" in (b.get("PolarisationChannels") or "") else None)
        if not pol:
            continue
        g = groups.setdefault((b["RelativeOrbitNumber"], b["OrbitDirection"], pol), {"bursts": {}, "dates": set()})
        g["dates"].add(b["ContentDate"]["Start"][:10])
        k = (b["BurstId"], b["SwathIdentifier"])
        if k not in g["bursts"]:
            poly = b["GeoFootprint"]["coordinates"][0]
            if b["GeoFootprint"]["type"] == "MultiPolygon":
                poly = b["GeoFootprint"]["coordinates"][0][0]
            g["bursts"][k] = [tuple(c) for c in poly]
    best = None
    for (orbit, direction, pol), g in groups.items():
        cover = {k: sum(point_in_poly(p, poly) for p in pts) for k, poly in g["bursts"].items()}
        # Greedy set cover: keep adding the burst that covers the most still-uncovered
        # railway points, so a line is processed with as few bursts as possible.
        left = set(range(len(pts)))
        inside = {k: {i for i, p in enumerate(pts) if point_in_poly(p, poly)} for k, poly in g["bursts"].items()}
        chosen = []
        while left and len(chosen) < MAX_BURSTS:
            k = max(sorted(inside), key=lambda k: (len(inside[k] & left), len(inside[k])))
            gain = inside[k] & left
            if not gain:
                break
            chosen.append(k)
            left -= gain
        covered = sum(any(point_in_poly(p, g["bursts"][k]) for k in chosen) for p in pts)
        score = (covered / max(1, len(pts)), len(g["dates"]), max(g["dates"]))
        if best is None or score > best[0]:
            best = (score, orbit, direction, pol, chosen)
    score, orbit, direction, pol, chosen = best
    if not chosen:
        raise ValueError("no Sentinel-1 burst covers this railway")
    return {"track": orbit, "direction": direction.lower(), "pol": pol,
            "bursts": [[int(b), s] for b, s in sorted(chosen)], "coverage": round(score[0], 3)}


def acquisitions(site, since):
    b0 = site["bursts"][0]
    flt = (f"BurstId eq {b0[0]} and SwathIdentifier eq '{b0[1]}' and "
           f"RelativeOrbitNumber eq {site['track']} and ContentDate/Start ge {since}T00:00:00.000Z")
    items = odata("Bursts", flt, orderby="ContentDate/Start asc")
    return sorted({b["ContentDate"]["Start"][:10] for b in items if site["pol"] in (b.get("PolarisationChannels") or "")})


# --------------------------------------------------------------- sites

def site_dir(sid):
    return SITES / sid


def create_site(lat, lon, label="", request=None):
    line, tags = find_line(lat, lon)
    xs, ys = [q[0] for q in line], [q[1] for q in line]
    aoi = {"w": round(min(xs) - 0.02, 3), "e": round(max(xs) + 0.02, 3), "s": round(min(ys) - 0.02, 3), "n": round(max(ys) + 0.02, 3)}
    s1 = choose_bursts(line, aoi)
    town, country, cc = place_name(lat, lon)
    lname = (label or tags.get("name") or tags.get("name:en") or tags.get("ref") or "").strip()[:80]
    title = lname or (f"Railway near {town}" if town else "Railway")
    sid = slug(f"{cc}-{town or lname}") + "-" + hashlib.sha1(f"{lat:.3f},{lon:.3f}".encode()).hexdigest()[:5]
    today = dt.date.today()
    dates = acquisitions(s1 | {"bursts": s1["bursts"]}, (today - dt.timedelta(days=90)).isoformat())
    if len(dates) < 2:
        raise ValueError("fewer than two recent Sentinel-1 passes over this railway")
    start = dates[-(INITIAL_PAIRS + 1)] if len(dates) > INITIAL_PAIRS else dates[0]
    site = {
        "id": sid, "name": title, "place": ", ".join(x for x in (town, country) if x), "country": cc,
        "center": [round(lon, 5), round(lat, 5)], "aoi": aoi, **s1, "start": start,
        "lines": [{"id": "main", "ref": tags.get("ref", ""), "name": title, "status": "rebuilding" if tags.get("railway") == "construction" else "open",
                   "lengthKm": round(length_m(line) / 1000, 2), "geometry": line}],
        "created": now_iso(), "request": request or {"lat": lat, "lon": lon},
    }
    save(site_dir(sid) / "site.json", site)
    save(site_dir(sid) / "catalog.json", {"pairs": [], "summaries": {}})
    log("created site", sid, title, f"track {s1['track']} {s1['direction']}", "bursts", s1["bursts"], "coverage", s1["coverage"])
    return site


def all_sites():
    return [load(p, None) for p in sorted(SITES.glob("*/site.json"))]


def site_for_point(lat, lon):
    for s in all_sites():
        a = s["aoi"]
        if a["s"] <= lat <= a["n"] and a["w"] <= lon <= a["e"]:
            line = s["lines"][0]["geometry"]
            if min(seg_dist((lon, lat), line[i - 1], line[i]) for i in range(1, len(line))) < 3000:
                return s
    return None


# --------------------------------------------------------------- requests

def intake(state):
    try:
        req = urllib.request.Request(REQUESTS_CSV, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as r:
            rows = list(csv.DictReader(io.StringIO(r.read().decode("utf-8"))))
    except Exception as exc:  # noqa: BLE001
        log("could not read requests:", exc)
        return
    seen = set(state.setdefault("seen", []))
    made = 0
    for row in rows:
        key = "|".join((row.get("Timestamp", ""), row.get("lat", ""), row.get("lon", "")))
        if key in seen:
            continue
        seen.add(key)
        state["seen"] = sorted(seen)
        try:
            lat, lon = float(row.get("lat", "")), float(row.get("lon", ""))
        except ValueError:
            continue
        if not (-85 <= lat <= 85 and -180 <= lon <= 180) or (lat == 0 and lon == 0):
            continue
        rec = {"ts": row.get("Timestamp", ""), "lat": lat, "lon": lon, "line": (row.get("line") or "")[:80]}
        existing = site_for_point(lat, lon)
        if existing:
            rec.update(status="exists", site=existing["id"])
        elif made >= MAX_NEW_SITES:
            seen.discard(key)  # try again next run
            state["seen"] = sorted(seen)
            continue
        else:
            try:
                site = create_site(lat, lon, rec["line"], request=rec)
                rec.update(status="created", site=site["id"])
                made += 1
            except Exception as exc:  # noqa: BLE001
                rec.update(status="failed", reason=str(exc)[:200])
                log("request failed:", rec)
        state.setdefault("requests", []).append(rec)
        state["requests"] = state["requests"][-200:]


# --------------------------------------------------------------- openEO

def connect():
    import openeo
    con = openeo.connect(BACKEND)
    cid, sec = os.environ.get("OPENEO_CLIENT_ID"), os.environ.get("OPENEO_CLIENT_SECRET")
    if cid and sec:
        con.authenticate_oidc_client_credentials(client_id=cid, client_secret=sec)
    else:
        con.authenticate_oidc_refresh_token()
    return con


def retry(fn, tries=8):
    import openeo
    for k in range(tries):
        try:
            return fn()
        except openeo.rest.OpenEoApiPlainError as exc:
            if exc.http_status_code not in (429, 500, 502, 503, 504) or k == tries - 1:
                raise
            time.sleep(5 * 2 ** k)


def month_key():
    return dt.date.today().strftime("%Y-%m")


def credits_left(state):
    c = state.setdefault("credits", {})
    if c.get("month") != month_key():
        c.update(month=month_key(), spent=0, reserved=0)
    return MONTHLY_BUDGET - c.get("spent", 0) - c.get("reserved", 0)


def site_entries(jobs, sid):
    """Jobs in flight for a site, as a list (older state stored a single dict)."""
    e = jobs.get(sid)
    if e is None:
        return []
    return e if isinstance(e, list) else [e]


def submit(con, site, pairs, tag):
    sid = site["id"]
    entry = {"pairs": [list(p) for p in pairs], "jobs": {}, "submitted": now_iso(),
             "cost": len(pairs) * len(site["bursts"]) * CREDITS_PER_BURST_PAIR, "tag": tag}
    for b, swath in site["bursts"]:
        title = f"railwatch {sid} {b} {swath} {pairs[0][0]}..{pairs[-1][1]}"
        cube = con.datacube_from_process(
            "sentinel1_sar_interferogram", namespace=NAMESPACE,
            InSAR_pairs=entry["pairs"], burst_id=b, sub_swath=swath, polarization=site["pol"],
            n_az_looks=1, n_rg_looks=4, coherence_window_az=2, coherence_window_rg=10,
        )
        job = retry(lambda: cube.create_job(title=title))
        time.sleep(2)
        retry(job.start_job)
        entry["jobs"][f"{b}_{swath}"] = job.job_id
        log("submitted", sid, tag, b, swath, job.job_id, len(pairs), "pairs")
        time.sleep(3)
    return entry


def schedule(con, state):
    jobs = state.setdefault("jobs", {})
    for site in all_sites():
        sid = site["id"]
        if site_entries(jobs, sid) or site.get("paused"):
            continue
        cat = load(site_dir(sid) / "catalog.json", {"pairs": []})
        have = {p["id"] for p in cat["pairs"]}
        try:
            dates = acquisitions(site, site["start"])
        except Exception as exc:  # noqa: BLE001
            log("catalogue error for", sid, exc)
            continue
        pairs = [(a, b) for a, b in zip(dates, dates[1:]) if (a.replace("-", "") + "_" + b.replace("-", "")) not in have]
        pairs = pairs[-int(os.environ.get("RAILWATCH_MAX_PAIRS", "16")):]
        if not pairs:
            continue
        cost = len(pairs) * len(site["bursts"]) * CREDITS_PER_BURST_PAIR
        if cost > credits_left(state):
            log("budget exhausted for this month, skipping", sid, cost)
            site.setdefault("notes", {})["budget"] = month_key()
            save(site_dir(sid) / "site.json", site)
            continue
        # The newest pair goes first so the site shows current motion within minutes;
        # older pairs (the controls) follow in a second batch that CDSE queues behind it.
        entries = [submit(con, site, pairs[-1:], "latest")]
        if len(pairs) > 1:
            entries.append(submit(con, site, pairs[:-1], "history"))
        jobs[sid] = entries
        state["credits"]["reserved"] = state["credits"].get("reserved", 0) + cost
        save(STATE, state)


def to_grid(path, aoi):
    import rasterio
    nx, ny = round((aoi["e"] - aoi["w"]) / STEP), round((aoi["n"] - aoi["s"]) / STEP)
    with rasterio.open(path) as d:
        names = [n or "" for n in d.descriptions]
        iu = next(i for i, n in enumerate(names) if n.lower().startswith("unw")) + 1
        ic = next(i for i, n in enumerate(names) if n.lower().startswith("coh")) + 1
        unw, coh = d.read(iu), d.read(ic)
        T = d.transform
    rows, cols = np.indices(unw.shape)
    lon = T.c + (cols + 0.5) * T.a
    lat = T.f + (rows + 0.5) * T.e
    gx = np.floor((lon - aoi["w"]) / STEP).astype(np.int64)
    gy = np.floor((aoi["n"] - lat) / STEP).astype(np.int64)
    inside = (gx >= 0) & (gx < nx) & (gy >= 0) & (gy < ny)
    finite = np.isfinite(coh) & np.isfinite(unw) & inside
    idx = gy * nx + gx
    n = np.bincount(idx[finite], minlength=nx * ny).astype(float)
    csum = np.bincount(idx[finite], weights=coh[finite], minlength=nx * ny)
    good = finite & (coh >= 0.2)
    ng = np.bincount(idx[good], minlength=nx * ny).astype(float)
    usum = np.bincount(idx[good], weights=unw[good], minlength=nx * ny)
    with np.errstate(invalid="ignore", divide="ignore"):
        c = np.where(n >= 4, csum / n, np.nan)
        u = np.where(ng >= 4, usum / ng, np.nan)
    return u.reshape(ny, nx), c.reshape(ny, nx)


def mosaic(parts):
    """Align bursts one by one, always adding the one that overlaps the mosaic most."""
    parts = [p for p in parts if np.isfinite(p[0]).any()]
    if not parts:
        return None, None
    parts.sort(key=lambda p: -np.isfinite(p[0]).sum())
    U, C = parts[0][0].copy(), parts[0][1].copy()
    W = np.isfinite(U).astype(float)
    rest = parts[1:]
    while rest:
        overl = [(np.isfinite(U) & np.isfinite(u) & (C >= 0.3) & (c >= 0.3)).sum() for u, c in rest]
        k = int(np.argmax(overl))
        u, c = rest.pop(k)
        both = np.isfinite(U) & np.isfinite(u) & (C >= 0.3) & (c >= 0.3)
        if both.sum() >= 30:
            u = u - np.median(u[both] - U[both])
        m = np.isfinite(u)
        U = np.where(m & np.isfinite(U), (np.nan_to_num(U) * W + np.nan_to_num(u)) / (W + 1), np.where(m, u, U))
        W = W + m
        C = np.where(np.isfinite(c) & np.isfinite(C), np.maximum(C, c), np.where(np.isfinite(c), c, C))
    return U, C


def write_pair(site, pid, U, C):
    import rasterio
    from rasterio.transform import from_origin
    out = site_dir(site["id"]) / "pairs" / pid
    out.mkdir(parents=True, exist_ok=True)
    los = U * RAD_TO_CM
    los_i = np.where(np.isfinite(los), np.clip(np.round(los * 100), -32767, 32767), -32768).astype(np.int16)
    coh_b = np.where(np.isfinite(C), np.clip(np.round(C * 255), 1, 255), 0).astype(np.uint8)
    a = site["aoi"]
    prof = dict(driver="GTiff", width=U.shape[1], height=U.shape[0], count=1, crs="EPSG:4326",
                transform=from_origin(a["w"], a["n"], STEP, STEP), compress="deflate", predictor=2, blockysize=8)
    with rasterio.open(out / "los.tif", "w", dtype="int16", nodata=-32768, **prof) as d:
        d.write(los_i, 1)
    with rasterio.open(out / "coh.tif", "w", dtype="uint8", nodata=0, **prof) as d:
        d.write(coh_b, 1)


def collect(con, state, raw_dir=None):
    jobs = state.setdefault("jobs", {})
    for sid, entry, site in [(sid, e, load(site_dir(sid) / "site.json", None)) for sid in list(jobs) for e in site_entries(jobs, sid)]:
        if site is None:
            jobs.pop(sid, None)
            continue
        status = {}
        for k, jid in entry["jobs"].items():
            try:
                status[k] = retry(con.job(jid).status)
            except Exception as exc:  # noqa: BLE001
                status[k] = "unknown"
                log("status error", sid, k, exc)
        log("jobs", sid, status)
        if any(s not in ("finished", "error", "canceled") for s in status.values()):
            continue
        spent = 0
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(raw_dir) / sid / entry.get("tag", "all") if raw_dir else Path(tmp)
            dirs = {}
            for k, jid in entry["jobs"].items():
                job = con.job(jid)
                try:
                    spent += int(job.describe().get("costs") or 0)
                except Exception:  # noqa: BLE001
                    pass
                if status[k] == "finished":
                    d = base / k
                    if not any(d.rglob("*.tif")) if d.exists() else True:
                        retry(lambda: job.get_results().download_files(d))
                    dirs[k] = d
            cat = load(site_dir(sid) / "catalog.json", {"pairs": [], "summaries": {}})
            for a, b in entry["pairs"]:
                pid = a.replace("-", "") + "_" + b.replace("-", "")
                pat = re.compile(a.replace("-", "") + r"T\d+_" + b.replace("-", ""))
                parts, used = [], []
                for k, d in dirs.items():
                    f = next((x for x in d.rglob("*.tif") if pat.search(x.name)), None)
                    if f is not None:
                        parts.append(to_grid(f, site["aoi"]))
                        used.append(k)
                U, C = mosaic(parts)
                if U is None:
                    log("no usable output", sid, pid)
                    continue
                write_pair(site, pid, U, C)
                cat["pairs"] = [p for p in cat["pairs"] if p["id"] != pid] + [{"id": pid, "bursts": used, "processed": now_iso()}]
                log("wrote", sid, pid, "from", used)
            cat["pairs"].sort(key=lambda p: p["id"])
            cat["updated"] = now_iso()
            save(site_dir(sid) / "catalog.json", cat)
        failed = [k for k, s in status.items() if s != "finished"]
        if failed:
            site.setdefault("notes", {})["failedBursts"] = failed
            save(site_dir(sid) / "site.json", site)
        c = state.setdefault("credits", {})
        credits_left(state)
        c["reserved"] = max(0, c.get("reserved", 0) - entry.get("cost", 0))
        c["spent"] = c.get("spent", 0) + (spent or entry.get("cost", 0))
        rest = [e for e in site_entries(jobs, sid) if e is not entry]
        if rest:
            jobs[sid] = rest
        else:
            jobs.pop(sid, None)
        save(STATE, state)


# --------------------------------------------------------------- main

def main(argv):
    cmd = argv[1] if len(argv) > 1 else "run"
    state = load(STATE, {})
    credits_left(state)
    if cmd == "check-auth":
        con = connect()
        log("CDSE login OK")
        return 0
    if cmd == "add":
        site = create_site(float(argv[2]), float(argv[3]), " ".join(argv[4:]))
        print(site["id"])
        return 0
    if cmd in ("run", "intake"):
        intake(state)
        save(STATE, state)
    if cmd in ("run", "collect", "schedule"):
        con = connect()
        if cmd in ("run", "collect"):
            collect(con, state, os.environ.get("RAILWATCH_RAW_DIR"))
        if cmd in ("run", "schedule"):
            schedule(con, state)
    save(STATE, state)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
