import { fromUrl } from "https://cdn.jsdelivr.net/npm/geotiff@2.1.3/+esm";
import {
  PAIR_M, COH_MIN, MIN_DIFF_CM, resample, profile, median, gridFromLicsar, pairDates, pairDays, pickControls
} from "./core.js";
import { pickLang, makeT, fmtDate, fmtRange, applyStatic } from "./i18n.js";
import { MAP_OPTIONS, decorate, search, readout } from "./mapkit.js";

const $ = (s) => document.querySelector(s);
const NS = "http://www.w3.org/2000/svg";
const svgEl = (name, attrs, parent) => {
  const n = document.createElementNS(NS, name);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(n);
  return n;
};

let lang = pickLang();
let t = makeT(lang);
const signed = (v, d = 2) => (v === null || v === undefined || Number.isNaN(v) ? t("na") : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}`);
const cm = (v, d = 2) => (v === null || v === undefined ? t("na") : t("unit.cm", { v: signed(v, d) }));

const EPICENTRES = [
  { lat: 39.7546, lon: 22.1757, mag: "Mw 6.3", when: "2021-03-03" },
  { lat: 39.7865, lon: 22.1157, mag: "M 5.8", when: "2021-03-04" },
  { lat: 39.8812, lon: 21.9795, mag: "M 5.5", when: "2021-03-04" },
  { lat: 39.8931, lon: 22.0875, mag: "Mw 5.6", when: "2021-03-12" }
];
// The Thessaly 2021 case uses the research's February controls.
const CASE = [
  { id: "20210219_20210303", controls: ["20210201_20210213", "20210207_20210219", "20210213_20210225"], mag: "Mw 6.3", date: "2021-03-03" },
  { id: "20210303_20210309", controls: ["20210201_20210207", "20210207_20210213", "20210213_20210219"], mag: "M 5.8", date: "2021-03-04" },
  { id: "20210309_20210315", controls: ["20210201_20210207", "20210207_20210213", "20210213_20210219"], mag: "Mw 5.6", date: "2021-03-12" }
];
const RESEARCH = [
  { id: "20210219_20210303", usable: 757, ctl: "405 / 72 / 189", exc: 58, n: 189, coh: 12 },
  { id: "20210303_20210309", usable: 790, ctl: "489 / 59 / 232", exc: 56, n: 232, coh: 8 },
  { id: "20210309_20210315", usable: 786, ctl: "482 / 58 / 233", exc: 84, n: 233, coh: 15 }
];

const state = { line: "e85", src: "live", view: "los", pair: null, controls: [], idx: null };
let LINES = [], LIVE = { pairs: [], summaries: {} }, ARCHIVE = { base: "", pairs: [] };
let AOI = null, SITE = null, INDEX = { sites: [], requests: [] };
const nameOf = (x) => (x && typeof x === "object" ? x[lang] || x.en : x || "");
let current = null; // { event grid, controls grids, label, source }
let prof = null, samples = null;

/* ------------------------------------------------------------- loading */
const gridCache = new Map();
const AOI_WIN = (bbox, w, h) => {
  const [x0, y0, x1, y1] = bbox;
  const rx = (x1 - x0) / w, ry = (y1 - y0) / h;
  const c0 = Math.max(0, Math.floor((AOI.w - x0) / rx)), c1 = Math.min(w, Math.ceil((AOI.e - x0) / rx));
  const r0 = Math.max(0, Math.floor((y1 - AOI.n) / ry)), r1 = Math.min(h, Math.ceil((y1 - AOI.s) / ry));
  return { window: [c0, r0, c1, r1], g: { w: c1 - c0, h: r1 - r0, lon0: x0 + c0 * rx, lat0: y1 - r0 * ry, dx: rx, dy: -ry } };
};

async function readTif(url) {
  const tif = await fromUrl(url, { allowFullFile: false, blockSize: 1 << 16 });
  const im = await tif.getImage();
  const { window, g } = AOI_WIN(im.getBoundingBox(), im.getWidth(), im.getHeight());
  const [data] = await im.readRasters({ window });
  return { data, g };
}

async function loadGrid(source, id, onFile) {
  const key = SITE.id + ":" + source + ":" + id;
  if (gridCache.has(key)) return gridCache.get(key);
  let grid;
  if (source === "live") {
    const base = `data/sites/${SITE.id}/pairs/${id}/`;
    const los = await readTif(base + "los.tif"); onFile();
    const coh = await readTif(base + "coh.tif"); onFile();
    const n = los.data.length, L = new Float32Array(n), C = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const v = los.data[i];
      L[i] = v === -32768 ? NaN : v / 100;
      const c = coh.data[i];
      C[i] = c > 0 ? c / 255 : NaN;
    }
    grid = { ...los.g, los: L, coh: C };
  } else {
    const base = `${ARCHIVE.base}${id}/${id}`;
    const unw = await readTif(base + ".geo.unw.tif"); onFile();
    const cc = await readTif(base + ".geo.cc.tif"); onFile();
    grid = gridFromLicsar(unw.g, unw.data, cc.data);
  }
  gridCache.set(key, grid);
  return grid;
}

function setStatus(html) { $("#status").innerHTML = html || ""; }

async function openPeriod(source, eventId, controlIds) {
  const token = Symbol();
  openPeriod.token = token;
  state.pair = eventId; state.controls = controlIds; state.src = source;
  renderPassSelection();
  const total = 2 * (1 + controlIds.length);
  let done = 0;
  const progress = () => {
    done++;
    if (openPeriod.token !== token) return;
    setStatus(`${t("status.loadingN", { done, total })}<span class="bar"><i style="width:${(100 * done) / total}%"></i></span>`);
  };
  setStatus(`${t("status.loading")}<span class="bar"><i style="width:3%"></i></span>`);
  try {
    const event = await loadGrid(source, eventId, progress);
    const controls = [];
    for (const c of controlIds) controls.push(await loadGrid(source, c, progress));
    if (openPeriod.token !== token) return;
    current = { event, controls, source, id: eventId, controlIds };
    setStatus(controlIds.length ? "" : t("status.noControls"));
    state.idx = null;
    compute();
    renderOverlay();
  } catch (err) {
    console.error(err);
    if (openPeriod.token === token) setStatus(t("status.error"));
  }
}

/* ------------------------------------------------------------- compute */
function compute() {
  const line = LINES.find((l) => l.id === state.line);
  samples = resample(line.geometry);
  prof = current ? profile(samples, current.event, current.controls) : null;
  renderSummary();
  drawProfile();
  renderFlags();
  if (prof) {
    if (state.idx === null) {
      let best = 0, bv = -Infinity;
      prof.comps.forEach((c) => { if (c.controls === 3 && c.excess !== null && c.excess > bv) { bv = c.excess; best = c.i; } });
      state.idx = best;
    }
    select(state.idx, false);
  }
}

/* ------------------------------------------------------------- map */
let map, overlay, flagLayer, hereMarker, mapDeco;

// What the cursor is over on the monitor map: displacement, coherence, coordinates.
function describeAt(ll) {
  const coord = `${ll.lat.toFixed(4)}° N, ${ll.lng.toFixed(4)}° E`;
  if (!current) return coord;
  const g = current.event;
  const c = Math.floor((ll.lng - g.lon0) / g.dx), r = Math.floor((ll.lat - g.lat0) / g.dy);
  if (c < 0 || r < 0 || c >= g.w || r >= g.h) return coord;
  const i = r * g.w + c, coh = g.coh[i], los = g.los[i];
  const parts = [];
  if (Number.isFinite(los) && coh >= COH_MIN) parts.push(`<strong>${cm(los - (renderOverlay.ref || 0))}</strong> ${t("map.readout.los")}`);
  else parts.push(`<strong>${t("chart.noPhase")}</strong>`);
  if (Number.isFinite(coh)) parts.push(`${t("pt.coh")}: ${coh.toFixed(2)}`);
  return parts.join("<br>") + `<br><small>${coord}</small>`;
}
const lineLayers = {};
function initMap() {
  map = L.map("map", MAP_OPTIONS);
  map.attributionControl.addAttribution("Sentinel-1: Copernicus Data Space Ecosystem, COMET LiCSAR | Railways © OpenStreetMap");
  mapDeco = decorate(map, { t: (k) => t(k), wrap: document.querySelector(".map-wrap"), initial: "sat" });
  readout(map, describeAt);
  // The panel beside the map grows as content loads; keep Leaflet's size in step.
  let touched = false;
  map.on("dragstart", () => (touched = true));
  map.getContainer().addEventListener("pointerdown", () => (touched = true));
  new ResizeObserver(() => {
    map.invalidateSize();
    if (!touched && AOI) map.fitBounds([[AOI.s, AOI.w], [AOI.n, AOI.e]]);
  }).observe(document.querySelector(".map-wrap"));
  overlay = L.imageOverlay("data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", [[0, 0], [1, 1]], { opacity: 0.78 }).addTo(map);
  siteLayer = L.layerGroup().addTo(map);
  flagLayer = L.layerGroup().addTo(map);
  hereMarker = L.marker([0, 0], { icon: L.divIcon({ className: "here", iconSize: [16, 16] }), interactive: false, keyboard: false });
}

let siteLayer;
function showSiteOnMap() {
  siteLayer.clearLayers();
  flagLayer.clearLayers();
  for (const k in lineLayers) delete lineLayers[k];
  if (map.hasLayer(hereMarker)) map.removeLayer(hereMarker);
  overlay.setUrl("data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7");
  overlay.setBounds(L.latLngBounds([[AOI.s, AOI.w], [AOI.n, AOI.e]]));
  map.invalidateSize();
  map.fitBounds([[AOI.s, AOI.w], [AOI.n, AOI.e]], { animate: false });
  for (const line of LINES) {
    const ll = line.geometry.map(([x, y]) => [y, x]);
    const casing = L.polyline(ll, { color: "#1d2624", weight: 7, opacity: 0.85, interactive: false }).addTo(siteLayer);
    const core = L.polyline(ll, { color: "#fff", weight: 3.5, dashArray: line.status === "rebuilding" ? "8 6" : null }).addTo(siteLayer);
    core.on("click", () => setLine(line.id));
    lineLayers[line.id] = { casing, core };
  }
  for (const e of SITE.id === "gr-thessaly-larissa" ? EPICENTRES : []) {
    L.marker([e.lat, e.lon], { icon: L.divIcon({ className: "epi", iconSize: e.mag.includes("6.3") ? [18, 18] : [12, 12] }), keyboard: false })
      .addTo(siteLayer).bindTooltip(`${e.mag}, ${e.when} (USGS)`);
  }
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const ramp = (stops) => {
  const cs = stops.map(hex);
  return (x) => {
    x = Math.max(0, Math.min(1, x));
    const p = x * (cs.length - 1), i = Math.min(cs.length - 2, Math.floor(p)), f = p - i;
    return cs[i].map((v, k) => Math.round(v + (cs[i + 1][k] - v) * f));
  };
};
const RAMPS = {
  los: ["#1d4f91", "#5b8fc9", "#d9dcdc", "#d98a4e", "#9c3d10"],
  coh: ["#f1f4ef", "#a9d3d0", "#4e9ea3", "#1f6670", "#0c3940"],
  pha: ["#c2523d", "#d9b44a", "#5aa36b", "#3f87b5", "#8a5bb0", "#c2523d"]
};
let losLimit = 3;
function renderOverlay() {
  if (!current || !map) return;
  const g = current.event;
  const view = state.view;
  const col = ramp(RAMPS[view]);
  let lim = 3;
  let ref = 0;
  if (view === "los" || view === "pha") {
    const valid = [];
    for (let i = 0; i < g.los.length; i += 7) if (g.coh[i] >= COH_MIN && Number.isFinite(g.los[i])) valid.push(g.los[i]);
    ref = median(valid);
    renderOverlay.ref = ref;
    valid.sort((a, b) => a - b);
    const q = (p) => valid[Math.floor(p * (valid.length - 1))] - ref;
    lim = Math.max(1, Math.ceil(Math.max(Math.abs(q(0.01)), Math.abs(q(0.99)))));
    losLimit = lim;
  }
  const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const W = g.w, H = Math.round((W * (mercY(AOI.n) - mercY(AOI.s))) / (((AOI.e - AOI.w) * Math.PI) / 180));
  const cv = document.createElement("canvas");
  cv.width = W; cv.height = H;
  const ctx = cv.getContext("2d");
  const img = ctx.createImageData(W, H);
  const yN = mercY(AOI.n), yS = mercY(AOI.s);
  for (let r = 0; r < H; r++) {
    const lat = (2 * Math.atan(Math.exp(yN + ((r + 0.5) / H) * (yS - yN))) - Math.PI / 2) * 180 / Math.PI;
    const sr = Math.floor((lat - g.lat0) / g.dy);
    if (sr < 0 || sr >= g.h) continue;
    for (let c = 0; c < W; c++) {
      const i = sr * g.w + c, o = (r * W + c) * 4;
      let v, rgb;
      if (view === "coh") { v = g.coh[i]; if (!Number.isFinite(v)) continue; rgb = col(v); }
      else if (view === "los") { v = g.los[i]; if (!(g.coh[i] >= COH_MIN) || !Number.isFinite(v)) continue; rgb = col(0.5 + (v - ref) / (2 * lim)); }
      else { v = g.los[i]; if (!(g.coh[i] >= 0.15) || !Number.isFinite(v)) continue; const ph = ((v - ref) / 2.7732881) % 1; rgb = col(ph < 0 ? ph + 1 : ph); }
      img.data[o] = rgb[0]; img.data[o + 1] = rgb[1]; img.data[o + 2] = rgb[2]; img.data[o + 3] = 235;
    }
  }
  ctx.putImageData(img, 0, 0);
  overlay.setUrl(cv.toDataURL("image/png"));
  renderLegend();
}

function renderLegend() {
  const v = state.view;
  const grad = `linear-gradient(to right,${RAMPS[v].join(",")})`;
  const ends = {
    los: [`−${losLimit} cm, ${t("map.legend.los.away")}`, `+${losLimit} cm, ${t("map.legend.los.toward")}`],
    coh: [t("map.legend.coh.low"), t("map.legend.coh.high")],
    pha: ["0", t("map.legend.pha.cycle")]
  }[v];
  $("#legend").innerHTML = `<div class="ramp" style="background:${grad}"></div>
    <div class="ends"><span>${ends[0]}</span><span>${ends[1]}</span></div>
    <p>${t("map.legend." + v)}</p>
    <div class="keys"><span><i></i>${t("map.key.rail")}</span><span><i class="flag"></i>${t("map.key.flag")}</span><span><i class="epi"></i>${t("map.key.epi")}</span></div>`;
  document.querySelectorAll("#view button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === v)));
}

function renderFlags() {
  if (!map) return;
  flagLayer.clearLayers();
  for (const id in lineLayers) lineLayers[id].core.setStyle({ weight: id === state.line ? 4.5 : 3, opacity: id === state.line ? 1 : 0.75 });
  if (!prof) return;
  const col = getComputedStyle(document.documentElement).getPropertyValue("--flag").trim() || "#b77d00";
  for (const c of prof.comps) {
    if (c.flag !== 2) continue;
    const seg = samples.slice(c.i, c.i + PAIR_M / 100 + 1).map(([x, y]) => [y, x]);
    L.polyline(seg, { color: col, weight: 6, opacity: 0.7, lineCap: "round" }).on("click", () => select(c.i)).addTo(flagLayer);
  }
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  prof.segments.forEach((g, k) => {
    const seg = samples.slice(g.from, g.to + 1).map(([x, y]) => [y, x]);
    L.polyline(seg, { color: "#1d2624", weight: 14, opacity: 0.6, lineCap: "round", interactive: false }).addTo(flagLayer);
    L.polyline(seg, { color: col, weight: 9, opacity: 1, lineCap: "round" }).on("click", () => select(g.from + 2)).addTo(flagLayer);
    const mid = seg[Math.floor(seg.length / 2)];
    L.marker(mid, { icon: L.divIcon({ className: "seg-label", html: letters[k] || String(k + 1), iconSize: [22, 22] }), keyboard: false })
      .on("click", () => select(g.from + 2)).addTo(flagLayer);
  });
}

/* ------------------------------------------------------------- panel */
function lineLabel(l) { return l.ref ? `${nameOf(l.name)} (${l.ref})` : nameOf(l.name); }

function renderLineSelect() {
  const sel = $("#line");
  sel.innerHTML = "";
  for (const l of LINES) {
    const o = document.createElement("option");
    o.value = l.id; o.textContent = `${lineLabel(l)}, ${l.lengthKm.toFixed(0)} km`;
    sel.appendChild(o);
  }
  sel.value = state.line;
  const line = LINES.find((l) => l.id === state.line);
  $("#line-note").textContent = line.status === "rebuilding" ? `${line.ref}: ${t("map.rebuilding")}` : "";
}

function setLine(id) {
  state.line = id; state.idx = null;
  renderLineSelect();
  renderPassLists();
  compute();
}

function ago(iso) {
  const d = Math.round((Date.now() - Date.parse(iso + "T12:00:00Z")) / 86400000);
  return d <= 0 ? t("ago.today") : d === 1 ? t("ago.1") : t("ago.n", { n: d });
}

function passButton(id, extra, onClick) {
  const [a, b] = pairDates(id);
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "pass"; btn.dataset.id = id; btn.setAttribute("role", "option");
  btn.innerHTML = `<span><span class="d">${fmtRange(a, b, lang)}</span><br><span class="s">${extra}</span></span>`;
  btn.addEventListener("click", onClick);
  return btn;
}

function renderPassLists() {
  const box = $("#passes");
  box.innerHTML = LIVE.pairs.length ? "" : `<p class="hint">${t("ctl.liveEmpty")}</p>`;
  const ids = LIVE.pairs.map((p) => p.id).sort().reverse();
  ids.forEach((id, k) => {
    const s = (LIVE.summaries[id] || {})[state.line];
    const ctrls = pickControls(id, ids);
    const extra = `${t("ctl.days", { n: pairDays(id) })}, ${ago(pairDates(id)[1])}`;
    const btn = passButton(id, extra, () => openPeriod("live", id, ctrls));
    const badge = document.createElement("span");
    if (s && s.threeControls) {
      const nSeg = s.segments || 0;
      badge.className = nSeg ? "badge flag" : "badge";
      badge.textContent = nSeg ? "⚑ " + nSeg : "0";
      badge.title = t("sum.segTitle");
    } else if (k === 0) { badge.className = "badge new"; badge.textContent = "new"; }
    btn.appendChild(badge);
    box.appendChild(btn);
  });
  const cbox = $("#case-passes");
  cbox.innerHTML = "";
  for (const c of CASE) {
    cbox.appendChild(passButton(c.id, `${t("ctl.days", { n: pairDays(c.id) })}, ${c.mag} ${fmtDate(c.date, lang, false)}`, () => openPeriod("archive", c.id, c.controls)));
  }
  renderPassSelection();
}

function renderPassSelection() {
  document.querySelectorAll(".pass").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.id === state.pair && b.closest(`[data-pane="${state.src === "live" ? "live" : (CASE.some((c) => c.id === state.pair) ? "case" : "archive")}"]`) !== null)));
}

function setSrc(src) {
  document.querySelectorAll("#src-tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.src === src)));
  document.querySelectorAll(".src-pane").forEach((p) => (p.hidden = p.dataset.pane !== src));
}

function archiveGo() {
  const date = $("#arch-date").value.replaceAll("-", "");
  const days = Number($("#arch-days").value);
  const cands = ARCHIVE.pairs.filter((p) => pairDays(p) === days && p.split("_")[1] <= date).sort();
  const event = cands[cands.length - 1];
  if (!event || date.length !== 8) { setStatus(t("status.noPair")); return; }
  openPeriod("archive", event, pickControls(event, ARCHIVE.pairs));
}

function renderSummary() {
  const box = $("#summary");
  if (!prof || !current) { box.innerHTML = ""; return; }
  const s = prof.summary;
  const [a, b] = pairDates(current.id);
  const segs = prof.segments;
  const flagged = segs.length > 0;
  const maxD = Number.isFinite(s.maxDiff) ? s.maxDiff.toFixed(2) : t("na");
  let head;
  if (!current.controlIds.length) head = t("status.noControls");
  else if (segs.length) head = t("sum.seg.some", { n: segs.length });
  else if (s.flagged) head = t("sum.seg.isolated", { n: s.flagged });
  else head = t("sum.seg.none", { cm: maxD });
  const ctrl = current.controlIds.map((id) => { const [x, y] = pairDates(id); return fmtRange(x, y, lang); }).join("; ");
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const segList = segs.length
    ? '<ul class="segs">' + segs.map((g, k) => '<li><button type="button" data-i="' + g.from + '"><span class="seg-id">' + (letters[k] || k + 1) + "</span>" +
        t("sum.seg.item", { a: g.startKm.toFixed(1), b: g.endKm.toFixed(1), n: g.positions, cm: g.maxDiff.toFixed(2) }) + "</button></li>").join("") + "</ul>"
    : "";
  box.innerHTML =
    '<p class="headline' + (flagged ? " flagged" : "") + '"><strong>' + fmtRange(a, b, lang) + "</strong><br>" + head + "</p>" + segList +
    '<dl class="stats">' +
    "<div><dt>" + t("sum.flagged") + "</dt><dd>" + s.flagged + " <small>" + t("sum.of", { n: s.threeControls }) + "</small></dd></div>" +
    "<div><dt>" + t("sum.maxDiff") + "</dt><dd>" + maxD + " <small>" + t("unit.cmShort") + "</small></dd></div>" +
    "<div><dt>" + t("sum.usable") + "</dt><dd>" + s.usable + " <small>" + t("sum.of", { n: s.samples }) + "</small></dd></div>" +
    "<div><dt>" + t("sum.below") + "</dt><dd>" + s.belowThreshold + " <small>" + t("sum.positions") + "</small></dd></div>" +
    "</dl>" +
    '<p class="ctrl">' + t("sum.cohContext", { n: s.cohBelowAll }) + "</p>" +
    (ctrl ? '<p class="ctrl">' + t("sum.controls", { list: ctrl }) + "</p>" : "") +
    '<p class="ctrl caveat">' + t("sum.caveat") + "</p>";
  box.querySelectorAll(".segs button").forEach((btn) => btn.addEventListener("click", () => {
    const i = Number(btn.dataset.i);
    select(i + 2);
    const pts = samples.slice(i, i + 12).map(([x, y]) => [y, x]);
    if (map && pts.length) map.flyToBounds(L.latLngBounds(pts).pad(1.5), { maxZoom: 14, duration: 0.8 });
  }));
}

/* ------------------------------------------------------------- profile chart */
let geom = null;
function drawProfile() {
  const svg = $("#profile-svg");
  svg.innerHTML = "";
  svgEl("desc", { id: "profile-desc" }, svg).textContent = t("chart.desc");
  if (!prof) { svg.setAttribute("viewBox", "0 0 800 40"); geom = null; return; }
  const W = Math.max(320, svg.clientWidth || svg.parentNode.clientWidth - 32);
  const narrow = W < 560;
  const m = { l: narrow ? 38 : 48, r: 8 };
  const panels = [
    { h: narrow ? 120 : 150, title: t("chart.los"), sub: t("chart.losSub") },
    { h: narrow ? 110 : 130, title: t("chart.diff"), keys: [["b-hit", t("chart.key.hit")], ["b-weak", t("chart.key.weak")], ["b-in", t("chart.key.in")], ["p-ctrl-key", t("chart.key.ctrl")]] },
    { h: narrow ? 95 : 115, title: t("chart.coh"), keys: [["c-below", t("chart.key.below")], ["c-above", t("chart.key.above")]] }
  ];
  const headH = 42, gap = 24, axisH = 26;
  let H = 0;
  panels.forEach((p) => { p.y0 = H + headH; H = p.y0 + p.h + gap; });
  H += axisH - gap;
  svg.setAttribute("viewBox", `0 0 ${W} ${H}`);

  const n = samples.length, maxKm = ((n - 1) * 100) / 1000;
  const x = (km) => m.l + (km / maxKm) * (W - m.l - m.r);
  const step = (W - m.l - m.r) / Math.max(1, n - 1);
  const scale = (p, lo, hi) => { const pad = (hi - lo) * 0.06 || 1; p.lo = lo - pad; p.hi = hi + pad; return (v) => p.y0 + p.h - ((v - p.lo) / (p.hi - p.lo)) * p.h; };
  const ticks = (lo, hi, count = 4) => {
    const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw || 1));
    const st = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw) || mag;
    const out = [];
    for (let v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) out.push(+v.toFixed(6));
    return out;
  };
  const frame = (p, y) => {
    svgEl("text", { x: m.l, y: p.y0 - 24, class: "p-title" }, svg).textContent = p.title;
    if (p.sub) svgEl("text", { x: m.l, y: p.y0 - 8, class: "p-sub" }, svg).textContent = narrow ? "" : p.sub;
    if (p.keys) {
      let kx = m.l;
      for (const [cls, label] of p.keys) {
        svgEl("rect", { x: kx, y: p.y0 - 17, width: 10, height: 10, rx: 2, class: cls }, svg);
        svgEl("text", { x: kx + 14, y: p.y0 - 8, class: "p-key" }, svg).textContent = label;
        kx += 14 + label.length * 6 + 14;
      }
    }
    for (const v of ticks(p.lo, p.hi)) {
      const yy = y(v);
      svgEl("line", { x1: m.l, x2: W - m.r, y1: yy, y2: yy, class: v === 0 ? "p-zero" : "p-grid" }, svg);
      svgEl("text", { x: m.l - 6, y: yy + 4, "text-anchor": "end", class: "p-axis" }, svg).textContent = (v < 0 ? "−" : "") + Math.abs(v);
    }
  };
  const finite = (a) => a.filter((v) => v !== null && Number.isFinite(v));

  const P1 = panels[0];
  const lv = finite(prof.los);
  const y1 = scale(P1, Math.min(0, ...lv, 0), Math.max(0, ...lv, 0));
  frame(P1, y1);
  let run = null;
  prof.los.forEach((v, i) => {
    if (v === null && run === null) run = i;
    if ((v !== null || i === n - 1) && run !== null) {
      const end = v === null ? i : i - 1;
      svgEl("rect", { x: x((run * 100) / 1000) - step / 2, y: P1.y0, width: Math.max(1.5, (end - run + 1) * step), height: P1.h, class: "p-gap" }, svg);
      run = null;
    }
  });
  let d = "", pen = false;
  prof.los.forEach((v, i) => {
    if (v === null) { pen = false; return; }
    d += `${pen ? "L" : "M"}${x((i * 100) / 1000).toFixed(1)} ${y1(v).toFixed(1)}`;
    pen = true;
  });
  svgEl("path", { d, class: "p-line" }, svg);

  const bw = Math.max(1, step - 0.6);
  const P2 = panels[1];
  const dv = finite(prof.comps.map((c) => (c.diff === null ? null : Math.abs(c.diff))));
  const cv2 = finite(prof.comps.map((c) => c.ctrlMax));
  const y2 = scale(P2, 0, Math.max(MIN_DIFF_CM * 1.15, ...dv, ...cv2));
  P2.lo = 0;
  frame(P2, y2);
  // Inspection proposals are shaded across all three panels.
  const bottom = panels[2].y0 + panels[2].h;
  for (const g of prof.segments) {
    const xa = x((g.from * 100) / 1000), xb = x((g.to * 100) / 1000);
    svgEl("rect", { x: xa, y: P1.y0 - 4, width: Math.max(2, xb - xa), height: bottom - P1.y0 + 4, class: "p-seg" }, svg);
  }
  let cpath = "";
  for (const c of prof.comps) {
    if (c.diff === null) continue;
    const cx = x((c.i * 100 + PAIR_M / 2) / 1000);
    const cls = c.flag === 2 ? "b-hit" : c.flag === 1 ? "b-weak" : "b-in";
    const ya = y2(Math.abs(c.diff)), yb = y2(0);
    svgEl("rect", { x: cx - bw / 2, y: ya, width: bw, height: Math.max(0.8, yb - ya), class: cls }, svg);
    if (c.ctrlMax !== null) cpath += "M" + (cx - step / 2).toFixed(1) + " " + y2(c.ctrlMax).toFixed(1) + "h" + step.toFixed(1);
  }
  svgEl("path", { d: cpath, class: "p-ctrl" }, svg);
  svgEl("line", { x1: m.l, x2: W - m.r, y1: y2(MIN_DIFF_CM), y2: y2(MIN_DIFF_CM), class: "p-thr" }, svg);
  svgEl("text", { x: W - m.r - 4, y: y2(MIN_DIFF_CM) - 4, "text-anchor": "end", class: "p-thr-label" }, svg).textContent = t("chart.thr");

  const P3 = panels[2];
  const cvals = finite(prof.cohHist.map((c) => c.min));
  const y3 = scale(P3, Math.min(0, ...cvals), Math.max(0.1, ...cvals));
  frame(P3, y3);
  prof.cohHist.forEach((c, i) => {
    if (c.min === null) return;
    const ya = y3(Math.max(0, c.min)), yb = y3(Math.min(0, c.min));
    svgEl("rect", { x: x((i * 100) / 1000) - bw / 2, y: ya, width: bw, height: Math.max(0.8, yb - ya), class: c.min > 0 ? "c-below" : "c-above" }, svg);
  });

  for (const km of ticks(0, maxKm, narrow ? 4 : 10)) {
    svgEl("text", { x: x(km), y: H - 6, "text-anchor": "middle", class: "p-axis" }, svg).textContent = t("chart.km", { km });
  }
  const cross = svgEl("line", { y1: P1.y0, y2: P3.y0 + P3.h, class: "p-cross", visibility: "hidden" }, svg);
  const dot = svgEl("circle", { r: 5, class: "p-dot", visibility: "hidden" }, svg);
  geom = { x, n, step, m, W, cross, dot, y1, P1 };
}

function select(i, fromUser = true) {
  if (!geom || !prof) return;
  const line = LINES.find((l) => l.id === state.line);
  i = Math.max(0, Math.min(geom.n - 1, i));
  state.idx = i;
  const [lon, lat] = samples[i];
  const km = (i * 100) / 1000;
  const px = geom.x(km);
  geom.cross.setAttribute("x1", px); geom.cross.setAttribute("x2", px); geom.cross.setAttribute("visibility", "visible");
  const los = prof.los[i];
  if (los !== null) { geom.dot.setAttribute("cx", px); geom.dot.setAttribute("cy", geom.y1(los)); geom.dot.setAttribute("visibility", "visible"); }
  else geom.dot.setAttribute("visibility", "hidden");
  const svg = $("#profile-svg"), tip = $("#tip");
  if (fromUser) {
    const r = svg.getBoundingClientRect(), k = r.width / geom.W;
    tip.style.left = `${16 + px * k}px`; tip.style.top = `${16 + geom.P1.y0 * k}px`;
    tip.textContent = `${t("chart.km", { km: km.toFixed(1) })}: ${los === null ? t("chart.noPhase") : cm(los)}`;
    tip.classList.add("show");
  }
  const c = prof.comps[i] || null, h = prof.cohHist[i];
  let v, flagged = false;
  const inSeg = prof.segments.find((g) => i >= g.from && i <= g.to);
  if (!c || c.diff === null) v = t("pt.v.noPhase");
  else if (c.controls === 0) v = t("pt.v.noCtrl");
  else if (c.flag === 2) { v = t("pt.v.hit", { d: Math.abs(c.diff).toFixed(2), cm: c.excess.toFixed(2) }); flagged = true; }
  else if (c.flag === 1 && c.controls === 3) v = t("pt.v.small", { d: Math.abs(c.diff).toFixed(2), cm: c.excess.toFixed(2) });
  else if (c.flag === 1) v = t("pt.v.weak", { n: c.controls, cm: c.excess.toFixed(2) });
  else v = t("pt.v.in");
  if (inSeg) v += " " + t("pt.v.seg", { a: inSeg.startKm.toFixed(1), b: inSeg.endKm.toFixed(1) });
  if (h && h.n === 3 && h.min > 0) v += " " + t("pt.v.coh");
  $("#point").innerHTML = `
    <h3>${t("pt.title", { km: km.toFixed(1), ref: line.ref })}</h3>
    <dl>
      <dd class="full">${lat.toFixed(4)}° N, ${lon.toFixed(4)}° E</dd>
      <dt class="grp">${t("pt.disp")}</dt>
      <dt>${t("pt.los")}</dt><dd>${cm(los)}</dd>
      <dt>${t("pt.diff", { km: (km + 0.5).toFixed(1) })}</dt><dd>${c ? cm(c.diff) : t("na")}</dd>
      <dt>${t("pt.excess")}</dt><dd>${c ? cm(c.excess) : t("na")}</dd>
      <dt>${t("pt.controls")}</dt><dd>${c ? t("pt.ofThree", { n: c.controls }) : t("na")}</dd>
      <dt class="grp">${t("pt.coh")}</dt>
      <dt>${t("pt.event")}</dt><dd>${prof.coh[i] === null ? t("na") : prof.coh[i].toFixed(2)}</dd>
      <dt>${t("pt.med")}</dt><dd>${h ? signed(h.med, 3) : t("na")}</dd>
      <dt>${t("pt.min")}</dt><dd>${h ? signed(h.min, 3) : t("na")}</dd>
    </dl>
    <p class="verdict${flagged ? " flagged" : ""}">${v}</p>
    <button type="button" class="btn" id="pt-map">${t("pt.map")}</button>`;
  $("#pt-map").addEventListener("click", () => { $("#monitor").scrollIntoView(); map.setView([lat, lon], 13); });
  if (map) { hereMarker.setLatLng([lat, lon]); if (!map.hasLayer(hereMarker)) hereMarker.addTo(map); }
}

function bindChart() {
  const svg = $("#profile-svg");
  const idxFrom = (e) => { const r = svg.getBoundingClientRect(); return Math.round(((((e.clientX - r.left) / r.width) * geom.W) - geom.m.l) / geom.step); };
  svg.addEventListener("pointermove", (e) => geom && select(idxFrom(e)));
  svg.addEventListener("pointerdown", (e) => geom && select(idxFrom(e)));
  svg.addEventListener("pointerleave", () => $("#tip").classList.remove("show"));
  svg.addEventListener("blur", () => $("#tip").classList.remove("show"));
  svg.addEventListener("keydown", (e) => {
    const k = { ArrowRight: 1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (k === undefined || state.idx === null) return;
    e.preventDefault();
    select(state.idx + (e.shiftKey ? k * 10 : k));
  });
  let rt;
  window.addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(() => { drawProfile(); if (state.idx !== null) select(state.idx, false); }, 150); });
}

/* ------------------------------------------------------------- case study + static */
function renderCase() {
  $("#case-bars").innerHTML = RESEARCH.map((r) => {
    const [a, b] = pairDates(r.id), pct = (100 * r.exc) / r.n;
    return `<div class="bar-row"><span>${fmtRange(a, b, lang)}</span><span class="bar-track"><span class="bar-fill" style="--w:${(pct / 40) * 100}%"></span></span><span>${pct.toFixed(1)}% <small>(${r.exc}/${r.n})</small></span></div>`;
  }).join("");
  $("#case-table").innerHTML = RESEARCH.map((r) => {
    const [a, b] = pairDates(r.id);
    return `<tr><th scope="row">${fmtRange(a, b, lang)}</th><td class="num">${r.usable}</td><td class="num">${r.ctl}</td><td class="num">${r.exc} / ${r.n}</td><td class="num">${r.coh}</td></tr>`;
  }).join("");
}

function renderLatest() {
  const ids = LIVE.pairs.map((p) => p.id).sort();
  const last = ids[ids.length - 1];
  if (!last) { $("#latest-value").textContent = t("hero.processing"); return; }
  const d = pairDates(last)[1];
  $("#latest-value").textContent = `${fmtDate(d, lang)}, ${ago(d)}`;
  if (LIVE.updated) $("#updated").textContent = t("data.updated", { date: fmtDate(LIVE.updated.slice(0, 10), lang) });
}

function renderSiteHead() {
  if (!SITE) return;
  $("#site-name").textContent = nameOf(SITE.name);
  const parts = [nameOf(SITE.place), t("site.track", { n: SITE.track, dir: t("dir." + SITE.direction) })].filter(Boolean);
  $("#site-place").textContent = parts.join(". ");
  const hasArchive = !!SITE.archive;
  document.querySelectorAll('#src-tabs [data-src="archive"], #src-tabs [data-src="case"]').forEach((b) => (b.hidden = !hasArchive));
  document.querySelectorAll("#case, .case-link").forEach((el) => el.classList.toggle("other-site", !hasArchive));
}

function setLang(l) {
  lang = l; t = makeT(lang);
  localStorage.setItem("railwatch.lang", lang);
  applyStatic(t, lang);
  document.querySelectorAll(".lang button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.lang === lang)));
  renderSiteHead();
  renderWorld();
  mapDeco?.paint(); worldDeco?.paint(); worldSearch?.paint();
  if (!SITE) return;
  renderLineSelect();
  renderPassLists();
  renderCase();
  renderLatest();
  renderSummary();
  drawProfile();
  if (state.idx !== null) select(state.idx, false);
  if (map) renderLegend();
}

/* ------------------------------------------------------------- world map */
const FORM = "https://docs.google.com/forms/d/e/1FAIpQLScn2-QOCRxxPL52f_foMIBzPJe6o8LqKs5l6Llh0-YjZm3ENQ/formResponse";
const FORM_FIELDS = { lat: "entry.859165809", lon: "entry.926252901", line: "entry.92403028", lang: "entry.424013341" };
const OVERPASS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter", "https://overpass.private.coffee/api/interpreter"];
let wmap, wsites, pickMode = false, pickLayer, candidate = null, worldDeco, worldSearch;

function pendingLocal() {
  try { return JSON.parse(localStorage.getItem("railwatch.pending") || "[]"); } catch { return []; }
}
function savePending(list) { localStorage.setItem("railwatch.pending", JSON.stringify(list.slice(-20))); }

function initWorld() {
  wmap = L.map("world-map", { ...MAP_OPTIONS, worldCopyJump: true, minZoom: 2 });
  if (!wmap.getPane("rail")) { wmap.createPane("rail"); wmap.getPane("rail").style.zIndex = 420; wmap.getPane("rail").style.pointerEvents = "none"; }
  worldDeco = decorate(wmap, { t: (k) => t(k), wrap: document.querySelector(".world-map-wrap"), initial: "sat", switcher: false });
  worldSearch = search(wmap, { t: (k) => t(k) });
  L.tileLayer("https://{s}.tiles.openrailwaymap.org/standard/{z}/{x}/{y}{r}.png", {
    maxZoom: 18, maxNativeZoom: 16, subdomains: "abc", opacity: 0.95, pane: "rail",
    attribution: '<a href="https://www.openrailwaymap.org/">OpenRailwayMap</a>'
  }).addTo(wmap);
  wmap.setView([46, 20], 4);
  readout(wmap, (ll) => (pickMode ? `${ll.lat.toFixed(4)}°, ${ll.lng.toFixed(4)}°` : ""));
  wmap.on("click", (e) => { if (pickMode) pickAt(e.latlng); });
  wsites = L.layerGroup().addTo(wmap);
  pickLayer = L.layerGroup().addTo(wmap);
  $("#add-btn").addEventListener("click", () => setPick(!pickMode));
}

function siteStatus(s) {
  if (s.status === "ready" && s.latest) return t("world.status.ready", { date: fmtDate(pairDates(s.latest)[1], lang) });
  return t("world.status." + (s.status || "queued"));
}

function renderWorld() {
  if (!wmap) return;
  wsites.clearLayers();
  const list = $("#site-list");
  list.innerHTML = "";
  const sites = [...INDEX.sites].sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || (b.created || "").localeCompare(a.created || ""));
  for (const s of sites) {
    const flagged = s.flagged > 0;
    const cls = s.status !== "ready" ? "pending" : flagged ? "flagged" : "ok";
    L.marker([s.center[1], s.center[0]], { icon: L.divIcon({ className: `site-dot ${cls}${SITE && SITE.id === s.id ? " current" : ""}`, iconSize: [18, 18] }), title: nameOf(s.name) })
      .addTo(wsites)
      .bindTooltip(`<strong>${nameOf(s.name)}</strong><br>${nameOf(s.place)}<br>${siteStatus(s)}`)
      .on("click", () => { if (!pickMode) selectSite(s.id, true); });
    const li = document.createElement("li");
    li.innerHTML = `<button type="button" class="site${SITE && SITE.id === s.id ? " current" : ""}" data-id="${s.id}">
      <span class="dot ${cls}" aria-hidden="true"></span>
      <span class="txt"><strong>${nameOf(s.name)}</strong><small>${[nameOf(s.place), t("world.km", { n: Math.round(s.lengthKm) })].filter(Boolean).join(", ")}</small><small>${siteStatus(s)}</small></span>
      ${flagged ? `<span class="badge flag">${t("world.flags", { n: s.flagged })}</span>` : ""}
    </button>`;
    li.querySelector("button").addEventListener("click", () => selectSite(s.id, true));
    list.appendChild(li);
  }
  // Requests sent from this browser that are not sites yet.
  const known = new Set((INDEX.requests || []).map((r) => `${(+r.lat).toFixed(4)},${(+r.lon).toFixed(4)}`));
  const pend = pendingLocal().filter((p) => Date.now() - p.t < 3 * 86400000);
  for (const p of pend) {
    const k = `${p.lat.toFixed(4)},${p.lon.toFixed(4)}`;
    const req = (INDEX.requests || []).find((r) => `${(+r.lat).toFixed(4)},${(+r.lon).toFixed(4)}` === k);
    if (req && req.status !== "failed") continue;
    const status = req && req.status === "failed" ? t("world.status.failed", { reason: req.reason || "" }) : t("world.status.pending");
    const li = document.createElement("li");
    li.innerHTML = `<div class="site"><span class="dot pending" aria-hidden="true"></span><span class="txt"><strong>${p.line || t("world.unnamed")}</strong><small>${p.lat.toFixed(3)}, ${p.lon.toFixed(3)}</small><small>${status}</small></span></div>`;
    list.appendChild(li);
    L.marker([p.lat, p.lon], { icon: L.divIcon({ className: "site-dot pending", iconSize: [14, 14] }) }).addTo(wsites).bindTooltip(status);
  }
  if (!known.size && !pend.length && !INDEX.sites.length) list.innerHTML = "";
  const c = INDEX.credits;
  $("#credits").textContent = c && c.month ? `${t("world.credits", { spent: (c.spent || 0) + (c.reserved || 0), total: 10000 })} ${t("world.note")}` : t("world.note");
}

function setPick(on) {
  pickMode = on;
  candidate = null;
  pickLayer.clearLayers();
  $("#add-btn").textContent = t(on ? "world.cancel" : "world.add");
  $("#world-map").classList.toggle("picking", on);
  const hint = $("#add-hint");
  hint.hidden = !on;
  hint.textContent = t("world.pick");
  $("#add-panel").hidden = true;
  if (on) document.getElementById("world").scrollIntoView({ block: "nearest" });
}

async function overpass(q) {
  // Ask all mirrors at once and take the first good answer; give up after 15 s.
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    return await Promise.any(OVERPASS.map(async (url) => {
      const r = await fetch(url, { method: "POST", body: new URLSearchParams({ data: q }), signal: ctrl.signal });
      if (!r.ok) throw new Error(String(r.status));
      return r.json();
    }));
  } finally {
    clearTimeout(timer);
    ctrl.abort();
  }
}

function distM(p, a, b) {
  const k = Math.cos((p.lat * Math.PI) / 180), R = 111320;
  const ax = a.lon * k, ay = a.lat, bx = b.lon * k, by = b.lat, px = p.lng * k, py = p.lat;
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  const tt = l2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l2)) : 0;
  return Math.hypot(px - (ax + tt * dx), py - (ay + tt * dy)) * R;
}

async function pickAt(ll) {
  const hint = $("#add-hint");
  if (wmap.getZoom() < 8) { hint.textContent = t("world.zoomIn"); wmap.setView(ll, 9); return; }
  hint.textContent = t("world.searching");
  pickLayer.clearLayers();
  try {
    const j = await overpass(`[out:json][timeout:25];way["railway"~"^(rail|narrow_gauge|light_rail|construction|preserved)$"]["service"!~"."](around:2000,${ll.lat},${ll.lng});out tags geom;`);
    const ways = (j.elements || []).filter((w) => w.geometry && w.geometry.length > 1);
    if (!ways.length) { hint.textContent = t("world.none"); return; }
    let best = null, bd = Infinity;
    for (const w of ways) for (let i = 1; i < w.geometry.length; i++) {
      const d = distM(ll, w.geometry[i - 1], w.geometry[i]);
      if (d < bd) { bd = d; best = w; }
    }
    const tags = best.tags || {};
    const name = tags[`name:${lang}`] || tags.name || tags["name:en"] || tags.ref || "";
    candidate = { lat: +ll.lat.toFixed(5), lon: +ll.lng.toFixed(5), line: name };
    L.polyline(best.geometry.map((g) => [g.lat, g.lon]), { color: "#ffb000", weight: 7, opacity: 0.95 }).addTo(pickLayer);
    L.circleMarker(ll, { radius: 6, color: "#fff", weight: 2, fillColor: "#1f5ad1", fillOpacity: 1 }).addTo(pickLayer);
    hint.hidden = true;
    const panel = $("#add-panel");
    panel.hidden = false;
    panel.innerHTML = `<p class="add-title">${t("world.found")}</p>
      <p class="add-name">${name || t("world.unnamed")}${tags.ref && tags.ref !== name ? ` (${tags.ref})` : ""}</p>
      <p class="fine">${candidate.lat.toFixed(4)}, ${candidate.lon.toFixed(4)}</p>
      <button type="button" class="btn" id="send-req">${t("world.send")}</button>
      <p class="fine">${t("world.note")}</p>`;
    $("#send-req").addEventListener("click", sendRequest);
  } catch {
    // OpenStreetMap is busy: let the person send the point anyway; the pipeline finds the track.
    candidate = { lat: +ll.lat.toFixed(5), lon: +ll.lng.toFixed(5), line: "" };
    L.circleMarker(ll, { radius: 7, color: "#fff", weight: 2, fillColor: "#1f5ad1", fillOpacity: 1 }).addTo(pickLayer);
    hint.hidden = true;
    const panel = $("#add-panel");
    panel.hidden = false;
    panel.innerHTML = `<p class="add-title">${t("world.osmBusy")}</p>
      <p class="fine">${candidate.lat.toFixed(4)}, ${candidate.lon.toFixed(4)}</p>
      <button type="button" class="btn" id="send-req">${t("world.send")}</button>`;
    $("#send-req").addEventListener("click", sendRequest);
  }
}

async function sendRequest() {
  if (!candidate) return;
  const btn = $("#send-req");
  btn.disabled = true; btn.textContent = t("world.sending");
  const body = new URLSearchParams({
    [FORM_FIELDS.lat]: String(candidate.lat), [FORM_FIELDS.lon]: String(candidate.lon),
    [FORM_FIELDS.line]: candidate.line || "", [FORM_FIELDS.lang]: lang
  });
  try {
    await fetch(FORM, { method: "POST", mode: "no-cors", body });
    savePending([...pendingLocal(), { ...candidate, t: Date.now() }]);
    const panel = $("#add-panel");
    panel.innerHTML = `<p class="add-title">✓ ${t("world.sent")}</p>`;
    pickMode = false;
    $("#add-btn").textContent = t("world.add");
    $("#world-map").classList.remove("picking");
    renderWorld();
  } catch {
    btn.disabled = false; btn.textContent = t("world.send");
    $("#add-panel").insertAdjacentHTML("beforeend", `<p class="fine">${t("world.sendError")}</p>`);
  }
}

/* ------------------------------------------------------------- sites */
async function selectSite(id, scroll = false) {
  const meta = INDEX.sites.find((s) => s.id === id) || INDEX.sites[0];
  if (!meta) return;
  const [site, cat] = await Promise.all([
    fetch(`data/sites/${meta.id}/site.json`).then((r) => r.json()),
    fetch(`data/sites/${meta.id}/catalog.json`).then((r) => (r.ok ? r.json() : { pairs: [], summaries: {} })).catch(() => ({ pairs: [], summaries: {} }))
  ]);
  SITE = site; AOI = site.aoi; LINES = site.lines; LIVE = cat;
  if (site.archive && !ARCHIVE.pairs.length) ARCHIVE = await fetch(site.archive.catalog).then((r) => r.json());
  history.replaceState(null, "", `#site=${site.id}`);
  current = null; prof = null; state.idx = null; state.pair = null;
  state.line = LINES[0].id;
  showSiteOnMap();
  setLang(lang);
  if (scroll) {
    wmap?.flyToBounds([[AOI.s, AOI.w], [AOI.n, AOI.e]], { maxZoom: 9, duration: 1.1 });
    setTimeout(() => $("#monitor").scrollIntoView({ behavior: "smooth" }), 700);
  }
  const ids = LIVE.pairs.map((p) => p.id).sort();
  if (ids.length) {
    setSrc("live");
    const last = ids[ids.length - 1];
    openPeriod("live", last, pickControls(last, ids));
  } else if (site.archive) {
    setSrc("case");
    openPeriod("archive", CASE[0].id, CASE[0].controls);
  } else {
    setSrc("live");
    setStatus("");
    renderSummary(); drawProfile();
  }
}

