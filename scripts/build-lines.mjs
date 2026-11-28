// Build data/lines.json: the railways RailWatch follows inside the area of interest.
//   node scripts/build-lines.mjs <rail_all.json> <rail_other.json>
// Inputs are Overpass exports of railway=rail and of disused/construction railways.
import fs from "node:fs";
import { AOI, haversine } from "../js/core.js";

const [, , A = "../railwatch-data/osm/rail_all.json", B = "../railwatch-data/osm/rail_other.json"] = process.argv;
const ways = [...JSON.parse(fs.readFileSync(A, "utf8")).elements, ...JSON.parse(fs.readFileSync(B, "utf8")).elements]
  .filter((e) => e.type === "way" && e.geometry && !(e.tags || {}).service);

const LINES = [
  {
    id: "e85", ref: "Ε 85",
    name: { en: "Athens–Thessaloniki main line", uk: "Магістраль Афіни–Салоніки" },
    status: "open",
    match: (t) => t.railway === "rail" && (t.ref === "Ε 85" || /Θεσσαλονίκης/.test(t.name || ""))
  },
  {
    id: "e856", ref: "Ε 856",
    name: { en: "Palaiofarsalos–Kalambaka line", uk: "Лінія Палеофарсалос–Каламбака" },
    status: "open",
    match: (t) => t.railway === "rail" && (t.ref === "Ε 856" || /Καλαμπάκας/.test(t.name || ""))
  },
  {
    id: "e853", ref: "Ε 853",
    name: { en: "Larissa–Volos line", uk: "Лінія Лариса–Волос" },
    status: "rebuilding",
    match: (t) => t.ref === "Ε 853" || /Λάρισας - Βόλου/.test(t.name || "")
  }
];

const key = (p) => p[0].toFixed(7) + "," + p[1].toFixed(7);
const lengthOf = (pts) => pts.reduce((L, p, i) => (i ? L + haversine(pts[i - 1], p) : 0), 0);
const inBox = ([x, y]) => x >= AOI.w && x <= AOI.e && y >= AOI.s && y <= AOI.n;

function longestChain(sel) {
  const segs = sel.map((w) => w.geometry.map((g) => [g.lon, g.lat]));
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

const out = [];
for (const L of LINES) {
  const sel = ways.filter((w) => L.match(w.tags || {}));
  let chain = [], run = [];
  for (const p of longestChain(sel)) {
    if (inBox(p)) run.push(p);
    else { if (lengthOf(run) > lengthOf(chain)) chain = run; run = []; }
  }
  if (lengthOf(run) > lengthOf(chain)) chain = run;
  if (chain.length < 2) continue;
  // Orient south to north so kilometre 0 is the southern end.
  if (chain[0][1] > chain[chain.length - 1][1]) chain.reverse();
  out.push({
    id: L.id, ref: L.ref, name: L.name, status: L.status,
    lengthKm: +(lengthOf(chain) / 1000).toFixed(2),
    geometry: chain.map(([x, y]) => [+x.toFixed(5), +y.toFixed(5)])
  });
  console.log(L.id, sel.length, "ways,", (lengthOf(chain) / 1000).toFixed(1), "km in AOI");
}
fs.mkdirSync("data", { recursive: true });
fs.writeFileSync("data/lines.json", JSON.stringify({ aoi: AOI, source: "OpenStreetMap, " + new Date().toISOString().slice(0, 10), lines: out }));
