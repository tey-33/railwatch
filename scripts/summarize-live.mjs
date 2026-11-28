// Add per-railway summaries to data/live/catalog.json using the same rule as the website.
//   node scripts/summarize-live.mjs
import fs from "node:fs";
import { fromFile } from "geotiff";
import { resample, profile, pickControls } from "../js/core.js";

const CAT = "data/live/catalog.json";
const cat = JSON.parse(fs.readFileSync(CAT, "utf8"));
const lines = JSON.parse(fs.readFileSync("data/lines.json", "utf8")).lines;
const ids = cat.pairs.map((p) => p.id).sort();

const cache = new Map();
async function grid(id) {
  if (cache.has(id)) return cache.get(id);
  const read = async (f) => {
    const im = await (await fromFile(`data/live/${id}/${f}`)).getImage();
    const [x0, , , y1] = im.getBoundingBox();
    const [rx, ry] = im.getResolution();
    const [data] = await im.readRasters();
    return { data, g: { w: im.getWidth(), h: im.getHeight(), lon0: x0, lat0: y1, dx: rx, dy: ry } };
  };
  const los = await read("los.tif"), coh = await read("coh.tif");
  const n = los.data.length, L = new Float32Array(n), C = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    L[i] = los.data[i] === -32768 ? NaN : los.data[i] / 100;
    C[i] = coh.data[i] > 0 ? coh.data[i] / 255 : NaN;
  }
  const g = { ...los.g, los: L, coh: C };
  cache.set(id, g);
  return g;
}

const pts = Object.fromEntries(lines.map((l) => [l.id, resample(l.geometry)]));
cat.summaries = {};
for (const id of ids) {
  const ctrl = pickControls(id, ids);
  const ev = await grid(id);
  const cg = [];
  for (const c of ctrl) cg.push(await grid(c));
  cat.summaries[id] = {};
  for (const l of lines) {
    const p = profile(pts[l.id], ev, cg);
    cat.summaries[id][l.id] = { ...p.summary, controls: ctrl };
  }
  const s = cat.summaries[id];
  console.log(id, "controls", ctrl.length, Object.entries(s).map(([k, v]) => `${k}: ${v.exceededAllThree}/${v.threeControls} flagged, ${v.usable}/${v.samples} usable`).join("; "));
}
fs.writeFileSync(CAT, JSON.stringify(cat, null, 1));
