/* Reiter "Boerse" (in der Wirtschaft) mit zwei Bereichen:
   - Dein Markt: Kurse, Angebot und Nachfrage deines Markts aus jedem eingelesenen Save (die App sammelt sie;
     je mehr Saves, z. B. per Live-Verbindung, desto laenger der Verlauf).
   - Weltmarkt: Kurse der letzten 52 Wochen, so wie das Spiel sie im Save speichert; Angebot und Nachfrage aller
     Gebaeude weltweit.
   Je Bereich: meistgefragte Waren, Kerzenchart (gruen steigend, rot fallend) mit Angebot/Nachfrage, Kurszettel. */
(function (root) {
  "use strict";
  const { h, icon, fold, countryName } = root.V3.ui;
  const { t, n, num } = root.V3.i18n;
  const { candleChart, toCandles, sparkline } = root.V3.chart;

  const { dayOf, dateOf } = root.V3.ui; // Spieltage: 365-Tage-Jahre ohne Schaltjahre
  const COLORS = { supply: "var(--series-supply)", demand: "var(--series-demand)", spark: "var(--series-world)" };
  const RANGES = [[13, "range3m"], [26, "range6m"], [52, "range1y"], [0, "rangeAll"]];

  function createExchange(app) {
    const { model } = app;
    const state = { scope: "market", range: 52, query: "", foreign: null, selected: { market: null, world: null, foreign: null } };
    // Aufleuchten der Karten: je Bereich die zuletzt gezeigte Rangliste (Ware -> Kurs) und ihr Datenstand
    const seen = { market: null, world: null, foreign: null };
    const cName = tag => countryName(model, tag);
    /** Fremde Maerkte (ohne deinen), nach Wert der Nachfrage sortiert. */
    function foreignMarkets(data) {
      const value = m => Object.entries(m.demand || {}).reduce((a, [g, v]) => a + v * (m.prices?.[g] || model.goods[g]?.cost || 0), 0);
      return (data.world?.markets || []).filter(m => !m.own && Object.keys(m.prices || {}).length)
        .map(m => ({ ...m, value: value(m) })).sort((a, b) => b.value - a.value);
    }
    const marketOfTag = (data, tag) => (data.world?.markets || []).find(m => m.leader === tag) || null;

    const pct = (a, b) => (a && b ? (a / b - 1) * 100 : null);
    const change = v => (v === null || v === undefined ? h("span", { class: "muted" }, "–")
      : h("span", { class: v > 0.05 ? "up" : v < -0.05 ? "down" : "muted" }, (v > 0.05 ? "▲ +" : v < -0.05 ? "▼ −" : "") + num(Math.abs(v), 1) + " %"));
    const money = v => (Number.isFinite(v) ? "£" + num(v, v < 10 ? 2 : 1) : "–");

    /** Schlusskurse einer Ware im gewaehlten Bereich (x in Spieltagen). */
    // Geschaetzter Bevoelkerungskonsum zaehlt zur Nachfrage (abschaltbar wie in der Wirtschaft)
    const usePops = data => app.store.plan.usePops !== false && !!data.popFactor;
    function popOf(data, scope) {
      if (!usePops(data)) return {};
      if (scope === "world") return data.popWorld || {};
      if (scope === "foreign") {
        const fm = marketOfTag(data, state.foreign);
        if (fm?.popGoods) return fm.popGoods;
        return fm?.popWealth && !data.popFactor?.exact ? root.V3.economy.popDemand(model, fm.popWealth, fm.supply || {}, data.popFactor) || {} : {};
      }
      return data.popMarket || {};
    }

    // Handel der Handelszentren (negativ = Einfuhr): Einfuhr zaehlt zum Angebot, Ausfuhr zur Nachfrage (wie im Marktfenster)
    const imp = (tr, g) => Math.max(0, -(tr?.[g] || 0)), exp = (tr, g) => Math.max(0, tr?.[g] || 0);

    function closes(data, scope, g) {
      if (scope === "foreign") {
        const tag = state.foreign;
        const pts = (data.history || []).filter(s => Number.isFinite(s.markets?.[tag]?.price?.[g]) && dayOf(s.date) !== null)
          .map(s => ({ x: dayOf(s.date), y: s.markets[tag].price[g], supply: s.markets[tag].supply?.[g] || 0, demand: s.markets[tag].demand?.[g] || 0 }));
        const cur = marketOfTag(data, tag);
        const d = dayOf(data.date);
        if (cur && Number.isFinite(cur.prices?.[g]) && !pts.some(p => p.x === d)) pts.push({ x: d, y: cur.prices[g],
          supply: (cur.supply?.[g] || 0) + imp(cur.trade, g), demand: (cur.demand?.[g] || 0) + exp(cur.trade, g) });
        return pts.sort((a, b) => a.x - b.x);
      }
      if (scope === "world") {
        const wh = data.worldHist;
        if (wh?.goods?.[g]) return wh.goods[g].map((y, i) => ({ x: wh.start + i * wh.step, y })).filter(p => Number.isFinite(p.y));
        const ph = data.priceHistory;
        if (!ph?.goods?.[g]) return [];
        const end = dayOf(ph.end), list = ph.goods[g];
        return list.map((y, i) => ({ x: end - (list.length - 1 - i) * (ph.stepDays || 7), y }));
      }
      const pops = usePops(data);
      return (data.history || []).filter(s => Number.isFinite(s.price?.[g]) && dayOf(s.date) !== null)
        .map(s => ({ x: dayOf(s.date), y: s.price[g], supply: s.supply?.[g], demand: (s.demand?.[g] || 0) + (pops ? s.pop?.[g] || 0 : 0) }));
    }

    /** Zeilen fuer Karten und Kurszettel. */
    function rows(data, scope) {
      const goods = data.world?.goods || {};
      const fm = scope === "foreign" ? marketOfTag(data, state.foreign) : null;
      const pop = popOf(data, scope);
      const has = g => (scope === "foreign" ? Number.isFinite(fm?.prices?.[g]) : goods[g] || (scope === "world" && data.priceHistory?.goods?.[g]));
      return Object.keys(model.goods).filter(has).map(g => {
        const w = goods[g] || {};
        const series = closes(data, scope, g);
        let price, ch, chLabel, own = null;
        if (scope === "foreign") {
          price = fm.prices[g];
          const at = series.findIndex(p => p.x === dayOf(data.date));
          ch = at > 0 ? pct(series[at].y, series[at - 1].y) : null;
          chLabel = at > 0 ? t("exSincePrev", { date: dateOf(series[at - 1].x) }) : "";
          own = Number.isFinite(w.price) ? pct(price, w.price) : null; // Abstand zu deinem Markt
        } else if (scope === "world") {
          price = series.length ? series[series.length - 1].y : w.worldPrice ?? null;
          ch = series.length > 4 ? pct(price, series[series.length - 5].y) : null;
          chLabel = t("ex4w");
        } else {
          price = w.price ?? null;
          const at = series.findIndex(p => p.x === dayOf(data.date));
          ch = at > 0 ? pct(series[at].y, series[at - 1].y) : null;
          chLabel = at > 0 ? t("exSincePrev", { date: dateOf(series[at - 1].x) }) : "";
        }
        // Weltmarkt: Handel zwischen Maerkten gleicht sich weltweit aus und zaehlt nicht
        const tr = scope === "foreign" ? fm.trade : scope === "world" ? null : data.savedTrade?.market;
        const made = scope === "foreign" ? fm.supply?.[g] ?? 0 : scope === "world" ? w.wp ?? null : w.mp ?? null;
        const supply = made === null && !imp(tr, g) ? null : (made || 0) + imp(tr, g);
        const bld = scope === "foreign" ? fm.demand?.[g] ?? 0 : scope === "world" ? w.wc ?? null : w.mc ?? null;
        const demand = bld === null && !pop[g] && !exp(tr, g) ? null : (bld || 0) + (pop[g] || 0) + exp(tr, g);
        return { g, price, ch, chLabel, own, ch52: scope === "world" && series.length > 1 ? pct(price, series[0].y) : null,
          series, supply, demand, value: (demand || 0) * (price || 0) };
      });
    }

    /** Neuer Datenstand: Karten mit geaendertem Kurs leuchten gruen/rot, neu aufgerueckte Waren gelb (einmalig). */
    function flashes(data, scope, top) {
      const key = scope === "foreign" ? "foreign:" + state.foreign : scope; // je fremdem Markt getrennt merken
      const stamp = (scope === "world" ? data.priceHistory?.end : null) || data.date || "";
      let prev = seen[key];
      if (!prev && scope === "market") {
        // nach dem Neuladen: mit dem Save davor vergleichen (gleiche Rangfolge: Nachfrage x Kurs)
        const hist = data.history || [];
        const at = hist.findIndex(s => s.date === data.date);
        const before = at > 0 ? hist[at - 1] : null;
        if (before) {
          const ranked = Object.keys(before.demand || {}).filter(g => before.demand[g] > 0 && Number.isFinite(before.price?.[g]))
            .sort((a, b) => before.demand[b] * before.price[b] - before.demand[a] * before.price[a]).slice(0, 6);
          prev = { stamp: before.date, prices: Object.fromEntries(ranked.map(g => [g, before.price[g]])) };
        }
      }
      const now = { stamp, prices: Object.fromEntries(top.map(x => [x.g, x.price])) };
      const out = {};
      if (prev && prev.stamp !== stamp) {
        for (const x of top) {
          if (!(x.g in prev.prices)) out[x.g] = "flash-new";
          else if (Number.isFinite(x.price) && Math.abs(x.price - prev.prices[x.g]) >= 0.005) out[x.g] = x.price > prev.prices[x.g] ? "flash-up" : "flash-down";
        }
      }
      if (!prev || prev.stamp !== stamp) seen[key] = now;
      return out;
    }

    function topCards(list, scope, data) {
      const top = list.filter(x => x.demand > 0).sort((a, b) => b.value - a.value).slice(0, 6);
      if (!top.length) return null;
      const flash = flashes(data, scope, top);
      return h("section", {},
        h("h2", { class: "ex-h" }, t("exTop")),
        h("p", { class: "muted small" }, scope === "world" ? t("exTopIntroWorld") : scope === "foreign" ? t("exTopIntroForeign", { market: cName(state.foreign) }) : t("exTopIntro")),
        h("div", { class: "ex-top" }, top.map((x, i) => h("button", { type: "button", class: "ex-card card" + (x.g === state.selected[scope] ? " on" : "") + (flash[x.g] ? " " + flash[x.g] : ""),
          "data-key": "ex-top-" + x.g, "data-flash": flash[x.g] || null, onclick: () => { state.selected[scope] = x.g; app.rerender(); } },
          h("span", { class: "ex-rank" }, flash[x.g] === "flash-new" ? h("span", { class: "pill ex-new" }, t("exNew")) : null, String(i + 1)),
          h("span", { class: "ex-card-head" }, icon(model.goods[x.g].icon, 30), h("b", {}, n(model.goods[x.g]))),
          h("span", { class: "ex-card-val" }, h("span", { class: "big" }, money(x.price)), x.ch !== null ? change(x.ch) : null),
          h("small", { class: "muted" }, t("exDemandRow", { n: num(x.demand, 0), v: num(x.value / 1000, 1) })),
          sparkline(x.series.slice(-26).map(p => p.y), { width: 150, height: 28, color: COLORS.spark })))));
    }

    function chartPanel(data, scope, x) {
      const g = x.g, good = model.goods[g];
      const all = x.series;
      const endDay = all.length ? all[all.length - 1].x : dayOf(data.date);
      const pts = state.range ? all.filter(p => p.x > endDay - state.range * 7) : all;
      // Weltmarkt: Wochenkurse -> Kerzen zu je 2 Wochen; dein Markt: eine Kerze je eingelesenem Save
      const label = (a, b) => (a === b ? dateOf(b) : dateOf(a) + " – " + dateOf(b));
      const candles = scope === "world" ? toCandles(pts, 2, label) : toCandles(pts, 1, label);
      const volume = scope !== "world" ? pts.filter(p => Number.isFinite(p.supply)).map(p => ({ x1: p.x, a: p.supply, b: p.demand })) : [];
      const base = good.cost;
      const ys = all.map(p => p.y);
      const ranges = h("div", { class: "seg", role: "group", "aria-label": t("exRange") }, RANGES.map(([w, lbl]) =>
        h("button", { type: "button", class: state.range === w ? "on" : null, "aria-pressed": String(state.range === w), "data-key": "ex-range-" + w,
          onclick: () => { state.range = w; app.rerender(); } }, t(lbl))));
      const legend = h("div", { class: "ex-legend" },
        h("span", {}, h("span", { class: "key-candle up" }), t("exUp")), h("span", {}, h("span", { class: "key-candle down" }), t("exDown")),
        h("span", {}, h("span", { class: "key", style: "background:" + COLORS.spark }), t("exCloseLine")),
        base ? h("span", {}, h("span", { class: "key ref" }), t("exBase", { p: num(base, 0) })) : null,
        volume.length ? [h("span", {}, h("span", { class: "key", style: "background:" + COLORS.supply }), t("exSupply")),
          h("span", {}, h("span", { class: "key", style: "background:" + COLORS.demand }), t("exDemand"))] : null);
      const chart = candles.length
        ? candleChart({ candles, volume, volColors: [COLORS.supply, COLORS.demand], volLabels: [t("exSupply"), t("exDemand")], line: true, lineColor: COLORS.spark,
          refs: base ? [{ y: base, label: "£" + num(base, 0) }] : [], yLabel: v => "£" + num(v, v < 10 ? 2 : 0), tipLabel: money, yVolLabel: v => num(v, 0),
          xLabel: d => dateOf(d).replace(/\.\d+$/, ""), ariaLabel: t("exChartAria", { good: n(good) }) })
        : null;
      const maxSD = Math.max(x.supply || 0, x.demand || 0, 1);
      const bar = (lbl, v, color) => h("div", { class: "ex-bar" }, h("span", { class: "ex-bar-label" }, h("span", { class: "key", style: "background:" + color }), lbl),
        h("span", { class: "ex-bar-track" }, h("span", { style: `width:${(100 * (v || 0) / maxSD).toFixed(1)}%;background:${color}` })),
        h("b", {}, num(v || 0, 0)));
      const bal = (x.supply || 0) - (x.demand || 0);
      const hist = scope === "world" ? 0 : pts.length;
      return h("section", { class: "card ex-chart", id: "ex-chart" },
        h("div", { class: "ex-chart-head" },
          icon(good.icon, 40), h("div", {}, h("h2", {}, n(good)), h("small", { class: "muted" }, scope === "world" ? t("exAsOfWorld", { date: data.priceHistory?.end || data.date || "?" }) : t("exAsOf", { date: data.date || "?" }))),
          h("div", { class: "ex-quote" },
            h("span", { class: "big" }, money(x.price)),
            x.ch !== null ? h("span", {}, change(x.ch), h("small", { class: "muted" }, " " + x.chLabel)) : null,
            scope === "foreign" && x.own !== null ? h("span", {}, change(x.own), h("small", { class: "muted" }, " " + t("exVsOwn"))) : null,
            h("small", { class: "muted" }, (scope === "world" ? t("exQuoteWorld") : scope === "foreign" ? t("exQuoteForeign", { market: cName(state.foreign) })
              + (marketOfTag(data, state.foreign)?.estimated ? " (" + t("exEstimated") + ")" : "") : t("exQuoteMarket")) + " · " + t("exBase", { p: num(base || 0, 0) })))),
        ys.length > 1 ? h("div", { class: "ex-stats" },
          h("span", {}, h("small", { class: "muted" }, t("exHigh")), " ", h("b", {}, money(Math.max(...ys)))),
          h("span", {}, h("small", { class: "muted" }, t("exLow")), " ", h("b", {}, money(Math.min(...ys)))),
          scope === "world" ? h("span", {}, h("small", { class: "muted" }, t("ex52Change")), " ", change(x.ch52)) : null,
          h("span", {}, h("small", { class: "muted" }, scope === "world" ? t("exCandlesWorld") : t("exCandlesMarket", { n: ys.length })))) : null,
        h("div", { class: "ex-tools" }, ranges, legend),
        chart || h("p", { class: "muted" }, t("exNoHistory")),
        scope !== "world" && hist < 2 ? h("p", { class: "muted small" }, scope === "foreign" ? t("exSdCollectForeign") : t("exSdCollect", { n: hist })) : null,
        h("h3", {}, scope === "world" ? t("exSdTitleWorld") : scope === "foreign" ? t("exSdTitleForeign", { market: cName(state.foreign) }) : t("exSdTitle")),
        h("div", { class: "ex-bars" }, bar(t("exSupply"), x.supply, COLORS.supply), bar(t("exDemand"), x.demand, COLORS.demand),
          h("p", { class: "small" }, t("exBalance") + " ", h("b", { class: bal < 0 ? "neg" : "pos" }, (bal > 0 ? "+" : bal < 0 ? "−" : "") + num(Math.abs(bal), 0)),
            " · " + t("exCoverage", { p: x.demand ? num(100 * (x.supply || 0) / x.demand, 0) : "–" }))),
        h("p", { class: "muted small" }, t("exSdNote") + (data.access ? " " + t("exSdAccess") : "")),
        h("details", { class: "ex-table" }, h("summary", {}, t("exTable")),
          h("div", { class: "scroll" }, h("table", { class: "eco-table" },
            h("thead", {}, h("tr", {}, h("th", {}, t("exPeriod")), ...["O", "H", "L", "C"].map(k => h("th", { class: "num" }, t("ex" + k))))),
            h("tbody", {}, candles.slice().reverse().map(c => h("tr", {}, h("td", {}, c.label),
              ...[c.o, c.h, c.l, c.c].map(v => h("td", { class: "num" }, money(v))))))))));
    }

    function ticker(list, scope) {
      const q = fold(state.query.trim());
      const shown = list.filter(x => !q || fold(n(model.goods[x.g])).includes(q) || fold(model.goods[x.g].en).includes(q) || fold(model.goods[x.g].de).includes(q) || x.g.includes(q))
        .sort((a, b) => b.value - a.value || n(model.goods[a.g]).localeCompare(n(model.goods[b.g])));
      return h("section", { class: "card" },
        h("div", { class: "fin-tools" }, h("h2", {}, t("exTicker")),
          h("input", { type: "search", placeholder: t("exSearch"), value: state.query, "data-key": "ex-search", "aria-label": t("exSearch"),
            oninput: e => { state.query = e.target.value; app.rerender(); } })),
        h("div", { class: "scroll" }, h("table", { class: "eco-table ex-ticker" },
          h("thead", {}, h("tr", {}, h("th", {}, t("good")), h("th", { class: "num" }, t("exPrice")),
            h("th", { class: "num" }, scope === "world" ? t("ex4w") : t("exChange")), scope === "world" ? h("th", { class: "num" }, t("ex52w")) : null,
            scope === "foreign" ? h("th", { class: "num", title: t("exVsOwnTitle") }, t("exVsOwn")) : null,
            h("th", {}, t("exTrend")), h("th", { class: "num" }, t("exSupply")), h("th", { class: "num" }, t("exDemand")))),
          h("tbody", {}, shown.map(x => h("tr", { class: x.g === state.selected[scope] ? "on" : null, "data-good": x.g },
            h("td", {}, h("button", { type: "button", class: "link ex-pick", "data-key": "ex-pick-" + x.g,
              onclick: () => { state.selected[scope] = x.g; app.rerender(); document.getElementById("ex-chart")?.scrollIntoView({ behavior: "smooth", block: "start" }); } },
              icon(model.goods[x.g].icon, 20), n(model.goods[x.g]))),
            h("td", { class: "num" }, money(x.price)),
            h("td", { class: "num" }, change(x.ch)),
            scope === "world" ? h("td", { class: "num" }, change(x.ch52)) : null,
            scope === "foreign" ? h("td", { class: "num" }, change(x.own)) : null,
            h("td", {}, sparkline(x.series.map(p => p.y), { color: COLORS.spark })),
            h("td", { class: "num" }, x.supply === null ? "–" : num(x.supply, 0)),
            h("td", { class: "num" }, x.demand === null ? "–" : num(x.demand, 0))))))));
    }

    /** Verlauf nach hinten erweitern: aeltere Saves derselben Partie nachladen (Dateiauswahl oder ganzer Save-Ordner). */
    function backfillBar() {
      const st = app.ui.backfill;
      const input = h("input", { type: "file", accept: ".v3", multiple: true, class: "hidden", "data-key": "ex-backfill-input",
        onchange: e => { const files = [...e.target.files]; if (files.length && app.backfillSaves) app.backfillSaves(files); } });
      const busy = st && !st.finished;
      return h("div", { class: "ex-backfill" },
        h("small", { class: "muted" }, t("exBackfill")),
        h("button", { type: "button", class: "ghost small", disabled: busy || null, "data-key": "ex-backfill", onclick: () => input.click() }, t("exBackfillFiles")),
        app.saveFolderFiles ? h("button", { type: "button", class: "ghost small", disabled: busy || null, "data-key": "ex-backfill-folder",
          onclick: async () => { const files = await app.saveFolderFiles(); if (!files) { root.V3.ui.toast(t("exBackfillNoFolder")); return; } app.backfillSaves(files); } }, t("exBackfillFolder")) : null,
        st ? h("small", { class: "muted", role: "status" }, busy ? t("exBackfillBusy", { done: st.done, total: st.total })
          : t("exBackfillResult", { n: st.added, other: st.other, failed: st.failed })) : null,
        input);
    }

    return {
      render(data) {
        const others = foreignMarkets(data);
        if (!state.foreign || !others.some(m => m.leader === state.foreign)) state.foreign = others[0]?.leader || null;
        if (state.scope === "foreign" && !state.foreign) state.scope = "market";
        const scope = state.scope;
        const list = rows(data, scope);
        const watchMarket = tag => {
          // ab jetzt bei jedem Save mitschreiben (hoechstens 5 Maerkte)
          app.store.updateProfile(p => { if (p.economy) p.economy.watch = [tag, ...(p.economy.watch || []).filter(x => x !== tag)].slice(0, 5); }, "plan");
        };
        const scopes = h("div", { class: "ex-scope-row" },
          h("div", { class: "seg tabs ex-scopes", role: "group", "aria-label": t("exScope") },
            [["market", t("exScopeMarket")], ["world", t("exScopeWorld")], others.length ? ["foreign", t("exScopeForeign")] : null].filter(Boolean).map(([id, lbl]) =>
              h("button", { type: "button", class: scope === id ? "on" : null, "aria-pressed": String(scope === id), "data-key": "ex-scope-" + id,
                onclick: () => { state.scope = id; if (id === "foreign" && state.foreign) watchMarket(state.foreign); app.rerender(); } }, lbl))),
          others.length ? h("label", { class: "ex-foreign" + (scope === "foreign" ? "" : " dim") }, h("span", { class: "sr" }, t("exForeignPick")),
            h("select", { "data-key": "ex-foreign", "aria-label": t("exForeignPick"),
              onchange: e => { state.foreign = e.target.value; state.scope = "foreign"; watchMarket(state.foreign); app.rerender(); } },
              others.map(m => h("option", { value: m.leader, selected: m.leader === state.foreign },
                cName(m.leader) + (m.members.length > 1 ? " " + t("exMarketMembers", { n: m.members.length }) : "") + (m.estimated ? " · " + t("exEstimated") : ""))))) : null);
        if (!list.length) return h("div", { class: "exchange" }, scopes, h("p", { class: "muted" }, t("bldReload")));
        // Vorauswahl: meistgefragte Ware mit Kursverlauf (im Weltmarkt fehlt er bei rein lokalen Waren wie Transport)
        const ranked = list.filter(x => x.demand > 0).sort((a, b) => b.value - a.value);
        const pick = ranked.find(x => x.series.length > 1) || ranked[0] || list[0];
        if (!state.selected[scope] || !list.some(x => x.g === state.selected[scope])) state.selected[scope] = pick.g;
        const x = list.find(y => y.g === state.selected[scope]);
        return h("div", { class: "exchange" },
          scopes,
          backfillBar(),
          h("p", { class: "muted small basis" }, scope === "world"
            ? (data.priceHistory ? t("exIntroWorld", { n: Object.values(data.priceHistory.goods)[0]?.length || 0 }) : t("exIntroNoHistory"))
            : scope === "foreign"
              ? (() => {
                const fm = marketOfTag(data, state.foreign);
                const names = (fm?.members || []).map(cName);
                const members = names.length > 8 ? t("exMembersMore", { list: names.slice(0, 8).join(", "), n: names.length - 8 }) : names.join(", ");
                return [t("exIntroForeign", { market: cName(state.foreign), members }), " ",
                  fm?.estimated ? h("b", { class: "ex-est" }, t("exEstimatedNote")) : t("exStoredNote")];
              })()
              : t("exIntroMarket", { n: (data.history || []).length })),
          topCards(list, scope, data),
          chartPanel(data, scope, x),
          ticker(list, scope));
      },
    };
  }

  root.V3.exchange = createExchange;
})(window);
