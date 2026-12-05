/* Kleine DOM-Helfer und gemeinsame Bausteine (Symbole, Waren-Chips, Fokus-Erhalt). */
(function (root) {
  "use strict";
  const { n, num } = root.V3.i18n;

  /** h("div", {class: "x", onclick: fn}, child, ...) */
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "class") el.className = v;
      else if (k === "html") el.innerHTML = v;
      else if (k in el && typeof v !== "string") el[k] = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat(Infinity)) {
      if (c === null || c === undefined || c === false) continue;
      el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    }
    return el;
  }

  function iconSrc(id) {
    if (!id) return null;
    const embedded = root.V3_ICONS && root.V3_ICONS[id];
    return embedded || "../data/icons/" + id + ".webp";
  }

  function icon(id, size = 24, alt = "") {
    const src = iconSrc(id);
    if (!src) return h("span", { class: "icon icon-empty", style: `width:${size}px;height:${size}px` });
    return h("img", { class: "icon", src, width: size, height: size, alt, loading: "lazy", decoding: "async" });
  }

  /** Klickbarer Waren-Chip: fuehrt zur Ware (bzw. ruft onClick auf). */
  function goodChip(model, good, amount, opts = {}) {
    const g = model.goods[good];
    const label = [icon(g?.icon, opts.size || 20), h("span", {}, n(g))];
    if (amount !== undefined && amount !== null) label.push(h("b", {}, num(amount)));
    const href = opts.href === undefined ? "#/waren/" + good : opts.href;
    return h(href ? "a" : "button", {
      class: "chip" + (opts.class ? " " + opts.class : ""), href: href || null, type: href ? null : "button",
      title: opts.title || null, onclick: opts.onClick || null, "data-good": good,
    }, label);
  }

  function techChip(model, techId, opts = {}) {
    const t = model.techs[techId];
    return h("a", { class: "chip chip-tech" + (opts.done ? " done" : ""), href: "#/forschung/" + techId }, icon(t?.icon, 18), n(t));
  }

  /** Rendert `build()` in `container` und stellt den Fokus anhand von data-key wieder her. */
  function render(container, build) {
    const active = document.activeElement;
    const key = active && container.contains(active) ? active.getAttribute("data-key") : null;
    const sel = active && key && typeof active.selectionStart === "number" ? [active.selectionStart, active.selectionEnd] : null;
    const scrollY = window.scrollY;
    const out = build();
    container.replaceChildren(...[].concat(out).filter(x => x !== null && x !== undefined && x !== false));
    if (key) {
      const el = container.querySelector(`[data-key="${CSS.escape(key)}"]`);
      if (el) {
        el.focus({ preventScroll: true });
        if (sel && typeof el.setSelectionRange === "function") { try { el.setSelectionRange(sel[0], sel[1]); } catch (e) { /* */ } }
      }
    }
    window.scrollTo(0, scrollY);
  }

  function debounce(fn, ms) {
    let tm;
    return (...a) => { clearTimeout(tm); tm = setTimeout(() => fn(...a), ms); };
  }

  function toast(text) {
    const el = h("div", { class: "toast", role: "status" }, text);
    document.body.append(el);
    setTimeout(() => el.remove(), 3200);
  }

  /** Zweistufiger Knopf statt confirm(): erster Klick fragt nach, zweiter fuehrt aus (4 s Zeitfenster). */
  function confirmButton(label, confirmLabel, onConfirm, cls = "ghost") {
    let timer = null;
    const btn = h("button", { type: "button", class: cls, onclick: () => {
      if (btn.dataset.armed) { clearTimeout(timer); onConfirm(); return; }
      btn.dataset.armed = "1"; btn.textContent = confirmLabel; btn.classList.add("armed");
      timer = setTimeout(() => { delete btn.dataset.armed; btn.textContent = label; btn.classList.remove("armed"); }, 4000);
    } }, label);
    return btn;
  }

  /** Spieldatum "1861.6.5" <-> fortlaufende Tage (365-Tage-Jahre wie im Spiel). */
  const MONTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  function dayOf(date) {
    const [y, m, d] = String(date || "").split(".").map(Number);
    if (!y) return null;
    return y * 365 + MONTHS.slice(0, (m || 1) - 1).reduce((a, b) => a + b, 0) + (d || 1) - 1;
  }
  function dateOf(day) {
    const y = Math.floor(day / 365);
    let r = Math.round(day - y * 365), m = 0;
    while (m < 11 && r >= MONTHS[m]) { r -= MONTHS[m]; m++; }
    return y + "." + (m + 1) + "." + (r + 1);
  }

  /** Suchtext vergleichbar machen: ohne Akzente, klein ("Österreich" -> "osterreich"). */
  const fold = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

  /** Landesname in der aktiven Sprache, sonst das Kuerzel. */
  const countryName = (model, tag) => (Object.hasOwn(model.data.countries, tag) ? n(model.data.countries[tag]) : tag);

  /**
   * Sortierbarer Spaltenkopf: Klick sortiert nach key, erneuter Klick dreht die Richtung (Namen aufsteigend, Zahlen absteigend).
   * sort = {key, dir}; onSort(neueSortierung); opts.prefix = data-key-Praefix, opts.cls = Zusatzklasse, opts.attrs = weitere Attribute.
   */
  function sortTh(sort, key, label, onSort, opts = {}) {
    const on = sort.key === key;
    return h("th", { class: (key === "name" ? "" : "num ") + "sortable" + (opts.cls ? " " + opts.cls : ""),
      "aria-sort": on ? (sort.dir < 0 ? "descending" : "ascending") : null, ...(opts.attrs || {}) },
      h("button", { type: "button", class: "link", "data-key": (opts.prefix || "sort-") + key,
        onclick: () => onSort(on ? { key, dir: -sort.dir } : { key, dir: key === "name" ? 1 : -1 }) },
        label, on ? (sort.dir < 0 ? " ▾" : " ▴") : ""));
  }

  /** Lesbarer Schluessel als Ersatzname: "building_iron_mine" -> "Iron Mine", "STATE_NEW_YORK" -> "New York". */
  const prettyKey = key => String(key || "").replace(/^(STATE_|building_)/i, "").toLowerCase().split("_")
    .map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  /**
   * Name eines Gebaeudetyps: produzierende Gebaeude und solche ohne Warenausstoss aus den Spieldaten, Firmensitze als
   * "Firmensitz <Firma>", sonst der lesbare Schluessel (Mods).
   */
  function buildingName(model, id) {
    if (model.buildings[id]) return n(model.buildings[id]);
    const named = model.data.buildingNames?.[id];
    if (named) return n(named);
    const m = /^building_(regional_)?(company_.+)$/.exec(id || "");
    const company = m && model.data.companyNames?.[m[2]];
    if (company) return root.V3.i18n.t(m[1] ? "regionalHq" : "companyHq", { name: n(company) });
    return prettyKey(id);
  }

  const api = { h, icon, iconSrc, goodChip, techChip, render, debounce, toast, confirmButton, dayOf, dateOf, fold, countryName, sortTh, buildingName, prettyKey };
  root.V3.ui = api;
})(window);
