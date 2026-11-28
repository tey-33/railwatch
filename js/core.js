// RailWatch measurement rules, shared by the website and the data build.
// Rule from the research handoff (27 Nov 2026), with the recommendations of the
// Larissa historical replay (oleksastepaniuk/RailWatch, docs/research):
//   * a 500 m comparison is flagged only if |difference| >= 1 cm AND it exceeds
//     the largest difference in all three same-duration controls;
//   * an inspection proposal needs at least 3 consecutive flagged positions;
//   * coherence is reported as measurement-quality context, not as an alarm.
// Base rule:
//   * sample the railway every 100 m;
//   * compare line-of-sight (LOS) displacement at points 500 m apart;
//   * require coherence >= 0.30 at both endpoints for displacement;
//   * excess = |event difference| - max |control difference| at the same endpoints;
//   * coherence: history median - event and history minimum - event, per point,
//     with zero treated as missing and no 0.30 screen.

export const COH_MIN = 0.3;
export const STEP_M = 100;
export const PAIR_M = 500;
export const PAIR_N = PAIR_M / STEP_M;
export const MIN_DIFF_CM = 1; // candidate threshold from the Larissa replay
export const MIN_RUN = 3; // consecutive flagged positions for an inspection proposal
export const WAVELENGTH_CM = 5.5465763;
export const RAD_TO_CM = -WAVELENGTH_CM / (4 * Math.PI); // positive = toward the satellite

// Area of interest: Sentinel-1 track 102, IW1 bursts 217172–217176 around Larissa.
export const AOI = { w: 21.66, e: 22.88, s: 39.1, n: 40.12 };
export const GRID_STEP = 0.001; // degrees, the LiCSAR geocoded grid

export function haversine(a, b) {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

export function resample(pts, step = STEP_M) {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]));
  const out = [];
  let k = 1;
  for (let t = 0; t <= cum[cum.length - 1]; t += step) {
    while (k < cum.length - 1 && cum[k] < t) k++;
    const a = pts[k - 1], b = pts[k], d = cum[k] - cum[k - 1] || 1;
    const f = Math.max(0, Math.min(1, (t - cum[k - 1]) / d));
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
  }
  return out;
}

export const median = (arr) => {
  const a = arr.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};

// A grid is { w, h, lon0, lat0, dx, dy, los: Float32Array (cm, NaN = missing), coh: Float32Array (0–1, NaN = missing) }.
export function sampleAt(grid, arr, lon, lat) {
  const c = Math.floor((lon - grid.lon0) / grid.dx);
  const r = Math.floor((lat - grid.lat0) / grid.dy);
  if (c < 0 || r < 0 || c >= grid.w || r >= grid.h) return NaN;
  return arr[r * grid.w + c];
}

const round = (v, d) => (Number.isFinite(v) ? +v.toFixed(d) : null);

/**
 * Apply the frozen rule along one railway.
 * @param pts   resampled [lon, lat] points, 100 m apart
 * @param event grid of the event pair
 * @param controls grids of up to three earlier pairs of the same duration
 */
