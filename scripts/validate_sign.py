"""Compare a CDSE openEO burst interferogram with the COMET LiCSAR product of the
same pair, to confirm the phase sign and units used by live_update.py.

    python scripts/validate_sign.py <cdse tif> <licsar unw tif> <licsar cc tif>
"""
import sys

import numpy as np
import rasterio

sys.path.insert(0, __file__.rsplit("scripts", 1)[0] + "scripts")
from rw import to_grid  # noqa: E402

AOI = dict(w=21.66, e=22.88, s=39.10, n=40.12)
STEP = 0.001
NX, NY = round((AOI["e"] - AOI["w"]) / STEP), round((AOI["n"] - AOI["s"]) / STEP)

cdse_tif, lic_unw, lic_cc = sys.argv[1:4]
u_c, c_c = to_grid(cdse_tif, AOI)


def licsar(path):
    with rasterio.open(path) as d:
        T = d.transform
        c0 = round((AOI["w"] - T.c) / T.a)
        r0 = round((T.f - AOI["n"]) / -T.e)
        return d.read(1, window=((r0, r0 + NY), (c0, c0 + NX))).astype(float)


u_l = licsar(lic_unw)
c_l = licsar(lic_cc) / 255
u_l[(u_l == 0) | ~np.isfinite(u_l)] = np.nan
m = np.isfinite(u_c) & np.isfinite(u_l) & (c_c >= 0.3) & (c_l >= 0.3)
a, b = u_c[m] - np.median(u_c[m]), u_l[m] - np.median(u_l[m])
r = np.corrcoef(a, b)[0, 1]
slope = np.polyfit(b, a, 1)[0]
print(f"cells compared: {m.sum()}")
print(f"correlation CDSE vs LiCSAR unwrapped phase: {r:+.3f}")
print(f"slope CDSE = k * LiCSAR: k = {slope:+.3f}")
print(f"median |difference| after sign fix: {np.median(np.abs(a - np.sign(slope) * b)):.3f} rad")
cc = np.isfinite(c_c) & np.isfinite(c_l) & (c_l > 0)
print(f"coherence correlation: {np.corrcoef(c_c[cc], c_l[cc])[0, 1]:+.3f}")
