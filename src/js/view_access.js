/* Reiter "Marktzugang" (in der Wirtschaft): Infrastruktur und Bedarf je Staat, dazu Empfehlungen fuer Eisenbahn, Haefen,
   Besetzung und Handelszentren. Die Rechnung steckt in economy.accessAdvice (testbar ohne Oberflaeche). */
(function (root) {
  "use strict";
  const { h, icon, fold, sortTh, goodChip } = root.V3.ui;
  const { t, n, num } = root.V3.i18n;
  const eco = root.V3.economy;

  const STATUS_ORDER = { short: 0, tight: 1, ok: 2 };
  const ADVICE_SHOWN = 8; // weitere Empfehlungen aufklappbar
  const TRADE_ICON = "t_international_trade"; // Symbol fuer Handelszentren (das Gebaeude selbst hat im Atlas kein Bild)

  function createAccessView(app, helpers) {
    const { model, store } = app;
    const { money, pretty } = helpers;
    const state = { query: "", onlyIssues: false, sort: { key: "status", dir: 1 } };
    const pctTxt = x => num(x * 100, 0) + " %";
    const bName = id => (model.buildings[id] ? n(model.buildings[id]) : pretty(id));
    const mName = pm => (model.methods[pm] ? n(model.methods[pm]) : pretty(pm));
    const levelsTxt = k => t(k === 1 ? "accLevel1" : "accLevels", { n: k });
    const sName = s => pretty(s.stateName) || "#" + s.state;
    const tcPerLevel = () => Math.max(0, ...Object.values(model.methods).map(m => m.tradeCapacity || 0));

    function tile(label, value, sub, cls, title) {
      return h("div", { class: "fin-tile card", title: title || null }, h("small", { class: "muted" }, label),
        h("span", { class: "big " + (cls || "") }, value), sub ? h("small", { class: "muted" }, sub) : null);
    }
    function bar(share, status, title) {
      return h("span", { class: "acc-bar " + status, title: title || pctTxt(share) }, h("span", { style: "width:" + Math.min(100, share * 100).toFixed(1) + "%" }));
    }

    /** Eine Empfehlung: Symbol, Staat und Massnahme, Begruendung, Wirkung rechts. */
    function adviceItem(a) {
      let ic = null, what, detail, label = sName(a), effect = [];
      const extra = [];
      const staffHint = st => st ? t("accStaffHint", { building: bName(st.building), staffed: num(st.staffed, 1), levels: num(st.levels, 0), adds: num(st.adds, 1) }) : null;
      const gain = () => [t("accEffect", { from: pctTxt(a.access), to: pctTxt(a.accessAfter) }), a.regain >= 1 ? t("accRegain", { v: money(a.regain) }) : null];
      if (a.kind === "build") {
        ic = model.buildings[a.building]?.icon;
        what = bName(a.building) + " " + levelsTxt(a.levels);
        detail = t("accBuildDetail", { missing: num(a.deficit, 1), pm: mName(a.pm), per: num(a.perLevel, 0) });
        effect = gain();
        if (a.alt) extra.push(t("accAlt", { building: bName(a.alt.building), levels: levelsTxt(a.alt.levels), per: num(a.alt.perLevel, 0) }));
        extra.push(staffHint(a.staff));
      } else if (a.kind === "staff") {
        ic = model.buildings[a.building]?.icon;
        what = t("accStaffTitle", { building: bName(a.building) });
        detail = t("accStaffDetail", { staffed: num(a.staffed, 1), levels: num(a.levels, 0), adds: num(a.adds, 1) }) + (a.accessAfter >= 0.999 ? " " + t("accStaffCovers") : "");
        effect = gain();
        if (a.alt) extra.push(t("accAltBuild", { building: bName(a.alt.building), levels: levelsTxt(a.alt.levels), per: num(a.alt.perLevel, 0) }));
      } else if (a.kind === "research") {
        ic = model.buildings[a.building]?.icon;
        what = t("accResearchTitle", { building: bName(a.building) });
        detail = t("accResearchDetail", { missing: num(a.deficit, 1), techs: a.missing.map(x => (model.techs[x] ? n(model.techs[x]) : pretty(x))).join(", "),
          pm: mName(a.pm), per: num(a.perLevel, 0) });
      } else if (a.kind === "buffer") {
        what = t("accBufferTitle");
        detail = t("accBufferDetail", { headroom: num(a.headroom, 1), p: pctTxt(a.util) });
        if (a.option) { ic = model.buildings[a.option.building]?.icon; extra.push(t("accBufferOption", { building: bName(a.option.building), levels: levelsTxt(a.option.levels), per: num(a.option.perLevel, 0) })); }
        extra.push(staffHint(a.staff));
      } else if (a.kind === "tcFull") {
        const names = a.states.map(sName);
        label = names.slice(0, 3).join(", ") + (names.length > 3 ? " " + t("accAndMore", { n: names.length - 3 }) : "");
        what = t("accTcFullTitle");
        detail = t(a.states.length === 1 ? "accTcFullDetail1" : "accTcFullDetail", { n: a.states.length, used: num(a.used, 0), cap: num(a.cap, 0), per: num(tcPerLevel(), 0) });
      } else if (a.kind === "tcNew") {
        what = t("accTcNewTitle");
        detail = t("accTcNewDetail", { per: num(tcPerLevel(), 0) });
      } else if (a.kind === "tcStaff") {
        what = t("accTcStaffTitle");
        detail = t("accTcStaffDetail", { p: num(a.staffShare * 100, 0) });
      }
      const cls = a.kind.startsWith("tc") ? "tc" : a.status;
      return h("li", { class: "acc-advice " + cls, "data-kind": a.kind },
        (ic || a.kind.startsWith("tc")) ? icon(ic || TRADE_ICON, 30) : h("span", { class: "acc-ic", "aria-hidden": "true" }),
        h("div", {}, h("b", {}, label), " · ", h("span", {}, what), h("p", { class: "small" }, detail), extra.filter(Boolean).map(x => h("p", { class: "small muted" }, x))),
        effect.some(Boolean) ? h("div", { class: "acc-effect" }, effect.filter(Boolean).map(x => h("small", {}, x))) : null);
    }

    /** Kurzform der Empfehlung fuer die Tabelle. */
    function shortAdvice(s) {
      const a = s.advice.find(x => x.kind === "build") || s.advice[0];
      if (!a) return "–";
      if (a.kind === "build") return bName(a.building) + " " + levelsTxt(a.levels);
      if (a.kind === "staff") return t("accStaffShort");
      if (a.kind === "research") return t("accResearchTitle", { building: bName(a.building) });
      return t("accBufferShort", { headroom: num(a.headroom, 1) });
    }

    function statesCard(res) {
      const q = fold(state.query.trim());
      const rows = res.states.filter(s => (!state.onlyIssues || s.status !== "ok") && (!q || fold(sName(s)).includes(q)));
      const { key, dir } = state.sort;
      rows.sort((a, b) => key === "status" ? STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || b.offMarket - a.offMarket || b.util - a.util
        : key === "name" ? dir * sName(a).localeCompare(sName(b)) : dir * ((a[key] ?? 0) - (b[key] ?? 0)));
      const onSort = s => { state.sort = s; app.rerender(); };
      const th = (k, label) => sortTh(state.sort, k, label, onSort, { prefix: "acc-sort-" });
      const infraCell = s => Object.entries(s.infraB).map(([id, e]) => bName(id) + " " + num(e.levels, 0)
        + (e.staffed < e.levels - 0.05 ? " (" + t("accStaffedShort", { p: num(100 * e.staffed / e.levels, 0) }) + ")" : "")).join(" · ") || "–";
      return h("section", { class: "card" },
        h("div", { class: "fin-tools" }, h("h2", {}, t("accStatesTitle"), " ", h("span", { class: "count" }, res.states.length)),
          h("div", { class: "toolbar", style: "margin:0" },
            h("input", { type: "search", placeholder: t("accSearch"), value: state.query, "data-key": "acc-search", "aria-label": t("accSearch"),
              oninput: e => { state.query = e.target.value; app.rerender(); } }),
            h("label", { class: "check" }, h("input", { type: "checkbox", checked: state.onlyIssues, "data-key": "acc-issues",
              onchange: e => { state.onlyIssues = e.target.checked; app.rerender(); } }), t("accOnlyIssues")))),
        rows.length ? h("div", { class: "scroll" }, h("table", { class: "eco-table acc-table" },
          h("thead", {}, h("tr", {}, th("name", t("bldState")), th("infra", t("accColInfra")), th("usage", t("accColUsage")),
            th("util", t("accColUtil")), th("access", t("accColAccess")), h("th", {}, t("accColBuildings")), th("offMarket", t("accColOff")), h("th", {}, t("accColAdvice")))),
          h("tbody", {}, rows.map(s => h("tr", { class: s.status, "data-state": s.state },
            h("td", {}, sName(s)),
            h("td", { class: "num" }, num(s.infra, 1)),
            h("td", { class: "num" }, num(s.usage, 1)),
            h("td", { class: "num nowrap" }, s.usage > 0 ? [bar(Math.min(1, s.util), s.status, t("accUtilTitle", { p: pctTxt(s.util), headroom: num(s.headroom, 1) })), pctTxt(s.util)] : "–"),
            h("td", { class: "num" + (s.access < 1 ? " neg" : "") }, pctTxt(s.access)),
            h("td", { class: "small" }, infraCell(s)),
            h("td", { class: "num" }, s.offMarket >= 1 ? money(s.offMarket) : "–"),
            h("td", { class: "small" }, shortAdvice(s))))))) : h("p", { class: "muted" }, t("accNoMatch")));
    }

    function tradeCentersCard(res) {
      if (!res.tradeCenters.length && !res.tradeCapacity) return null;
      const chips = list => list.length ? h("div", { class: "flow" }, list.map(x => goodChip(model, x.good, Math.abs(x.q)))) : "–";
      const note = tc => tc.advice ? h("span", { class: "pill" + (tc.advice === "idle" ? "" : " warn") }, t({ full: "accTcFull", idle: "accTcIdle", staff: "accTcStaff" }[tc.advice])) : "–";
      return h("section", { class: "card" },
        h("h2", {}, t("accTcTitle"), " ", h("span", { class: "count" }, res.tradeCenters.filter(x => x.levels > 0).length)),
        h("p", { class: "muted small" }, t("accTcIntro")),
        res.tradeCenters.length ? h("div", { class: "scroll" }, h("table", { class: "eco-table acc-table" },
          h("thead", {}, h("tr", {}, h("th", {}, t("bldState")), h("th", { class: "num" }, t("accColLevels")), h("th", {}, t("accColCapacity")),
            h("th", {}, t("accColImports")), h("th", {}, t("accColExports")), h("th", {}, t("accColNote")))),
          h("tbody", {}, res.tradeCenters.map(tc => h("tr", { "data-state": tc.state },
            h("td", {}, sName(tc)),
            h("td", { class: "num nowrap" }, num(tc.levels, 0) + (tc.levels && tc.staffShare < 0.995 ? " (" + t("accStaffedShort", { p: num(tc.staffShare * 100, 0) }) + ")" : "")),
            h("td", { class: "nowrap" }, tc.cap ? [bar(Math.min(1, tc.util), tc.util >= 0.98 ? "short" : tc.util >= 0.9 ? "tight" : "ok"), num(tc.used, 0) + " / " + num(tc.cap, 0)] : "–"),
            h("td", {}, chips(tc.imports)), h("td", {}, chips(tc.exports)), h("td", {}, note(tc))))))) : h("p", { class: "muted" }, t("accNoTc")));
    }

    function render(data) {
      const res = eco.accessAdvice(model, data, store.profile.research, { laws: store.profile.laws });
      if (!res) return h("p", { class: "muted" }, t("accNoData"));
      const s = res.summary;
      const infraSum = res.states.reduce((a, x) => a + x.infra, 0), usageSum = res.states.reduce((a, x) => a + x.usage, 0);
      const fullTc = res.tradeCenters.filter(x => x.advice === "full").length;
      const tiles = h("div", { class: "fin-tiles" },
        tile(t("accTileAccess"), pctTxt(s.access), t("accTileAccessSub", { i: num(infraSum, 0), u: num(usageSum, 0) }), s.access < 1 ? "neg" : "pos", t("accTileAccessTitle")),
        tile(t("accTileShort"), t("accOf", { n: s.short, m: s.owned }), s.short ? null : t("accAllFull"), s.short ? "neg" : "pos"),
        tile(t("accTileTight"), num(s.tight, 0), t("accTileTightSub", { p: pctTxt(res.tightAt) })),
        tile(t("accTileMissing"), num(s.missing, 1), null, s.missing > 0 ? "neg" : null),
        tile(t("accTileOff"), s.offMarket >= 1 ? money(s.offMarket) : "–", t("accTileOffSub"), s.offMarket >= 1 ? "neg" : null, t("accTileOffTitle")),
        res.tradeCapacity ? tile(t("accTileTc"), num(s.tradeCenters, 0), fullTc ? t("accTileTcSub", { n: fullTc }) : null) : null);
      const list = res.advice;
      const adviceCard = h("section", { class: "card" },
        h("h2", {}, t("accAdviceTitle"), " ", h("span", { class: "count" }, list.length)),
        list.length ? [h("ul", { class: "acc-advice-list" }, list.slice(0, ADVICE_SHOWN).map(adviceItem)),
          list.length > ADVICE_SHOWN ? h("details", {}, h("summary", {}, t("accMore", { n: list.length - ADVICE_SHOWN })),
            h("ul", { class: "acc-advice-list" }, list.slice(ADVICE_SHOWN).map(adviceItem))) : null]
          : h("p", { class: "pos" }, t("accNone")),
        h("p", { class: "muted small" }, t("accNote")));
      return h("div", { class: "access-view" },
        h("p", { class: "muted small basis" }, t("accIntro")),
        tiles, adviceCard, statesCard(res), tradeCentersCard(res));
    }
    return { render };
  }
  root.V3.accessView = createAccessView;
})(window);
