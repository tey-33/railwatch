(() => {
  const NS = "http://www.w3.org/2000/svg";
  const el = (name, attrs, parent) => {
    const node = document.createElementNS(NS, name);
    for (const k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  };

  /* Hero schematic ------------------------------------------------------- */
  const svg = document.getElementById("track");
  if (svg) {
    // Wrapped-phase fringes around a deformation lobe (schematic only).
    const fringes = document.getElementById("fringes");
    const hues = ["#c97b63", "#c9b45f", "#7fae6e", "#5fa3a8", "#6f86c2", "#a57ab8"];
    const cx = 690, cy = 30;
    for (let i = 34; i >= 1; i--) {
      el("ellipse", {
        cx, cy, rx: i * 34, ry: i * 22,
        fill: hues[i % hues.length],
        opacity: 0.42,
        transform: `rotate(-14 ${cx} ${cy})`
      }, fringes);
    }
    el("rect", { x: 0, y: 0, width: 1000, height: 260, fill: "var(--paper)", opacity: 0.35 }, fringes);

    const path = document.getElementById("rail-path");
    const total = path.getTotalLength();
    const SAMPLES = 80;              // 8 km of schematic line, one tick per 100 m
    const step = total / SAMPLES;
    const PAIR = 5;                  // 500 m = 5 samples
    const ticks = document.getElementById("ticks");

    const pointAt = (s) => path.getPointAtLength(Math.max(0, Math.min(total, s)));
    const normalAt = (s) => {
      const a = pointAt(s - 1), b = pointAt(s + 1);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
      return { x: -dy / len, y: dx / len };
    };

    for (let i = 0; i <= SAMPLES; i++) {
      const s = i * step, p = pointAt(s), n = normalAt(s);
      const major = i % 10 === 0;
      const h = major ? 14 : 8;
      el("line", {
        x1: p.x - n.x * h, y1: p.y - n.y * h,
        x2: p.x + n.x * h, y2: p.y + n.y * h,
        class: major ? "tick major" : "tick"
      }, ticks);
      if (major && i > 0 && i < SAMPLES) {
        const t = el("text", { x: p.x + n.x * 34, y: p.y + n.y * 34 + 4, "text-anchor": "middle", class: "tick-label" }, ticks);
        t.textContent = `km ${i / 10}`;
      }
    }

    const span = document.getElementById("span");
    const pa = document.getElementById("pa");
    const pb = document.getElementById("pb");
    const input = document.getElementById("pos");
    const out = document.getElementById("pos-out");

    const place = () => {
      const i = Number(input.value);
      const s0 = i * step, s1 = (i + PAIR) * step;
      const a = pointAt(s0), b = pointAt(s1);
      pa.setAttribute("transform", `translate(${a.x} ${a.y})`);
      pb.setAttribute("transform", `translate(${b.x} ${b.y})`);
      let d = "";
      for (let k = 0; k <= 20; k++) {
        const p = pointAt(s0 + (s1 - s0) * (k / 20));
        d += (k ? "L" : "M") + p.x.toFixed(1) + " " + p.y.toFixed(1);
      }
      span.setAttribute("d", d);
      const km = (v) => (v / 10).toFixed(1);
      out.textContent = `A at km ${km(i)}, B at km ${km(i + PAIR)}`;
    };
    input.max = String(SAMPLES - PAIR);
    input.addEventListener("input", place);
    place();
  }

  /* Larissa chart -------------------------------------------------------- */
  const chart = document.querySelector("#exceed-chart .bars");
  if (chart) {
    const data = [
      { label: "19 Feb – 3 Mar", days: 12, exceeded: 58, n: 189 },
      { label: "3 – 9 Mar", days: 6, exceeded: 56, n: 232 },
      { label: "9 – 15 Mar", days: 6, exceeded: 84, n: 233 }
    ];
    const MAX = 40; // axis runs 0–40 %
    const tip = document.createElement("div");
    tip.className = "tip";
    tip.setAttribute("role", "status");

    data.forEach((d) => {
      const pct = (100 * d.exceeded) / d.n;
      const row = document.createElement("div");
      row.className = "bar-row";
      row.setAttribute("role", "listitem");
      row.tabIndex = 0;
      row.setAttribute("aria-label", `${d.label}: ${d.exceeded} of ${d.n} three-control comparisons exceeded all three controls, ${pct.toFixed(1)} percent`);
      row.innerHTML =
        `<span class="bar-label">${d.label}</span>` +
        `<span class="bar-track"><span class="bar-fill" style="--w:${(pct / MAX) * 100}%"></span></span>` +
        `<span class="bar-value">${pct.toFixed(1)}% <small>(${d.exceeded}/${d.n})</small></span>`;
      const show = () => {
        tip.innerHTML = `<strong>${d.label} 2021</strong><br>${d.days}-day event pair<br>${d.exceeded} of ${d.n} comparisons above all three controls`;
        const fill = row.querySelector(".bar-fill");
        const r = fill.getBoundingClientRect(), c = chart.getBoundingClientRect();
        tip.style.left = `${r.right - c.left}px`;
        tip.style.top = `${r.top - c.top}px`;
        tip.classList.add("show");
      };
      const hide = () => tip.classList.remove("show");
      row.addEventListener("mouseenter", show);
      row.addEventListener("focus", show);
      row.addEventListener("mouseleave", hide);
      row.addEventListener("blur", hide);
      chart.appendChild(row);
    });

    const axis = document.createElement("div");
    axis.className = "bars-axis";
    axis.setAttribute("aria-hidden", "true");
    axis.innerHTML = `<span></span><span><span>0%</span><span>10%</span><span>20%</span><span>30%</span><span>40%</span></span><span></span>`;
    chart.appendChild(axis);
    chart.appendChild(tip);
  }
})();
