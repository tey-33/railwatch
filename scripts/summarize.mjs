// Apply the RailWatch rule to every site and pair, and build data/sites/index.json.
//   node scripts/summarize.mjs
import fs from "node:fs";
import path from "node:path";
import { fromFile } from "geotiff";
import { resample, profile, pickControls } from "../js/core.js";

const SITES = "data/sites";
const load = (f, d) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : d);
const state = load("data/state.json", {});

async function grid(dir) {
  const read = async (f) => {
    const im = await (await fromFile(path.join(dir, f))).getImage();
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
  return { ...los.g, los: L, coh: C };
}

const index = [];
for (const id of fs.readdirSync(SITES).filter((d) => fs.existsSync(path.join(SITES, d, "site.json"))).sort()) {
  const dir = path.join(SITES, id);
  const site = load(path.join(dir, "site.json"));
  const catFile = path.join(dir, "catalog.json");
  const cat = load(catFile, { pairs: [], summaries: {} });
  const ids = cat.pairs.map((p) => p.id).sort();
  cat.summaries = cat.summaries || {};
  const pts = Object.fromEntries(site.lines.map((l) => [l.id, resample(l.geometry)]));
  const cache = new Map();
  const get = async (pid) => {
    if (!cache.has(pid)) cache.set(pid, await grid(path.join(dir, "pairs", pid)));
    return cache.get(pid);
  };
  for (const pid of ids) {
    const ctrl = pickControls(pid, ids);
    const prev = cat.summaries[pid];
    const sameCtrl = prev && Object.values(prev)[0] && JSON.stringify(Object.values(prev)[0].controls) === JSON.stringify(ctrl);
    if (sameCtrl && site.lines.every((l) => prev[l.id])) continue;
    const ev = await get(pid);
    const cg = [];
    for (const c of ctrl) cg.push(await get(c));
    cat.summaries[pid] = {};
    for (const l of site.lines) cat.summaries[pid][l.id] = { ...profile(pts[l.id], ev, cg).summary, controls: ctrl };
    console.log(id, pid, Object.values(cat.summaries[pid]).map((s) => `${s.exceededAllThree}/${s.threeControls}`).join(" "));
  }
  const catText = JSON.stringify(cat, null, 1);
  if (!fs.existsSync(catFile) || fs.readFileSync(catFile, "utf8") !== catText) fs.writeFileSync(catFile, catText);

  const last = ids[ids.length - 1];
  const sums = last ? Object.values(cat.summaries[last] || {}) : [];
  const inFlight = state.jobs && state.jobs[id];
  index.push({
    id, name: site.name, place: site.place || "", country: site.country || "",
    center: site.center, aoi: site.aoi, track: site.track, direction: site.direction,
    lines: site.lines.length, lengthKm: +site.lines.reduce((a, l) => a + l.lengthKm, 0).toFixed(1),
    pairs: ids.length, latest: last || null,
    flagged: sums.reduce((a, s) => a + (s.exceededAllThree || 0), 0),
    controls: sums.length ? Math.min(...sums.map((s) => (s.controls || []).length)) : 0,
    status: inFlight ? "processing" : ids.length ? "ready" : "queued",
    archive: !!site.archive, featured: !!site.featured, created: site.created
  });
}
const requests = (state.requests || []).slice(-50).map(({ ts, lat, lon, line, status, site, reason }) => ({ ts, lat, lon, line, status, site, reason }));
const idxFile = path.join(SITES, "index.json");
const body = { credits: state.credits || null, sites: index, requests };
const old = load(idxFile, {});
delete old.updated;
if (JSON.stringify(old) !== JSON.stringify(body)) {
  fs.writeFileSync(idxFile, JSON.stringify({ updated: new Date().toISOString(), ...body }, null, 1));
}
console.log("index:", index.length, "sites");
