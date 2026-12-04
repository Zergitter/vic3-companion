/* Zustand und Speicherung (localStorage). Ein "Profil" = ein Spiel bzw. Plan
   mit eigener Forschung, Zielen, Quellen, Verfahren und Modifikatoren. */
(function (root) {
  "use strict";

  const KEY = "v3-produktionsatlas";
  const SCHEMA = 1;

  function emptyPlan() {
    return { targets: [], source: {}, pms: {}, throughput: { global: 0, buildings: {} }, existing: {}, scale: true };
  }

  function newProfile(name, extra = {}) {
    return {
      id: "p" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name, country: null, created: new Date().toISOString(),
      research: [], plan: emptyPlan(), ...extra,
    };
  }

  const TAG = /^[A-Z][A-Z0-9]{2}$/;
  const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;
  const BAD_KEYS = new Set(["__proto__", "constructor", "prototype"]);
  const isObj = v => !!v && typeof v === "object" && !Array.isArray(v);
  /** Nur eigene, unbedenkliche Schluessel uebernehmen (Schutz vor "__proto__" u. a. aus Backups). */
  const cleanMap = (v, keep = () => true) => {
    const out = {};
    if (isObj(v)) for (const [k, x] of Object.entries(v)) if (!BAD_KEYS.has(k) && keep(x)) out[k] = x;
    return out;
  };

  /** Profil aus Speicher oder Backup pruefen; null, wenn es kein brauchbares Profil ist. */
  function sanitizeProfile(p) {
    if (!isObj(p)) return null;
    const src = isObj(p.plan) ? p.plan : {};
    const plan = { ...emptyPlan(), ...cleanMap(src) };
    plan.throughput = { global: Number(src.throughput?.global) || 0, buildings: cleanMap(src.throughput?.buildings, x => Number.isFinite(Number(x))) };
    plan.targets = Array.isArray(src.targets) ? src.targets.filter(t => isObj(t) && typeof t.good === "string" && !BAD_KEYS.has(t.good))
      .map(t => ({ good: t.good, amount: Number(t.amount) || 0, ...(t.deficit ? { deficit: true } : {}) })) : [];
    for (const k of ["source", "pms", "existing", "countryBonus"]) if (k in plan) plan[k] = cleanMap(plan[k]);
    const id = typeof p.id === "string" && SAFE_ID.test(p.id) && !BAD_KEYS.has(p.id) ? p.id : newProfile(null).id;
    const out = { ...newProfile(typeof p.name === "string" ? p.name : "Plan"), ...cleanMap(p), id,
      country: typeof p.country === "string" && TAG.test(p.country) ? p.country : null,
      research: Array.isArray(p.research) ? p.research.filter(x => typeof x === "string") : [], plan };
    if (id === "general") out.general = true; else delete out.general;
    return out;
  }
  function sanitizeColors(map) {
    return cleanMap(map, rgb => Array.isArray(rgb) && rgb.length === 3 && rgb.every(x => Number.isFinite(x) && x >= 0 && x <= 255));
  }

  function createStore(storage) {
    let state = load();
    const listeners = new Set();

    function load() {
      let raw = null;
      try { raw = JSON.parse(storage?.getItem(KEY) || "null"); } catch (e) { raw = null; }
      if (!isObj(raw) || raw.schema !== SCHEMA || !isObj(raw.profiles)) return fresh();
      const profiles = {};
      for (const p of Object.values(raw.profiles)) { const c = sanitizeProfile(p); if (c) profiles[c.id] = c; }
      if (!profiles.general) profiles.general = newProfile(null, { id: "general", general: true });
      return { schema: SCHEMA, lang: raw.lang === "en" ? "en" : "de", theme: raw.theme === "victorian" ? "victorian" : "modern",
        nationColor: raw.nationColor !== false, countryColors: sanitizeColors(raw.countryColors),
        active: typeof raw.active === "string" && Object.hasOwn(profiles, raw.active) ? raw.active : "general", profiles };
    }
    function fresh() {
      const general = newProfile(null, { id: "general", general: true });
      return { schema: SCHEMA, lang: "de", active: "general", profiles: { general } };
    }

    function save() {
      try { storage?.setItem(KEY, JSON.stringify(state)); } catch (e) { /* z. B. privater Modus */ }
    }

    function emit(reason) {
      save();
      listeners.forEach(fn => fn(reason));
    }

    return {
      get state() { return state; },
      get profile() { return state.profiles[state.active]; },
      get plan() { return state.profiles[state.active].plan; },
      subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
      /** Aendert den aktiven Plan ueber eine Funktion und benachrichtigt die Ansichten. */
      updatePlan(fn, reason = "plan") { fn(this.plan); emit(reason); },
      updateProfile(fn, reason = "profile") { fn(this.profile); emit(reason); },
      /** Bestimmtes Profil aendern, ohne es zu aktivieren (z. B. Live-Uebernahme im Hintergrund). */
      updateProfileById(id, fn, reason = "profile") { if (Object.hasOwn(state.profiles, id)) { fn(state.profiles[id]); emit(reason); } },
      setResearch(list) { this.profile.research = [...new Set(list)]; emit("research"); },
      setLang(lang) { state.lang = lang; emit("lang"); },
      setTheme(theme) { state.theme = theme === "victorian" ? "victorian" : "modern"; emit("theme"); },
      setNationColor(on) { state.nationColor = !!on; emit("theme"); },
      addCountryColors(map) { state.countryColors = { ...(state.countryColors || {}), ...sanitizeColors(map) }; emit("theme"); },
      activate(id) { if (Object.hasOwn(state.profiles, id)) { state.active = id; emit("profile"); } },
      add(profile) { state.profiles[profile.id] = profile; state.active = profile.id; emit("profile"); return profile; },
      remove(id) {
        if (id === "general" || !Object.hasOwn(state.profiles, id)) return;
        delete state.profiles[id];
        if (state.active === id) state.active = "general";
        emit("profile");
      },
      rename(id, name) { if (Object.hasOwn(state.profiles, id) && name) { state.profiles[id].name = name; emit("profile"); } },
      /** Alle Daten verwerfen (Notausgang, falls gespeicherte Daten die App blockieren). */
      reset() { state = fresh(); emit("profile"); },
      exportJSON() { return JSON.stringify({ app: "v3-produktionsatlas", schema: SCHEMA, profiles: state.profiles }, null, 1); },
      /** Backup einlesen: erst alles pruefen, dann auf einmal uebernehmen (ungueltige Eintraege werden uebersprungen). */
      importJSON(text) {
        const raw = JSON.parse(text);
        if (!isObj(raw) || raw.app !== "v3-produktionsatlas" || !isObj(raw.profiles)) throw new Error("format");
        const incoming = {};
        for (const p of Object.values(raw.profiles)) { const c = sanitizeProfile(p); if (c) incoming[c.id] = c; }
        const count = Object.keys(incoming).length;
        if (!count) throw new Error("empty");
        Object.assign(state.profiles, incoming);
        emit("profile");
        return count;
      },
    };
  }

  const api = { createStore, newProfile, emptyPlan, KEY };
  root.V3 = root.V3 || {};
  root.V3.store = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
