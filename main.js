(async () => {
  const NS = "http://www.w3.org/2000/svg";
  const $ = (s) => document.querySelector(s);
  const svgEl = (name, attrs, parent) => {
    const n = document.createElementNS(NS, name);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const fmt = (v, d = 2, unit = "") => (v === null || v === undefined || Number.isNaN(v) ? "n/a" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(d)}${unit}`);
  const plain = (v, d = 2) => (v === null || v === undefined ? "n/a" : v.toFixed(d));

  const CONTROL_LABEL = {
    12: "1–13, 7–19 and 13–25 February",
    6: "1–7, 7–13 and 13–19 February"
  };
  const EPICENTRES = [
    { lat: 39.7546, lon: 22.1757, mag: "Mw 6.3", when: "3 March 2021, 10:16 UTC" },
    { lat: 39.7865, lon: 22.1157, mag: "M 5.8", when: "4 March 2021, 18:38 UTC" },
    { lat: 39.8812, lon: 21.9795, mag: "M 5.5", when: "4 March 2021, 19:23 UTC" },
    { lat: 39.8931, lon: 22.0875, mag: "Mw 5.6", when: "12 March 2021, 12:57 UTC" }
  ];

  let DATA;
  try {
    DATA = await (await fetch("data/railwatch.json")).json();
  } catch (e) {
    $("#ex-note").textContent = "The railway data could not be loaded. Reload the page to try again.";
    return;
  }
  const B = DATA.bbox;
  const LIM = DATA.losLimitCm;

  /* ------------------------------------------------------------------ map */
  const state = { view: "pha", interval: DATA.events[0].id, line: DATA.lines[0].id, event: DATA.events[0].id, idx: null };
  let map, overlay, hoverMarker;
  const lineLayers = {};

  if (window.L) {
    map = L.map("map", { zoomControl: true, scrollWheelZoom: false, attributionControl: true, zoomSnap: 0.25 });
    L.tileLayer("https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/{z}/{y}/{x}.jpg", {
      maxZoom: 15,
      attribution: '<a href="https://s2maps.eu">Sentinel-2 cloudless 2020</a> by EOX (modified Copernicus Sentinel data 2020) | Interferograms: COMET LiCSAR, modified Copernicus Sentinel data 2021 | Railways © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
    }).addTo(map);
    map.on("click", () => map.scrollWheelZoom.enable());
    map.getContainer().addEventListener("mouseleave", () => map.scrollWheelZoom.disable());

    const bounds = [[B.s, B.w], [B.n, B.e]];
    overlay = L.imageOverlay("", bounds, { opacity: 0.8, alt: "" }).addTo(map);

    for (const line of DATA.lines) {
      const ll = line.geometry.map(([lon, lat]) => [lat, lon]);
      const casing = L.polyline(ll, { color: "#1d2624", weight: 7, opacity: 0.9, interactive: false }).addTo(map);
      const core = L.polyline(ll, { color: "#ffffff", weight: 3.5, opacity: 1 }).addTo(map);
      core.bindTooltip(`${line.name} (${line.ref})`, { sticky: true });
      core.on("click", () => { setLine(line.id); document.getElementById("explorer").scrollIntoView(); });
      lineLayers[line.id] = { casing, core };
    }
    for (const e of EPICENTRES) {
      L.marker([e.lat, e.lon], {
        icon: L.divIcon({ className: "epi", iconSize: e.mag.includes("6.3") ? [20, 20] : [14, 14] }),
        keyboard: false
      }).addTo(map).bindTooltip(`${e.mag} epicentre, ${e.when} (USGS)`);
    }
    hoverMarker = L.marker([0, 0], { icon: L.divIcon({ className: "hover-dot", iconSize: [16, 16] }), interactive: false, keyboard: false });

    const fit = () => {
      const wide = window.innerWidth > 860;
      map.fitBounds([[39.56, 22.08], [39.93, 22.58]], wide
        ? { paddingTopLeft: [document.querySelector(".hero-card").getBoundingClientRect().right, 0], paddingBottomRight: [0, 0] }
        : { padding: [0, 0] });
    };
    fit();
  }

  const intervalBox = $("#map-interval");
  const intervals = [...DATA.events.map((e) => ({ id: e.id, label: e.label })), { id: "total", label: "All three" }];
  intervals.forEach((iv) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = iv.id;
    b.textContent = iv.label;
    b.addEventListener("click", () => { state.interval = iv.id; renderMap(); });
    intervalBox.appendChild(b);
  });
  document.querySelectorAll("#map-view button").forEach((b) =>
    b.addEventListener("click", () => {
      state.view = b.dataset.view;
      if (state.view !== "los" && state.interval === "total") state.interval = DATA.events[0].id;
      renderMap();
    })
  );
  $("#map-opacity").addEventListener("input", (e) => overlay && overlay.setOpacity(e.target.value / 100));

  const legends = {
    pha: () => `<div class="ramp" style="background:linear-gradient(to right,#c2523d,#d9b44a,#5aa36b,#3f87b5,#8a5bb0,#c2523d)"></div>
      <div class="ends"><span>0</span><span>one cycle = 2.8 cm</span></div>
      <p>Each colour cycle is 2.8 cm of motion along the radar line of sight. Tight rings mean steep change. Hidden where coherence is below 0.15.</p>`,
    los: () => `<div class="ramp" style="background:linear-gradient(to right,#1d4f91,#5b8fc9,#d9dcdc,#d98a4e,#9c3d10)"></div>
      <div class="ends"><span>−${LIM} cm, away from satellite</span><span>+${LIM} cm, toward</span></div>
      <p>Unwrapped line-of-sight displacement, relative to the median of the area shown. Masked where coherence is below 0.30.</p>`,
    coh: () => `<div class="ramp" style="background:linear-gradient(to right,#f1f4ef,#a9d3d0,#4e9ea3,#1f6670,#0c3940)"></div>
      <div class="ends"><span>0, signal lost</span><span>1, stable surface</span></div>
      <p>Interferometric coherence of the pair. Low values flag surface change, water, vegetation or noise.</p>`
  };

  function renderMap() {
    intervalBox.querySelectorAll("button").forEach((b) => {
      b.setAttribute("aria-pressed", String(b.dataset.id === state.interval));
      b.disabled = b.dataset.id === "total" && state.view !== "los";
      b.title = b.disabled ? "Available for displacement only" : "";
    });
    document.querySelectorAll("#map-view button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === state.view)));
    const file = state.interval === "total" ? "los_total" : `${state.view}_${state.interval}`;
    if (overlay) overlay.setUrl(`data/layers/${file}.png`);
    $("#map-legend").innerHTML = legends[state.view]() +
      `<div class="keys"><span><i></i>Railway</span><span><i class="star"></i>Epicentre, M 5.5 and above</span></div>`;
  }
  renderMap();

  /* ------------------------------------------------------------- explorer */
  const lineSel = $("#ex-line");
  DATA.lines.forEach((l) => {
    const o = document.createElement("option");
    o.value = l.id;
    o.textContent = `${l.name} (${l.ref}), ${l.lengthKm.toFixed(1)} km in view`;
    lineSel.appendChild(o);
  });
  lineSel.addEventListener("change", () => setLine(lineSel.value));

  const exBox = $("#ex-interval");
  DATA.events.forEach((e) => {
    const b = document.createElement("button");
    b.type = "button";
    b.dataset.id = e.id;
    b.textContent = e.label;
    b.addEventListener("click", () => { state.event = e.id; renderExplorer(); });
    exBox.appendChild(b);
  });

  function setLine(id) {
    state.line = id;
    lineSel.value = id;
    state.idx = null;
    for (const k in lineLayers) {
      lineLayers[k].core.setStyle({ weight: k === id ? 4.5 : 3, color: k === id ? "#ffffff" : "#e8ece9" });
    }
    renderExplorer();
  }

  const svg = $("#profile-svg");
  const tip = $("#profile-tip");
  let geom = null;

  const current = () => {
    const line = DATA.lines.find((l) => l.id === state.line);
    const ev = line.events.find((e) => e.id === state.event);
    const meta = DATA.events.find((e) => e.id === state.event);
    return { line, ev, meta };
  };

  function renderExplorer() {
    exBox.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.id === state.event)));
    const { line, ev, meta } = current();
    const s = ev.summary;
    $("#ex-note").textContent = `${meta.label} 2021, ${meta.days}-day pair. ${meta.note}. Controls: ${CONTROL_LABEL[meta.days]}.`;
    $("#ex-tiles").innerHTML = `
      <div><dt>Line in view</dt><dd>${line.lengthKm.toFixed(1)} <small>km</small></dd></div>
      <div><dt>Points with usable phase</dt><dd>${s.usable} <small>of ${line.samples.length}</small></dd></div>
      <div><dt>500 m comparisons with 3 controls</dt><dd>${s.threeControls} <small>of ${s.comparisons}</small></dd></div>
      <div><dt>Exceeded all three controls</dt><dd>${s.exceededAllThree} <small>of ${s.threeControls}</small></dd></div>
      <div><dt>Coherence below all three controls</dt><dd>${s.cohBelowAll} <small>points</small></dd></div>`;
    drawProfile();
    if (state.idx === null) {
      // Start on the strongest three-control excess, so the panel shows something real.
      let best = 0, bv = -Infinity;
      ev.comps.forEach((c) => { if (c.controls === 3 && c.excess !== null && c.excess > bv) { bv = c.excess; best = c.i; } });
      state.idx = best;
    }
    select(state.idx, false);
  }

  function drawProfile() {
    const { line, ev } = current();
    const W = Math.max(320, svg.clientWidth || svg.parentNode.clientWidth);
    const narrow = W < 560;
    const m = { l: narrow ? 40 : 52, r: 10 };
    const panels = [
      { key: "los", h: narrow ? 120 : 150, title: "Line-of-sight displacement, cm", sub: "Centred on the route median. Shaded where phase is unusable." },
      { key: "exc", h: narrow ? 100 : 120, title: "500 m difference above the largest February control, cm", sub: "" },
      { key: "coh", h: narrow ? 100 : 120, title: "Coherence drop below the lowest February value", sub: "" }
    ];
    const headH = narrow ? 44 : 40, gap = 26, axisH = 28;
    let H = 0;
    panels.forEach((p) => { p.y0 = H + headH; H = p.y0 + p.h + gap; });
    H += axisH - gap;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    svg.setAttribute("height", H);
    svg.innerHTML = "";
    svgEl("desc", { id: "profile-desc" }, svg).textContent = `Profile of ${line.name} for the selected interval. Use the left and right arrow keys to move along the line.`;
    svg.setAttribute("tabindex", "0");

    const n = line.samples.length;
    const maxKm = line.samples[n - 1].km;
    const x = (km) => m.l + (km / maxKm) * (W - m.l - m.r);
    const step = (W - m.l - m.r) / (n - 1);

    const yScale = (p, lo, hi) => {
      const pad = (hi - lo) * 0.06 || 1;
      lo -= pad; hi += pad;
      p.lo = lo; p.hi = hi;
      return (v) => p.y0 + p.h - ((v - lo) / (hi - lo)) * p.h;
    };
    const ticks = (lo, hi, count = 4) => {
      const raw = (hi - lo) / count, mag = 10 ** Math.floor(Math.log10(raw));
      const st = [1, 2, 2.5, 5, 10].map((k) => k * mag).find((k) => k >= raw);
      const out = [];
      for (let v = Math.ceil(lo / st) * st; v <= hi + 1e-9; v += st) out.push(+v.toFixed(6));
      return out;
    };
    const frame = (p, y, keys) => {
      svgEl("text", { x: m.l, y: p.y0 - (p.sub || keys ? 22 : 10), class: "p-title" }, svg).textContent = p.title;
      if (p.sub) svgEl("text", { x: m.l, y: p.y0 - 7, class: "p-sub" }, svg).textContent = p.sub;
      if (keys) {
        let kx = m.l;
        keys.forEach(([cls, label]) => {
          svgEl("rect", { x: kx, y: p.y0 - 16, width: 10, height: 10, class: cls, rx: 1 }, svg);
          const t = svgEl("text", { x: kx + 15, y: p.y0 - 7, class: "p-key" }, svg);
          t.textContent = label;
          kx += 15 + label.length * 6.2 + 16;
        });
      }
      for (const v of ticks(p.lo, p.hi)) {
        const yy = y(v);
        svgEl("line", { x1: m.l, x2: W - m.r, y1: yy, y2: yy, class: v === 0 ? "p-zero" : "p-grid" }, svg);
        svgEl("text", { x: m.l - 6, y: yy + 4, "text-anchor": "end", class: "p-axis" }, svg).textContent =
          (v < 0 ? "−" : "") + Math.abs(v).toString();
      }
    };

    // Panel 1: LOS with gaps.
    const P1 = panels[0];
    const losVals = ev.los.filter((v) => v !== null);
    const y1 = yScale(P1, Math.min(0, ...losVals), Math.max(0, ...losVals));
    frame(P1, y1);
    let runStart = null;
    ev.los.forEach((v, i) => {
      if (v === null && runStart === null) runStart = i;
      if ((v !== null || i === n - 1) && runStart !== null) {
        const end = v === null ? i : i - 1;
        svgEl("rect", { x: x(line.samples[runStart].km) - step / 2, y: P1.y0, width: Math.max(1.5, (end - runStart + 1) * step), height: P1.h, class: "p-gap" }, svg);
        runStart = null;
      }
    });
    let d = "", pen = false;
    ev.los.forEach((v, i) => {
      if (v === null) { pen = false; return; }
      d += `${pen ? "L" : "M"}${x(line.samples[i].km).toFixed(1)} ${y1(v).toFixed(1)}`;
      pen = true;
    });
    svgEl("path", { d, class: "p-line" }, svg);

    // Panel 2: excess above controls.
    const P2 = panels[1];
    const ex = ev.comps.filter((c) => c.excess !== null).map((c) => c.excess);
    const y2 = yScale(P2, Math.min(0, ...ex), Math.max(0.5, ...ex));
    frame(P2, y2, [["b-hit", "Above all 3 controls"], ["b-weak", "Above 1–2 available controls"], ["b-in", "Within control range"]]);
    const bw = Math.max(1, step - 0.6);
    ev.comps.forEach((c) => {
      if (c.excess === null) return;
      const cx = x(line.samples[c.i].km + DATA.pairM / 2000);
      const cls = c.excess > 0 ? (c.controls === 3 ? "b-hit" : "b-weak") : "b-in";
      const ya = y2(Math.max(0, c.excess)), yb = y2(Math.min(0, c.excess));
      svgEl("rect", { x: cx - bw / 2, y: ya, width: bw, height: Math.max(0.8, yb - ya), class: cls }, svg);
    });

    // Panel 3: coherence drop (history minimum minus event).
    const P3 = panels[2];
    const cv = ev.cohHist.filter((c) => c.min !== null).map((c) => c.min);
    const y3 = yScale(P3, Math.min(0, ...cv), Math.max(0.1, ...cv));
    frame(P3, y3, [["c-below", "Below every February value"], ["c-above", "Within or above history"]]);
    ev.cohHist.forEach((c, i) => {
      if (c.min === null) return;
      const cx = x(line.samples[i].km);
      const ya = y3(Math.max(0, c.min)), yb = y3(Math.min(0, c.min));
      svgEl("rect", { x: cx - bw / 2, y: ya, width: bw, height: Math.max(0.8, yb - ya), class: c.min > 0 ? "c-below" : "c-above" }, svg);
    });

    // Shared km axis.
    const yAxis = H - 8;
    for (const km of ticks(0, maxKm, narrow ? 4 : 10)) {
      svgEl("text", { x: x(km), y: yAxis, "text-anchor": "middle", class: "p-axis" }, svg).textContent = `${km} km`;
    }

    // Crosshair and dots.
    const cross = svgEl("line", { y1: panels[0].y0, y2: P3.y0 + P3.h, class: "p-cross", visibility: "hidden" }, svg);
    const dot = svgEl("circle", { r: 5, class: "p-dot", visibility: "hidden" }, svg);
    geom = { x, n, step, m, W, cross, dot, y1, P1 };
  }

  function select(i, fromUser = true) {
    const { line, ev } = current();
    if (!geom) return;
    i = Math.max(0, Math.min(geom.n - 1, i));
    state.idx = i;
    const s = line.samples[i];
    const px = geom.x(s.km);
    geom.cross.setAttribute("x1", px);
    geom.cross.setAttribute("x2", px);
    geom.cross.setAttribute("visibility", "visible");
    const los = ev.los[i];
    if (los !== null) {
      geom.dot.setAttribute("cx", px);
      geom.dot.setAttribute("cy", geom.y1(los));
      geom.dot.setAttribute("visibility", "visible");
    } else geom.dot.setAttribute("visibility", "hidden");

    const c = ev.comps[i] || null;
    const h = ev.cohHist[i];
    if (fromUser) {
      const rect = svg.getBoundingClientRect();
      const scale = rect.width / geom.W;
      tip.style.left = `${px * scale}px`;
      tip.style.top = `${geom.P1.y0 * scale}px`;
      tip.innerHTML = `km ${s.km.toFixed(1)}: ${los === null ? "no usable phase" : fmt(los, 2, " cm")}`;
      tip.classList.add("show");
    }

    let verdict;
    if (!c || c.diff === null) verdict = "No usable phase at one or both endpoints of this 500 m comparison.";
    else if (c.controls === 0) verdict = "Event difference measured, but no February control is usable here.";
    else if (c.excess > 0 && c.controls === 3) verdict = `The 500 m difference exceeds all three February controls by ${c.excess.toFixed(2)} cm.`;
    else if (c.excess > 0) verdict = `Above ${c.controls === 1 ? "the only usable control" : "both usable controls"} by ${c.excess.toFixed(2)} cm. With fewer than three controls this is weak support.`;
    else verdict = "The 500 m difference stays within the range seen in February.";
    if (h && h.min !== null && h.min > 0 && h.n === 3) verdict += " Coherence fell below every February value.";

    const evCoh = ev.coh[i];
    $("#point").innerHTML = `
      <h3>km ${s.km.toFixed(1)} on ${line.ref}</h3>
      <dl>
        <dd class="full">${s.lat.toFixed(4)}° N, ${s.lon.toFixed(4)}° E</dd>
        <dt class="grp">Displacement</dt>
        <dt>Line of sight</dt><dd>${fmt(los, 2, " cm")}</dd>
        <dt>Difference to km ${(s.km + 0.5).toFixed(1)}</dt><dd>${c ? fmt(c.diff, 2, " cm") : "n/a"}</dd>
        <dt>Above largest control</dt><dd>${c ? fmt(c.excess, 2, " cm") : "n/a"}</dd>
        <dt>Usable controls</dt><dd>${c ? `${c.controls} of 3` : "n/a"}</dd>
        <dt class="grp">Coherence</dt>
        <dt>Event pair</dt><dd>${plain(evCoh, 2)}</dd>
        <dt>History median − event</dt><dd>${h ? fmt(h.med, 3) : "n/a"}</dd>
        <dt>History minimum − event</dt><dd>${h ? fmt(h.min, 3) : "n/a"}</dd>
      </dl>
      <p class="verdict">${verdict}</p>
      <button type="button" id="show-on-map">Show on map</button>`;
    $("#show-on-map").addEventListener("click", () => {
      if (!map) return;
      document.querySelector(".hero").scrollIntoView();
      map.setView([s.lat, s.lon], 13);
    });

    if (map && hoverMarker) {
      hoverMarker.setLatLng([s.lat, s.lon]);
      if (!map.hasLayer(hoverMarker)) hoverMarker.addTo(map);
    }
  }

  const idxFromEvent = (e) => {
    const rect = svg.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * geom.W;
    return Math.round((px - geom.m.l) / geom.step);
  };
  svg.addEventListener("pointermove", (e) => select(idxFromEvent(e)));
  svg.addEventListener("pointerdown", (e) => select(idxFromEvent(e)));
  svg.addEventListener("pointerleave", () => tip.classList.remove("show"));
  svg.addEventListener("blur", () => tip.classList.remove("show"));
  svg.addEventListener("keydown", (e) => {
    const k = { ArrowRight: 1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (k === undefined) return;
    e.preventDefault();
    select(state.idx + (e.shiftKey ? k * 10 : k));
  });

  let rt;
  window.addEventListener("resize", () => {
    clearTimeout(rt);
    rt = setTimeout(() => { drawProfile(); select(state.idx, false); }, 150);
  });

  setLine(state.line);

  /* ------------------------------------------------- research results chart */
  const chart = document.querySelector("#exceed-chart .bars");
  if (chart) {
    const rows = [
      { label: "19 Feb – 3 Mar", exceeded: 58, n: 189 },
      { label: "3 – 9 Mar", exceeded: 56, n: 232 },
      { label: "9 – 15 Mar", exceeded: 84, n: 233 }
    ];
    const MAX = 40;
    rows.forEach((d) => {
      const pct = (100 * d.exceeded) / d.n;
      const row = document.createElement("div");
      row.className = "bar-row";
      row.setAttribute("role", "listitem");
      row.title = `${d.exceeded} of ${d.n} comparisons above all three controls`;
      row.innerHTML =
        `<span class="bar-label">${d.label}</span>` +
        `<span class="bar-track"><span class="bar-fill" style="--w:${(pct / MAX) * 100}%"></span></span>` +
        `<span class="bar-value">${pct.toFixed(1)}% <small>(${d.exceeded}/${d.n})</small></span>`;
      chart.appendChild(row);
    });
    const axis = document.createElement("div");
    axis.className = "bars-axis";
    axis.setAttribute("aria-hidden", "true");
    axis.innerHTML = `<span></span><span><span>0%</span><span>10%</span><span>20%</span><span>30%</span><span>40%</span></span><span></span>`;
    chart.appendChild(axis);
  }
})();
