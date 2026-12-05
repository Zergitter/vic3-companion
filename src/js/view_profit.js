/* Reiter "Rentabilitaet" (in der Wirtschaft): Erloes, Warenkosten, Gewinn und Kasse deiner Gebaeude je Typ, Kosten der
   Regierungsgebaeude und Gebaeude mit Mangelstrafe. Die Rechnung steckt in economy.profitability (testbar ohne Oberflaeche). */
(function (root) {
  "use strict";
  const { h, icon, sortTh } = root.V3.ui;
  const { t, n, num } = root.V3.i18n;
  const eco = root.V3.economy;

  function createProfitView(app, helpers) {
    const { model } = app;
    const { money, pretty } = helpers;
    const state = { sort: { key: "perLevel", dir: 1 } };
    const pctTxt = x => num(x * 100, 0) + " %";
    const bName = id => root.V3.ui.buildingName(model, id);
    const sName = s => pretty(s.stateName) || "#" + s.state;

    function tile(label, value, sub, cls, title) {
      return h("div", { class: "fin-tile card", title: title || null }, h("small", { class: "muted" }, label),
        h("span", { class: "big " + (cls || "") }, value), sub ? h("small", { class: "muted" }, sub) : null);
    }

    /** Gebaeude mit Mangelstrafe: was fehlt, wie viel Ausstoss verloren geht. */
    function shortageCard(res) {
      if (!res.shortages.length) return null;
      const priceTxt = r => (r === null ? "" : " (" + t("profPrice", { p: (r >= 1 ? "+" : "−") + num(Math.abs(r - 1) * 100, 0) + " %" }) + ")");
      return h("section", { class: "card" },
        h("h2", {}, t("profShortTitle"), " ", h("span", { class: "count" }, res.shortages.length)),
        h("p", { class: "muted small" }, t("profShortIntro")),
        h("ul", { class: "acc-advice-list" }, res.shortages.map(s => h("li", { class: "acc-advice short", "data-state": s.state },
          model.buildings[s.type]?.icon ? icon(model.buildings[s.type].icon, 30) : h("span", { class: "acc-ic", "aria-hidden": "true" }),
          h("div", {}, h("b", {}, sName(s)), " · ", h("span", {}, bName(s.type) + " (" + t(s.levels === 1 ? "profLevel1" : "profLevels", { n: s.levels }) + ")"),
            h("p", { class: "small" }, t("profShortInputs", { list: s.inputs.map(x => (model.goods[x.good] ? n(model.goods[x.good]) : x.good) + priceTxt(x.priceRatio)).join(", ") }))),
          h("div", { class: "acc-effect" }, h("small", {}, t("profShortItem", { p: pctTxt(s.shortage) })),
            s.lost >= 1 ? h("small", {}, t("profLost", { v: money(s.lost) })) : null)))));
    }

    function typesCard(res) {
      const rows = res.rows.filter(r => !r.public && r.revenue > 0);
      if (!rows.length) return null;
      const { key, dir } = state.sort;
      rows.sort((a, b) => key === "name" ? dir * bName(a.type).localeCompare(bName(b.type)) : dir * ((a[key] ?? -Infinity) - (b[key] ?? -Infinity)));
      const onSort = s => { state.sort = s; app.rerender(); };
      const th = (k, label) => sortTh(state.sort, k, label, onSort, { prefix: "prof-sort-" });
      return h("section", { class: "card" },
        h("h2", {}, t("profTypesTitle"), " ", h("span", { class: "count" }, rows.length)),
        h("p", { class: "muted small" }, t("profTypesIntro")),
        h("div", { class: "scroll" }, h("table", { class: "eco-table prof-table" },
          h("thead", {}, h("tr", {}, th("name", t("profColBuilding")), th("sites", t("profColSites")), th("levels", t("levels")),
            th("revenue", t("profColRevenue")), th("cost", t("profColCost")), th("profit", t("profColProfit")), th("perLevel", t("profColPerLevel")),
            th("margin", t("profColMargin")), th("cashPerLevel", t("profColCash")), h("th", {}, t("profColWorst")), th("short", t("profColShort")))),
          h("tbody", {}, rows.map(r => h("tr", { "data-type": r.type },
            h("td", {}, h("span", { class: "bld-sum" }, model.buildings[r.type]?.icon ? icon(model.buildings[r.type].icon, 22) : null, bName(r.type))),
            h("td", { class: "num" }, num(r.sites, 0)),
            h("td", { class: "num" }, num(r.levels, 0)),
            h("td", { class: "num" }, money(r.revenue)),
            h("td", { class: "num" }, r.cost ? money(r.cost) : "–"),
            h("td", { class: "num" + (r.profit <= 0 ? " neg" : "") }, money(r.profit)),
            h("td", { class: "num" + (r.perLevel <= 0 ? " neg" : "") }, money(r.perLevel)),
            h("td", { class: "num" }, r.margin === null ? "–" : pctTxt(r.margin)),
            h("td", { class: "num" }, r.cashPerLevel === null ? "–" : money(r.cashPerLevel)),
            h("td", { class: "small" }, r.worst && r.sites > 1 ? sName(r.worst) + " · " + t("profPerLevelShort", { v: money(r.worst.perLevel) }) : "–"),
            h("td", { class: "num" }, r.short ? h("span", { class: "pill warn", title: t("profLost", { v: money(r.lost) }) }, num(r.short, 0)) : "–")))))));
    }

    /** Privatgebaeude ohne Warenverkauf: Herrenhaeuser, Firmensitze, Finanzviertel leben von Beteiligungen. */
    function ownersCard(res) {
      const rows = res.rows.filter(r => !r.public && !(r.revenue > 0)).sort((a, b) => b.profit - a.profit);
      if (!rows.length) return null;
      return h("section", { class: "card" },
        h("h2", {}, t("profOwnersTitle"), " ", h("span", { class: "count" }, rows.length)),
        h("p", { class: "muted small" }, t("profOwnersIntro")),
        h("div", { class: "scroll" }, h("table", { class: "eco-table prof-table" },
          h("thead", {}, h("tr", {}, h("th", {}, t("profColBuilding")), h("th", { class: "num" }, t("profColSites")), h("th", { class: "num" }, t("levels")),
            h("th", { class: "num" }, t("profColProfit")), h("th", { class: "num" }, t("profColPerLevel")))),
          h("tbody", {}, rows.map(r => h("tr", { "data-type": r.type },
            h("td", {}, bName(r.type)), h("td", { class: "num" }, num(r.sites, 0)), h("td", { class: "num" }, num(r.levels, 0)),
            h("td", { class: "num" }, money(r.profit)), h("td", { class: "num" }, money(r.perLevel))))))));
    }

    function publicCard(res) {
      const rows = res.rows.filter(r => r.public && r.profit < 0).sort((a, b) => a.profit - b.profit);
      if (!rows.length) return null;
      return h("section", { class: "card" },
        h("h2", {}, t("profPublicTitle"), " ", h("span", { class: "count" }, rows.length)),
        h("p", { class: "muted small" }, t("profPublicIntro")),
        h("div", { class: "scroll" }, h("table", { class: "eco-table prof-table" },
          h("thead", {}, h("tr", {}, h("th", {}, t("profColBuilding")), h("th", { class: "num" }, t("profColSites")), h("th", { class: "num" }, t("levels")),
            h("th", { class: "num" }, t("profColPublicCost")), h("th", { class: "num" }, t("profColPerLevel")))),
          h("tbody", {}, rows.map(r => h("tr", { "data-type": r.type },
            h("td", {}, bName(r.type)), h("td", { class: "num" }, num(r.sites, 0)), h("td", { class: "num" }, num(r.levels, 0)),
            h("td", { class: "num" }, money(-r.profit)), h("td", { class: "num" }, money(-r.perLevel))))))));
    }

    function render(data) {
      const res = eco.profitability(model, data);
      if (!res) return h("p", { class: "muted" }, t("profNoData"));
      const s = res.summary;
      const tiles = h("div", { class: "fin-tiles" },
        tile(t("profTileProfit"), money(s.profit), t("profTileProfitSub"), s.profit > 0 ? "pos" : "neg"),
        tile(t("profTileRevenue"), money(s.revenue), null),
        tile(t("profTileMargin"), s.revenue > 0 ? pctTxt(s.salesProfit / s.revenue) : "–", t("profTileMarginSub")),
        tile(t("profTileCash"), money(s.cash), t("profTileCashSub")),
        s.publicCost > 0 ? tile(t("profTilePublic"), money(s.publicCost), t("profTilePublicSub")) : null,
        tile(t("profTileShort"), s.shortages ? num(s.shortages, 0) : t("profTileShortNone"),
          s.shortages ? t("profTileShortSub", { v: money(s.lost) }) : null, s.shortages ? "neg" : "pos"));
      return h("div", { class: "profit-view" },
        h("p", { class: "muted small basis" }, t("profIntro")),
        tiles, shortageCard(res), typesCard(res), ownersCard(res), publicCard(res));
    }
    return { render };
  }
  root.V3.profitView = createProfitView;
})(window);
