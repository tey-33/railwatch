"""Run the ESA APEx `sentinel1_sar_interferogram` openEO process on Copernicus
Data Space Ecosystem for one Sentinel-1 burst and one or more date pairs.

    python scripts/cdse_interferogram.py --burst 217174 --swath IW1 \
        --pair 2026-11-21 2026-11-27 --out ../railwatch-data/cdse

Authentication, in order of preference:
  * OPENEO_CLIENT_ID / OPENEO_CLIENT_SECRET (client credentials, for CI)
  * a stored refresh token or an interactive device-code login (local use)
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path

import openeo

BACKEND = "https://openeo.dataspace.copernicus.eu"
NAMESPACE = (
    "https://raw.githubusercontent.com/ESA-APEx/apex_algorithms/refs/heads/main/"
    "algorithm_catalog/eurac/sentinel1_sar_interferogram/openeo_udp/sentinel1_sar_interferogram.json"
)


def connect():
    con = openeo.connect(BACKEND)
    cid, secret = os.environ.get("OPENEO_CLIENT_ID"), os.environ.get("OPENEO_CLIENT_SECRET")
    if cid and secret:
        con.authenticate_oidc_client_credentials(client_id=cid, client_secret=secret)
    else:
        con.authenticate_oidc(max_poll_time=900)
    return con


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--burst", type=int, required=True)
    ap.add_argument("--swath", default="IW1")
    ap.add_argument("--pol", default="VV")
    ap.add_argument("--pair", nargs=2, action="append", required=True, metavar=("PRIMARY", "SECONDARY"))
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    con = connect()
    cube = con.datacube_from_process(
        "sentinel1_sar_interferogram",
        namespace=NAMESPACE,
        InSAR_pairs=[list(p) for p in args.pair],
        burst_id=args.burst,
        sub_swath=args.swath,
        polarization=args.pol,
        n_az_looks=1,
        n_rg_looks=4,
        coherence_window_az=2,
        coherence_window_rg=10,
    )
    title = f"railwatch {args.burst} {args.swath} " + ",".join("_".join(p) for p in args.pair)
    job = cube.create_job(title=title)
    t0 = time.time()
    job.start_and_wait(print=lambda *a: print(*a, flush=True))
    out = Path(args.out) / f"{args.burst}_{args.swath}"
    out.mkdir(parents=True, exist_ok=True)
    res = job.get_results()
    res.download_files(out)
    meta = {"job_id": job.job_id, "seconds": round(time.time() - t0), "pairs": args.pair,
            "burst": args.burst, "swath": args.swath, "pol": args.pol}
    try:
        meta["usage"] = job.describe().get("usage")
        meta["costs"] = job.describe().get("costs")
    except Exception as exc:  # noqa: BLE001
        meta["describe_error"] = str(exc)
    (out / "job.json").write_text(json.dumps(meta, indent=2))
    print("DONE", json.dumps(meta), flush=True)
    for f in sorted(out.rglob("*")):
        if f.is_file():
            print(f.relative_to(out), f.stat().st_size, flush=True)


if __name__ == "__main__":
    sys.exit(main())
