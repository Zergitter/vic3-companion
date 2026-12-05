/* Einheiten- und Schiffstypen: Gattung (fuer Farbe und Summen) und Anzeigename.
 * Namen und Gattungen kommen aus den Spieldaten (data.unitTypes / data.shipTypes, aus combat_unit_types, ship_types und
 * der Lokalisierung). Fehlt ein Typ dort (z. B. aus einem Mod), raet der Atlas die Gattung aus dem Schluessel. */
(function (root) {
  "use strict";

  // Gattungen in fester Reihenfolge (= feste Farbe je Gattung, Kategorie-Palette Slot 1-5); Namen wie im Spiel
  const GROUPS = {
    army: [
      { id: "infantry", game: "combat_unit_group_infantry", de: "Infanterie", en: "Infantry" },
      { id: "artillery", game: "combat_unit_group_artillery", de: "Artillerie", en: "Artillery" },
      { id: "cavalry", game: "combat_unit_group_cavalry", de: "Kavallerie", en: "Cavalry" },
      { id: "marines", game: "combat_unit_group_marines", de: "Seesoldaten", en: "Marines" },
      { id: "other", de: "Sonstige", en: "Other" },
    ],
    fleet: [
      { id: "capital", game: "ship_group_capital_ships", de: "Großkampfschiffe", en: "Capital Ships" },
      { id: "cruisers", game: "ship_group_cruisers", de: "Kreuzer", en: "Cruisers" },
      { id: "torpedo", game: "ship_group_torpedo_craft", de: "Torpedoschiffe", en: "Torpedo Craft" },
      { id: "supply", game: "ship_group_supply_ships", de: "Versorgungsschiffe", en: "Supply Ships" },
      { id: "other", de: "Sonstige", en: "Other" },
    ],
  };
  const COLORS = ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b"];
  const BY_GAME = {};
  for (const kind of Object.keys(GROUPS)) for (const g of GROUPS[kind]) if (g.game) BY_GAME[g.game] = g.id;

  /** Gattung aus dem Schluessel raten, wenn der Typ nicht in den Spieldaten steht. */
  function guessGroup(key) {
    const k = key.toLowerCase();
    if (k.startsWith("ship_type_")) {
      if (/supply|tender/.test(k)) return "supply";
      if (/torpedo|submarine/.test(k)) return "torpedo";
      if (/line|ironclad|dreadnought|battleship|battlecruiser|man_o_war|monitor|carrier/.test(k)) return "capital";
      if (/frigate|cruiser|troop|corvette|sloop|gunboat|destroyer/.test(k)) return "cruisers";
      return "other";
    }
    if (/marine/.test(k)) return "marines";
    if (/infantry|militia|guard/.test(k)) return "infantry";
    if (/artillery|cannon|howitzer|heavy_tank|siege/.test(k)) return "artillery";
    if (/cavalry|hussar|dragoon|cuirassier|lancer|uhlan|tank/.test(k)) return "cavalry";
    return "other";
  }

  /** Name, Gattung und Farbe eines Typs; data = Spieldaten (optional). */
  function info(key, lang, data) {
    const kind = key.startsWith("ship_type_") ? "fleet" : "army";
    const d = (kind === "fleet" ? data?.shipTypes : data?.unitTypes)?.[key];
    const group = (d && BY_GAME[d.group]) || guessGroup(key);
    const name = d ? (lang === "en" ? d.en : d.de) || d.en
      : key.replace(/^(combat_unit_type_|ship_type_)/, "").replace(/_/g, " ").replace(/^./, c => c.toUpperCase());
    const gi = GROUPS[kind].findIndex(g => g.id === group);
    return { key, kind, group, name, groupIndex: gi, color: COLORS[gi], stats: d || null };
  }

  function groupName(kind, id, lang, data) {
    const g = GROUPS[kind].find(x => x.id === id);
    if (!g) return id;
    const loc = g.game && (kind === "fleet" ? data?.shipGroups : data?.unitGroups)?.[g.game];
    return (loc && (lang === "en" ? loc.en : loc.de)) || (lang === "en" ? g.en : g.de);
  }

  const api = { GROUPS, COLORS, info, groupName, guessGroup };
  root.V3 = root.V3 || {};
  root.V3.units = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
