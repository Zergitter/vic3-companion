/* Ansicht "Waren": Atlas mit Herstellung/Verwendung je Ware und Flussdiagramm. */
(function (root) {
  "use strict";
  const { h, icon, goodChip, techChip } = root.V3.ui;
  const { t, n, num } = root.V3.i18n;

  const GROUPS = [["mine", "groupMine"], ["forest", "groupForest"], ["agri", "groupAgri"],
    ["industry", "groupIndustry"], ["military", "groupMilitary"], ["infra", "groupInfra"]];

  function createGoodsView(app) {
    const { model } = app;
    let filter = "";
    let mode = "overview"; // overview | chain
    let direction = "down";
    let depth = 2;

    function sortedGoods(group) {
      return Object.keys(model.goods).filter(g => model.goods[g].group === group)
        .sort((a, b) => n(model.goods[a]).localeCompare(n(model.goods[b])));
    }

    function sidebar(current) {
      const q = filter.trim().toLowerCase();
      const sections = GROUPS.map(([group, label]) => {
        const items = sortedGoods(group).filter(g => !q || n(model.goods[g]).toLowerCase().includes(q) || g.includes(q));
        if (!items.length) return null;
        return h("section", {},
          h("h3", {}, t(label)),
          h("ul", {}, items.map(g => h("li", {},
            h("a", { href: "#/waren/" + g, class: g === current ? "active" : null, "aria-current": g === current ? "page" : null },
              icon(model.goods[g].icon, 26), h("span", {}, n(model.goods[g])))))));
      });
      const search = h("input", { type: "search", placeholder: t("search"), value: filter, "data-key": "goods-search",
        "aria-label": t("search"),
        oninput: e => { filter = e.target.value; app.rerender(); } });
      // Mobil: Auswahlliste statt Seitenleiste.
      const select = h("select", { class: "mobile-only", "aria-label": t("navGoods"),
        onchange: e => { location.hash = "#/waren/" + e.target.value; } },
        GROUPS.map(([group, label]) => h("optgroup", { label: t(label) },
          sortedGoods(group).map(g => h("option", { value: g, selected: g === current }, n(model.goods[g]))))));
      return h("aside", { class: "sidebar" }, search, select, h("div", { class: "desktop-only" }, sections));
    }

    function researched() { return new Set(app.store.profile.research); }

    function lockNote(techs) {
      const r = researched();
      if (!r.size) return null;
      const missing = techs.filter(x => !r.has(x));
      if (!missing.length) return null;
      return h("span", { class: "lock", title: t("needsTech", { list: missing.map(x => n(model.techs[x])).join(", ") }) }, "🔒");
    }

    function methodLine(pm, focusGood, side) {
      const m = model.methods[pm];
      const ins = Object.entries(m.in).map(([g, v]) => goodChip(model, g, v, { class: g === focusGood ? "focus" : "" }));
      const outs = Object.entries(m.out).map(([g, v]) => goodChip(model, g, v, { class: g === focusGood ? "focus" : "" }));
      return h("li", { class: "method" },
        h("div", { class: "method-name" }, n(m), lockNote(m.tech)),
        h("div", { class: "flow" }, ins.length ? ins : h("span", { class: "muted" }, "—"), h("span", { class: "arrow" }, "→"), outs.length ? outs : h("span", { class: "muted" }, "—")));
    }

    function buildingCard(entry, focusGood, side) {
      const b = model.buildings[entry.building];
      const shown = entry.methods.slice(0, 3);
      const rest = entry.methods.slice(3);
      return h("article", { class: "card building-card" },
        h("header", {}, icon(b.icon, 40), h("div", {}, h("h4", {}, n(b), lockNote(b.tech)),
          h("small", { class: "muted" }, t("perLevel")))),
        h("ul", { class: "methods" }, shown.map(pm => methodLine(pm, focusGood, side))),
        rest.length ? h("details", {}, h("summary", {}, t("moreMethods", { n: rest.length })),
          h("ul", { class: "methods" }, rest.map(pm => methodLine(pm, focusGood, side)))) : null);
    }

    function overview(good) {
      const makers = model.makersOf(good);
      const uses = model.usesOf(good).sort((a, b) => n(model.buildings[a.building]).localeCompare(n(model.buildings[b.building])));
      return h("div", { class: "overview" },
        h("section", { class: "col" }, h("h3", {}, t("madeIn"), h("span", { class: "count" }, makers.length)),
          makers.length ? makers.map(e => buildingCard(e, good, "make")) : h("p", { class: "muted" }, t("noMakers"))),
        h("section", { class: "col" }, h("h3", {}, t("usedIn"), h("span", { class: "count" }, uses.length)),
          uses.length ? uses.map(e => buildingCard(e, good, "use")) : h("p", { class: "muted" }, t("noUses"))));
    }

    /** Ebenen fuer das Flussdiagramm (Breitensuche ueber Gebaeude). */
    function layers(start) {
      // Auf Ebene der Verfahren: Ein Verfahren, das g verbraucht, fuehrt zu seinen Erzeugnissen.
      // Verfahren ohne eigene Erzeugnisse (z. B. Automatisierung) fuehren zu den Standard-Erzeugnissen des Gebaeudes.
      const next = g => {
        const result = new Set();
        const list = direction === "down" ? model.usesOf(g) : model.makersOf(g);
        for (const { building, methods } of list) {
          for (const pm of methods) {
            const m = model.methods[pm];
            let side = direction === "down" ? Object.keys(m.out) : Object.keys(m.in);
            if (direction === "down" && !side.length) side = Object.keys(model.combo(model.defaults(building)).output);
            side.forEach(x => x !== g && result.add(x));
          }
        }
        return result;
      };
      const level = { [start]: 0 };
      const cols = [[start]];
      const edges = [];
      for (let d = 0; d < depth; d++) {
        const col = [];
        for (const g of cols[d]) {
          for (const x of next(g)) {
            if (!(x in level)) { level[x] = d + 1; col.push(x); }
            if (level[x] === d + 1) edges.push([g, x]);
          }
        }
        if (!col.length) break;
        col.sort((a, b) => n(model.goods[a]).localeCompare(n(model.goods[b])));
        cols.push(col);
      }
      return { cols, edges };
    }

    function chart(good) {
      const { cols, edges } = layers(good);
      const NODE_W = 190, NODE_H = 40, GAP_X = 90, GAP_Y = 10;
      const height = Math.max(...cols.map(c => c.length)) * (NODE_H + GAP_Y);
      const pos = {};
      const ordered = direction === "down" ? cols : [...cols].reverse();
      ordered.forEach((col, ci) => {
        const offset = (height - col.length * (NODE_H + GAP_Y)) / 2;
        col.forEach((g, ri) => { pos[g] = { x: ci * (NODE_W + GAP_X), y: offset + ri * (NODE_H + GAP_Y) }; });
      });
      const width = ordered.length * (NODE_W + GAP_X) - GAP_X;
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      svg.setAttribute("width", width); svg.setAttribute("height", height);
      svg.setAttribute("class", "edges");
      svg.setAttribute("aria-hidden", "true");
      for (const [a, b] of edges) {
        const [from, to] = direction === "down" ? [pos[a], pos[b]] : [pos[b], pos[a]];
        const x1 = from.x + NODE_W, y1 = from.y + NODE_H / 2, x2 = to.x, y2 = to.y + NODE_H / 2;
        const path = document.createElementNS(ns, "path");
        path.setAttribute("d", `M${x1},${y1} C${x1 + GAP_X / 2},${y1} ${x2 - GAP_X / 2},${y2} ${x2},${y2}`);
        path.setAttribute("data-a", a); path.setAttribute("data-b", b);
        svg.append(path);
      }
      const nodes = Object.entries(pos).map(([g, p]) => h("a", {
        class: "node" + (g === good ? " root" : ""), href: "#/waren/" + g, style: `left:${p.x}px;top:${p.y}px;width:${NODE_W}px;height:${NODE_H}px`,
        onmouseenter: () => svg.querySelectorAll(`[data-a="${g}"],[data-b="${g}"]`).forEach(e => e.classList.add("hot")),
        onmouseleave: () => svg.querySelectorAll(".hot").forEach(e => e.classList.remove("hot")),
      }, icon(model.goods[g].icon, 28), h("span", {}, n(model.goods[g]))));
      const headers = ordered.map((col, ci) => {
        const step = direction === "down" ? ci : ordered.length - 1 - ci;
        return h("div", { class: "chart-col-head", style: `left:${ci * (NODE_W + GAP_X)}px;width:${NODE_W}px` },
          step === 0 ? n(model.goods[good]) : (direction === "down" ? "→ " : "← ") + step);
      });
      return h("div", { class: "chart-scroll" },
        h("div", { class: "chart", style: `width:${width}px;height:${height + 28}px` },
          headers, h("div", { class: "chart-body", style: `height:${height}px` }, svg, nodes)));
    }

    function main(good) {
      const g = model.goods[good];
      const modeBtn = (id, label) => h("button", { type: "button", class: mode === id ? "on" : null, "aria-pressed": String(mode === id), "data-key": "mode-" + id,
        onclick: () => { mode = id; app.rerender(); } }, t(label));
      const dirBtn = (id, label) => h("button", { type: "button", class: direction === id ? "on" : null, "aria-pressed": String(direction === id), "data-key": "dir-" + id,
        onclick: () => { direction = id; app.rerender(); } }, t(label));
      const group = GROUPS.find(([k]) => k === g.group);
      return h("div", { class: "goods-main" },
        h("div", { class: "hero" },
          icon(g.icon, 72),
          h("div", { class: "hero-text" }, h("small", { class: "eyebrow" }, t(group[1])), h("h1", {}, n(g)),
            g.cost ? h("small", { class: "muted" }, t("basePrice", { p: num(g.cost, 0) })) : null),
          h("button", { type: "button", class: "primary", "data-key": "plan-this", onclick: () => app.planGood(good) }, t("planThis"))),
        h("div", { class: "toolbar" },
          h("div", { class: "seg", role: "group" }, modeBtn("overview", "viewOverview"), modeBtn("chain", "viewChain")),
          mode === "chain" ? [
            h("div", { class: "seg", role: "group" }, dirBtn("down", "chainDown"), dirBtn("up", "chainUp")),
            h("label", { class: "inline" }, t("depth") + " ",
              h("select", { "data-key": "chain-depth", onchange: e => { depth = Number(e.target.value); app.rerender(); } },
                [1, 2, 3].map(d => h("option", { value: d, selected: d === depth }, d)))),
          ] : null),
        mode === "overview" ? overview(good) : chart(good));
    }

    return {
      render(params) {
        const good = params[0] && Object.hasOwn(model.goods, params[0]) ? params[0] : "iron";
        return h("div", { class: "goods-view" }, sidebar(good), main(good));
      },
    };
  }

  root.V3.views = root.V3.views || {};
  root.V3.views.goods = createGoodsView;
})(window);
