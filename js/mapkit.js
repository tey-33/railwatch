// Shared map furniture: base layers, a basemap switcher, fullscreen, scale, place search
// and a cursor readout. Uses the global Leaflet `L`.

const EOX = '<a href="https://s2maps.eu">Sentinel-2 cloudless 2023</a> by EOX (modified Copernicus Sentinel data 2023)';
const EOXT = 'Terrain Light © <a href="https://maps.eox.at">EOX IT Services</a>, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const EOXO = 'Labels © <a href="https://maps.eox.at">EOX IT Services</a>, © <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const W = (layer, ext, opts = {}) => L.tileLayer('https://tiles.maps.eox.at/wmts/1.0.0/' + layer + '/default/g/{z}/{y}/{x}.' + ext, { maxZoom: 18, maxNativeZoom: 16, ...opts });

export const MAP_OPTIONS = {
  zoomSnap: 0.25,
  zoomDelta: 0.5,
  wheelPxPerZoomLevel: 90,
  wheelDebounceTime: 20,
  scrollWheelZoom: true,
  zoomControl: false
};

export function baseLayers() {
  return {
    sat: L.layerGroup([
      W('s2cloudless-2023_3857', 'jpg', { maxNativeZoom: 15, attribution: EOX }),
      W('overlay_bright_3857', 'png', { attribution: EOXO, pane: 'labels' })
    ]),
    light: W('terrain-light_3857', 'jpg', { attribution: EOXT }),
    dark: W('terrain-light_3857', 'jpg', { attribution: EOXT, className: 'tiles-dark' })
  };
}

function ctl(position, build) {
  const C = L.Control.extend({ options: { position }, onAdd() { const el = build(); L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); return el; } });
  return new C();
}

/** Zoom buttons, basemap switcher, fullscreen and scale bar. */
export function decorate(map, { t, wrap, initial = "sat", onBase, switcher = true } = {}) {
  if (!map.getPane("labels")) {
    map.createPane("labels");
    map.getPane("labels").style.zIndex = 450;
    map.getPane("labels").style.pointerEvents = "none";
  }
  const layers = baseLayers();
  let active = initial;
  layers[active].addTo(map);

  L.control.zoom({ position: "topleft", zoomInTitle: t("map.zoomIn"), zoomOutTitle: t("map.zoomOut") }).addTo(map);

  const fsBtn = document.createElement("button");
  ctl("topleft", () => {
    const box = L.DomUtil.create("div", "leaflet-bar rw-ctl");
    fsBtn.type = "button";
    fsBtn.className = "rw-icon";
    fsBtn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    fsBtn.addEventListener("click", () => {
      if (document.fullscreenElement) document.exitFullscreen();
      else (wrap || map.getContainer()).requestFullscreen?.();
    });
    box.appendChild(fsBtn);
    return box;
  }).addTo(map);
  document.addEventListener("fullscreenchange", () => setTimeout(() => map.invalidateSize(), 120));

  const seg = document.createElement("div");
  if (switcher) ctl("bottomleft", () => {
    seg.className = "rw-base";
    seg.setAttribute("role", "group");
    for (const k of ["sat", "light", "dark"]) {
      const b = document.createElement("button");
      b.type = "button"; b.dataset.base = k;
      b.addEventListener("click", () => {
        if (k === active) return;
        map.removeLayer(layers[active]);
        active = k;
        layers[k].addTo(map);
        layers[k].bringToBack?.();
        paint();
        onBase?.(k);
      });
      seg.appendChild(b);
    }
    return seg;
  }).addTo(map);
  L.control.scale({ position: "bottomright", imperial: false, maxWidth: 120 }).addTo(map);

  function paint() {
    fsBtn.title = t("map.fullscreen");
    fsBtn.setAttribute("aria-label", t("map.fullscreen"));
    seg.setAttribute("aria-label", t("map.base"));
    seg.querySelectorAll("button").forEach((b) => {
      b.textContent = t("map.base." + b.dataset.base);
      b.setAttribute("aria-pressed", String(b.dataset.base === active));
    });
  }
  paint();
  return { paint, active: () => active };
}

/** Place search with Nominatim (OpenStreetMap). */
export function search(map, { t }) {
  const box = document.createElement("form");
  const input = document.createElement("input");
  const list = document.createElement("ul");
  ctl("topright", () => {
    box.className = "rw-search";
    box.setAttribute("role", "search");
    input.type = "search";
    input.autocomplete = "off";
    list.className = "rw-results";
    box.append(input, list);
    let timer;
    const run = async () => {
      const q = input.value.trim();
      if (q.length < 3) { list.innerHTML = ""; return; }
      try {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}&accept-language=${document.documentElement.lang}`;
        const res = await fetch(url).then((r) => r.json());
        list.innerHTML = "";
        for (const r of res) {
          const li = document.createElement("li");
          const b = document.createElement("button");
          b.type = "button";
          b.textContent = r.display_name;
          b.addEventListener("click", () => {
            const [s, n, w, e] = r.boundingbox.map(Number);
            map.flyToBounds([[s, w], [n, e]], { maxZoom: 12, duration: 1.2 });
            list.innerHTML = "";
            input.value = r.display_name.split(",")[0];
          });
          li.appendChild(b);
          list.appendChild(li);
        }
        if (!res.length) list.innerHTML = `<li class="empty">${t("map.searchNone")}</li>`;
      } catch {
        list.innerHTML = `<li class="empty">${t("map.searchError")}</li>`;
      }
    };
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(run, 450); });
    box.addEventListener("submit", (e) => { e.preventDefault(); clearTimeout(timer); run().then(() => list.querySelector("button")?.click()); });
    input.addEventListener("keydown", (e) => { if (e.key === "Escape") { list.innerHTML = ""; input.blur(); } });
    return box;
  }).addTo(map);
  const paint = () => { input.placeholder = t("map.search"); input.setAttribute("aria-label", t("map.search")); };
  paint();
  return { paint };
}

/** A small panel that shows what is under the cursor. */
export function readout(map, describe) {
  const el = document.createElement("div");
  ctl("bottomright", () => { el.className = "rw-readout"; el.hidden = true; return el; }).addTo(map);
  map.on("mousemove", (e) => {
    const html = describe(e.latlng);
    el.hidden = !html;
    if (html) el.innerHTML = html;
  });
  map.on("mouseout", () => (el.hidden = true));
}
