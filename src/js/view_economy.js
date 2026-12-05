/* Ansicht "Wirtschaft": Engpaesse, Ueberschuesse, bessere Verfahren und ein Ausgleichsplan – aus dem Spielstand. */
(function (root) {
  "use strict";
  const { h, icon, goodChip, toast, fold, countryName, sortTh } = root.V3.ui;
  const { t, n, num, pct } = root.V3.i18n;
  const { solve } = root.V3.solver;
  const eco = root.V3.economy;
  const { newProfile } = root.V3.store;

  function createEconomyView(app) {
    const { model, store } = app;

    let tab = "overview";
    let scope = "country"; // Engpaesse fuer dein Land oder deinen ganzen Markt
    let query = "";
    let onlyProduction = true;
    const pretty = root.V3.ui.prettyKey;
    const bName = type => root.V3.ui.buildingName(model, type);
    const mName = pm => (model.methods[pm] ? n(model.methods[pm]) : pretty(pm));
    // Verfahren in der Reihenfolge der Gruppen anzeigen (wie im Spiel), unbekannte am Ende.
    const ordered = (type, pms) => {
      const b = model.buildings[type];
      if (!b) return pms;
      const order = b.groups.flatMap(g => g.methods);
      return pms.slice().sort((x, y) => (order.indexOf(x) + 1 || 999) - (order.indexOf(y) + 1 || 999));
    };

    function mainGood(b) {
      const e = Object.entries(b.output || {}).sort((x, y) => y[1] - x[1])[0];
      return e ? e[0] : null;
    }

    function buildingsSection(data, ups) {
      const all = data.buildings || [];
      if (!all.length) return h("p", { class: "muted" }, t("bldReload"));
      const q = query.trim().toLowerCase();
      const list = all.filter(b => (!onlyProduction || model.buildings[b.type])
        && (!q || bName(b.type).toLowerCase().includes(q) || pretty(b.stateName).toLowerCase().includes(q)));
      const groups = new Map();
      for (const b of list) {
        if (!groups.has(b.type)) groups.set(b.type, []);
        groups.get(b.type).push(b);
      }
      const upgradable = new Set(ups.map(u => u.building));
      // Marktzugang unter 100 %: nur dieser Anteil von Kauf und Verkauf erreicht den Markt
      const accessOf = Object.fromEntries((data.access?.states || []).map(s => [s.state, s.access]));
      const accessPill = st => accessOf[st] === undefined ? null : h("span", { class: "pill warn", title: t("bldAccessTitle", { p: num(accessOf[st] * 100, 0) }) },
        t("bldAccess", { p: num(accessOf[st] * 100, 0) }));
      // Mangel an Eingangswaren: Ausstoss um diesen Anteil gesenkt
      const shortPill = b => (b.shortage > 0 ? h("span", { class: "pill warn", title: t("bldShortTitle", { p: num(b.shortage * 100, 0) + " %" }) },
        t("bldShort", { p: num(b.shortage * 100, 0) + " %" })) : null);
      const hasProfit = all.some(b => b.profit !== null && b.profit !== undefined);
      const sorted = [...groups].map(([type, items]) => {
        const levels = items.reduce((s, b) => s + b.levels, 0);
        const staffedKnown = items.every(b => b.staffed !== null);
        const staffed = items.reduce((s, b) => s + (b.staffed || 0), 0);
        const out = {};
        for (const b of items) for (const [g, v] of Object.entries(b.output || {})) out[g] = (out[g] || 0) + v;
        const votes = {};
        for (const b of items) { const k = b.pms.slice().sort().join("|"); votes[k] = (votes[k] || 0) + b.levels; }
        const typical = Object.entries(votes).sort((a, b) => b[1] - a[1])[0]?.[0] || "";
        const profit = items.reduce((s, b) => s + (b.profit || 0), 0);
        return { type, items: items.sort((a, b) => b.levels - a.levels), levels, staffed, staffedKnown, out, typical, profit };
      }).sort((a, b) => b.levels - a.levels);

      const staffCell = b => {
        if (b.staffed === null) return "–";
        const share = b.levels ? b.staffed / b.levels : 0;
        return h("span", { class: share < 0.75 ? "neg" : null }, num(b.staffed, 1) + " / " + num(b.levels, 0) + " · " + num(share * 100, 0) + " %");
      };
      return h("div", {},
        h("div", { class: "toolbar" },
          h("input", { type: "search", placeholder: t("bldSearch"), value: query, "data-key": "bld-search", "aria-label": t("bldSearch"),
            style: "max-width:22rem", oninput: e => { query = e.target.value; app.rerender(); } }),
          h("label", { class: "check" }, h("input", { type: "checkbox", checked: onlyProduction, "data-key": "bld-prod",
            onchange: e => { onlyProduction = e.target.checked; app.rerender(); } }), t("bldOnlyProduction")),
          h("span", { class: "pill" }, t("bldCount", { n: list.length, types: sorted.length }))),
        h("p", { class: "muted small" }, t("bldIntro")),
        sorted.map(g => h("details", { class: "card bld-group" },
          h("summary", {},
            h("span", { class: "bld-sum" }, icon(model.buildings[g.type]?.icon, 34),
              h("b", {}, bName(g.type)),
              h("small", { class: "muted" }, t("bldSites", { n: g.items.length }) + " · " + num(g.levels, 0) + " " + t("levels")),
              g.staffedKnown && g.levels ? h("small", { class: g.staffed / g.levels < 0.75 ? "neg" : "muted" }, t("bldStaffedShort", { p: num(100 * g.staffed / g.levels, 0) })) : null,
              data.bonus?.[g.type] && Math.abs(data.bonus[g.type].pct) >= 0.5 ? h("span", { class: "pill", title: t("bldBonusTitle") },
                t("bldBonus", { p: pct(data.bonus[g.type].pct / 100) })
                + (data.bonus[g.type].max - data.bonus[g.type].min >= 1 ? " (" + num(data.bonus[g.type].min + 0, 0) + "…" + num(data.bonus[g.type].max + 0, 0) + " %)" : "")) : null,
              upgradable.has(g.type) ? h("span", { class: "pill warn" }, t("bldUpgrade")) : null,
              hasProfit ? h("small", { class: g.profit < 0 ? "neg" : "muted", title: t("bldProfitTitle") }, t("bldGroupProfit", { v: money(g.profit) })) : null,
              g.items.some(b => b.shortage > 0) ? h("span", { class: "pill warn" }, t("bldShortGroup", { n: g.items.filter(b => b.shortage > 0).length })) : null),
            h("span", { class: "bld-out" }, Object.entries(g.out).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([good, v]) =>
              model.goods[good] ? goodChip(model, good, v) : null))),
          h("p", { class: "muted small" }, t("bldTypical"), " ", ordered(g.type, g.typical.split("|").filter(Boolean)).map(mName).join(" · ")),
          h("div", { class: "scroll" }, h("table", { class: "eco-table" },
            h("thead", {}, h("tr", {}, h("th", {}, t("bldState")), h("th", { class: "num" }, t("levels")), h("th", {}, t("bldStaffed")),
              h("th", { class: "num" }, t("throughput")), hasProfit ? h("th", { class: "num", title: t("bldProfitTitle") }, t("bldProfit")) : null,
              h("th", {}, t("methods")), h("th", {}, t("bldIO")))),
            h("tbody", {}, g.items.map(b => {
              const diff = b.pms.slice().sort().join("|") !== g.typical;
              return h("tr", { class: diff ? "diff" : null },
                h("td", {}, pretty(b.stateName) || "#" + b.state, accessPill(b.state), shortPill(b)),
                h("td", { class: "num" }, num(b.levels, 0)),
                h("td", { class: "nowrap" }, staffCell(b)),
                h("td", { class: "num" }, b.throughput === null ? "–" : pct(b.throughput - 1)),
                hasProfit ? h("td", { class: "num" + (b.profit < 0 ? " neg" : "") }, b.profit === null || b.profit === undefined ? "–" : money(b.profit)) : null,
                h("td", { class: "small" }, ordered(b.type, b.pms).map(mName).join(" · "), diff ? h("span", { class: "pill warn", title: t("bldDiffTitle") }, t("bldDiff")) : null),
                h("td", {}, h("div", { class: "flow" },
                  Object.entries(b.input || {}).filter(([gd]) => model.goods[gd]).map(([gd, v]) => goodChip(model, gd, v)),
                  Object.keys(b.output || {}).length ? h("span", { class: "arrow" }, "→") : null,
                  Object.entries(b.output || {}).filter(([gd]) => model.goods[gd]).map(([gd, v]) => goodChip(model, gd, v)))));
            })))))));
    }

    let worldAll = false;
    let finSort = { key: "gdp", dir: -1 }, finQuery = "";
    const exchange = root.V3.exchange(app);
    const access = root.V3.accessView(app, { money: v => money(v), pretty });
    const profit = root.V3.profitView(app, { money: v => money(v), pretty });
    /** Geldbetraege kompakt: £7,73 Mio, £54,9 Tsd (EN: £7.73 M, £54.9 k). */
    function money(v) {
      if (v === null || v === undefined || !Number.isFinite(v)) return "–";
      const a = Math.abs(v);
      const [d, u] = a >= 1e9 ? [1e9, t("unitBn")] : a >= 1e6 ? [1e6, t("unitM")] : a >= 1e3 ? [1e3, t("unitK")] : [1, ""];
      const x = a / d;
      return (v < 0 ? "−" : "") + "£" + num(x, d > 1 ? (x < 10 ? 2 : x < 100 ? 1 : 0) : 0) + (u ? " " + u : "");
    }

    /** Staatsfinanzen: eigenes Land als Kennzahlen, darunter alle Laender (sortier- und durchsuchbar). */
    function financeSection(data) {
      const list = data.finance;
      if (!list) return h("p", { class: "muted" }, data.world ? t("finReload") : t("bldReload"));
      if (!list.length) return h("p", { class: "muted" }, t("finNoData"));
      const own = list.find(f => f.tag === data.country);
      const byGdp = list.filter(f => f.gdp > 0).sort((a, b) => b.gdp - a.gdp);
      const members = new Set(data.world?.marketMembers || []);
      const tile = (label, value, sub, cls) => h("div", { class: "fin-tile card" }, h("small", { class: "muted" }, label),
        h("span", { class: "big " + (cls || "") }, value), sub ? h("small", { class: "muted" }, sub) : null);
      let tiles = null;
      if (own) {
        const ofGdp = v => (own.gdp ? t("finOfGdp", { p: num(100 * v / own.gdp, 1) + " %" }) : null);
        let outlook = null;
        if (own.balance !== null) {
          if (own.balance < 0 && own.reserves > 0) {
            const weeks = Math.floor(own.reserves / -own.balance);
            outlook = t("finLasts", { weeks: num(weeks, 0), years: num(weeks / 52, 1) });
          } else if (own.balance < 0) outlook = t("finDebtGrows", { v: money(-own.balance) });
          else if (own.debt > 0) outlook = t("finDebtFree", { weeks: num(Math.ceil(own.debt / Math.max(1, own.balance)), 0) });
          else outlook = t("finSurplus");
        }
        tiles = h("div", { class: "fin-tiles" },
          own.debt > 0 ? tile(t("finDebt"), money(own.debt), ofGdp(own.debt), "neg") : tile(t("finReserves"), money(own.reserves), ofGdp(own.reserves)),
          tile(t("finGdp"), money(own.gdp), [byGdp.includes(own) ? t("finRank", { rank: byGdp.indexOf(own) + 1, n: byGdp.length }) : null,
            own.gdpChange !== null && own.gdpChange !== undefined && own.gdp > own.gdpChange
              ? t("finGdpYear", { v: (own.gdpChange >= 0 ? "+" : "") + money(own.gdpChange), p: (own.gdpChange >= 0 ? "+" : "−") + num(Math.abs(100 * own.gdpChange / (own.gdp - own.gdpChange)), 1) + " %" }) : null]
            .filter(Boolean).join(" · ") || null),
          tile(t("finIncome"), money(own.income)),
          tile(t("finExpenses"), money(own.expenses)),
          tile(t("finBalance"), (own.balance > 0 ? "+" : "") + money(own.balance), outlook, own.balance < 0 ? "neg" : "pos"),
          own.credit ? tile(t("finCredit"), money(own.credit), own.debt > 0 ? t("finCreditUsed", { p: num(100 * own.debt / own.credit, 0) + " %" }) : null,
            own.debt > own.credit ? "neg" : "") : null);
      }
      // Haushalt aufgeschluesselt: Plaetze der Wochenlisten (16 Einnahmen, 22 Ausgaben). Belegung am 1.15.3-Klartext-Save
      // geprueft (benannte Posten der Staatsgebaeude = Platzwerte); mit * markierte Plaetze stammen aus Garibaldi (1.13).
      const budget = own && (own.incomeItems || own.expenseItems) ? (() => {
        const SURE = { in: new Set([1, 2, 3, 4, 8, 9, 10]), ex: new Set([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) };
        const side = (items, key, cls) => {
          const labels = t(key).split("|");
          const rowsB = (items || []).map((v, i) => ({ i, v })).filter(x => x.v).sort((a, b) => b.v - a.v);
          const max = Math.max(1, ...rowsB.map(x => x.v));
          const sideKey = key === "finIncomeItems" ? "in" : "ex";
          return h("div", {}, h("h3", {}, t(key === "finIncomeItems" ? "finIncome" : "finExpenses")),
            rowsB.length ? h("table", { class: "eco-table fin-items" }, h("tbody", {}, rowsB.map(x => h("tr", { "data-slot": sideKey + x.i },
              h("td", {}, (labels[x.i] || "#" + x.i) + (SURE[sideKey].has(x.i) ? "" : " *")),
              h("td", { class: "num" }, money(x.v)),
              h("td", { class: "fin-bar-cell" }, h("span", { class: "fin-bar " + cls, style: "width:" + Math.max(2, 100 * x.v / max) + "%" })))))) : h("p", { class: "muted" }, "–"));
        };
        return h("section", { class: "card fin-budget" }, h("h2", {}, t("finBudget")),
          h("div", { class: "fin-budget-grid" }, side(own.incomeItems, "finIncomeItems", "pos"), side(own.expenseItems, "finExpenseItems", "neg")),
          h("p", { class: "muted small" }, t("finBudgetNote")));
      })() : null;
      const q = fold(finQuery.trim());
      const rows = list.filter(f => !q || fold(f.tag).includes(q) || fold(cName(f.tag)).includes(q))
        .sort((a, b) => {
          if (finSort.key === "name") return finSort.dir * cName(a.tag).localeCompare(cName(b.tag));
          return finSort.dir * ((a[finSort.key] ?? -Infinity) - (b[finSort.key] ?? -Infinity));
        });
      const cols = [["name", t("finCountry")], ["gdp", t("finGdp")], ["reserves", t("finReserves")], ["debt", t("finDebt")],
        ["income", t("finIncome")], ["expenses", t("finExpenses")], ["balance", t("finBalance")]];
      const th = ([key, label]) => sortTh(finSort, key, label, s => { finSort = s; app.rerender(); }, { prefix: "fin-sort-" });
      const swatch = tag => { const c = model.data.countries[tag]?.color || store.state.countryColors?.[tag];
        return h("span", { class: "swatch", style: Array.isArray(c) ? "background:rgb(" + c.join(" ") + ")" : null, "aria-hidden": "true" }); };
      return h("div", {},
        h("p", { class: "muted small basis" }, t("finIntro")),
        tiles,
        budget,
        h("section", { class: "card" },
          h("div", { class: "fin-tools" }, h("h2", {}, t("finAll", { n: list.length })),
            h("input", { type: "search", placeholder: t("countrySearch"), value: finQuery, "data-key": "fin-search", "aria-label": t("countrySearch"),
              oninput: e => { finQuery = e.target.value; app.rerender(); } })),
          h("div", { class: "scroll" }, h("table", { class: "eco-table fin" },
            h("thead", {}, h("tr", {}, cols.map(th))),
            h("tbody", {}, rows.map(f => h("tr", { class: f.tag === data.country ? "own" : null, "data-tag": f.tag },
              h("td", {}, h("span", { class: "c-name" }, swatch(f.tag), cName(f.tag), h("small", { class: "muted" }, " " + f.tag),
                f.tag === data.country ? h("span", { class: "pill c-badge" }, t("finYou")) : members.has(f.tag) ? h("span", { class: "pill c-badge" }, t("finMarket")) : null)),
              h("td", { class: "num" }, money(f.gdp)),
              h("td", { class: "num" }, f.reserves ? money(f.reserves) : "–"),
              h("td", { class: "num" + (f.debt ? " neg" : "") }, f.debt ? money(f.debt) : "–"),
              h("td", { class: "num" }, money(f.income)),
              h("td", { class: "num" }, money(f.expenses)),
              h("td", { class: "num " + (f.balance < 0 ? "neg" : f.balance > 0 ? "pos" : "") }, (f.balance > 0 ? "+" : "") + money(f.balance)))))))));
    }
    const cName = tag => countryName(model, tag);
    const sign = v => (v > 0 ? "+" : "") + num(v, 0);

    /** Weltmarkt: Gebaeudebilanz aller Laender, dein Markt und wer Ueberschuss bzw. Engpass hat. */
    function worldSection(data) {
      const w = data.world;
      if (!w) return h("p", { class: "muted" }, t("bldReload"));
      // Verbrauch = Gebaeude + Bevoelkerung (abschaltbar wie in der Uebersicht); dein Markt zusaetzlich mit Handel (+ Einfuhr)
      const pops = store.profile.plan.usePops !== false && Object.values(w.goods).some(s => s.wpop !== undefined);
      const trade = Object.values(w.goods).some(s => s.mtrade);
      const rows = Object.entries(w.goods)
        .map(([g, s]) => {
          const wcons = s.wc + (pops ? s.wpop || 0 : 0), mcons = s.mc + (pops ? s.mpop || 0 : 0), mt = -(s.mtrade || 0);
          return { g, ...s, wcons, mcons, mt, wn: s.wp - wcons, mn: s.mp - mcons + mt };
        })
        .filter(r => model.goods[r.g] && (worldAll || r.wcons > 0))
        .sort((a, b) => a.wn / Math.max(1, a.wcons) - b.wn / Math.max(1, b.wcons));
      const own = data.produced || {};
      const countryList = list => h("div", { class: "flow" }, list.slice(0, 3).map(([tag, v]) =>
        h("span", { class: "chip", title: cName(tag) }, h("span", {}, tag), h("b", { class: v < 0 ? "neg" : "pos" }, sign(v)))));
      return h("div", {},
        h("p", { class: "muted small basis" }, t("worldIntro", { n: w.countries }) + (data.access ? " " + t("worldAccess") : "")),
        w.marketMembers?.length ? h("p", {}, h("b", {}, t("worldMarket")), " ", w.marketMembers.map(cName).join(", ")) : null,
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: worldAll, "data-key": "world-all",
          onchange: e => { worldAll = e.target.checked; app.rerender(); } }), t("worldAll")),
        h("div", { class: "scroll card" }, h("table", { class: "eco-table world" },
          h("thead", {},
            h("tr", {}, h("th", {}, ""), h("th", { colspan: 3, class: "grp" }, t("worldWorld")), h("th", { colspan: trade ? 4 : 3, class: "grp" }, t("worldYourMarket")),
              h("th", { colspan: 2, class: "grp" }, ""), h("th", { colspan: 2, class: "grp" }, t("worldWho"))),
            h("tr", {}, h("th", {}, t("good")),
              h("th", { class: "num" }, t("ecoProduced")), h("th", { class: "num", title: pops ? t("worldConsPopsTitle") : null }, t(pops ? "worldConsumed" : "ecoConsumed")), h("th", { class: "num" }, t("worldBalance")),
              h("th", { class: "num" }, t("ecoProduced")), h("th", { class: "num", title: pops ? t("worldConsPopsTitle") : null }, t(pops ? "worldConsumed" : "ecoConsumed")),
              trade ? h("th", { class: "num", title: t("tradeColTitle") }, t("tradeCol")) : null, h("th", { class: "num" }, t("worldBalance")),
              h("th", { class: "num" }, t("worldShare")), h("th", { class: "num" }, t("price")), h("th", {}, t("worldSurplus")), h("th", {}, t("worldShortage")))),
          h("tbody", {}, rows.map(r => h("tr", {},
            h("td", {}, goodChip(model, r.g, undefined)),
            h("td", { class: "num" }, num(r.wp, 0)), h("td", { class: "num" }, num(r.wcons, 0)),
            h("td", { class: "num " + (r.wn < 0 ? "neg" : "pos") }, sign(r.wn)),
            h("td", { class: "num" }, num(r.mp, 0)), h("td", { class: "num" }, num(r.mcons, 0)),
            trade ? h("td", { class: "num muted" }, r.mt ? sign(r.mt) : "–") : null,
            h("td", { class: "num " + (r.mn < 0 ? "neg" : "pos") }, sign(r.mn)),
            h("td", { class: "num" }, r.wp ? num(100 * (own[r.g] || 0) / r.wp, 1) + " %" : "–"),
            priceCell(r.g),
            h("td", {}, countryList(r.surplus)), h("td", {}, countryList(r.shortage))))))));
    }

    function bar(coverage) {
      const w = Math.max(0, Math.min(1, coverage ?? 0)) * 100;
      return h("span", { class: "bar", title: coverage === null ? "" : pct(coverage - 1) },
        h("span", { style: `width:${w.toFixed(1)}%` }));
    }

    /** Preise auf drei Ebenen: Markt (dein Markt laut Save), Welt; mit Abweichung zum Grundpreis. */
    function priceCell(good) {
      const w = store.profile.economy?.world?.goods?.[good];
      const price = w?.price ?? w?.worldPrice;
      const base = model.goods[good]?.cost;
      if (!price || !base) return h("td", { class: "num muted" }, "–");
      const d = price / base - 1;
      return h("td", { class: "num nowrap", title: t("priceTitle", { base: num(base, 0) }) + (w?.price ? "" : " · " + t("priceWorld"))
        + (w?.price && w.priceSource === "estimate" ? " · " + t("priceEstimated") : "")
        + (w?.worldPrice ? " · " + t("priceWorldAvg", { p: num(w.worldPrice, 1) }) : "") },
        "£" + num(price, 1), " ", h("small", { class: d > 0.2 ? "neg" : d < -0.2 ? "pos" : "muted" }, pct(d)));
    }

    function balanceTable(rows, kind, flows) {
      return h("table", { class: "eco-table" },
        h("thead", {}, h("tr", {},
          h("th", {}, t("good")), h("th", { class: "num" }, t("ecoProduced")), h("th", { class: "num" }, t("ecoConsumed")),
          flows?.pop ? h("th", { class: "num", title: t("popColTitle") }, t("popCol")) : null,
          flows?.trade ? h("th", { class: "num", title: t("tradeColTitle") }, t("tradeCol")) : null,
          h("th", { class: "num" }, kind === "deficit" ? t("ecoGap") : t("ecoSurplus")), h("th", {}, t("ecoCoverage")), h("th", { class: "num" }, t("price")),
          kind === "deficit" ? h("th", {}, h("span", { class: "sr" }, t("balanceDeficit"))) : null)),
        h("tbody", {}, rows.map(r => h("tr", {},
          h("td", {}, goodChip(model, r.good, undefined)),
          h("td", { class: "num" }, num(r.produced, 0)),
          h("td", { class: "num" }, num(flows?.pop ? r.buildings : r.consumed, 0)),
          flows?.pop ? h("td", { class: "num muted", title: t("popColTitle") }, r.pop ? "≈ " + num(r.pop, 0) : "–") : null,
          flows?.trade ? h("td", { class: "num muted", title: t("tradeColTitle") }, r.trade ? (flows.tradeSource === "save" ? "" : "≈ ") + (r.trade > 0 ? "+" : "") + num(r.trade, 0) : "–") : null,
          h("td", { class: "num " + (kind === "deficit" ? "neg" : "pos") }, (r.net > 0 ? "+" : "") + num(r.net, 0)),
          h("td", {}, bar(r.coverage), " ", h("small", { class: "muted" }, r.coverage === null ? "" : num(r.coverage * 100, 0) + " %")),
          priceCell(r.good),
          kind === "deficit" ? h("td", {}, deficitButton(r.good, flows)) : null))));
    }

    /** Engpass als Ziel in den aktiven Plan uebernehmen (aufgerundet) und zum Planer springen. */
    function deficitButton(good, flows) {
      const d = eco.deficitOf(flows || store.profile.economy, good);
      if (!d || !(model.producers[good] || []).length) return null;
      return h("button", { type: "button", class: "ghost small", "data-key": "deficit-" + good, title: t("balanceDeficitTitle", { n: num(d, 0) }),
        onclick: () => {
          store.updatePlan(p => {
            const tg = p.targets.find(x => x.good === good);
            if (tg) { tg.amount = d; tg.deficit = true; } else p.targets.push({ good, amount: d, deficit: true });
          });
          location.hash = "#/planer";
          toast(t("deficitAdded", { good: n(model.goods[good]), n: num(d, 0) }));
          // erst nach dem Neuzeichnen des Planers hinscrollen; fehlt die Zeile, nicht weiter navigieren
          setTimeout(() => { if (document.getElementById("row-" + good)) app.focusRow(good, true); }, 200);
        } }, t("balanceDeficit"));
    }

    function openBalancePlan(profile, plan) {
      const name = t("balancePlanName", { name: profile.name });
      let target = Object.values(store.state.profiles).find(p => p.balanceOf === profile.id);
      if (!target) target = store.add(newProfile(name, { country: profile.country, balanceOf: profile.id }));
      else store.activate(target.id);
      store.updateProfile(p => {
        p.name = name;
        p.research = profile.research.slice();
        p.plan = JSON.parse(JSON.stringify(plan));
      }, "profile");
      location.hash = "#/planer";
      toast(t("balancePlanOpened"));
    }

    function upgradesCard(ups, profile) {
      return h("section", { class: "card" },
        h("h2", {}, t("ecoUpgrades"), " ", h("span", { class: "count" }, ups.length)),
        h("p", { class: "muted small" }, t("ecoUpgradesIntro")),
        ups.length ? h("ul", { class: "upgrades" }, ups.slice(0, 12).map(u => {
          const b = model.buildings[u.building];
          const extras = Object.entries(u.extraInputs);
          return h("li", {},
            h("div", { class: "up-head" }, icon(b.icon, 36),
              h("div", {}, h("b", {}, n(b)), h("small", { class: "muted" }, " · " + num(u.levels, 0) + " " + t("levels")),
                h("div", { class: "up-change" }, n(model.methods[u.from]), h("span", { class: "arrow" }, " → "), h("b", {}, n(model.methods[u.to])))),
              h("div", { class: "up-gain" }, goodChip(model, u.good, u.gain, { title: t("perWeek") }),
                u.gainPct !== null ? h("small", { class: "pos" }, " " + pct(u.gainPct)) : null)),
            extras.length ? h("div", { class: "flow small" }, h("small", { class: "muted" }, t("ecoExtraInputs")),
              extras.map(([g, v]) => goodChip(model, g, v, { class: v < 0 ? "less" : "" }))) : null,
            h("button", { type: "button", class: "ghost small-btn", onclick: () => {
              store.updatePlan(p => { p.pms[u.building] = u.methods; });
              toast(t("ecoUpgradeUsed", { building: n(b) }));
            } }, t("ecoUseInPlan")));
        })) : h("p", { class: "muted" }, t("ecoNoUpgrades")));
    }

    return {
      render() {
        const profile = store.profile;
        const data = profile.economy;
        const head = h("div", { class: "page-head" }, h("h1", {}, t("ecoTitle")),
          data ? h("p", {}, h("b", {}, (model.data.countries[data.country] ? n(model.data.countries[data.country]) : data.country || "")),
            " · " + t("ecoFromSave", { date: data.date || "?" }),
            // Save aus einer anderen Spielversion als die Daten des Atlas
            root.V3.savegame.versionGap(data.version, model.data.version) ? [" ", h("span", { class: "pill warn", title: t("ecoVersionTitle") },
              t("ecoVersion", { save: data.version, data: model.data.version }))] : null) : null);
        if (!data) {
          return h("div", { class: "economy-view" }, head,
            h("section", { class: "card empty-card" }, h("p", {}, t("ecoEmpty")),
              h("a", { class: "button primary", href: "#/spiele" }, t("ecoToGames"))));
        }
        const used = new Set((data.buildings || []).flatMap(b => b.pms));
        const ups = eco.upgrades(model, profile.plan.existing, profile.plan.pms, profile.research, { laws: profile.laws, used });
        const tabs = h("div", { class: "seg tabs", role: "group", style: "margin-bottom:1rem" },
          [["overview", t("ecoTabOverview")], ["buildings", t("ecoTabBuildings", { n: (data.buildings || []).length })], ["profit", t("ecoTabProfit")], ["access", t("ecoTabAccess")], ["world", t("ecoTabWorld")], ["finance", t("ecoTabFinance")], ["exchange", t("ecoTabExchange")]].map(([id, label]) =>
            h("button", { type: "button", class: tab === id ? "on" : null, "aria-pressed": String(tab === id), "data-key": "tab-" + id,
              onclick: () => { tab = id; app.rerender(); } }, label)));
        if (tab === "buildings") return h("div", { class: "economy-view" }, head, tabs, buildingsSection(data, ups));
        if (tab === "world") return h("div", { class: "economy-view" }, head, tabs, worldSection(data));
        if (tab === "access") return h("div", { class: "economy-view" }, head, tabs, access.render(data));
        if (tab === "profit") return h("div", { class: "economy-view" }, head, tabs, profit.render(data));
        if (tab === "finance") return h("div", { class: "economy-view" }, head, tabs, financeSection(data));
        if (tab === "exchange") return h("div", { class: "economy-view" }, head, tabs, exchange.render(data));
        // Umfang: dein Land (Gebaeude deines Landes) oder dein Markt (Gebaeude aller Laender in deinem Markt)
        const members = data.world?.marketMembers || [];
        const usePops = profile.plan.usePops !== false && !!data.popConsumed;
        const marketFlows = data.world ? {
          produced: Object.fromEntries(Object.entries(data.world.goods).map(([g, w]) => [g, w.mp])),
          consumed: Object.fromEntries(Object.entries(data.world.goods).map(([g, w]) => [g, w.mc])),
          pop: usePops ? data.popMarket || null : null } : null;
        // Handel: seit 1.15 steht der Handel der Handelszentren je Staat im Save (Einfuhr negativ). Aeltere Saves:
        // aus dem Kurs zurueckgerechnet (der Marktpreis verraet das Verhaeltnis Kauf/Verkauf). Im Atlas gilt Plus = Einfuhr.
        const saved = data.savedTrade;
        const asImports = m => Object.fromEntries(Object.entries(m || {}).filter(([, v]) => v).map(([g, v]) => [g, -v]));
        if (marketFlows) {
          if (saved) { marketFlows.trade = asImports(saved.market); marketFlows.tradeSource = "save"; }
          else {
            const tr = eco.marketTrade(model, data.world.goods, usePops ? data.popMarket || null : null);
            if (Object.keys(tr).length) { marketFlows.trade = tr; marketFlows.tradeSource = "price"; }
          }
        }
        if (scope === "market" && !(marketFlows && members.length > 1)) scope = "country";
        let flows = scope === "market" ? marketFlows : eco.economyFlows(data, usePops);
        if (scope !== "market" && flows && saved) flows = { ...flows, trade: asImports(saved.country), tradeSource: "save" };
        const popSwitch = data.popConsumed ? h("label", { class: "check" }, h("input", { type: "checkbox", checked: usePops, "data-key": "eco-pops",
          onchange: e => store.updatePlan(p => { p.usePops = e.target.checked; }) }), t("usePops")) : null;
        const scopeSwitch = marketFlows && members.length > 1 ? h("div", { class: "seg", role: "group", "aria-label": t("ecoScope") },
          [["country", t("ecoScopeCountry")], ["market", t("ecoScopeMarket", { n: members.length })]].map(([id, label]) =>
            h("button", { type: "button", class: scope === id ? "on" : null, "aria-pressed": String(scope === id), "data-key": "scope-" + id,
              title: id === "market" ? members.map(cName).join(", ") : null, onclick: () => { scope = id; app.rerender(); } }, label))) : null;
        const bal = eco.balance(flows, g => !!model.goods[g], eco.intermediateOf(model));
        const plan = eco.balancingPlan(model, bal, profile.plan.pms);
        const res = plan.targets.length ? solve(model, plan, profile.research) : null;
        const notProducible = bal.deficits.filter(r => !(model.producers[r.good] || []).length);
        // Marktzugang (Infrastruktur / Bedarf je Staat): Kauf und Verkauf zaehlen im Markt nur mit diesem Anteil
        const acc = data.access;
        const accessNote = !acc ? "" : scope === "market" ? (acc.marketStates ? " " + t("ecoBasisAccessMarket", { n: acc.marketBelow, m: acc.marketStates }) : "")
          : acc.states.length ? " " + t("ecoBasisAccess", { n: acc.states.length, owned: acc.owned, state: pretty(acc.states[0].stateName) || "#" + acc.states[0].state,
            p: num(acc.states[0].access * 100, 0) }) : " " + t("ecoBasisAccessFull");

        return h("div", { class: "economy-view" }, head, tabs,
          h("div", { class: "eco-scope" }, scopeSwitch, popSwitch,
            h("p", { class: "muted small basis" }, (scope === "market" ? t("ecoBasisMarket", { members: members.map(cName).join(", ") }) : t("ecoBasis"))
              + (usePops ? " " + t(data.popFactor?.exact ? "ecoBasisPopsSave" : "ecoBasisPops") : scope === "market" ? " " + t("ecoNoPops") : "")
              + (flows?.trade ? " " + t(flows.tradeSource === "save" ? "ecoBasisTradeSave" : "ecoBasisTrade") : usePops || scope === "market" ? " " + t("ecoNoTrade") : "")
              + accessNote,
              acc?.list ? [" ", h("button", { type: "button", class: "link", "data-key": "eco-access-link", onclick: () => { tab = "access"; app.rerender(); } }, t("ecoAccessLink"))] : null)),
          h("div", { class: "eco-grid" },
            h("section", { class: "card" },
              h("h2", {}, t("ecoDeficits"), " ", h("span", { class: "count" }, bal.deficits.length)),
              bal.deficits.length ? balanceTable(bal.deficits, "deficit", flows) : h("p", { class: "muted" }, t("ecoNoDeficits"))),
            h("section", { class: "card summary" },
              h("h2", {}, t("ecoBuildToBalance")),
              res && res.buildings.length ? [
                h("div", { class: "summary-list" }, res.buildings.map(b => h("span", { class: "summary-item" },
                  icon(model.buildings[b.building].icon, 36), h("span", { class: "big" }, "+" + num(b.levels, 0)), h("span", {}, n(model.buildings[b.building]))))),
                res.missingTech.length ? h("p", { class: "muted small" }, t("ecoNeedsResearch", { n: res.missingTech.length })) : null,
                h("p", { class: "muted small" }, t("ecoBalanceNote")),
                h("button", { type: "button", class: "primary", onclick: () => openBalancePlan(profile, plan) }, t("ecoOpenPlan")),
              ] : h("p", { class: "muted" }, t("ecoNothingToBuild")),
              notProducible.length ? h("p", { class: "muted small" }, t("ecoImportOnly"), " ",
                notProducible.map(r => goodChip(model, r.good, -r.net))) : null)),
          upgradesCard(ups, profile),
          h("div", { class: "eco-grid" },
            h("section", { class: "card" },
              h("h2", {}, t("ecoSurpluses"), " ", h("span", { class: "count" }, bal.surpluses.length)),
              h("p", { class: "muted small" }, t("ecoSurplusIntro")),
              bal.surpluses.length ? balanceTable(bal.surpluses, "surplus", flows) : h("p", { class: "muted" }, "—")),
            h("section", { class: "card" },
              h("h2", {}, t("ecoFinals")),
              h("p", { class: "muted small" }, t("ecoFinalsIntro")),
              h("div", { class: "chips" }, bal.finals.map(r => goodChip(model, r.good, r.produced))))));
      },
    };
  }

  root.V3.views = root.V3.views || {};
  root.V3.views.economy = createEconomyView;
})(window);
