// Builds the map layers and railway profiles shown on the RailWatch site from
// COMET LiCSAR Sentinel-1 products (frame 102A_04971_141314) and OSM railways.
//
//   node scripts/build-data.mjs <licsar-dir> <osm rail.json>
//
// Output: data/layers/*.png (Web Mercator overlays) and data/railwatch.json.

import { fromFile } from "geotiff";
import { PNG } from "pngjs";
import fs from "node:fs";
import path from "node:path";

const [, , LICSAR = "../railwatch-data/licsar", OSM = "../railwatch-data/osm/rail.json"] = process.argv;
const OUT = "data";
fs.mkdirSync(path.join(OUT, "layers"), { recursive: true });

// Crop (degrees) around the 2021 Thessaly sequence and the Larissa railways.
const BBOX = { w: 21.70, e: 23.00, s: 39.25, n: 40.10 };
const WAVELENGTH_CM = 5.5465763;
const RAD_TO_CM = -WAVELENGTH_CM / (4 * Math.PI); // positive = toward satellite
const COH_MIN = 0.30;
const STEP_M = 100;
const PAIR_M = 500;
const PAIR_N = PAIR_M / STEP_M;

const EVENTS = [
  { id: "20210219_20210303", label: "19 Feb – 3 Mar", days: 12, note: "Spans the Mw 6.3 mainshock of 3 March" },
  { id: "20210303_20210309", label: "3 – 9 Mar", days: 6, note: "Spans the 4 March aftershocks" },
  { id: "20210309_20210315", label: "9 – 15 Mar", days: 6, note: "Spans the Mw 5.6 event of 12 March" }
];
const CONTROLS = {
  12: ["20210201_20210213", "20210207_20210219", "20210213_20210225"],
  6: ["20210201_20210207", "20210207_20210213", "20210213_20210219"]
};

/* ---------- raster reading ---------- */
let GRID;
async function readCrop(id, kind) {
  const file = path.join(LICSAR, `${id}.geo.${kind}.tif`);
  if (!fs.existsSync(file)) return null;
  const tif = await fromFile(file);
  const im = await tif.getImage();
  const [x0, , , y1] = im.getBoundingBox();
  const [rx, ry] = im.getResolution();
  const c0 = Math.round((BBOX.w - x0) / rx), c1 = Math.round((BBOX.e - x0) / rx);
  const r0 = Math.round((BBOX.n - y1) / ry), r1 = Math.round((BBOX.s - y1) / ry);
  const [data] = await im.readRasters({ window: [c0, r0, c1, r1] });
  const g = { w: c1 - c0, h: r1 - r0, lon0: x0 + c0 * rx, lat0: y1 + r0 * ry, dx: rx, dy: ry };
  if (!GRID) GRID = g;
  // Normalise: unw in radians with NaN for missing; cc on 0–1 with NaN for 0.
  const out = new Float32Array(g.w * g.h);
  for (let i = 0; i < out.length; i++) {
    const v = data[i];
    if (kind === "cc") out[i] = v > 0 ? v / 255 : NaN;
    else out[i] = v === 0 || !Number.isFinite(v) ? NaN : v;
  }
  return out;
}

const median = (arr) => {
  const a = arr.filter(Number.isFinite).sort((x, y) => x - y);
  if (!a.length) return NaN;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
const pct = (arr, p) => {
  const a = arr.filter(Number.isFinite).sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.max(0, Math.round((p / 100) * (a.length - 1))))];
};

function sampleAt(arr, lon, lat) {
  const c = Math.floor((lon - GRID.lon0) / GRID.dx);
  const r = Math.floor((lat - GRID.lat0) / GRID.dy);
  if (c < 0 || r < 0 || c >= GRID.w || r >= GRID.h) return NaN;
  return arr[r * GRID.w + c];
}

/* ---------- colour ramps ---------- */
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const lerp = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
function ramp(stops) {
  const cs = stops.map(hex);
  return (t) => {
    t = Math.max(0, Math.min(1, t));
    const x = t * (cs.length - 1), i = Math.min(cs.length - 2, Math.floor(x));
    return lerp(cs[i], cs[i + 1], x - i);
  };
}
// Diverging: away (blue) – neutral grey – toward (warm). Validated pair from the site palette.
const DIVERGING = ramp(["#1d4f91", "#5b8fc9", "#d9dcdc", "#d98a4e", "#9c3d10"]);
// Sequential coherence: light to dark teal.
const SEQUENTIAL = ramp(["#f1f4ef", "#a9d3d0", "#4e9ea3", "#1f6670", "#0c3940"]);
// Cyclic for wrapped phase (phase is circular, so a cyclic map is the honest encoding).
const CYCLIC = ramp(["#c2523d", "#d9b44a", "#5aa36b", "#3f87b5", "#8a5bb0", "#c2523d"]);

