/* Kleine SVG-Diagramme ohne Bibliothek: Kerzenchart mit Volumen und Tooltip, Mini-Verlauf (Sparkline). */
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";

  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v);
    for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return el;
  }

  /** "Schoene" Achsenwerte zwischen min und max. */
  function niceTicks(min, max, count = 5) {
    if (!(max > min)) { const d = Math.abs(min) * 0.1 || 1; min -= d; max += d; }
    const raw = (max - min) / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map(f => f * mag).find(st => st >= raw) || 10 * mag;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
    return { lo, hi, ticks };
  }

  /**
   * Kerzenchart (boersentypisch): gruen = steigend (hohl), rot = fallend (gefuellt) - Form traegt die Richtung mit,
   * nicht nur die Farbe. Darunter optional ein Volumen-Bereich mit eigener Skala (Angebot/Nachfrage je Kerze).
   *   candles: [{ x0, x1, o, h, l, c, label }]  (x in Tagen)
   *   volume:  [{ x0, x1, a, b }] mit opts.volLabels [a, b] und opts.volColors [a, b]
   *   refs: [{ y, label }], yLabel(y), xLabel(x), ariaLabel
   */
  function candleChart(opts) {
    const W = opts.width || 760;
    const volH = opts.volume && opts.volume.length ? 90 : 0;
    const H = (opts.height || 300) + volH;
    const M = { l: 56, r: 64, t: 14, b: 28 };
    const wrap = root.V3.ui.h("div", { class: "chart-box" });
    const cs = opts.candles || [];
    if (!cs.length) return wrap;
    const x0 = Math.min(...cs.map(c => c.x0)), x1 = Math.max(...cs.map(c => c.x1));
    // Skala nur aus den Kursen (Bezugslinien wie der Grundpreis stauchen sonst die Kerzen); Bezugslinie nur, wenn sie hineinpasst
    const ys = cs.flatMap(c => [c.h, c.l]);
    const yT = niceTicks(Math.min(...ys), Math.max(...ys), 5);
    const plotB = H - M.b - volH;
    const X = x => M.l + (x - x0) / Math.max(1, x1 - x0) * (W - M.l - M.r);
    const Y = y => plotB - (y - yT.lo) / (yT.hi - yT.lo) * (plotB - M.t);
    const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "chart-svg candles", role: "img", "aria-label": opts.ariaLabel || "" });
    const grid = s("g", { class: "grid" });
    for (const v of yT.ticks) {
      grid.append(s("line", { x1: M.l, x2: W - M.r, y1: Y(v), y2: Y(v) }));
      grid.append(s("text", { x: M.l - 8, y: Y(v) + 4, "text-anchor": "end", class: "tick" }, opts.yLabel ? opts.yLabel(v) : v));
    }
    const n = cs.length, step = Math.max(1, Math.ceil(n / 6));
    cs.forEach((c, i) => {
      if (i % step && i !== n - 1) return;
      grid.append(s("text", { x: X((c.x0 + c.x1) / 2), y: H - 8, "text-anchor": "middle", class: "tick" }, opts.xLabel ? opts.xLabel(c.x1) : c.x1));
    });
    svg.append(grid);
    for (const r of (opts.refs || []).filter(r => r.y >= yT.lo && r.y <= yT.hi)) {
      svg.append(s("line", { x1: M.l, x2: W - M.r, y1: Y(r.y), y2: Y(r.y), class: "ref" }));
      svg.append(s("text", { x: W - M.r + 6, y: Y(r.y) + 4, class: "ref-label" }, r.label));
    }
    const slot = (W - M.l - M.r) / n;
    const bw = Math.max(3, Math.min(22, slot * 0.62));
    const body = s("g");
    cs.forEach((c, i) => {
      const cx = M.l + slot * (i + 0.5);
      const up = c.c >= c.o;
      const cls = up ? "candle up" : "candle down";
      const top = Y(Math.max(c.o, c.c)), bot = Y(Math.min(c.o, c.c));
      body.append(s("line", { x1: cx, x2: cx, y1: Y(c.h), y2: Y(c.l), class: cls + " wick" }));
      body.append(s("rect", { x: cx - bw / 2, y: top, width: bw, height: Math.max(1.5, bot - top), rx: 1.5, class: cls }));
    });
    svg.append(body);
    // Linie durch die Schlusskurse ueber den Kerzen (boersentypisch), 2px
    if (opts.line && n > 1) {
      const d = cs.map((c, i) => (i ? "L" : "M") + (M.l + slot * (i + 0.5)).toFixed(1) + "," + Y(c.c).toFixed(1)).join("");
      svg.append(s("path", { d, fill: "none", stroke: opts.lineColor || "currentColor", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round", class: "close-line" }));
    }
    // Volumen: zwei schmale Balken je Kerze, eigene Skala (eigener Bereich, keine zweite y-Achse im Kursbereich)
    if (volH) {
      const vMax = Math.max(1, ...opts.volume.flatMap(v => [v.a || 0, v.b || 0]));
      const vTop = plotB + 18, vBot = H - M.b;
      svg.append(s("line", { x1: M.l, x2: W - M.r, y1: vBot, y2: vBot, class: "axis" }));
      svg.append(s("text", { x: M.l - 8, y: vTop + 8, "text-anchor": "end", class: "tick" }, opts.yVolLabel ? opts.yVolLabel(vMax) : Math.round(vMax)));
      opts.volume.forEach(v => {
        const i = cs.findIndex(c => c.x1 === v.x1);
        if (i < 0) return;
        const cx = M.l + slot * (i + 0.5), w = Math.max(2, bw / 2 - 1);
        [[v.a, 0], [v.b, 1]].forEach(([val, k]) => {
          const hgt = (val || 0) / vMax * (vBot - vTop);
          svg.append(s("rect", { x: k ? cx + 1 : cx - w - 1, y: vBot - hgt, width: w, height: Math.max(0, hgt), rx: 1, fill: opts.volColors[k] }));
        });
      });
    }
    const last = cs[cs.length - 1];
    svg.append(s("rect", { x: W - M.r + 4, y: Y(last.c) - 9, width: M.r - 6, height: 18, rx: 3, class: last.c >= last.o ? "end up" : "end down" }));
    svg.append(s("text", { x: W - M.r + 4 + (M.r - 6) / 2, y: Y(last.c) + 4, "text-anchor": "middle", class: "end-label" }, opts.yLabel ? opts.yLabel(last.c) : last.c));
    // Tooltip je Kerze (Trefferflaeche = ganze Spalte)
    const tip = root.V3.ui.h("div", { class: "chart-tip", hidden: true });
    const cross = s("rect", { y: M.t, height: H - M.b - M.t, width: slot, class: "col-hover", visibility: "hidden" });
    svg.insertBefore(cross, body);
    const hit = s("rect", { x: M.l, y: M.t, width: W - M.l - M.r, height: H - M.t - M.b, fill: "transparent" });
    hit.addEventListener("mousemove", ev => {
      const box = svg.getBoundingClientRect();
      const vx = (ev.clientX - box.left) / box.width * W;
      const i = Math.max(0, Math.min(n - 1, Math.floor((vx - M.l) / slot)));
      const c = cs[i];
      cross.setAttribute("x", M.l + slot * i); cross.setAttribute("visibility", "visible");
      const f = opts.tipLabel || opts.yLabel || (v => v);
      const vol = (opts.volume || []).find(v => v.x1 === c.x1);
      tip.replaceChildren(...[root.V3.ui.h("b", {}, c.label || ""),
        root.V3.ui.h("div", { class: "tip-ohlc" }, ...[["O", c.o], ["H", c.h], ["L", c.l], ["C", c.c]].map(([k, v]) => root.V3.ui.h("span", {}, k + " ", root.V3.ui.h("b", {}, f(v))))),
        root.V3.ui.h("div", { class: c.c >= c.o ? "up" : "down" }, (c.c >= c.o ? "▲ +" : "▼ −") + Math.abs((c.c / c.o - 1) * 100).toFixed(1).replace(".", ",") + " %"),
        vol ? root.V3.ui.h("div", { class: "muted" }, opts.volLabels[0] + " " + Math.round(vol.a || 0) + " · " + opts.volLabels[1] + " " + Math.round(vol.b || 0)) : null].filter(Boolean));
      tip.hidden = false;
      const left = ((M.l + slot * (i + 1)) / W) * box.width;
      tip.style.left = Math.min(Math.max(left + 8, 0), box.width - 200) + "px";
      tip.style.top = "8px";
    });
    hit.addEventListener("mouseleave", () => { cross.setAttribute("visibility", "hidden"); tip.hidden = true; });
    svg.append(hit);
    wrap.append(svg, tip);
    return wrap;
  }

  /** Kerzen aus Schlusskursen: je `size` Werte eine Kerze; Eroeffnung = Schluss der Kerze davor. */
  function toCandles(points, size, labelOf) {
    const out = [];
    for (let i = 0; i < points.length; i += size) {
      const grp = points.slice(i, i + size);
      const open = i > 0 ? points[i - 1].y : grp[0].y;
      const vals = [open, ...grp.map(p => p.y)];
      out.push({ x0: i > 0 ? points[i - 1].x : grp[0].x, x1: grp[grp.length - 1].x, o: open, c: grp[grp.length - 1].y,
        h: Math.max(...vals), l: Math.min(...vals), label: labelOf ? labelOf(grp[0].x, grp[grp.length - 1].x) : "" });
    }
    return out;
  }

  /** Mini-Verlauf ohne Achsen (fuer Kurszettel und Karten). */
  function sparkline(values, { width = 96, height = 26, color = "currentColor" } = {}) {
    const v = (values || []).filter(Number.isFinite);
    const svg = s("svg", { viewBox: `0 0 ${width} ${height}`, width, height, class: "spark", "aria-hidden": "true" });
    if (v.length < 2) return svg;
    const lo = Math.min(...v), hi = Math.max(...v), span = hi - lo || 1;
    const d = v.map((y, i) => (i ? "L" : "M") + (i / (v.length - 1) * (width - 2) + 1).toFixed(1) + "," + (height - 2 - (y - lo) / span * (height - 4)).toFixed(1)).join("");
    svg.append(s("path", { d, fill: "none", stroke: color, "stroke-width": 1.5, "stroke-linejoin": "round" }));
    return svg;
  }

  root.V3 = root.V3 || {};
  root.V3.chart = { candleChart, toCandles, sparkline, niceTicks };
})(window);
