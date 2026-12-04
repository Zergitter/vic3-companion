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

  const api = { h, icon, iconSrc, goodChip, techChip, render, debounce, toast, confirmButton };
  root.V3.ui = api;
})(window);