/* ---------- Web Mercator overlay ---------- */
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
function writeOverlay(name, values, colour, alpha = 235) {
  const W = GRID.w, H = Math.round(GRID.w * (mercY(BBOX.n) - mercY(BBOX.s)) / ((BBOX.e - BBOX.w) * Math.PI / 180));
  const png = new PNG({ width: W, height: H });
  const yN = mercY(BBOX.n), yS = mercY(BBOX.s);
  for (let r = 0; r < H; r++) {
    const y = yN + ((r + 0.5) / H) * (yS - yN);
    const lat = (2 * Math.atan(Math.exp(y)) - Math.PI / 2) * 180 / Math.PI;
    const sr = Math.min(GRID.h - 1, Math.max(0, Math.floor((lat - GRID.lat0) / GRID.dy)));
    for (let c = 0; c < W; c++) {
      const v = values[sr * GRID.w + c];
      const o = (r * W + c) * 4;
      if (!Number.isFinite(v)) { png.data[o + 3] = 0; continue; }
      const [R, G, B] = colour(v);
      png.data[o] = R; png.data[o + 1] = G; png.data[o + 2] = B; png.data[o + 3] = alpha;
    }
  }
  fs.writeFileSync(path.join(OUT, "layers", `${name}.png`), PNG.sync.write(png, { colorType: 6 }));
}

