/* Wirtschaft -> Armee / Flotte: Verbaende deines Landes mit Art und Anzahl der Einheiten, dazu alle Laender im Vergleich. */
(function (root) {
  "use strict";
  const { h, iconSrc } = root.V3.ui;
  const { t, n, num, getLang } = root.V3.i18n;
  const U = root.V3.units;

  root.V3.military = function createMilitary(app) {
    const { model, store } = app;
    // Sortierung je Ansicht: Armee nach Bataillonen, Flotte nach Schiffen
    const sorts = { army: { key: "battalions", dir: -1 }, fleet: { key: "ships", dir: -1 } };
    let query = "";
    let picked = null; // Land, dessen Verbaende oben stehen (null = dein Land); gilt fuer Armee und Flotte
    const cName = tag => (model.data.countries[tag] ? n(model.data.countries[tag]) : tag);
    const sum = m => Object.values(m || {}).reduce((a, v) => a + v, 0);

    /** Gestapelter Balken je Gattung (feste Farbe je Gattung, 2px Luecke, Tooltip je Abschnitt). */
    function stack(byGroup, kind, total) {
      const lang = getLang();
      return h("div", { class: "mil-stack", role: "img",
        "aria-label": U.GROUPS[kind].filter(g => byGroup[g.id]).map(g => U.groupName(kind, g.id, lang, model.data) + " " + byGroup[g.id]).join(", ") },
        U.GROUPS[kind].map((g, i) => byGroup[g.id] ? h("span", { class: "seg-part", title: U.groupName(kind, g.id, lang, model.data) + ": " + num(byGroup[g.id], 0),
          style: "flex-grow:" + byGroup[g.id] + ";background:" + U.COLORS[i] }) : null));
    }
    /** Bild eines Typs aus dem Spiel: Illustration (Einheit) bzw. Silhouette (Schiff); ohne Bild nichts. */
    function typeImg(x, extra = "") {
      const id = x.stats?.icon;
      return id ? h("img", { class: "mil-img " + (x.kind === "fleet" ? "ship" : "unit") + (extra ? " " + extra : ""), src: iconSrc(id), alt: "", loading: "lazy" }) : null;
    }
    const groupIcon = (kind, g) => (kind === "fleet" && g.game ? h("img", { class: "mil-gicon", src: iconSrc("sg_" + g.game), alt: "" })
      : h("span", { class: "key sq", style: "background:" + U.COLORS[U.GROUPS[kind].indexOf(g)] }));
    function groupsOf(types, kind) {
      const out = {};
      for (const [k, v] of Object.entries(types)) { const g = U.info(k, getLang(), model.data).group; out[g] = (out[g] || 0) + v; }
      return Object.fromEntries(U.GROUPS[kind].filter(g => out[g.id]).map(g => [g.id, out[g.id]]));
    }
    function legend(kind, byGroup) {
      const lang = getLang();
      return h("div", { class: "ex-legend mil-legend" }, U.GROUPS[kind].map((g, i) => byGroup[g.id]
        ? h("span", {}, h("span", { class: "key sq", style: "background:" + U.COLORS[i] }), U.groupName(kind, g.id, lang, model.data)) : null));
    }

    function render(data, kind) {
      const m = data.military;
      if (!m) return h("p", { class: "muted" }, t("milReload"));
      const lang = getLang();
      const field = kind === "army" ? "units" : "ships";
      // Angezeigtes Land: per Klick in der Liste gewaehlt, sonst dein Land
      const foreign = picked && picked !== data.country ? (m.countries || []).find(c => c.tag === picked) : null;
      if (picked && !foreign) picked = null;
      const shownTag = foreign ? foreign.tag : data.country;
      const list = foreign ? (kind === "army" ? foreign.armyList : foreign.fleetList) || [] : kind === "army" ? m.armies : m.fleets;
      const pick = tag => {
        picked = tag === data.country ? null : tag;
        app.rerender();
        setTimeout(() => document.querySelector(".mil-country")?.scrollIntoView({ behavior: "smooth", block: "start" }), 30);
      };
      const countryBar = h("div", { class: "mil-country" },
        h("h2", {}, cName(shownTag)), h("small", { class: "muted" }, shownTag),
        foreign ? null : h("span", { class: "pill c-badge" }, t("finYou")),
        foreign ? h("button", { type: "button", class: "ghost small", "data-key": "mil-back", onclick: () => pick(data.country) }, t("milBack", { name: cName(data.country) })) : null,
        h("small", { class: "muted mil-hint" }, t("milPickHint")));
      const totals = {};
      for (const f of list) for (const [k, v] of Object.entries(f[field])) totals[k] = (totals[k] || 0) + v;
      const total = sum(totals), byGroup = groupsOf(totals, kind);
      const unitWord = kind === "army" ? t("milBattalions") : t("milShips");
      const tile = (label, value, sub) => h("div", { class: "fin-tile card" }, h("small", { class: "muted" }, label), h("span", { class: "big" }, value),
        sub ? h("small", { class: "muted" }, sub) : null);
      const tiles = h("div", { class: "fin-tiles" },
        tile(kind === "army" ? t("milArmies") : t("milFleets"), num(list.length, 0)),
        tile(h("span", {}, kind === "army" ? h("img", { class: "mil-gicon", src: iconSrc("mil_battalions"), alt: "" }) : null, " ", unitWord), num(total, 0)),
        U.GROUPS[kind].map(g => byGroup[g.id] ? tile(h("span", { class: "mil-glabel" }, h("span", { class: "key sq", style: "background:" + U.COLORS[U.GROUPS[kind].indexOf(g)] }),
          kind === "fleet" ? groupIcon(kind, g) : null, " ", U.groupName(kind, g.id, lang, model.data)),
          num(byGroup[g.id], 0), num(100 * byGroup[g.id] / total, 0) + " %") : null));

      const types = Object.entries(totals).map(([k, v]) => ({ ...U.info(k, lang, model.data), count: v })).sort((a, b) => a.groupIndex - b.groupIndex || b.count - a.count);
      const maxT = Math.max(1, ...types.map(x => x.count));
      const typeTable = h("section", { class: "card" },
        h("h2", {}, t("milByType")),
        total ? [stack(byGroup, kind, total), legend(kind, byGroup)] : null,
        kind === "fleet" && m.shipsFound === false ? h("p", { class: "muted" }, t("milNoShipsDetected")) : null,
        types.length ? h("div", { class: "scroll" }, h("table", { class: "eco-table mil-types" },
          h("thead", {}, h("tr", {}, h("th", {}, t("milType")), h("th", {}, t("milGroup")), h("th", { class: "num" }, t("milCount")), h("th", {}, t("milShare")))),
          h("tbody", {}, types.map(x => h("tr", { "data-type": x.key },
            h("td", {}, h("span", { class: "c-name" }, h("span", { class: "swatch", style: "background:" + x.color, "aria-hidden": "true" }), typeImg(x), x.name)),
            h("td", { class: "muted" }, U.groupName(kind, x.group, lang, model.data)),
            h("td", { class: "num" }, num(x.count, 0)),
            h("td", {}, h("span", { class: "mil-track" }, h("span", { class: "mil-bar", style: "width:" + Math.max(2, 100 * x.count / maxT) + "%;background:" + x.color })), " ",
              h("small", { class: "muted" }, num(100 * x.count / total, 0) + " %")))))))
          : h("p", { class: "muted" }, t(kind === "army" ? "milNoArmiesOf" : "milNoFleetsOf", { name: cName(shownTag) })));

      const cards = list.length ? h("div", { class: "mil-grid" }, list.map((f, i) => {
        const tps = Object.entries(f[field]).map(([k, v]) => ({ ...U.info(k, lang, model.data), count: v })).sort((a, b) => a.groupIndex - b.groupIndex || b.count - a.count);
        const cnt = sum(f[field]);
        return h("section", { class: "card mil-card", "data-formation": f.id },
          h("div", { class: "mil-head" }, h("h3", {}, (kind === "army" ? t("milArmy") : t("milFleet")) + " " + (i + 1)),
            h("span", { class: "big" }, num(cnt, 0)), h("small", { class: "muted" }, unitWord)),
          h("p", { class: "muted small" }, f.commander ? t("milCommander", { name: f.commander }) : t("milNoCommander")),
          cnt ? stack(groupsOf(f[field], kind), kind, cnt) : h("p", { class: "muted small" }, t("milEmpty")),
          h("ul", { class: "mil-list" }, tps.map(x => h("li", {}, h("span", { class: "swatch", style: "background:" + x.color, "aria-hidden": "true" }),
            typeImg(x, "small") || h("span", {}), h("span", {}, x.name), h("b", { class: "num" }, num(x.count, 0))))));
      })) : null;

      // Alle Laender im Vergleich, getrennt nach Armee und Flotte: eine Spalte je Einheiten- bzw. Schiffstyp,
      // nach Gattung gruppiert (sortier- und durchsuchbar wie die Staatsfinanzen)
      const sort = sorts[kind];
      const countKey = kind === "army" ? "armies" : "fleets", totalKey = kind === "army" ? "battalions" : "ships";
      const mapKey = kind === "army" ? "units" : "shipTypes";
      const withAny = (m.countries || []).filter(c => c[totalKey] > 0);
      const worldTypes = {};
      for (const c of withAny) for (const [k, v] of Object.entries(c[mapKey] || {})) worldTypes[k] = (worldTypes[k] || 0) + v;
      const typeCols = Object.entries(worldTypes).map(([k, v]) => ({ ...U.info(k, lang, model.data), total: v }))
        .sort((a, b) => a.groupIndex - b.groupIndex || b.total - a.total);
      const valOf = (c, key) => key.startsWith("t:") ? (c[mapKey]?.[key.slice(2)] || 0) : (c[key] || 0);
      const fold = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      const q = fold(query.trim());
      const all = withAny.filter(c => !q || fold(c.tag).includes(q) || fold(cName(c.tag)).includes(q))
        .sort((a, b) => sort.key === "name" ? sort.dir * cName(a.tag).localeCompare(cName(b.tag)) : sort.dir * (valOf(a, sort.key) - valOf(b, sort.key)));
      const th = (key, label, extra = {}) => h("th", { class: (key === "name" ? "" : "num ") + "sortable", "aria-sort": sort.key === key ? (sort.dir < 0 ? "descending" : "ascending") : null, ...extra },
        h("button", { type: "button", class: "link", "data-key": "mil-sort-" + key,
          onclick: () => { sorts[kind] = sort.key === key ? { key, dir: -sort.dir } : { key, dir: key === "name" ? 1 : -1 }; app.rerender(); } },
          label, sort.key === key ? (sort.dir < 0 ? " ▾" : " ▴") : ""));
      const groupsInCols = U.GROUPS[kind].map((g, i) => ({ ...g, i, n: typeCols.filter(x => x.group === g.id).length })).filter(g => g.n);
      const ranked = withAny.slice().sort((a, b) => b[totalKey] - a[totalKey]);
      const own = ranked.findIndex(c => c.tag === data.country);
      const world = h("section", { class: "card mil-world" },
        h("div", { class: "fin-tools" }, h("h2", {}, t(kind === "army" ? "milAllArmy" : "milAllFleet", { n: withAny.length })),
          h("input", { type: "search", placeholder: t("countrySearch"), value: query, "data-key": "mil-search", "aria-label": t("countrySearch"),
            oninput: e => { query = e.target.value; app.rerender(); } })),
        own >= 0 ? h("p", { class: "muted small" }, t(kind === "army" ? "milRankArmy" : "milRankFleet", { rank: own + 1, n: ranked.length })) : null,
        h("div", { class: "scroll" }, h("table", { class: "eco-table fin mil-matrix" },
          h("thead", {},
            h("tr", { class: "mil-groups" },
              th("name", t("finCountry"), { rowspan: 2 }),
              th(countKey, kind === "army" ? t("milArmies") : t("milFleets"), { rowspan: 2 }),
              th(totalKey, kind === "army" ? t("milBattalions") : t("milShips"), { rowspan: 2 }),
              groupsInCols.map(g => h("th", { colspan: g.n, class: "grp", scope: "colgroup" },
                h("span", { class: "key sq", style: "background:" + U.COLORS[g.i] }), " ", U.groupName(kind, g.id, lang, model.data)))),
            h("tr", {}, typeCols.map(x => th("t:" + x.key, h("span", { class: "th-type" }, typeImg(x, "head"), h("span", { class: "th-name" }, x.name)), { "data-type": x.key })))),
          h("tbody", {}, all.map(c => h("tr", { class: [c.tag === data.country ? "own" : "", c.tag === shownTag ? "picked" : "", "pickable"].join(" ").trim(), "data-tag": c.tag,
              title: t(kind === "army" ? "milShowArmy" : "milShowFleet", { name: cName(c.tag) }), onclick: () => pick(c.tag) },
            h("td", {}, h("span", { class: "c-name" }, h("button", { type: "button", class: "link mil-pick", "data-key": "mil-pick-" + c.tag,
              onclick: ev => { ev.stopPropagation(); pick(c.tag); } }, cName(c.tag)), h("small", { class: "muted" }, " " + c.tag),
              c.tag === data.country ? h("span", { class: "pill c-badge" }, t("finYou")) : null)),
            h("td", { class: "num" }, num(c[countKey], 0)), h("td", { class: "num strong" }, num(c[totalKey], 0)),
            typeCols.map(x => { const v = c[mapKey]?.[x.key] || 0; return h("td", { class: "num" + (v ? "" : " muted") }, v ? num(v, 0) : "–"); })))))));

      return h("div", {},
        h("p", { class: "muted small basis" }, kind === "army" ? t("milIntroArmy") : t("milIntroFleet")),
        countryBar, tiles, typeTable, cards, world);
    }

    return { render };
  };

  /** Seite "Militaer" (eigener Hauptbereich): Armee und Flotte, umschaltbar. */
  root.V3.views = root.V3.views || {};
  root.V3.views.military = function (app) {
    const mil = root.V3.military(app);
    let kind = "army";
    return {
      render: () => root.V3.savePage(app, t("milTitle"), "military-view", data => [
        h("div", { class: "seg tabs", role: "group", "aria-label": t("milTitle"), style: "margin-bottom:1rem" },
          [["army", t("ecoTabArmy")], ["fleet", t("ecoTabFleet")]].map(([id, label]) =>
            h("button", { type: "button", class: kind === id ? "on" : null, "aria-pressed": String(kind === id), "data-key": "mil-tab-" + id,
              onclick: () => { kind = id; app.rerender(); } }, label))),
        mil.render(data, kind)]),
    };
  };
})(window);