/* ------------------------------------------------------------- boot */
async function boot() {
  INDEX = await fetch("data/sites/index.json").then((r) => r.json()).catch(() => ({ sites: [], requests: [] }));
  initWorld();
  initMap();
  bindChart();
  applyStatic(t, lang);
  renderWorld();

  $("#line").addEventListener("change", (e) => setLine(e.target.value));
  document.querySelectorAll(".lang button").forEach((b) => b.addEventListener("click", () => setLang(b.dataset.lang)));
  document.querySelectorAll("#src-tabs button").forEach((b) => b.addEventListener("click", () => setSrc(b.dataset.src)));
  document.querySelectorAll("#view button").forEach((b) => b.addEventListener("click", () => { state.view = b.dataset.view; renderOverlay(); renderLegend(); }));
  $("#arch-go").addEventListener("click", archiveGo);
  const openCase = async () => {
    if (!SITE || SITE.id !== "gr-thessaly-larissa") await selectSite("gr-thessaly-larissa");
    setSrc("case");
    $("#monitor").scrollIntoView();
    openPeriod("archive", CASE[0].id, CASE[0].controls);
  };
  $("#case-open").addEventListener("click", openCase);
  $("#case-open-2").addEventListener("click", openCase);

  const fromHash = (location.hash.match(/site=([\w-]+)/) || [])[1];
  const first = INDEX.sites.find((s) => s.id === fromHash) || INDEX.sites.find((s) => s.featured) || INDEX.sites[0];
  if (first) await selectSite(first.id);
  renderLegend();
}
boot();