/* ---------- railways ---------- */
function haversine(a, b) {
  const R = 6371008.8, toR = Math.PI / 180;
  const dLat = (b[1] - a[1]) * toR, dLon = (b[0] - a[0]) * toR;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * toR) * Math.cos(b[1] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
const key = (p) => p[0].toFixed(7) + "," + p[1].toFixed(7);

// Join OSM ways that share end nodes into the longest continuous chain per line.
function longestChain(ways) {
  const segs = ways.map((w) => w.geometry.map((g) => [g.lon, g.lat]));
  const byEnd = new Map();
  segs.forEach((s, i) => {
    for (const p of [s[0], s[s.length - 1]]) {
      const k = key(p);
      if (!byEnd.has(k)) byEnd.set(k, []);
      byEnd.get(k).push(i);
    }
  });
  const used = new Set();
  let best = [];
  const lengthOf = (pts) => pts.reduce((L, p, i) => (i ? L + haversine(pts[i - 1], p) : 0), 0);
  for (let start = 0; start < segs.length; start++) {
    if (used.has(start)) continue;
    let chain = segs[start].slice();
    used.add(start);
    for (const dir of [1, -1]) {
      for (;;) {
        const end = dir === 1 ? chain[chain.length - 1] : chain[0];
        const next = (byEnd.get(key(end)) || []).find((j) => !used.has(j));
        if (next === undefined) break;
        used.add(next);
        let s = segs[next];
        if (dir === 1) { if (key(s[0]) !== key(end)) s = s.slice().reverse(); chain = chain.concat(s.slice(1)); }
        else { if (key(s[s.length - 1]) !== key(end)) s = s.slice().reverse(); chain = s.slice(0, -1).concat(chain); }
      }
    }
    if (lengthOf(chain) > lengthOf(best)) best = chain;
  }
  return best;
}

function resample(pts, step) {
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

const inBox = ([x, y]) => x >= BBOX.w && x <= BBOX.e && y >= BBOX.s && y <= BBOX.n;

/* ---------- main ---------- */
const osm = JSON.parse(fs.readFileSync(OSM, "utf8"));
const LINES = [
  { id: "e85", ref: "Ε 85", name: "Athens–Thessaloniki main line", match: (t) => t.ref === "Ε 85" || /Θεσσαλονίκης/.test(t.name || "") },
  { id: "e856", ref: "Ε 856", name: "Palaiofarsalos–Kalambaka line", match: (t) => t.ref === "Ε 856" || /Καλαμπάκας/.test(t.name || "") }
];

const events = [];
for (const ev of EVENTS) {
  const unw = await readCrop(ev.id, "unw");
  const cc = await readCrop(ev.id, "cc");
  const pha = await readCrop(ev.id, "diff_pha");
  const controls = [];
  for (const cid of CONTROLS[ev.days]) {
    const cu = await readCrop(cid, "unw"), ccc = await readCrop(cid, "cc");
    if (cu && ccc) controls.push({ id: cid, unw: cu, cc: ccc });
  }
  events.push({ ...ev, unw, cc, pha, controls });
}

// Regional maps: LOS (cm) referenced to the median of the crop, coherence, wrapped phase.
const layers = [];
const losCm = events.map((ev) => {
  const v = new Float32Array(ev.unw.length);
  for (let i = 0; i < v.length; i++) v[i] = ev.cc[i] >= COH_MIN ? ev.unw[i] * RAD_TO_CM : NaN;
  const m = median(Array.from(v));
  for (let i = 0; i < v.length; i++) v[i] -= m;
  return v;
});
const total = new Float32Array(losCm[0].length);
for (let i = 0; i < total.length; i++) total[i] = losCm[0][i] + losCm[1][i] + losCm[2][i];
const lim = Math.max(Math.abs(pct(Array.from(total), 1)), Math.abs(pct(Array.from(total), 99)));
const LIM = Math.ceil(lim);

events.forEach((ev, k) => {
  writeOverlay(`los_${ev.id}`, losCm[k], (v) => DIVERGING(0.5 + v / (2 * LIM)));
  writeOverlay(`coh_${ev.id}`, ev.cc, (v) => SEQUENTIAL(v));
  if (ev.pha) {
    // Hide phase where coherence is too low to carry signal (sea, dense vegetation).
    const pha = ev.pha.map((v, i) => (ev.cc[i] >= 0.15 ? v : NaN));
    writeOverlay(`pha_${ev.id}`, pha, (v) => CYCLIC((v + Math.PI) / (2 * Math.PI)));
  }
  layers.push({ id: ev.id, label: ev.label, days: ev.days, note: ev.note });
});
writeOverlay("los_total", total, (v) => DIVERGING(0.5 + v / (2 * LIM)));

let valid = 0, all = 0;
for (let i = 0; i < total.length; i++) { all++; if (Number.isFinite(total[i])) valid++; }

// Railway profiles.
const lines = [];
for (const L of LINES) {
  const ways = osm.elements.filter((e) => e.type === "way" && L.match(e.tags || {}));
  // Longest contiguous run of the chain inside the crop.
  let chain = [], run = [];
  for (const p of longestChain(ways)) {
    if (inBox(p)) run.push(p);
    else { if (run.length > chain.length) chain = run; run = []; }
  }
  if (run.length > chain.length) chain = run;
  if (chain.length < 2) continue;
  const pts = resample(chain, STEP_M);
  const samples = pts.map((p, i) => ({ km: +(i * STEP_M / 1000).toFixed(1), lon: +p[0].toFixed(5), lat: +p[1].toFixed(5) }));

  const perEvent = events.map((ev) => {
    const coh = pts.map((p) => sampleAt(ev.cc, p[0], p[1]));
    const raw = pts.map((p, i) => (coh[i] >= COH_MIN ? sampleAt(ev.unw, p[0], p[1]) * RAD_TO_CM : NaN));
    const m = median(raw);
    const los = raw.map((v) => v - m);
    const ctrl = ev.controls.map((c) => {
      const cc = pts.map((p) => sampleAt(c.cc, p[0], p[1]));
      const u = pts.map((p, i) => (cc[i] >= COH_MIN ? sampleAt(c.unw, p[0], p[1]) * RAD_TO_CM : NaN));
      return { cc, u };
    });
    // 500 m comparisons.
    const comps = [];
    for (let i = 0; i + PAIR_N < pts.length; i++) {
      const j = i + PAIR_N;
      const e = los[i] - los[j];
      const cds = ctrl.map((c) => Math.abs(c.u[i] - c.u[j])).filter(Number.isFinite);
      comps.push({
        i,
        diff: Number.isFinite(e) ? +e.toFixed(2) : null,
        controls: cds.length,
        excess: Number.isFinite(e) && cds.length ? +(Math.abs(e) - Math.max(...cds)).toFixed(2) : null
      });
    }
    // Coherence against each point's own history.
    const cohHist = coh.map((v, i) => {
      const h = ctrl.map((c) => c.cc[i]).filter(Number.isFinite);
      if (!Number.isFinite(v) || !h.length) return { n: h.length, med: null, min: null };
      return { n: h.length, med: +(median(h) - v).toFixed(3), min: +(Math.min(...h) - v).toFixed(3) };
    });
    return {
      id: ev.id,
      los: los.map((v) => (Number.isFinite(v) ? +v.toFixed(2) : null)),
      coh: coh.map((v) => (Number.isFinite(v) ? +v.toFixed(3) : null)),
      comps,
      cohHist,
      summary: {
        usable: los.filter(Number.isFinite).length,
        comparisons: comps.length,
        withControls: comps.filter((c) => c.diff !== null && c.controls > 0).length,
        threeControls: comps.filter((c) => c.diff !== null && c.controls === 3).length,
        exceededAllThree: comps.filter((c) => c.controls === 3 && c.excess > 0).length,
        cohBelowAll: cohHist.filter((c) => c.n === 3 && c.min > 0).length,
        cohBelowAllNoLos: cohHist.filter((c, i) => c.n === 3 && c.min > 0 && !Number.isFinite(los[i])).length
      }
    };
  });

  lines.push({
    id: L.id, ref: L.ref, name: L.name,
    lengthKm: +((pts.length - 1) * STEP_M / 1000).toFixed(2),
    geometry: chain.map((p) => [+p[0].toFixed(5), +p[1].toFixed(5)]),
    samples,
    events: perEvent
  });
}

const out = {
  generated: new Date().toISOString().slice(0, 10),
  frame: "102A_04971_141314",
  bbox: BBOX,
  losLimitCm: LIM,
  validTotalPixels: valid,
  allPixels: all,
  cohMin: COH_MIN,
  stepM: STEP_M,
  pairM: PAIR_M,
  events: layers,
  controls: CONTROLS,
  lines
};
fs.writeFileSync(path.join(OUT, "railwatch.json"), JSON.stringify(out));
console.log("LOS limit", LIM, "cm; valid", valid, "/", all);
for (const l of lines) {
  console.log(l.name, l.lengthKm, "km,", l.samples.length, "samples");
  for (const e of l.events) console.log("  ", e.id, JSON.stringify(e.summary));
}
