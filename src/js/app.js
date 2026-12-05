/* Einstieg: Router (#/waren/<ware>, #/planer, #/wirtschaft, #/bevoelkerung, #/militaer, #/forschung/<tech>, #/spiele), Kopfzeile, Sprache. */
(function (root) {
  "use strict";
  const { h, icon, render } = root.V3.ui;
  const i18n = root.V3.i18n;
  const { t, n } = i18n;

  const ROUTES = [["waren", "navGoods"], ["planer", "navPlan"], ["wirtschaft", "navEconomy"], ["bevoelkerung", "navPopulation"], ["militaer", "navMilitary"],
    ["forschung", "navResearch"], ["spiele", "navGames"]];

  function start() {
    const data = root.V3_DATA;
    const model = root.V3.model.createModel(data);
    let storage = null;
    try { storage = root.localStorage; } catch (e) { storage = null; }
    const store = root.V3.store.createStore(storage);
    i18n.setLang(store.state.lang);
    document.documentElement.lang = i18n.getLang();
    /** Design setzen; im viktorianischen Design die Farbe des Landes im aktiven Plan als Akzent. */
    const applyTheme = () => {
      const root = document.documentElement;
      const victorian = store.state.theme === "victorian";
      root.dataset.theme = victorian ? "victorian" : "modern";
      const tag = store.profile.country;
      const own = (obj, k) => (obj && Object.hasOwn(obj, k) ? obj[k] : undefined);
      let rgb = tag && (own(store.state.countryColors, tag) || own(model.data.countries, tag)?.color);
      if (!Array.isArray(rgb) || rgb.length !== 3) rgb = null;
      const use = victorian && rgb && store.state.nationColor !== false;
      root.dataset.nation = use ? "on" : "off";
      for (const k of ["main", "light", "dark", "ink", "raw", "neutral", "neutral-light", "neutral-dark"]) root.style.removeProperty("--nation-" + k);
      if (use) {
        const th = V3.colors.themeFrom(rgb);
        for (const [k, v] of Object.entries(th)) root.style.setProperty("--nation-" + k, v);
      }
    };
    applyTheme();
    let settingsOpen = false;

    const app = { model, store, ui: {}, lastResult: null };
    const views = {
      waren: root.V3.views.goods(app),
      planer: root.V3.views.plan(app),
      wirtschaft: root.V3.views.economy(app),
      bevoelkerung: root.V3.views.population(app),
      militaer: root.V3.views.military(app),
      forschung: root.V3.views.research(app),
      spiele: root.V3.views.games(app),
    };

    const header = document.getElementById("header");
    const main = document.getElementById("main");
    const footer = document.getElementById("footer");
    // Sprunglink: nicht ueber den Router (#main waere eine unbekannte Seite), sondern direkt in den Inhalt
    const skip = document.querySelector(".skip");
    skip.addEventListener("click", e => { e.preventDefault(); main.focus(); });

    function route() {
      const dec = s => { try { return decodeURIComponent(s); } catch (e) { return s; } };
      const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map(dec);
      const name = Object.hasOwn(views, parts[0] || "") ? parts[0] : "waren";
      return { name, params: parts.slice(1) };
    }

    function renderHeader() {
      const { name } = route();
      const profile = store.profile;
      const planName = profile.general ? t("generalPlan") : profile.name;
      // ueber render(): Fokus bleibt nach dem Neuzeichnen auf dem bedienten Knopf (data-key)
      render(header, () => [
        h("a", { class: "brand", href: "#/waren", "data-key": "brand" }, icon(model.goods.steel.icon, 34),
          h("span", {}, h("small", {}, "Victoria 3"), h("b", {}, t("appTitle")))),
        h("nav", { "aria-label": t("mainNav") }, ROUTES.map(([id, label]) =>
          h("a", { href: "#/" + id, "data-key": "nav-" + id, class: id === name ? "active" : null, "aria-current": id === name ? "page" : null }, t(label)))),
        h("div", { class: "header-right" },
          h("a", { class: "plan-chip", href: "#/spiele", "data-key": "plan-chip", title: t("activePlan") }, h("small", {}, t("activePlan")), h("span", {}, planName)),
          settingsMenu())]);
      footer.textContent = t("footer", { version: data.version });
      skip.textContent = t("skipToContent");
    }

    /** Einstellungen (Sprache, Design) an einer Stelle: Zahnrad-Knopf mit Aufklapp-Feld. */
    function settingsMenu() {
      const seg = (items, current, onPick, key) => h("div", { class: "seg", role: "group" }, items.map(([id, label]) =>
        h("button", { type: "button", class: current === id ? "on" : null, "aria-pressed": String(current === id), "data-key": key + "-" + id,
          onclick: () => onPick(id) }, label)));
      const theme = store.state.theme === "victorian" ? "victorian" : "modern";
      return h("div", { class: "settings" },
        h("button", { type: "button", class: "settings-btn" + (settingsOpen ? " on" : ""), "aria-expanded": String(settingsOpen),
          "aria-haspopup": "true", "data-key": "settings-btn", title: t("settings"),
          onclick: e => { e.stopPropagation(); settingsOpen = !settingsOpen; renderHeader(); } },
          h("span", { "aria-hidden": "true" }, "⚙"), h("span", { class: "settings-label" }, t("settings"))),
        settingsOpen ? h("div", { class: "settings-panel card", role: "dialog", "aria-label": t("settings"), onclick: e => e.stopPropagation() },
          h("h3", {}, t("settings")),
          h("div", { class: "field", role: "group", "aria-label": t("language") }, h("span", {}, t("language")),
            seg([["de", "Deutsch"], ["en", "English"]], i18n.getLang(), l => store.setLang(l), "lang")),
          h("div", { class: "field", role: "group", "aria-label": t("design") }, h("span", {}, t("design")),
            seg([["modern", t("themeModern")], ["victorian", t("themeVictorian")]], theme, v => store.setTheme(v), "theme")),
          nationSettings(),
          h("p", { class: "muted small" }, t("settingsNote"))) : null);
    }
    function nationSettings() {
      const colors = store.state.countryColors || {};
      const count = Object.keys(colors).length;
      const tag = store.profile.country;
      const country = tag && model.data.countries[tag];
      const picker = h("input", { type: "file", multiple: true, webkitdirectory: true, class: "hidden", "data-key": "colors-input",
        onchange: async e => {
          const files = [...e.target.files].filter(f => /\.txt$/i.test(f.name)
            && (!f.webkitRelativePath || /country_definitions/i.test(f.webkitRelativePath)));
          let map = {};
          for (const f of files) Object.assign(map, V3.colors.parseCountryColors(await f.text()));
          const n = Object.keys(map).length;
          if (n) store.addCountryColors(map);
          V3.ui.toast(n ? t("colorsLoaded", { n }) : t("colorsNone"));
        } });
      return h("div", { class: "field" }, t("nationColors"),
        h("label", { class: "check" }, h("input", { type: "checkbox", checked: store.state.nationColor !== false, "data-key": "nation-on",
          onchange: e => store.setNationColor(e.target.checked) }), t("nationUse")),
        h("small", { class: "muted" }, country
          ? (colors[tag] ? h("span", {}, h("span", { class: "swatch", style: "background:rgb(" + colors[tag].join(" ") + ")" }), " " + t("nationActive", { name: n(country) }))
            : t("nationMissing", { name: n(country) }))
          : t("nationNoCountry")),
        h("button", { type: "button", class: "ghost small-btn", "data-key": "colors-load", onclick: () => picker.click() }, t("colorsLoad")),
        h("small", { class: "muted" }, t("colorsHint", { n: count })),
        picker);
    }

    document.addEventListener("click", () => { if (settingsOpen) { settingsOpen = false; renderHeader(); } });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && settingsOpen) { settingsOpen = false; renderHeader(); } });

    app.rerender = function () {
      const { name, params } = route();
      render(main, () => views[name].render(params));
    };

    app.planGood = function (good) {
      store.updatePlan(p => {
        if (!p.targets.some(x => x.good === good)) p.targets.push({ good, amount: 100 });
      });
      location.hash = "#/planer";
      setTimeout(() => {
        const idx = store.plan.targets.findIndex(x => x.good === good);
        const el = document.querySelector(`[data-key="tg-amount-${idx}"]`);
        if (el) { el.focus(); el.select(); }
      }, 0);
    };

    /** Erste Zeile einer Konfiguration ("building_x" oder "building_x#ware") bzw. eines Gebaeudetyps. */
    app.firstRowOf = function (key) {
      const rows = app.lastResult?.rows || [];
      return (rows.find(r => r.config === key) || rows.find(r => r.building === key))?.good;
    };

    app.focusRow = function (key, isGood) {
      const good = isGood ? key : app.firstRowOf(key);
      const el = document.getElementById("row-" + good);
      if (!el) { location.hash = "#/waren/" + key; return; }
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
      el.querySelector("select")?.focus({ preventScroll: true });
    };

    store.subscribe(reason => {
      if (reason === "lang") { i18n.setLang(store.state.lang); document.documentElement.lang = i18n.getLang(); }
      applyTheme();
      renderHeader();
      app.rerender();
    });

    let lastRoute = null;
    function onRoute() {
      renderHeader();
      app.rerender();
      const key = location.hash.split("/").slice(0, 2).join("/");
      if (key !== lastRoute) { window.scrollTo(0, 0); lastRoute = key; }
    }
    root.addEventListener("hashchange", onRoute);
    onRoute();
    root.V3.app = app; // fuer Tests
  }

  /** Start mit Notausgang: Blockieren gespeicherte Daten die App, kann man sie sichern und zuruecksetzen. */
  function safeStart() {
    try { start(); } catch (err) {
      console.error(err);
      let raw = null;
      try { raw = root.localStorage.getItem(root.V3.store.KEY); } catch (e) { raw = null; }
      const main = document.getElementById("main");
      main.replaceChildren(h("div", { class: "card recovery" },
        h("h1", {}, t("recoveryTitle")), h("p", {}, t("recoveryText")),
        raw ? h("a", { class: "button ghost", download: "v3-produktionsatlas-rohdaten.json",
          href: URL.createObjectURL(new Blob([raw], { type: "application/json" })) }, t("recoverySave")) : null, " ",
        h("button", { type: "button", class: "primary", onclick: () => {
          try { root.localStorage.removeItem(root.V3.store.KEY); } catch (e) { /* */ }
          location.hash = ""; location.reload();
        } }, t("recoveryReset"))));
    }
  }
  root.V3.start = safeStart;
})(window);
