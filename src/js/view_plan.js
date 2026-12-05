/* Ansicht "Planer": Ziele, Lieferkette mit Quellen/Verfahren je Ware und Ergebnis an einer Stelle. */
(function (root) {
  "use strict";
  const { h, icon, goodChip, techChip, debounce } = root.V3.ui;
  const { t, n, num, pct } = root.V3.i18n;
  const { solve, chainTree } = root.V3.solver;
  const eco = root.V3.economy;

  function createPlanView(app) {
    const { model, store } = app;
    const goodsSorted = () => Object.keys(model.goods).sort((a, b) => n(model.goods[a]).localeCompare(n(model.goods[b])));
    const commit = debounce(() => store.updatePlan(() => {}), 250);

    function goodSelect(value, onChange, key) {
      return h("select", { "data-key": key, "aria-label": t("navGoods"), onchange: e => onChange(e.target.value) },
        goodsSorted().map(g => h("option", { value: g, selected: g === value }, n(model.goods[g]))));
    }

    function numberInput(value, onInput, key, attrs = {}) {
      return h("input", { type: "number", inputmode: "decimal", min: attrs.min ?? 0, step: attrs.step ?? "any",
        value: value ?? "", "data-key": key, "aria-label": attrs.label || null, class: attrs.class || null,
        oninput: e => onInput(e.target.value) });
    }

    function targetsSection(plan) {
      const rows = plan.targets.map((tg, i) => h("div", { class: "target-row" },
        h("span", { class: "target-icon" }, icon(model.goods[tg.good]?.icon, 32)),
        goodSelect(tg.good, v => store.updatePlan(p => { p.targets[i].good = v; delete p.targets[i].deficit; }), "tg-good-" + i),
        h("label", { class: "amount" }, h("span", { class: "sr" }, t("amountPerWeek")),
          numberInput(tg.amount, v => { plan.targets[i].amount = v; commit(); }, "tg-amount-" + i, { label: t("amountPerWeek") }),
          h("span", { class: "unit" }, t("perWeek"))),
        deficitControl(tg, i),
        h("button", { type: "button", class: "icon-btn", title: t("remove"), "aria-label": t("remove"), "data-key": "tg-remove-" + i,
          onclick: () => store.updatePlan(p => { p.targets.splice(i, 1); }) }, "✕")));
      return h("section", { class: "card targets" },
        h("h2", {}, t("targets")),
        rows,
        h("button", { type: "button", class: "ghost", "data-key": "add-target",
          onclick: () => store.updatePlan(p => { p.targets.push({ good: "steel", amount: 100 }); }) }, t("addTarget")));
    }

    /** "Defizit ausgleichen": Ziel = Engpass der Ware laut Save, aufgerundet; ersetzt dann den Engpass in der Bilanz. */
    function deficitControl(tg, i) {
      if (!saveMode()) return null;
      const d = eco.deficitOf(eco.economyFlows(store.profile.economy, store.plan.usePops !== false), tg.good);
      if (!d) return null;
      if (tg.deficit) return h("span", { class: "pill deficit-tag", "data-key": "tg-deficit-" + i, title: t("deficitTagTitle", { n: num(d, 0) }) }, t("deficitTag"));
      return h("button", { type: "button", class: "ghost small", "data-key": "tg-deficit-" + i, title: t("balanceDeficitTitle", { n: num(d, 0) }),
        onclick: () => store.updatePlan(p => { p.targets[i].amount = d; p.targets[i].deficit = true; }) }, t("balanceDeficit"));
    }

    /** Im Save-Modus: aktuelle Produktion (Bilanz) und gemessene Landesboni einrechnen, vorhandene Stufen nicht abziehen. */
    function saveMode() { return !!store.profile.economy; }
    let siteCache = null;
    function siteMap() {
      const p = store.profile;
      const key = p.id + "|" + (p.economy?.date || "") + "|" + p.research.length + "|" + (p.plan.useCountryBonus !== false);
      if (siteCache && siteCache.key === key) return siteCache.map;
      const map = eco.bestSites(model, p.economy?.buildings || [], p.research);
      if (p.plan.useCountryBonus === false) for (const s of Object.values(map)) s.residual = 0;
      siteCache = { key, map };
      return map;
    }
    const prettyState = k => String(k || "").replace(/^STATE_/, "").toLowerCase().split("_").map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");

    function effectivePlan(plan) {
      if (!saveMode()) return plan;
      return { ...plan, existing: {},
        balance: plan.useCurrent !== false ? eco.balanceWithoutDeficitTargets(eco.balanceMap(eco.economyFlows(store.profile.economy, plan.usePops !== false), eco.intermediateOf(model)), plan.targets) : undefined,
        countryBonus: plan.useCountryBonus !== false ? plan.countryBonus || {} : {},
        // Neubau als Ausbau des staerksten Standorts (Skaleneffekt aus alten + neuen Stufen, Mehrertrag der alten Stufen)
        sites: plan.expandSites !== false ? siteMap() : {} };
    }

    function lawCtx() {
      const p = store.profile;
      return { laws: p.laws || null, used: new Set((p.economy?.buildings || []).flatMap(b => b.pms)) };
    }

    function modifiersSection(plan, res, researchCount) {
      const economy = store.profile.economy;
      return h("details", { class: "card modifiers", open: app.ui.modOpen || null,
        ontoggle: e => { app.ui.modOpen = e.target.open; } },
        h("summary", {}, t("modifiers")),
        h("label", { class: "check" },
          h("input", { type: "checkbox", checked: plan.scale !== false, "data-key": "mod-scale",
            onchange: e => store.updatePlan(p => { p.scale = e.target.checked; }) }),
          t("useScale", { cap: num(res.scaleCap) })),
        economy ? h("label", { class: "check" },
          h("input", { type: "checkbox", checked: plan.useCurrent !== false, "data-key": "mod-current",
            onchange: e => store.updatePlan(p => { p.useCurrent = e.target.checked; }) }),
          t("useCurrent", { date: economy.date || "?" })) : null,
        economy?.popConsumed && plan.useCurrent !== false ? h("label", { class: "check" },
          h("input", { type: "checkbox", checked: plan.usePops !== false, "data-key": "mod-pops",
            onchange: e => store.updatePlan(p => { p.usePops = e.target.checked; }) }),
          t("usePops")) : null,
        economy ? h("label", { class: "check" },
          h("input", { type: "checkbox", checked: plan.expandSites !== false, "data-key": "mod-sites",
            onchange: e => store.updatePlan(p => { p.expandSites = e.target.checked; }) }),
          t("useSites")) : null,
        economy ? h("label", { class: "check" },
          h("input", { type: "checkbox", checked: plan.useCountryBonus !== false, "data-key": "mod-country",
            onchange: e => store.updatePlan(p => { p.useCountryBonus = e.target.checked; }) }),
          t("useCountryBonus", { n: Object.keys(plan.countryBonus || {}).length })) : null,
        h("label", { class: "field" }, t("globalBonus"),
          numberInput(plan.throughput.global, v => { plan.throughput.global = v; commit(); }, "mod-global", { min: -100 })),
        h("p", { class: "muted" }, t("researchApplied", { n: researchCount })));
    }

    function summarySection(res) {
      if (!res.buildings.length && !res.purchases.length) return null;
      return h("section", { class: "card summary" },
        h("h2", {}, saveMode() ? t("buildNew") : t("youNeed")),
        h("div", { class: "summary-list" }, res.buildings.map(b => {
          const bd = model.buildings[b.building];
          const primary = b.config === b.building;
          return h("a", { class: "summary-item", href: "#", onclick: e => { e.preventDefault(); app.focusRow(b.config); } },
            icon(bd.icon, 36),
            h("span", { class: "big" }, (saveMode() ? "+" : "") + num(b.levels, 0)),
            h("span", {}, n(bd),
              !primary ? h("small", { class: "muted" }, " · " + t("forGood", { good: n(model.goods[b.config.split("#")[1]]) })) : null,
              saveMode() && primary && store.plan.existing[b.building] ? h("small", { class: "muted", title: t("inGameTitle") }, " · " + t("inGame", { n: num(store.plan.existing[b.building], 0) })) : null,
              saveMode() && primary && app.lastSites?.[b.building] ? h("small", { class: "muted" }, " · " + t("expandAt", { state: prettyState(app.lastSites[b.building].stateName), n: num(app.lastSites[b.building].levels, 0) }))
                : saveMode() && app.siteOptions?.[b.config]?.[0] ? h("small", { class: "muted" }, " · " + t("newAt", { state: prettyState(app.siteOptions[b.config][0].stateName) })) : null,
              !saveMode() && b.existing ? h("small", { class: "muted" }, " · " + t("toBuild", { n: num(b.toBuild, 0) })) : null));
        })),
        res.purchases.length ? h("div", { class: "purchases" }, h("span", { class: "muted" }, t("purchases") + ":"),
          res.purchases.map(p => goodChip(model, p.good, p.amount))) : null,
        res.missingTech.length ? h("div", { class: "missing" }, h("span", { class: "muted" }, t("missingResearch")),
          res.missingTech.map(x => techChip(model, x))) : null);
    }

    function throughputTitle(tp) {
      return [
        t("breakdownTech") + ": " + pct(tp.tech),
        t("breakdownGlobal") + ": " + pct(tp.global),
        t("breakdownOwn") + ": " + pct(tp.own),
        t("breakdownCountry") + ": " + pct(tp.country || 0),
        t("breakdownScale") + ": " + pct(tp.scale),
        t("breakdownTotal") + ": " + pct(tp.total),
      ].join("\n");
    }

    function methodSelects(row) {
      const b = model.buildings[row.building];
      const plan = store.plan;
      const research = new Set(store.profile.research);
      const goodsHere = [row.good, ...row.sharedWith];
      return b.groups.map((grp, gi) => {
        if (grp.methods.length < 2) return null;
        const options = grp.methods.map(pm => {
          const trial = row.methods.slice(); trial[gi] = pm;
          const ok = model.valid(trial) && goodsHere.every(g => model.produces(trial, g));
          const locked = research.size && model.methods[pm].tech.some(x => !research.has(x));
          const law = root.V3.economy.lawAllowed(model, pm, lawCtx());
          return h("option", { value: pm, selected: pm === row.methods[gi], disabled: !ok,
            title: law === false ? t("lawBlockedBy", { laws: root.V3.economy.lawBlockers(model, pm, store.profile.laws).map(l => (model.data.laws?.[l] ? n(model.data.laws[l]) : l.replace(/^law_/, "").replace(/_/g, " "))).join(", ") })
              : law === null ? t("lawUnknown") : null },
            (locked ? "🔒 " : "") + (law === false ? "⛔ " : law === null ? "⚖ " : "") + n(model.methods[pm]));
        });
        return h("label", { class: "pm" }, h("small", {}, n(grp)),
          h("select", { "data-key": `pm-${row.config || row.building}-${gi}`, onchange: e => store.updatePlan(p => {
            const next = row.methods.slice(); next[gi] = e.target.value;
            p.pms[row.config || row.building] = next;
          }) }, options));
      });
    }

    function goodRow(row) {
      const g = model.goods[row.good];
      const plan = store.plan;
      const sources = model.producers[row.good] || [];
      const sourceSelect = h("select", { "data-key": "src-" + row.good, "aria-label": t("source"),
        onchange: e => store.updatePlan(p => { p.source[row.good] = e.target.value; }) },
        sources.map(bid => h("option", { value: bid, selected: bid === row.source }, n(model.buildings[bid]))),
        h("option", { value: "market", selected: row.source === "market" }, t("buyFromMarket")));

      const head = h("header", {},
        h("a", { href: "#/waren/" + row.good, class: "row-good", title: n(g) }, icon(g.icon, 40), h("h3", {}, n(g))),
        h("div", { class: "row-figures" },
          h("span", {}, t("need") + " ", h("b", {}, num(row.need))),
          row.source !== "market" ? h("span", {}, t("production") + " ", h("b", {}, num(row.supply))) : null,
          row.baseline !== null && Math.abs(row.baseline) >= 0.5
            ? h("span", { class: row.baseline < 0 ? "neg" : "pos", title: t("baselineTitle") },
              (row.baseline < 0 ? t("currentShortage") : t("currentSurplus")) + " ", h("b", {}, (row.baseline > 0 ? "+" : "") + num(row.baseline, 0)))
            : null),
        row.source !== "market"
          ? h("div", { class: "levels", title: row.levels + " " + t("levels") },
            icon(model.buildings[row.building].icon, 34), h("span", { class: "big" }, (saveMode() ? "+" : "") + num(row.levels, 0)),
            h("small", {}, saveMode() ? t("levelsNew") : t("levels")))
          : h("div", { class: "levels market" }, h("small", {}, t("buyFromMarket")), h("span", { class: "big" }, num(row.buy))));

      if (row.source === "market") {
        return h("article", { class: "card chain-row market", id: "row-" + row.good },
          head, feedsLine(row), h("div", { class: "row-controls" }, h("label", { class: "field" }, t("source"), sourceSelect)));
      }

      const cfg = row.config || row.building;
      const shared = row.sharedWith.length && !row.isTarget && app.firstRowOf(cfg) !== row.good;
      const controls = shared
        ? h("p", { class: "muted" }, t("sharedBuilding", { building: n(model.buildings[row.building]), good: n(model.goods[app.firstRowOf(cfg)]) }))
        : [
          h("div", { class: "row-controls" },
            h("label", { class: "field" }, t("source"), sourceSelect),
            methodSelects(row)),
          h("div", { class: "row-foot" },
            Object.keys(row.inputs).length ? h("div", { class: "consumes" }, h("small", { class: "muted" }, t("consumes")),
              Object.entries(row.inputs).map(([gg, v]) => goodChip(model, gg, v, { href: null, onClick: () => app.focusRow(gg, true) }))) : null,
            h("span", { class: "tp", title: throughputTitle(row.throughput) }, t("throughput") + " " + pct(row.throughput.total)),
            priceInfo(row), marginInfo(row),
            h("details", { class: "fine" },
              h("summary", {}, t("fineTune")),
              saveMode()
                ? h("p", { class: "muted", "data-key": "ingame-" + row.building }, t("inGameLong", { n: num(plan.existing[row.building] || 0, 0) }))
                : h("label", { class: "field small" }, t("existing"),
                  numberInput(plan.existing[row.building], v => { plan.existing[row.building] = v; commit(); }, "ex-" + row.building, { step: 1 })),
              row.site ? h("p", { class: "muted" }, t("siteRow", { state: prettyState(row.site.stateName), n: num(row.site.levels, 0),
                staffed: num(row.site.staffed, 1), p: pct(row.site.residual) }))
                : saveMode() && plan.countryBonus?.[row.building] !== undefined
                  ? h("p", { class: "muted" }, t("countryBonusRow", { p: pct((plan.countryBonus[row.building] || 0) / 100) })) : null,
              h("label", { class: "field small" }, t("ownBonus"),
                numberInput(plan.throughput.buildings[row.building], v => { plan.throughput.buildings[row.building] = v; commit(); }, "own-" + row.building, { min: -100 })),
              !saveMode() && row.existing ? h("span", { class: "muted" }, t("toBuild", { n: num(row.toBuild, 0) })) : null)),
        ];
      return h("article", { class: "card chain-row" + (row.isTarget ? " target" : ""),
        id: "row-" + row.good, "data-building": row.building }, head, feedsLine(row), shared ? null : whereToBuild(row), controls);
    }

    /** "Geht an": wohin die Ware fliesst (Ziel, Gebaeude der Kette, Engpass im Save) – mit Menge. */
    function feedsLine(row) {
      const feeds = row.feeds || [];
      if (!feeds.some(f => f.building) && (row.isTarget || !feeds.some(f => f.balance))) return null;
      const mainOf = f => app.lastTree?.mainRow[f.config || f.building];
      return h("div", { class: "feeds" }, h("small", { class: "muted" }, t("feedsTo")),
        feeds.map(f => f.target ? h("span", { class: "pill feed-target" }, t("feedTarget") + " " + num(f.amount))
          : f.balance ? h("span", { class: "pill feed-balance", title: t("baselineTitle") }, t("feedBalance") + " " + num(f.amount))
            : mainOf(f)
              ? goodChip(model, mainOf(f), f.amount, { href: null, title: n(model.buildings[f.building]),
                onClick: () => app.focusRow(mainOf(f), true) })
              : h("span", { class: "pill" }, n(model.buildings[f.building]) + " " + num(f.amount))));
    }

    /** Preise laut Save und nach dem Bau (Angebot/Nachfrage-Formel) fuer alle Waren der Kette. */
    function priceNow(good) {
      const w = store.profile.economy?.world?.goods?.[good];
      return w?.price ?? w?.worldPrice ?? null;
    }
    function priceNew(good) {
      return app.priceAfterBuild?.[good] ?? priceNow(good);
    }
    function computePricesAfter(res) {
      const out = {};
      const world = store.profile.economy?.world?.goods || {};
      const pp = eco.priceParams(model);
      for (const r of res.rows) {
        const w = world[r.good];
        const p0 = w?.price;
        if (!p0) continue;
        // neues Angebot = Ausstoss der neuen Stufen; neue Nachfrage = Verbrauch der neuen Gebaeude + Ziel
        const dSell = r.source === "market" ? 0 : r.supply;
        // Ziele, die ein Defizit aus dem Save decken, sind schon heute Nachfrage im Markt -> nicht doppelt zaehlen
        const deficitTarget = (store.plan.targets || []).filter(tg => tg.deficit && tg.good === r.good).reduce((a, tg) => a + (Number(tg.amount) || 0), 0);
        const dBuy = Math.max(0, r.need - deficitTarget);
        out[r.good] = eco.priceAfter(model.goods[r.good]?.cost, p0, w.mp, dSell, dBuy, pp);
      }
      return out;
    }
    function priceInfo(row) {
      const p0 = priceNow(row.good), p1 = priceNew(row.good);
      if (!saveMode() || !p0) return null;
      const base = model.goods[row.good]?.cost;
      const pp = eco.priceParams(model);
      return h("span", { class: "tp", title: t("priceAfterTitle", { base: num(base || 0, 0), e: num(pp.range, 2), pct: num(pp.range * 100, 0) }) },
        t("priceRow", { p0: num(p0, 1) }) + (p1 && Math.abs(p1 - p0) >= 0.05 ? " → £" + num(p1, 1) : ""));
    }
    function marginInfo(row) {
      if (!saveMode() || !row.levels || !store.profile.economy?.world) return null;
      let rev = 0, cost = 0, missing = false;
      const f = 1 + row.throughput.total;
      for (const [g, v] of Object.entries(row.perLevel.output)) { const p = priceNew(g); if (p === null) missing = true; else rev += v * f * p; }
      for (const [g, v] of Object.entries(row.perLevel.input)) { const p = priceNew(g); if (p === null) missing = true; else cost += v * f * p; }
      const margin = rev - cost;
      return h("span", { class: "tp" + (margin < 0 ? " neg" : ""), title: t("marginTitle", { rev: num(rev, 0), cost: num(cost, 0) }) + (missing ? " · " + t("marginMissing") : "") },
        t("margin", { m: (margin >= 0 ? "" : "−") + "£" + num(Math.abs(margin), 0) }));
    }

    /** "Wo bauen?": beste Staaten fuer die neuen Stufen mit Durchsatz und freien Arbeitskraeften. */
    function whereToBuild(row) {
      const opts = app.siteOptions?.[row.config || row.building];
      if (!opts || !opts.length || !row.levels) return null;
      const k = v => num(v / 1000, v >= 100000 ? 0 : 1) + "k";
      // Marktzugang unter 100 %: neue Stufen dort erreichen den Markt nur anteilig (und erhoehen den Infrastrukturbedarf)
      const access = Object.fromEntries((store.profile.economy?.access?.states || []).map(s => [s.state, s.access]));
      const accessText = o => access[o.state] === undefined ? "" : " · " + t("bldAccess", { p: num(access[o.state] * 100, 0) });
      return h("div", { class: "where" },
        h("small", { class: "muted" }, t("whereTitle", { jobs: k(opts[0].jobsNeeded) })),
        opts.slice(0, 3).map((o, i) => h("span", { class: "where-opt" + (i === 0 ? " best" : "") + (o.staffShare < 1 ? " short" : ""),
          title: [t("whereTip", { state: prettyState(o.stateName), n: num(o.existing, 0), p: pct(o.throughput - 1), free: k(o.available), need: k(o.jobsNeeded) }),
            ...(o.traits || []).map(tr => t("whereTraitTip", { name: n(tr.name), p: pct(tr.bonus) })),
            ...(access[o.state] !== undefined ? [t("whereAccessTip", { p: num(access[o.state] * 100, 0) })] : [])].join("\n") },
          h("b", {}, prettyState(o.stateName), (o.traits || []).length ? h("span", { class: "trait" }, " ★") : null),
          h("small", {}, (o.existing ? t("whereExisting", { n: num(o.existing, 0) }) : t("whereNew")) + " · " + pct(o.throughput - 1)
            + (o.localPrice ? " · £" + num(o.localPrice, 1) : "")
            + " · " + t("whereFree", { free: k(o.available) }) + depositText(o) + accessText(o) + (o.staffShare < 1 ? " ⚠" : "")))),
        opts[0].resourceBound ? h("small", { class: "muted", title: opts[0].depositsKnown ? t("whereDeposit") : null },
          opts[0].depositsKnown ? t("whereDepositShort") : t("whereResource")) : null);
    }
    function depositText(o) {
      const d = o.deposit;
      if (!d) return "";
      if (d.kind === "capped") return " · " + t("whereCapped", { free: num(d.free ?? 0, 0), cap: num(d.cap, 0) });
      if (d.kind === "arable") return " · " + t("whereArable", { free: num(d.free ?? 0, 0) });
      return d.free !== null && d.cap ? " · " + t("whereCapped", { free: num(d.free, 0), cap: num(d.cap, 0) })
        : d.undiscovered ? " · " + t("whereDiscover", { n: num(d.undiscovered, 0) }) : "";
    }

    /** Lieferkette: Zeilen ohne Neubau und ohne Bedarf ausblenden; aus Ueberschuss gedeckte Waren kompakt auflisten. */
    function chainSection(res) {
      if (!res.rows.length) return null;
      const relevant = r => r.isTarget || r.levels > 0 || (r.buy || 0) > 0.05;
      const covered = res.rows.filter(r => !relevant(r) && r.fromStock > 0.05);
      const tree = chainTree(res, relevant);
      app.lastTree = tree;
      const rowOf = Object.fromEntries(res.rows.map(r => [r.good, r]));
      const node = good => {
        const kids = tree.children[good] || [];
        return h("div", { class: "tree-node" }, goodRow(rowOf[good]),
          kids.length ? h("div", { class: "tree-children" }, kids.map(k => node(k.good))) : null);
      };
      return h("section", { class: "chain" }, h("h2", {}, t("chain")),
        covered.length ? h("p", { class: "covered" }, h("span", { class: "muted" }, t("coveredByStock")), " ",
          covered.map(r => goodChip(model, r.good, r.fromStock, { href: null, title: t("fromStock"),
            onClick: () => { location.hash = "#/waren/" + r.good; } }))) : null,
        h("div", { class: "tree" }, tree.targets.map(node)),
        tree.balance.length ? h("div", { class: "tree-group" },
          h("h3", {}, t("chainBalance")), h("p", { class: "muted" }, t("chainBalanceHint")),
          h("div", { class: "tree" }, tree.balance.map(node))) : null);
    }

    return {
      render() {
        const plan = store.plan;
        const research = store.profile.research;
        const eff = effectivePlan(plan);
        let res = solve(model, eff, research);
        // Standortwahl mit Arbeitskraeften: fuer jede benoetigte Stufenzahl die Staaten bewerten, besten nehmen, neu rechnen
        app.siteOptions = {};
        const econ = store.profile.economy;
        if (saveMode() && plan.expandSites !== false && econ?.population) {
          const marketPrice = Object.fromEntries(Object.entries(econ.world?.goods || {}).map(([g, w]) => [g, w.price]));
          const marketPriceEstimate = Object.fromEntries(Object.entries(econ.world?.goods || {}).map(([g, w]) => [g, w.priceEstimate ?? w.price]));
          const ctx = { population: econ.population, buildings: econ.buildings, research, countryBonus: eff.countryBonus, marketPrice, marketPriceEstimate };
          const sites = { ...eff.sites };
          let changed = false;
          for (const b of res.buildings) {
            const opts = eco.siteOptions(model, b.building, b.methods, b.levels, ctx);
            app.siteOptions[b.config] = opts;
            const top = opts[0];
            if (!top || b.config !== b.building) continue; // Standort-Ausbau nur fuer die Hauptkonfiguration
            const cur = sites[b.building];
            if (top.existing) {
              // "Landesbonus aus": auch den am Standort gemessenen Bonus nicht einrechnen
              const residual = plan.useCountryBonus === false ? 0 : top.residual;
              if (!cur || cur.stateName !== top.stateName || cur.residual !== residual) { sites[b.building] = { staffed: top.staffed, residual, stateName: top.stateName, levels: top.existing }; changed = true; }
            } else if (cur) { delete sites[b.building]; changed = true; }
          }
          if (changed) { eff.sites = sites; res = solve(model, eff, research); }
        }
        app.lastSites = eff.sites || null;
        app.priceAfterBuild = saveMode() ? computePricesAfter(res) : null;
        app.lastResult = res;
        const zero = [...new Set(res.errors.filter(e => e.code === "zeroThroughput").map(e => n(model.buildings[e.building])))];
        const errors = [
          zero.length ? h("p", { class: "error", role: "alert" }, t("errZeroThroughput", { buildings: zero.join(", ") })) : null,
          ...res.errors.filter(e => e.code !== "zeroThroughput").map(e => h("p", { class: "error", role: "alert" },
            e.code === "diverged" ? t("errDiverged") : e.code === "noConvergence" ? t("errNoConvergence")
              : t("errBadAmount", { good: n(model.goods[e.good]) })))];
        return h("div", { class: "plan-view" },
          h("div", { class: "page-head" }, h("h1", {}, t("planTitle")), h("p", { class: "muted" }, saveMode() ? t("planIntroSave") : t("planIntro"))),
          h("div", { class: "plan-top" }, targetsSection(plan), modifiersSection(plan, res, research.length)),
          errors,
          plan.targets.length ? null : h("p", { class: "empty" }, t("emptyPlan")),
          summarySection(res),
          chainSection(res));
      },
    };
  }

  root.V3.views = root.V3.views || {};
  root.V3.views.plan = createPlanView;
})(window);