export function profile(pts, event, controls) {
  const coh = pts.map(([x, y]) => sampleAt(event, event.coh, x, y));
  const raw = pts.map(([x, y], i) => (coh[i] >= COH_MIN ? sampleAt(event, event.los, x, y) : NaN));
  const m = median(raw);
  const los = raw.map((v) => v - m);
  const ctrl = controls.map((g) => {
    const cc = pts.map(([x, y]) => sampleAt(g, g.coh, x, y));
    const u = pts.map(([x, y], i) => (cc[i] >= COH_MIN ? sampleAt(g, g.los, x, y) : NaN));
    return { cc, u };
  });

  const comps = [];
  for (let i = 0; i + PAIR_N < pts.length; i++) {
    const j = i + PAIR_N;
    const e = los[i] - los[j];
    const cds = ctrl.map((c) => Math.abs(c.u[i] - c.u[j])).filter(Number.isFinite);
    const ctrlMax = cds.length ? Math.max(...cds) : NaN;
    const excess = Number.isFinite(e) && cds.length ? Math.abs(e) - ctrlMax : NaN;
    // flag: 2 = proposal-grade (>= 1 cm, above all three controls); 1 = above controls but below 1 cm
    // or fewer than three controls; 0 = within the usual range; null = not measurable.
    let flag = null;
    if (Number.isFinite(excess)) flag = excess > 0 ? (cds.length === 3 && Math.abs(e) >= MIN_DIFF_CM ? 2 : 1) : 0;
    comps.push({ i, diff: round(e, 2), controls: cds.length, ctrlMax: round(ctrlMax, 2), excess: round(excess, 2), flag });
  }

  // Inspection proposals: runs of >= MIN_RUN consecutive proposal-grade comparisons.
  const segments = [];
  let run = [];
  const close = () => {
    if (run.length >= MIN_RUN) {
      const a = run[0], b = run[run.length - 1];
      segments.push({
        from: a.i, to: b.i + PAIR_N,
        startKm: +((a.i * STEP_M - 50) / 1000).toFixed(2),
        endKm: +(((b.i + PAIR_N) * STEP_M + 50) / 1000).toFixed(2),
        positions: run.length,
        maxDiff: round(Math.max(...run.map((c) => Math.abs(c.diff))), 2)
      });
    }
    run = [];
  };
  for (const c of comps) { if (c.flag === 2) run.push(c); else close(); }
  close();

  const cohHist = coh.map((v, i) => {
    const h = ctrl.map((c) => c.cc[i]).filter(Number.isFinite);
    if (!Number.isFinite(v) || !h.length) return { n: h.length, med: null, min: null };
    return { n: h.length, med: round(median(h) - v, 3), min: round(Math.min(...h) - v, 3) };
  });

  const usable = los.filter(Number.isFinite).length;
  return {
    los: los.map((v) => round(v, 2)),
    coh: coh.map((v) => round(v, 3)),
    comps,
    cohHist,
    segments,
    summary: {
      samples: pts.length,
      usable,
      comparisons: comps.length,
      withControls: comps.filter((c) => c.diff !== null && c.controls > 0).length,
      threeControls: comps.filter((c) => c.diff !== null && c.controls === 3).length,
      exceededAllThree: comps.filter((c) => c.controls === 3 && c.excess > 0).length,
      cohBelowAll: cohHist.filter((c) => c.n === 3 && c.min > 0).length,
      cohBelowAllNoLos: cohHist.filter((c, i) => c.n === 3 && c.min > 0 && !Number.isFinite(los[i])).length,
      maxExcess: round(Math.max(-Infinity, ...comps.filter((c) => c.controls === 3 && c.excess !== null).map((c) => c.excess)), 2),
      maxDiff: round(Math.max(-Infinity, ...comps.filter((c) => c.diff !== null).map((c) => Math.abs(c.diff))), 2),
      flagged: comps.filter((c) => c.flag === 2).length,
      belowThreshold: comps.filter((c) => c.flag === 1).length,
      segments: segments.length
    }
  };
}

// Convert a LiCSAR-style pair (unwrapped radians + coherence byte) into a grid.
export function gridFromLicsar(win, unw, ccByte) {
  const n = unw.length;
  const los = new Float32Array(n), coh = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const c = ccByte[i];
    coh[i] = c > 0 ? c / 255 : NaN;
    const u = unw[i];
    los[i] = u === 0 || !Number.isFinite(u) ? NaN : u * RAD_TO_CM;
  }
  return { ...win, los, coh };
}

// Pair naming helpers: "YYYYMMDD_YYYYMMDD".
export const pairDates = (id) => id.split("_").map((d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`);
export const pairDays = (id) => {
  const [a, b] = pairDates(id).map((d) => Date.parse(d + "T00:00:00Z"));
  return Math.round((b - a) / 86400000);
};

/** Latest three earlier pairs of the same duration that end on or before the event starts. */
export function pickControls(event, available) {
  const [start] = pairDates(event);
  const days = pairDays(event);
  return available
    .filter((p) => p !== event && pairDays(p) === days && pairDates(p)[1] <= start)
    .sort()
    .slice(-3);
}
