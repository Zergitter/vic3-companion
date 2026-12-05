/* Ansicht "Spiele": neues Spiel je Land, gespeicherte Plaene, Sicherung, Spielstand einlesen. */
(function (root) {
  "use strict";
  const { h, toast, confirmButton, fold } = root.V3.ui;
  const { versionGap } = root.V3.savegame;
  const { t, n, num } = root.V3.i18n;
  const { newProfile } = root.V3.store;

  function createGamesView(app) {
    const { model, store } = app;
    let query = "";
    let chosen = null;
    let saveQuery = "";
    let renaming = null;
    const save = { status: null, result: null, error: null, handle: null, timer: null, lastModified: 0,
      stored: null, busy: false, last: null };
    let known = null;
    const POLL_MS = 20000;
    // Brave: Chromium-Basis, aber die Ordner-Schnittstelle ist dort standardmaessig per Schalter abgeschaltet.
    const browser = { brave: false, folderApi: typeof root.showDirectoryPicker === "function" };
    if (root.navigator?.brave?.isBrave) {
      root.navigator.brave.isBrave().then(v => { browser.brave = !!v; app.rerender(); }).catch(() => {});
    }
    const BRAVE_FLAG = "brave://flags/#file-system-access-api";

    // ---- Laenderauswahl mit Suche (Name deutsch/englisch oder Kuerzel, ohne Ruecksicht auf Akzente) ----
    const countryOf = tag => (Object.hasOwn(model.data.countries, tag) ? model.data.countries[tag] : null);
    const countryName = tag => { const c = countryOf(tag); return c ? n(c) : /^D\d\d$/.test(tag) ? t("dynamicCountry", { tag }) : tag; };
    const matches = (q, tag) => { const c = countryOf(tag); return !q || [tag, c && n(c), c?.en, c?.de].some(x => x && fold(x).includes(q)); };
    /** Startforschung ist nur fuer einen Teil der Startlaender hinterlegt; ohne sie startet ein neuer Plan ohne Forschung. */
    const hasStartResearch = tag => Array.isArray(countryOf(tag)?.research);

    /**
     * Durchsuchbare Liste. groups: [{label, items: [{tag, sub, badges, disabled}], collapsed}]; Gruppen mit
     * collapsed=true klappen beim Suchen automatisch auf.
     */
    function countryPicker({ q, setQ, groups, selected, onPick, onConfirm, keyPrefix, searchKey, label }) {
      const fq = fold(q.trim());
      const shown = groups.map(g => ({ ...g, items: g.items.filter(it => matches(fq, it.tag)) })).filter(g => g.items.length);
      const swatch = tag => { const c = countryOf(tag)?.color || store.state.countryColors?.[tag];
        return h("span", { class: "swatch", style: Array.isArray(c) ? "background:rgb(" + c.join(" ") + ")" : null, "aria-hidden": "true" }); };
      const row = it => h("button", { type: "button", role: "option", class: (it.tag === selected ? "on" : "") + (it.disabled ? " off" : ""),
        "aria-selected": String(it.tag === selected), "aria-disabled": it.disabled ? "true" : null, "data-key": keyPrefix + it.tag,
        title: it.disabled ? it.sub : null,
        onclick: () => { if (!it.disabled) onPick(it.tag); }, ondblclick: () => { if (!it.disabled && onConfirm) onConfirm(it.tag); } },
        h("span", { class: "c-name" }, swatch(it.tag), countryName(it.tag), h("small", { class: "muted" }, " " + it.tag),
          ...(it.badges || []).map(b => h("span", { class: "pill c-badge" }, b))),
        h("small", { class: "muted" }, it.sub || ""));
      return h("div", { class: "country-picker" },
        h("input", { type: "search", placeholder: t("countrySearch"), value: q, "data-key": searchKey, "aria-label": t("countrySearch"),
          oninput: e => { setQ(e.target.value); app.rerender(); } }),
        h("div", { class: "country-list", role: "listbox", "aria-label": label },
          shown.length ? shown.map(g => g.collapsed && !fq
            ? h("details", { class: "c-group" }, h("summary", {}, g.label + " (" + g.items.length + ")"), g.items.map(row))
            : [h("div", { class: "c-group-head" }, g.label + " (" + g.items.length + ")"), g.items.map(row)])
            : h("p", { class: "muted c-empty" }, t("nothingFound"))));
    }

    function createGame() {
      const c = countryOf(chosen);
      if (!c) return;
      const start = hasStartResearch(chosen);
      store.add(newProfile(n(c) + (start ? " (1836)" : ""), { country: chosen, research: start ? c.research.slice() : [] }));
      location.hash = "#/planer";
    }

    function newGameCard() {
      const tags = Object.keys(model.data.countries).sort((a, b) => countryName(a).localeCompare(countryName(b)));
      const groups = [
        { label: t("groupStart"), items: tags.filter(hasStartResearch).map(tag => ({ tag, sub: t("techCount", { n: countryOf(tag).research.length }) })) },
        { label: t("groupFormableNew"), items: tags.filter(tag => !hasStartResearch(tag)).map(tag => ({ tag, sub: t("noStartResearch") })), collapsed: true },
      ];
      return h("section", { class: "card" },
        h("h2", {}, t("newGame")),
        h("p", { class: "muted" }, t("newGameIntro")),
        countryPicker({ q: query, setQ: v => { query = v; }, groups, selected: chosen, onPick: tag => { chosen = tag; app.rerender(); },
          onConfirm: tag => { chosen = tag; createGame(); }, keyPrefix: "c-", searchKey: "country-search", label: t("newGame") }),
        h("button", { type: "button", class: "primary", disabled: !chosen, onclick: createGame },
          t("startGame") + (chosen ? ": " + countryName(chosen) : "")));
    }

    function plansCard() {
      const profiles = Object.values(store.state.profiles).sort((a, b) => (a.general ? -1 : b.general ? 1 : a.created < b.created ? 1 : -1));
      return h("section", { class: "card" },
        h("h2", {}, t("savedPlans")),
        h("ul", { class: "plans" }, profiles.map(p => {
          const active = p.id === store.state.active;
          const name = p.general ? t("generalPlan") : p.name;
          const nameEl = renaming === p.id
            ? h("input", { type: "text", value: p.name, "data-key": "rename-" + p.id, "aria-label": t("newName"),
              onkeydown: e => {
                if (e.key === "Enter") { renaming = null; const v = e.target.value.trim(); if (v) store.rename(p.id, v); else app.rerender(); }
                if (e.key === "Escape") { renaming = null; app.rerender(); }
              },
              onblur: e => { if (renaming === p.id) { renaming = null; const v = e.target.value.trim(); if (v) store.rename(p.id, v); else app.rerender(); } } })
            : h("b", {}, name);
          return h("li", { class: active ? "active" : null },
            h("div", {}, nameEl, h("small", { class: "muted" },
              " · " + p.research.length + " " + t("navResearch") + " · " + p.plan.targets.length + " " + t("targets"))),
            h("div", { class: "actions" },
              active ? h("span", { class: "pill" }, t("active"))
                : h("button", { type: "button", class: "ghost", "data-key": "activate-" + p.id, onclick: () => store.activate(p.id) }, t("activate")),
              p.general ? null : h("button", { type: "button", class: "ghost", "data-key": "rename-btn-" + p.id, onclick: () => {
                renaming = p.id; app.rerender();
                setTimeout(() => { const el = document.querySelector(`[data-key="rename-${p.id}"]`); if (el) { el.focus(); el.select(); } }, 0);
              } }, t("rename")),
              p.general ? null : confirmButton(t("delete"), t("confirmDelete", { name }), () => store.remove(p.id), "ghost danger")));
        })));
    }

    function backupCard() {
      const fileInput = h("input", { type: "file", accept: ".json,application/json", class: "hidden", onchange: async e => {
        const file = e.target.files[0]; if (!file) return;
        try { toast(t("importDone", { n: store.importJSON(await file.text()) })); } catch (err) { toast(t("importFailed")); }
      } });
      return h("section", { class: "card" },
        h("h2", {}, t("backup")),
        h("p", { class: "muted" }, t("backupIntro")),
        h("div", { class: "row" },
          h("button", { type: "button", class: "ghost", onclick: () => {
            const blob = new Blob([store.exportJSON()], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = h("a", { href: url, download: "v3-produktionsatlas-plaene.json" });
            document.body.append(a); a.click(); a.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
          } }, t("exportPlans")),
          h("button", { type: "button", class: "ghost", onclick: () => fileInput.click() }, t("importPlans")),
          fileInput));
    }

    function getKnown() {
      return known || (known = root.V3.savegame.knownFromData(model.data));
    }
    async function parseFile(file, preferTag) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      return root.V3.savegame.read(bytes, { known: getKnown(), preferTag: preferTag || undefined });
    }

    async function readFile(file) {
      save.status = "reading"; save.error = null; app.rerender();
      try {
        const res = await parseFile(file, store.profile.country);
        save.result = res;
        save.status = res.ok ? "done" : "error";
        save.error = res.ok ? null : res.error;
      } catch (err) {
        save.status = "error";
        save.error = err.message === "binary" ? "binary" : err.message;
      }
      app.rerender();
    }

    const round = m => Object.fromEntries(Object.entries(m || {}).map(([g, v]) => [g, Math.round(v * 10) / 10]));
    // Erloes, Warenkosten, Gewinn und Kasse je Gebaeude (Pfund pro Woche, ganze Pfund; null = nicht im Save)
    const money4 = b => Object.fromEntries(["revenue", "cost", "profit", "cash"].map(k => [k, b[k] === null || b[k] === undefined ? null : Math.round(b[k])]));

    /** Spielstand in den Plan der Partie uebernehmen. Automatisch (Live-Ordner): Plan nicht in den Vordergrund holen,
        eigene Umbenennung und im Planer geaenderte Verfahren behalten. */
    /** Land im Spielstand waehlen: erkanntes Land zuerst, dann alle Laender mit Gebaeuden (auch spaeter gegruendete);
        Laender, die es im Spielstand nicht gibt (formbar, freilassbar oder aufgeloest), stehen aufklappbar darunter. */
    function saveCountryPicker(r) {
      const inSave = new Set(r.countries.map(c => c.tag));
      const levelsOf = Object.fromEntries(r.countries.map(c => [c.tag, c.levels]));
      const ordered = r.countries.map(c => c.tag).sort((a, b) => (b === r.detected) - (a === r.detected) || levelsOf[b] - levelsOf[a]);
      const notYet = Object.keys(model.data.countries).filter(tag => !inSave.has(tag))
        .sort((a, b) => countryName(a).localeCompare(countryName(b)));
      const groups = [
        { label: t("groupInSave"), items: ordered.map(tag => ({ tag, sub: t("levelsShort", { n: num(levelsOf[tag], 0) }),
          badges: tag === r.detected ? [t("badgeDetected")] : [] })) },
        { label: t("groupFormable"), items: notYet.map(tag => ({ tag, sub: t("notFormedYet"), disabled: true })), collapsed: true },
      ];
      return countryPicker({ q: saveQuery, setQ: v => { saveQuery = v; }, groups, selected: r.country,
        onPick: tag => { save.result = { ...r, ...r.forCountry(tag) }; app.rerender(); },
        keyPrefix: "sc-", searchKey: "save-country-search", label: t("yourCountry") });
    }

    // ---- Verlauf fuer die Boerse ----
    const dateKey = d => { const [y, m, dd] = String(d || "0.0.0").split(".").map(Number); return y * 10000 + (m || 0) * 100 + (dd || 0); };
    /**
     * Kurs, Angebot und Nachfrage deines Markts (und beobachteter fremder Maerkte) zu einem Save. Wie im Marktfenster des
     * Spiels zaehlen Einfuhren zum Angebot und Ausfuhren zur Nachfrage (Handel der Handelszentren, seit 1.15 im Save).
     */
    function snapshotOf(r, watch) {
      const snap = { date: r.date, price: {}, supply: {}, demand: {} };
      const tr = r.savedTrade?.market || {}; // negativ = Einfuhr
      const goods = r.world?.goods || {};
      for (const g of new Set([...Object.keys(goods), ...Object.keys(tr)])) {
        const w = goods[g] || {};
        if (Number.isFinite(w.price)) snap.price[g] = w.price;
        snap.supply[g] = (w.mp || 0) + Math.max(0, -(tr[g] || 0));
        snap.demand[g] = (w.mc || 0) + Math.max(0, tr[g] || 0);
      }
      const withTrade = (m, base, sign) => { const out = { ...(base || {}) };
        for (const [g, v] of Object.entries(m.trade || {})) if (sign * v > 0) out[g] = (out[g] || 0) + Math.abs(v);
        return out; };
      const others = Object.fromEntries((r.world?.markets || []).filter(m => watch.includes(m.leader))
        .map(m => [m.leader, { price: m.prices, supply: withTrade(m, m.supply, -1), demand: withTrade(m, m.demand, 1) }]));
      if (Object.keys(others).length) snap.markets = others;
      return snap;
    }
    function mergeHistory(history, snap) {
      return [...(history || []).filter(s => s.date !== snap.date), snap].sort((a, b) => dateKey(a.date) - dateKey(b.date)).slice(-240);
    }
    /** Weltmarkt-Verlaeufe mehrerer Saves zu einem Verlauf zusammenfuehren (Wochenraster, hoechstens 10 Jahre). */
    function mergeWorld(prev, ph) {
      if (!ph?.goods) return prev || null;
      const { dayOf } = root.V3.ui;
      const step = ph.stepDays || 7, end = dayOf(ph.end);
      const pts = {}; // Ware -> Tag -> Kurs
      const add = (g, d, v) => { if (Number.isFinite(v)) (pts[g] = pts[g] || {})[d] = v; };
      if (prev?.goods) for (const [g, list] of Object.entries(prev.goods)) list.forEach((v, i) => add(g, prev.start + i * prev.step, v));
      for (const [g, list] of Object.entries(ph.goods)) list.forEach((v, i) => add(g, end - (list.length - 1 - i) * step, v));
      const days = Object.values(pts).flatMap(m => Object.keys(m).map(Number));
      const last = Math.max(...days);
      const start = Math.max(Math.min(...days), last - 520 * step);
      const n = Math.floor((last - start) / step) + 1;
      const goods = {};
      for (const [g, m] of Object.entries(pts)) {
        // auf das Wochenraster legen (Saves koennen um Tage versetzt sein)
        const arr = new Array(n).fill(null);
        for (const [d, v] of Object.entries(m)) { const i = Math.round((Number(d) - start) / step); if (i >= 0 && i < n) arr[i] = v; }
        goods[g] = arr;
      }
      return { step, start, goods };
    }

    /** Aelterer Save derselben Partie: nur den Verlauf ergaenzen, aktuellen Stand nicht ueberschreiben. */
    function addHistoryOnly(profileId, r) {
      store.updateProfileById(profileId, p => {
        if (!p.economy) return;
        const watch = (p.economy.watch || []).slice(0, 5);
        if (r.world && r.date) p.economy.history = mergeHistory(p.economy.history, snapshotOf(r, watch));
        p.economy.worldHist = mergeWorld(p.economy.worldHist || mergeWorld(null, p.economy.priceHistory), r.priceHistory);
      }, "plan");
    }

    /** Mehrere Saves einlesen (Dateiauswahl oder ganzer Save-Ordner) und den Verlauf der passenden Partie(en) ergaenzen. */
    app.backfillSaves = async function (files) {
      const st = app.ui.backfill = { done: 0, total: files.length, added: 0, other: 0, failed: 0, from: null };
      app.rerender();
      for (const file of files) {
        try {
          const r = await parseFile(file, store.profile.country);
          if (!r.ok) st.failed++;
          else {
            const key = r.playthrough || "land:" + r.country;
            const profile = Object.values(store.state.profiles).find(p => p.playthrough && p.playthrough === key);
            if (!profile || !profile.economy) st.other++;
            else if (dateKey(r.date) > dateKey(profile.economy.date)) { save.result = r; applySave({ auto: true, quiet: true }); st.added++; }
            else { addHistoryOnly(profile.id, r); st.added++; }
            if (r.ok && (!st.from || dateKey(r.date) < dateKey(st.from))) st.from = r.date;
          }
        } catch (e) { st.failed++; }
        st.done++;
        app.rerender();
      }
      st.finished = true;
      toast(t("backfillDone", { n: st.added, from: st.from || "?" }));
      app.rerender();
    };
    /** Alle .v3-Dateien des verbundenen Save-Ordners (fuer "Alle Saves im Ordner einlesen"). */
    app.saveFolderFiles = async function () {
      const dir = save.handle;
      if (!dir) return null;
      const out = [];
      for await (const e of dir.values()) if (e.kind === "file" && /\.v3$/i.test(e.name)) out.push(await e.getFile());
      return out.sort((a, b) => a.lastModified - b.lastModified);
    };

    function applySave(opts) {
      const auto = opts?.auto === true;
      const r = save.result;
      if (!r || !r.ok) return;
      // Ein Plan je Partie (ohne Partie-ID: je Land): vorhandenen Plan aktualisieren, sonst neuen anlegen.
      const key = r.playthrough || "land:" + r.country;
      let profile = Object.values(store.state.profiles).find(p => p.playthrough && p.playthrough === key);
      const cname = r.country ? countryName(r.country) : "?";
      if (!profile) {
        profile = store.add(newProfile(cname + " – " + (r.date || ""),
          { country: r.country, playthrough: key }));
      } else if (!auto) store.activate(profile.id);
      // aelter als der aktuelle Stand dieser Partie: nur den Verlauf ergaenzen
      const cur = store.state.profiles[profile.id];
      if (cur.economy?.date && r.date && dateKey(r.date) < dateKey(cur.economy.date)) {
        addHistoryOnly(profile.id, r);
        if (!opts?.quiet) toast(t("historyAdded", { date: r.date }));
        return;
      }
      const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
      store.updateProfileById(profile.id, p => {
        if (r.country) p.country = r.country; // z. B. Preussen -> Deutschland nach der Gruendung: Farbe und Name folgen
        p.research = r.research.filter(x => model.techs[x]);
        p.plan.existing = Object.fromEntries(Object.entries(r.existing).filter(([b]) => model.buildings[b]));
        const savePms = {};
        for (const [b, pms] of Object.entries(r.pms)) {
          if (!model.buildings[b]) continue;
          savePms[b] = model.fromList(b, pms);
          const own = p.plan.pms[b] && p.savePms && !same(p.plan.pms[b], p.savePms[b]);
          if (!auto || !own) p.plan.pms[b] = savePms[b];
        }
        p.savePms = savePms;
        const autoName = cname + " – " + r.date;
        if (r.date && (!auto || !p.autoName || p.name === p.autoName)) { p.name = autoName; p.autoName = autoName; }
        // Landesboni je Gebaeudetyp messen (Durchsatz minus Skaleneffekt minus Forschung)
        const bonus = root.V3.economy.measureCountryBonus(model, r.buildings || [], p.research);
        p.plan.countryBonus = Object.fromEntries(Object.entries(bonus).map(([b, v]) => [b, v.pct]));
        if (r.colors && Object.keys(r.colors).length) setTimeout(() => store.addCountryColors(r.colors), 0);
        p.laws = r.laws || null;
        // Boerse: Kurs, Angebot und Nachfrage deines Markts je Save sammeln (gleiches Datum ersetzt, nach Datum sortiert);
        // fremde Maerkte, die du dir ansiehst (hoechstens 5), ebenso. Weltmarkt-Verlaeufe mehrerer Saves zusammenfuehren.
        const watch = (p.economy?.watch || []).slice(0, 5);
        const history = r.world && r.date ? mergeHistory(p.economy?.history, snapshotOf(r, watch)) : p.economy?.history || [];
        const worldHist = mergeWorld(p.economy?.worldHist || mergeWorld(null, p.economy?.priceHistory), r.priceHistory);
        // Bevoelkerungskonsum (Schaetzung aus Pops, Kaufpaketen und Beduerfnissen; am Weltmarkt geeicht)
        const eco = root.V3.economy;
        const worldPrices = Object.fromEntries(Object.entries(r.priceHistory?.goods || {}).map(([g, l]) => [g, l[l.length - 1]]));
        // Seit 1.15 stehen die Kaufgewichte je Staat und Kultur im Save: Konsum = Verbraucher x Kaufpaket x Anteil / Grundpreis,
        // ohne Eichung (am 1.15.3-Save gegen die Kurs-Rueckrechnung geprueft). Aeltere Saves: Schaetzung, am Weltmarkt geeicht.
        const pg = r.world?.popGoods;
        const popFactor = pg ? { exact: true } : r.world ? eco.popCalibration(model, r.world, worldPrices) : null;
        const mSupply = Object.fromEntries(Object.entries(r.world?.goods || {}).map(([g, w]) => [g, w.mp]));
        const wSupply = Object.fromEntries(Object.entries(r.world?.goods || {}).map(([g, w]) => [g, w.wp]));
        const pw = r.world?.popWealth;
        const popConsumed = pg ? pg.country : popFactor && pw ? eco.popDemand(model, pw.country, mSupply, popFactor) : null;
        const popMarket = pg ? pg.market : popFactor && pw ? eco.popDemand(model, pw.market, mSupply, popFactor) : null;
        const popWorld = pg ? pg.world : popFactor && pw ? eco.popDemand(model, pw.world, wSupply, popFactor) : null;
        if (history.length && popMarket) history[history.findIndex(s => s.date === r.date)].pop = popMarket;
        p.economy = r.flows ? { country: r.country, date: r.date, produced: r.flows.produced, consumed: r.flows.consumed, bonus, world: r.world || null,
          population: r.population || null, finance: r.finance || null, priceHistory: r.priceHistory || null, history, watch, worldHist,
          popConsumed, popMarket, popWorld, popFactor, military: r.military || null, popTypes: r.popTypes || null, savedTrade: r.savedTrade || null,
          access: r.access || null, version: r.version || null,
          buildings: (r.buildings || []).map(b => ({ ...b, input: round(b.input), output: round(b.output),
            staffed: b.staffed === null ? null : Math.round(b.staffed * 100) / 100,
            throughput: b.throughput === null ? null : Math.round(b.throughput * 1000) / 1000,
            ...money4(b), shortage: b.shortage === null || b.shortage === undefined ? null : Math.round(b.shortage * 1000) / 1000 })) } : null;
      }, "research");
      if (!opts?.quiet) toast(t("applied", { name: store.state.profiles[profile.id]?.name || "" }));
    }

    // ---- Live-Verbindung zum Spielstand-Ordner (File System Access API, Chrome/Edge) ----
    // Der Ordner-Zugriff wird in IndexedDB gemerkt; nach dem Neuladen genuegt ein Klick (Browser fragt einmal nach).
    function idb(mode, fn) {
      return new Promise((resolve, reject) => {
        const req = indexedDB.open("v3-produktionsatlas", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("kv");
        req.onerror = () => reject(req.error);
        req.onsuccess = () => {
          try {
            const tx = req.result.transaction("kv", mode);
            const r = fn(tx.objectStore("kv"));
            tx.oncomplete = () => resolve(r && r.result);
            tx.onerror = () => reject(tx.error);
          } catch (err) { reject(err); }
        };
      });
    }
    const remember = handle => idb("readwrite", st => st.put(handle, "saveDir")).catch(() => {});
    const forget = () => idb("readwrite", st => st.delete("saveDir")).catch(() => {});

    async function tick() {
      const handle = save.handle;
      if (!handle || save.busy) return;
      save.busy = true;
      try {
        let newest = null;
        for await (const entry of handle.values()) {
          if (entry.kind !== "file" || !/\.v3$/i.test(entry.name)) continue;
          const f = await entry.getFile();
          if (!newest || f.lastModified > newest.lastModified) newest = f;
        }
        if (newest && newest.lastModified !== save.lastModified) {
          await readFile(newest);
          if (save.handle !== handle) return; // inzwischen getrennt
          // Nur bei Erfolg merken: Wird die Datei gerade noch geschrieben, klappt es beim naechsten Durchlauf.
          if (save.result?.ok) {
            save.lastModified = newest.lastModified;
            applySave({ auto: true });
            save.last = { file: newest.name, date: save.result.date, at: new Date() };
            app.rerender();
          }
        }
      } catch (err) {
        if (save.handle !== handle) return;
        // Erlaubnis entzogen: "Wieder verbinden" anbieten; Ordner weg: Verbindung beenden und melden
        if (err && err.name === "NotAllowedError") { stopWatching(false); save.stored = handle; app.rerender(); }
        else if (err && err.name === "NotFoundError") { stopWatching(true); save.status = "error"; save.error = "folderGone"; app.rerender(); }
      } finally {
        save.busy = false;
      }
    }

    function startWatching(handle) {
      save.handle = handle;
      save.stored = null;
      save.lastModified = 0;
      clearInterval(save.timer);
      // Bewusst auch bei verdecktem Tab (waehrend du spielst); der Browser drosselt dann hoechstens auf 1x pro Minute.
      save.timer = setInterval(tick, POLL_MS);
      tick();
      app.rerender();
    }

    function stopWatching(clearStored = true) {
      clearInterval(save.timer);
      save.timer = null;
      save.handle = null;
      if (clearStored) { save.stored = null; forget(); }
      app.rerender();
    }

    /* Spielstaende liegen immer unter Dokumente/Paradox Interactive/Victoria 3/save games. Ein Browser darf einen Pfad
       aber nicht selbst oeffnen: Der Dialog startet deshalb in "Dokumente" (beim naechsten Mal im zuletzt gewaehlten
       Ordner), und vom gewaehlten Ordner aus sucht der Atlas den Save-Ordner selbst. Nur wenn er ihn nicht findet, fragt er. */
    const SAVE_PATH = ["Paradox Interactive", "Victoria 3", "save games"];
    async function hasSaves(dir) {
      try { for await (const e of dir.values()) if (e.kind === "file" && /\.v3$/i.test(e.name)) return true; } catch (e) { /* */ }
      return false;
    }
    async function resolveSaveDir(dir) {
      if (String(dir.name || "").toLowerCase() === "save games" || await hasSaves(dir)) return dir;
      // Gewaehlt: Dokumente, "Paradox Interactive" oder "Victoria 3" -> den Rest des Pfads selbst gehen
      for (let i = 0; i < SAVE_PATH.length; i++) {
        let cur = dir;
        try {
          for (const part of SAVE_PATH.slice(i)) cur = await cur.getDirectoryHandle(part);
          return cur;
        } catch (e) { /* naechste Variante */ }
      }
      return null;
    }

    async function watchFolder() {
      if (!root.showDirectoryPicker) { save.showFolderHelp = true; app.rerender(); return; }
      let picked;
      try { picked = await root.showDirectoryPicker({ id: "v3saves", mode: "read", startIn: "documents" }); } catch (e) { return; }
      const dir = await resolveSaveDir(picked);
      if (!dir) { save.folderNotFound = picked.name || "?"; app.rerender(); return; }
      save.folderNotFound = null;
      remember(dir);
      startWatching(dir);
    }

    async function reconnect() {
      const handle = save.stored;
      if (!handle) return;
      try {
        const state = await handle.requestPermission({ mode: "read" });
        if (state === "granted") startWatching(handle);
      } catch (e) { stopWatching(true); }
    }

    // Beim Start: gemerkten Ordner wiederfinden; ist die Erlaubnis noch da, sofort weiter beobachten.
    if (root.indexedDB && root.showDirectoryPicker) {
      idb("readonly", st => st.get("saveDir")).then(async handle => {
        if (!handle) return;
        try {
          if ((await handle.queryPermission({ mode: "read" })) === "granted") startWatching(handle);
          else { save.stored = handle; app.rerender(); }
        } catch (e) { /* */ }
      }).catch(() => {});
    }

    function folderHelp() {
      if (!browser.brave) return h("p", { class: "note" }, t("noFolderApi"));
      return h("div", { class: "note" },
        h("b", {}, t("braveTitle")),
        h("ol", {},
          h("li", {}, t("braveStep1"), " ", h("code", {}, BRAVE_FLAG), " ",
            h("button", { type: "button", class: "ghost small-btn", onclick: async () => {
              try { await navigator.clipboard.writeText(BRAVE_FLAG); toast(t("copied")); } catch (e) { /* */ }
            } }, t("copy"))),
          h("li", {}, t("braveStep2")),
          h("li", {}, t("braveStep3"))),
        h("p", { class: "muted small" }, t("braveNote")));
    }

    /**
     * Hinweise, wenn der Save nicht zum Datenstand des Atlas passt: andere Spielversion oder Inhalte, die die Spieldaten
     * nicht kennen (Mods). Die Rechnungen nutzen weiter die Spieldaten des Atlas; Unbekanntes faellt aus Planer und Bilanz.
     */
    function contentNotes(r) {
      const gap = versionGap(r.version, model.data.version);
      const unk = r.unknown || {};
      const kinds = ["buildings", "methods", "techs"].filter(k => unk[k]?.length);
      const notes = [];
      if (gap) notes.push(h("p", { class: "notice" + (gap === "newer" ? " warn" : ""), "data-key": "save-version" },
        t(gap === "newer" ? "saveNewer" : "saveOlder", { save: r.version, data: model.data.version })));
      if (kinds.length) notes.push(h("div", { class: "notice warn", "data-key": "save-unknown" },
        h("p", {}, t(gap ? "saveUnknownVersion" : "saveUnknownMods", { list: kinds.map(k => t("saveUnknown_" + k, { n: unk[k].length })).join(", ") })),
        h("details", {}, h("summary", {}, t("saveUnknownShow")),
          kinds.map(k => h("p", { class: "small muted" }, h("b", {}, t("saveUnknown_" + k, { n: unk[k].length })), ": ",
            unk[k].slice(0, 30).join(", ") + (unk[k].length > 30 ? " …" : ""))))));
      return notes.length ? h("div", { class: "notices" }, notes) : null;
    }

    function saveCard() {
      const fileInput = h("input", { type: "file", accept: ".v3,.txt", class: "hidden",
        onchange: e => e.target.files[0] && readFile(e.target.files[0]) });
      let status = null;
      if (save.status === "reading") status = h("p", {}, t("reading"));
      else if (save.status === "error") {
        const known = ["binary", "noBuildings", "noCountries", "noStates", "noLevels", "noPlayer", "zip", "truncated", "folderGone"];
        status = h("p", { class: "error" }, known.includes(save.error) ? t("saveErr_" + save.error) : t("saveError", { msg: save.error }));
      } else if (save.status === "done") {
        const r = save.result;
        status = h("div", {},
          h("p", {}, h("span", { class: "pill" }, r.kind === "binary" ? t("kindBinary") : t("kindText")), " ",
            t("saveRead", { country: countryName(r.country), date: r.date || "?",
              techs: r.research.length, buildings: Object.keys(r.existing).length })),
          contentNotes(r),
          r.countries.length > 1 ? h("div", { class: "field" }, h("span", {}, r.detected ? t("yourCountry") : t("pickCountry")),
            saveCountryPicker(r)) : null,
          h("button", { type: "button", class: "primary", onclick: applySave }, t("applySave")));
      }
      return h("section", { class: "card" },
        h("h2", {}, t("savegame"), " ", h("span", { class: "pill warn" }, t("experimental"))),
        h("p", { class: "muted" }, t("savegameIntro")),
        h("p", { class: "muted small" }, t("savegameNote")),
        h("div", { class: "row" },
          h("button", { type: "button", class: "ghost", onclick: () => fileInput.click() }, t("pickSave")),
          save.handle
            ? h("button", { type: "button", class: "ghost", onclick: () => stopWatching(true) }, t("stopWatching"))
            : save.stored
              ? h("button", { type: "button", class: "primary", onclick: reconnect }, t("reconnect", { name: save.stored.name }))
              : h("button", { type: "button", class: "ghost", "data-key": "watch-folder", onclick: watchFolder }, t("watchFolder")),
          fileInput),
        browser.folderApi && !save.handle && !save.stored ? h("p", { class: "muted small" }, t("watchFolderHint")) : null,
        save.folderNotFound && !save.handle ? h("p", { class: "error", role: "alert" }, t("watchFolderNotFound", { name: save.folderNotFound })) : null,
        !browser.folderApi && (browser.brave || save.showFolderHelp) ? folderHelp() : null,
        save.handle ? h("p", { class: "live" }, h("span", { class: "dot", "aria-hidden": "true" }),
          t("watching", { name: save.handle.name })) : null,
        save.stored && !save.handle ? h("p", { class: "muted small" }, t("reconnectHint")) : null,
        save.handle && save.last ? h("p", { class: "muted small" }, t("lastRead", { file: save.last.file, date: save.last.date || "?",
          time: save.last.at.toLocaleTimeString(root.V3.i18n.getLang() === "en" ? "en-GB" : "de-DE", { hour: "2-digit", minute: "2-digit" }) })) : null,
        status,
        save.result?.diag ? h("button", { type: "button", class: "link", onclick: async () => {
          try { await navigator.clipboard.writeText(JSON.stringify(save.result.diag, null, 1)); toast(t("copied")); } catch (e) { /* */ }
        } }, t("diagnostics")) : null);
    }

    return {
      render() {
        return h("div", { class: "games-view" },
          h("div", { class: "page-head" }, h("h1", {}, t("gamesTitle"))),
          h("div", { class: "games-grid" }, newGameCard(), h("div", { class: "stack" }, plansCard(), saveCard(), backupCard())));
      },
    };
  }

  root.V3.views = root.V3.views || {};
  root.V3.views.games = createGamesView;
})(window);
