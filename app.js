(() => {
  // ---------- Formatting ----------
  const pct = (v, dp = 1) => (v == null || !isFinite(v) ? null : (v * 100).toFixed(dp) + "%");
  const F = {
    pct: (v) => pct(v),
    days: (v) => (v == null ? null : Math.round(v) + " d"),
    x: (v) => (v == null ? null : v.toFixed(2) + "×"),
    bn: (v) => (v == null ? null : "$" + (v / 1e9).toFixed(1) + "bn"),
  };
  const show = (kind, v) => F[kind](v) ?? "n/m";
  const AXIS = {
    pct: (v) => Math.round(v * 100) + "%",
    days: (v) => v,
    x: (v) => v.toFixed(1) + "×",
    bn: (v) => "$" + Math.round(v / 1e9) + "bn",
  };
  const fmtDate = (s) => new Date(s + (s.length === 10 ? "T00:00:00Z" : "")).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const median = (arr) => {
    const a = arr.filter((v) => v != null && isFinite(v)).sort((x, y) => x - y);
    if (!a.length) return null;
    const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };

  const METRICS = [
    { key: "revGrowth", label: "Revenue growth", kind: "pct", dir: 1, desc: "Trailing-twelve-month revenue vs the twelve months a year earlier." },
    { key: "grossMargin", label: "Gross margin", kind: "pct", dir: 1, desc: "(Revenue − cost of sales) / revenue, TTM." },
    { key: "ebitdaMargin", label: "EBITDA margin", kind: "pct", dir: 1, desc: "Operating income + D&A + impairments, over revenue, TTM." },
    { key: "opMargin", label: "Operating margin", kind: "pct", dir: 1, desc: "Reported operating income / revenue, TTM (impairments included)." },
    { key: "netMargin", label: "Net margin", kind: "pct", dir: 1, desc: "Net income / revenue, TTM." },
    { key: "fcfMargin", label: "FCF margin", kind: "pct", dir: 1, desc: "(Operating cash flow − capex) / revenue, TTM." },
    { key: "ccc", label: "Cash conversion cycle", kind: "days", dir: -1, desc: "Inventory days + receivable days − payable days. Shorter is better." },
    { key: "ndEbitda", label: "Net debt / EBITDA", kind: "x", dir: -1, desc: "Net debt over TTM EBITDA (excl. impairments). Lower is safer." },
    { key: "roe", label: "Return on equity", kind: "pct", dir: 1, desc: "TTM net income / period-end shareholders' equity." },
    { key: "revenue", label: "Revenue", kind: "bn", dir: 1, desc: "Trailing-twelve-month revenue, US$." },
  ];
  const M = Object.fromEntries(METRICS.map((m) => [m.key, m]));

  // ---------- Theme ----------
  const root = document.documentElement;
  const css = (n) => getComputedStyle(root).getPropertyValue(n).trim();
  const isDark = () => root.dataset.theme === "dark" || (!root.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  try { const t = localStorage.getItem("theme"); if (t) root.dataset.theme = t; } catch (e) {}
  document.getElementById("themeToggle").addEventListener("click", () => {
    root.dataset.theme = isDark() ? "light" : "dark";
    try { localStorage.setItem("theme", root.dataset.theme); } catch (e) {}
    renderCharts();
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => renderCharts());

  // ---------- State ----------
  let DATA = null;
  let COS = [];
  let focus = null;
  let rankKey = "ebitdaMargin";
  let sort = { key: "revenue", dir: -1 };
  const charts = {};

  function rankOf(c, key) {
    const m = M[key];
    const vals = COS.filter((x) => x.ttm[key] != null).sort((a, b) => (b.ttm[key] - a.ttm[key]) * m.dir);
    const i = vals.findIndex((x) => x.ticker === c.ticker);
    return i < 0 ? null : i + 1;
  }

  // ---------- Load ----------
  async function load() {
    const status = document.getElementById("status");
    const text = document.getElementById("statusText");
    let live = true;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 25000);
      const r = await fetch("/api/sector", { signal: ctl.signal });
      clearTimeout(t);
      if (!r.ok) throw new Error("HTTP " + r.status);
      DATA = await r.json();
      if (!DATA.companies || !DATA.companies.length) throw new Error("empty");
    } catch (e) {
      live = false;
      try {
        DATA = await (await fetch("data/snapshot.json")).json();
      } catch (e2) {
        text.textContent = "Couldn't reach SEC EDGAR. Please try again in a minute.";
        status.classList.add("stale");
        return;
      }
    }
    COS = DATA.companies;
    const newest = COS.filter((c) => c.filing).sort((a, b) => b.filing.filed.localeCompare(a.filing.filed))[0];
    focus = newest ? newest.ticker : COS[0].ticker;
    const when = new Date(DATA.generatedAt);
    const whenTxt = when.toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
    status.classList.toggle("stale", !live);
    text.innerHTML = (live ? "<b>Live</b> · pulled from SEC EDGAR " : "<b>Saved snapshot</b> from ") + esc(whenTxt) +
      (newest ? ` · newest filing: <b>${esc(newest.short)}</b> ${esc(newest.filing.form)}, ${esc(fmtDate(newest.filing.filed))}` : "");

    buildStatic();
    renderAll();
  }

  // ---------- Static parts ----------
  function buildStatic() {
    const sel = document.getElementById("focusSelect");
    sel.innerHTML = COS.slice().sort((a, b) => a.short.localeCompare(b.short)).map((c) => `<option value="${c.ticker}">${esc(c.short)} (${c.ticker})</option>`).join("");
    sel.addEventListener("change", () => setFocus(sel.value));

    const pills = document.getElementById("rankPills");
    pills.innerHTML = METRICS.map((m) => `<button type="button" class="pill" role="tab" data-key="${m.key}" aria-selected="${m.key === rankKey}">${m.label}</button>`).join("");
    pills.addEventListener("click", (e) => {
      const b = e.target.closest(".pill");
      if (!b) return;
      rankKey = b.dataset.key;
      pills.querySelectorAll(".pill").forEach((p) => p.setAttribute("aria-selected", p.dataset.key === rankKey));
      renderRank();
    });

    document.getElementById("companyLinks").innerHTML = COS.map(
      (c) => `<li><a href="https://www.sec.gov/edgar/browse/?CIK=${c.cik}" target="_blank" rel="noopener">${esc(c.name)}</a> <span class="tk">${c.ticker}</span></li>`
    ).join("");

    // Tiles
    const med = (k) => median(COS.map((c) => c.ttm[k]));
    const best = (k) => {
      const m = M[k];
      const s = COS.filter((c) => c.ttm[k] != null).sort((a, b) => (b.ttm[k] - a.ttm[k]) * m.dir)[0];
      return s ? `Best: ${esc(s.short)} ${show(m.kind, s.ttm[k])}` : "";
    };
    const total = COS.reduce((s, c) => s + (c.ttm.revenue || 0), 0);
    const tiles = [
      ["Combined revenue (TTM)", F.bn(total), `${COS.length} companies`],
      ["Median revenue growth", show("pct", med("revGrowth")), best("revGrowth")],
      ["Median gross margin", show("pct", med("grossMargin")), best("grossMargin")],
      ["Median EBITDA margin", show("pct", med("ebitdaMargin")), best("ebitdaMargin")],
      ["Median cash cycle", show("days", med("ccc")), best("ccc")],
      ["Median net debt / EBITDA", show("x", med("ndEbitda")), best("ndEbitda")],
    ];
    document.getElementById("tiles").innerHTML = tiles.map(
      ([l, v, s]) => `<div class="tile"><div class="tile-label">${l}</div><div class="tile-val">${v}</div><div class="tile-sub">${s}</div></div>`
    ).join("");

    // Feed
    const now = Date.now();
    document.getElementById("feed").innerHTML = COS.filter((c) => c.filing)
      .sort((a, b) => b.filing.filed.localeCompare(a.filing.filed))
      .map((c) => {
        const fresh = now - Date.parse(c.filing.filed) < 21 * 864e5;
        return `<li><div><div class="who">${esc(c.short)}<span class="tk">${c.ticker}</span>${fresh ? '<span class="new">NEW</span>' : ""}</div>
          <div class="what">${esc(c.filing.form)} for period to ${esc(fmtDate(c.filing.period))} · filed ${esc(fmtDate(c.filing.filed))}</div></div>
          <a href="${esc(c.filing.url)}" target="_blank" rel="noopener">View ↗</a></li>`;
      }).join("");
  }

  function setFocus(t) {
    focus = t;
    document.getElementById("focusSelect").value = t;
    renderAll();
  }

  // ---------- Chart helpers ----------
  function applyDefaults() {
    Chart.defaults.font.family = "Inter, system-ui, sans-serif";
    Chart.defaults.font.size = 12;
    Chart.defaults.color = css("--text-2");
    Chart.defaults.borderColor = css("--grid");
    Chart.defaults.animation.duration = matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 350;
  }
  const tooltip = () => ({
    backgroundColor: css("--surface"), titleColor: css("--text"), bodyColor: css("--text"), borderColor: css("--border"),
    borderWidth: 1, padding: 10, cornerRadius: 8, titleFont: { weight: "600" }, displayColors: false,
  });
  function make(id, cfg) {
    if (charts[id]) charts[id].destroy();
    charts[id] = new Chart(document.getElementById(id), cfg);
  }
  const focusColor = () => css("--focus");
  const otherColor = () => css("--other");

  // Dashed reference line(s) at sector median
  const refLines = {
    id: "refLines",
    afterDatasetsDraw(chart, _a, o) {
      if (!o || !o.lines) return;
      const { ctx, chartArea: ca } = chart;
      ctx.save();
      ctx.strokeStyle = css("--median");
      ctx.fillStyle = css("--text-2");
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.font = "500 11px Inter, system-ui, sans-serif";
      o.lines.forEach((l) => {
        if (l.value == null) return;
        const sc = chart.scales[l.axis];
        const p = sc.getPixelForValue(l.value);
        ctx.beginPath();
        if (l.axis === "x") { ctx.moveTo(p, ca.top); ctx.lineTo(p, ca.bottom); }
        else { ctx.moveTo(ca.left, p); ctx.lineTo(ca.right, p); }
        ctx.stroke();
        if (l.label) {
          ctx.setLineDash([]);
          if (l.axis === "x") { ctx.textAlign = "left"; ctx.fillText(l.label, Math.min(p + 4, ca.right - 80), ca.top - 6); }
          else { ctx.textAlign = "right"; ctx.fillText(l.label, ca.right, p - 5); }
          ctx.setLineDash([4, 4]);
        }
      });
      ctx.restore();
    },
  };
  // Value labels at bar ends
  const barLabels = {
    id: "barLabels",
    afterDatasetsDraw(chart, _a, o) {
      if (!o || !o.format) return;
      const { ctx } = chart;
      ctx.save();
      ctx.font = "600 12px Inter, system-ui, sans-serif";
      ctx.textBaseline = "middle";
      chart.getDatasetMeta(0).data.forEach((bar, i) => {
        const v = chart.data.datasets[0].data[i];
        ctx.fillStyle = css("--text");
        const neg = v < 0;
        ctx.textAlign = neg ? "right" : "left";
        ctx.fillText(o.format(v), bar.x + (neg ? -6 : 6), bar.y);
      });
      ctx.restore();
    },
  };
  // Ticker labels next to scatter points
  const pointLabels = {
    id: "pointLabels",
    afterDatasetsDraw(chart) {
      const { ctx } = chart;
      const ds = chart.data.datasets[0];
      ctx.save();
      ctx.font = "600 11px Inter, system-ui, sans-serif";
      ctx.textBaseline = "middle";
      chart.getDatasetMeta(0).data.forEach((pt, i) => {
        const d = ds.data[i];
        ctx.fillStyle = d.ticker === focus ? css("--text") : css("--text-2");
        ctx.textAlign = pt.x > chart.chartArea.right - 50 ? "right" : "left";
        ctx.fillText(d.ticker, pt.x + (ctx.textAlign === "right" ? -9 : 9), pt.y);
      });
      ctx.restore();
    },
  };

  // ---------- Renderers ----------
  function renderRank() {
    const m = M[rankKey];
    document.getElementById("rankDesc").textContent = m.desc;
    const valid = COS.filter((c) => c.ttm[rankKey] != null).sort((a, b) => (b.ttm[rankKey] - a.ttm[rankKey]) * m.dir);
    const missing = COS.filter((c) => c.ttm[rankKey] == null);
    document.getElementById("rankNote").textContent = missing.length
      ? `Not meaningful: ${missing.map((c) => c.short).join(", ")} (e.g. negative EBITDA or equity, or a figure not tagged in the filing).`
      : "";
    const med = median(COS.map((c) => c.ttm[rankKey]));
    const narrow = document.getElementById("rankBox").clientWidth < 560;
    make("rankChart", {
      type: "bar",
      data: {
        labels: valid.map((c) => (narrow ? c.ticker : c.short)),
        datasets: [{
          data: valid.map((c) => c.ttm[rankKey]),
          backgroundColor: valid.map((c) => (c.ticker === focus ? focusColor() : otherColor())),
          borderRadius: 4, borderSkipped: "start", barThickness: 20,
        }],
      },
      plugins: [refLines, barLabels],
      options: {
        indexAxis: "y", responsive: true, maintainAspectRatio: false,
        layout: { padding: { right: 64, left: 4, top: 18 } },
        onClick: (_e, els) => { if (els.length) setFocus(valid[els[0].index].ticker); },
        onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; },
        scales: {
          x: { grid: { color: css("--grid") }, border: { display: false }, ticks: { callback: (v) => AXIS[m.kind](v), maxTicksLimit: 6 }, beginAtZero: true },
          y: { grid: { display: false }, border: { color: css("--border") }, ticks: { color: css("--text"), font: (ctx) => ({ weight: valid[ctx.index] && valid[ctx.index].ticker === focus ? "700" : "500" }) } },
        },
        plugins: {
          legend: { display: false },
          refLines: { lines: [{ axis: "x", value: med, label: `Median ${show(m.kind, med)}` }] },
          barLabels: { format: (v) => show(m.kind, v) },
          tooltip: { ...tooltip(), callbacks: { title: (it) => valid[it[0].dataIndex].name, label: (it) => `${m.label}: ${show(m.kind, it.raw)}` } },
        },
      },
    });
  }

  function renderScatter() {
    const pts = COS.filter((c) => c.ttm.revGrowth != null && c.ttm.ebitdaMargin != null).map((c) => ({ x: c.ttm.revGrowth, y: c.ttm.ebitdaMargin, ticker: c.ticker, name: c.name }));
    make("scatterChart", {
      type: "scatter",
      data: {
        datasets: [{
          data: pts,
          backgroundColor: pts.map((p) => (p.ticker === focus ? focusColor() : otherColor())),
          borderColor: css("--surface"), borderWidth: 2,
          pointRadius: pts.map((p) => (p.ticker === focus ? 9 : 6)), pointHoverRadius: 10, hitRadius: 10,
        }],
      },
      plugins: [refLines, pointLabels],
      options: {
        responsive: true, maintainAspectRatio: false,
        layout: { padding: { top: 18, right: 8 } },
        onClick: (_e, els) => { if (els.length) setFocus(pts[els[0].index].ticker); },
        onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; },
        scales: {
          x: { title: { display: true, text: "Revenue growth, TTM y/y" }, grid: { color: css("--grid") }, border: { display: false }, ticks: { callback: (v) => AXIS.pct(v) }, grace: "10%" },
          y: { title: { display: true, text: "EBITDA margin" }, grid: { color: css("--grid") }, border: { display: false }, ticks: { callback: (v) => AXIS.pct(v) }, grace: "10%" },
        },
        plugins: {
          legend: { display: false },
          refLines: { lines: [
            { axis: "x", value: median(pts.map((p) => p.x)) },
            { axis: "y", value: median(pts.map((p) => p.y)) },
          ] },
          tooltip: { ...tooltip(), callbacks: { title: (it) => it[0].raw.name, label: (it) => [`Growth ${pct(it.raw.x)}`, `EBITDA margin ${pct(it.raw.y)}`] } },
        },
      },
    });
  }

  function renderFocus() {
    const c = COS.find((x) => x.ticker === focus);
    if (!c) return;
    document.getElementById("focusTicker").textContent = `${c.ticker} · NYSE / Nasdaq`;
    document.getElementById("focus-h").textContent = c.name;
    document.getElementById("focusMeta").textContent = `TTM to ${fmtDate(c.ttmEnd)} · fiscal year ends ${c.fiscalYearEnd ? fmtDate(c.fiscalYearEnd).replace(/ \d{4}$/, "") : "n/a"} · latest filing ${c.filing ? c.filing.form + ", " + fmtDate(c.filing.filed) : "n/a"}`;
    const link = document.getElementById("focusFiling");
    if (c.filing) { link.href = c.filing.url; link.hidden = false; } else link.hidden = true;

    const keys = ["revenue", "revGrowth", "grossMargin", "ebitdaMargin", "netMargin", "fcfMargin", "ccc", "ndEbitda"];
    document.getElementById("focusKpis").innerHTML = keys.map((k) => {
      const m = M[k];
      const r = rankOf(c, k);
      return `<div><div class="kpi-label">${m.label}</div><div class="kpi-val">${show(m.kind, c.ttm[k])}</div><div class="rank">${r ? `#${r} of ${COS.filter((x) => x.ttm[k] != null).length}` : "not ranked"}</div></div>`;
    }).join("");

    const q = c.quarterly.slice(-12);
    const qLabels = q.map((x) => { const d = new Date(x.period + "T00:00:00Z"); return d.toLocaleDateString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }); });
    make("qRevChart", {
      type: "bar",
      data: { labels: qLabels, datasets: [{ data: q.map((x) => x.revenue), backgroundColor: focusColor(), borderRadius: 4, borderSkipped: "start", maxBarThickness: 28 }] },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          x: { grid: { display: false }, border: { color: css("--border") }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 6 } },
          y: { beginAtZero: true, grid: { color: css("--grid") }, border: { display: false }, ticks: { callback: (v) => "$" + (v / 1e9).toFixed(1), maxTicksLimit: 5 } },
        },
        plugins: {
          legend: { display: false },
          tooltip: { ...tooltip(), callbacks: { title: (it) => "Quarter to " + fmtDate(q[it[0].dataIndex].period), label: (it) => [`Revenue ${F.bn(it.raw)}`, `vs year ago ${pct(q[it.dataIndex].revGrowth) ?? "n/a"}`] } },
        },
      },
    });
    const fc = focusColor();
    document.getElementById("qLegend").innerHTML = `<span><i style="border-color:${fc}"></i>Gross margin</span><span><i class="dash" style="border-color:${fc}"></i>Operating margin</span>`;
    make("qMarginChart", {
      type: "line",
      data: {
        labels: qLabels,
        datasets: [
          { label: "Gross margin", data: q.map((x) => x.grossMargin), borderColor: fc, backgroundColor: fc, borderWidth: 2, pointRadius: 3, pointHoverRadius: 5 },
          { label: "Operating margin", data: q.map((x) => x.opMargin), borderColor: fc, backgroundColor: fc, borderWidth: 2, borderDash: [5, 4], pointRadius: 3, pointHoverRadius: 5 },
        ],
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        scales: {
          x: { grid: { display: false }, border: { color: css("--border") }, ticks: { maxRotation: 0, autoSkip: true, maxTicksLimit: 6 } },
          y: { grid: { color: css("--grid") }, border: { display: false }, ticks: { callback: (v) => AXIS.pct(v), maxTicksLimit: 6 } },
        },
        plugins: {
          legend: { display: false },
          tooltip: { ...tooltip(), callbacks: { title: (it) => "Quarter to " + fmtDate(q[it[0].dataIndex].period), label: (it) => `${it.dataset.label}: ${pct(it.raw) ?? "n/a"}` } },
        },
      },
    });

    const A = c.annual;
    const rows = [["Revenue", "revenue", "bn"], ["Gross margin", "grossMargin", "pct"], ["EBITDA margin", "ebitdaMargin", "pct"], ["Operating margin", "opMargin", "pct"], ["Net margin", "netMargin", "pct"], ["FCF margin", "fcfMargin", "pct"], ["Cash conversion cycle", "ccc", "days"], ["Net debt / EBITDA", "ndEbitda", "x"], ["Return on equity", "roe", "pct"]];
    document.getElementById("annualTable").innerHTML = `<table><thead><tr><th>Fiscal year to</th>${A.map((a) => `<th>${fmtDate(a.period)}</th>`).join("")}</tr></thead><tbody>${rows
      .map(([l, k, kind]) => `<tr><td>${l}</td>${A.map((a) => { const v = F[kind](a[k]); return v == null ? '<td class="na">n/m</td>' : `<td>${v}</td>`; }).join("")}</tr>`)
      .join("")}</tbody></table>`;
  }

  function renderTable() {
    const cols = [
      ["revenue", "Revenue"], ["revGrowth", "Growth"], ["grossMargin", "Gross m."], ["ebitdaMargin", "EBITDA m."], ["opMargin", "Op. m."],
      ["netMargin", "Net m."], ["fcfMargin", "FCF m."], ["ccc", "Cash cycle"], ["ndEbitda", "ND/EBITDA"], ["roe", "ROE"],
    ];
    const rows = COS.slice().sort((a, b) => {
      const va = a.ttm[sort.key], vb = b.ttm[sort.key];
      if (va == null) return 1;
      if (vb == null) return -1;
      return (va - vb) * sort.dir;
    });
    const head = `<thead><tr><th>Company</th><th>TTM to</th>${cols.map(([k, l]) => `<th class="sortable" data-key="${k}"${sort.key === k ? ` aria-sort="${sort.dir > 0 ? "ascending" : "descending"}"` : ""}>${l}${sort.key === k ? (sort.dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr></thead>`;
    const body = rows.map((c) => `<tr data-t="${c.ticker}" class="${c.ticker === focus ? "is-focus" : ""}"><td>${esc(c.short)}<span class="tk">${c.ticker}</span></td><td>${fmtDate(c.ttmEnd)}</td>${cols
      .map(([k]) => { const v = F[M[k].kind](c.ttm[k]); return v == null ? '<td class="na">n/m</td>' : `<td>${v}</td>`; }).join("")}</tr>`).join("");
    const med = `<tr class="median"><td>Sector median</td><td></td>${cols.map(([k]) => `<td>${show(M[k].kind, median(COS.map((c) => c.ttm[k])))}</td>`).join("")}</tr>`;
    const el = document.getElementById("compTable");
    el.innerHTML = `<table>${head}<tbody>${body}${med}</tbody></table>`;
    el.querySelectorAll("th.sortable").forEach((th) => th.addEventListener("click", () => {
      const k = th.dataset.key;
      sort = sort.key === k ? { key: k, dir: -sort.dir } : { key: k, dir: M[k].dir < 0 ? 1 : -1 };
      renderTable();
    }));
    el.querySelectorAll("tbody tr[data-t]").forEach((tr) => tr.addEventListener("click", () => setFocus(tr.dataset.t)));
  }

  function renderCharts() {
    if (!COS.length) return;
    applyDefaults();
    renderRank();
    renderScatter();
    renderFocus();
  }
  function renderAll() {
    document.getElementById("focusSelect").value = focus;
    renderCharts();
    renderTable();
  }

  let rt;
  addEventListener("resize", () => { clearTimeout(rt); rt = setTimeout(renderRank, 200); });

  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(load);
})();
