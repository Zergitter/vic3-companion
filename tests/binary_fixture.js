// Erzeugt einen synthetischen BINAEREN Victoria-3-Spielstand nach der dokumentierten Kodierung
// (Victoria3-Tools, token-editing.md / save-file-format.md). Die Token-Nummern der Feldnamen werden
// ZUFAELLIG vergeben, damit der Test beweist, dass der Leser keine Token-Tabelle braucht.
// Kein echter Spielstand – nur Aufbau und Kodierung sind nachgebildet.
const zlib = require("node:zlib");

const T = { EQ: 0x0001, OPEN: 0x0003, CLOSE: 0x0004, I32: 0x000c, U32: 0x0014, F32: 0x000d, BOOL: 0x000e,
  STR: 0x000f, USTR: 0x0017, FIX: 0x0167, U64: 0x029c, I64: 0x0317 };

// Werte-Konstruktoren
const i32 = v => ({ t: "i32", v }), u32 = v => ({ t: "u32", v }), str = v => ({ t: "str", v }), ustr = v => ({ t: "ustr", v });
const fix = v => ({ t: "fix", v }), bool = v => ({ t: "bool", v }), u64 = v => ({ t: "u64", v }), i64 = v => ({ t: "i64", v });
const f32 = v => ({ t: "f32", v }), tok = name => ({ t: "tok", name });
const list = (...items) => ({ t: "list", items });      // { a b c }
const obj = (...pairs) => ({ t: "obj", pairs });         // { key=value ... } (key: string -> Token, number -> u32)

function encoder(seed) {
  let s = seed;
  const rnd = () => (s = (s * 1103515245 + 12345) % 2147483648);
  const tokens = new Map();
  const reserved = new Set(Object.values(T));
  function token(name) {
    if (!tokens.has(name)) {
      let id;
      do { id = 0x0100 + (rnd() % 0x6000); } while (reserved.has(id) || [...tokens.values()].includes(id));
      tokens.set(name, id);
    }
    return tokens.get(name);
  }
  const out = [];
  const u16 = v => { const b = Buffer.alloc(2); b.writeUInt16LE(v); out.push(b); };
  function value(v) {
    switch (v.t) {
      case "i32": { u16(T.I32); const b = Buffer.alloc(4); b.writeInt32LE(v.v); out.push(b); break; }
      case "u32": { u16(T.U32); const b = Buffer.alloc(4); b.writeUInt32LE(v.v); out.push(b); break; }
      case "f32": { u16(T.F32); const b = Buffer.alloc(4); b.writeInt32LE(Math.round(v.v * 1000)); out.push(b); break; }
      case "str": case "ustr": { const b = Buffer.from(v.v, "utf8"); u16(v.t === "str" ? T.STR : T.USTR); u16(b.length); out.push(b); break; }
      case "fix": { u16(T.FIX); const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(Math.round(v.v * 100000))); out.push(b); break; }
      case "u64": { u16(T.U64); const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(v.v)); out.push(b); break; }
      case "i64": { u16(T.I64); const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(v.v)); out.push(b); break; }
      case "bool": { u16(T.BOOL); out.push(Buffer.from([v.v ? 1 : 0])); break; }
      case "tok": u16(token(v.name)); break;
      case "list": u16(T.OPEN); v.items.forEach(value); u16(T.CLOSE); break;
      case "obj": u16(T.OPEN); pairs(v.pairs); u16(T.CLOSE); break;
      default: throw new Error("type " + v.t);
    }
  }
  function pairs(ps) {
    for (const [k, v] of ps) {
      if (k === null) { value(v); continue; } // Eintrag ohne Schluessel, z. B. { 15 3=x 7=y }
      if (typeof k === "number") value(u32(k)); else u16(token(k));
      u16(T.EQ);
      value(v);
    }
  }
  return { encode(top) { out.length = 0; pairs(top); return Buffer.concat(out); }, tokens };
}

const ORDER = require("../data/gamedata.json").goodsOrder;
const INFRA_USAGE = require("../data/gamedata.json").infraUsage; // Gebaeudetyp -> Infrastrukturbedarf je Stufe
const ACCESS = { 2: 0.8, 3: 0.5 };
const SHORTAGE = { 0: 0.75, 30: 0.75, 60: 0.75 }; // Mangelstrafe: Stahlwerke Oesterreichs, Ausstoss x (1 - Strafe)
const GOODS_COST = Object.fromEntries(Object.entries(require("../data/gamedata.json").goods).map(([g, x]) => [g, x.cost])); // Marktzugang < 1: Staat 2 (Preussen, fuehrt Stahl ein), Staat 3 (Oesterreich, fuehrt Stahl aus)
/** Warenfluss-Block wie im Spielstand: { type=<tok> goods={ <nr>={ value=<fix> shares={ 0 0 0 } } } } */
const flow = map => obj(["type", tok("flow_type")], ["goods", { t: "obj", pairs: Object.entries(map).map(([g, v]) => [ORDER.indexOf(g), obj(["value", fix(v)], ["shares", list(fix(0), fix(0), fix(0))])]) }]);
const FLOWS = {
  building_steel_mill: lv => [{ iron: 40 * lv, coal: 30 * lv }, { steel: 65 * lv }],
  building_iron_mine: lv => [{ tools: 5 * lv }, { iron: 20 * lv }],
  building_logging_camp: lv => [{}, { wood: 30 * lv }],
};

const hours = (y, m, d) => {
  const MONTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let doy = d - 1; for (let i = 0; i < m - 1; i++) doy += MONTHS[i];
  return (y + 5000) * 8760 + doy * 24;
};

/** Baut den gamestate. Prussia (id 7) spielt; Staaten 0..199, Gebaeude verteilt auf 150 Staaten. */
/** Felder eines Pops (auch von den Tests zur Erwartungsrechnung genutzt). */
// Berufe in der Reihenfolge der 15er-Listen im Save (alphabetisch nach Schluessel, am echten 1.15.3-Save geprueft)
const POP_ORDER = ["academics", "aristocrats", "bureaucrats", "capitalists", "clergymen", "clerks", "engineers", "farmers",
  "laborers", "machinists", "officers", "peasants", "shopkeepers", "slaves", "soldiers"];
function popOf(p) {
  const wf = 1000 + (p % 7) * 100;
  const dep = wf * (2 + (p % 3) * 0.5);
  const employed = p % 4 !== 0; // Pop mit Arbeitsplatz ist ganz beschaeftigt, ohne ist er arbeitslos
  const qual = { clerks: Math.round(wf * 0.1), machinists: Math.round(wf * (0.2 + (p % 3) * 0.1)) };
  return { wf, dep, size: wf + dep, state: p % 150, wealth: 5 + (p % 8), employed, type: p % 5 === 0 ? "peasants" : "laborers", qual };
}
/** Pop wie im echten binaeren Save (1.15.3): Arbeitskraefte und Angehoerige als Festkomma / 100 000, Arbeitsplatz = Gebaeude-ID
 *  im selben Staat (fehlt bei Arbeitslosen), Qualifizierte je Ziel-Beruf { 15 <Index>=<Personen> }, dazu Koeder-Felder. */
function popFields(p) {
  const x = popOf(p);
  return [["type", str(x.type)], ["workforce", fix(x.wf / 1e5)], ["dependents", fix(x.dep / 1e5)], ["location", u32(x.state)],
    ["political_movement_support", obj([33555633 + p, fix(0.00175)])], ["culture", u32(96)],
    // Alphabetisierte: wie im echten Save oft weniger als die Qualifizierten fuer einen Beruf ohne Lesepflicht, nicht bei jedem Pop
    ...(x.employed ? [["workplace", u32(1000 + x.state)]] : []), ...(p % 5 !== 4 ? [["num_literate", fix(x.wf * 0.25 / 1e5)]] : []),
    ["qualifications", obj([null, i32(15)], ...Object.entries(x.qual).map(([t, v]) => [POP_ORDER.indexOf(t), fix(v)]))],
    ["wealth", i32(x.wealth)], ["previous_quality_of_life", i32(x.wealth)], ["loyalists_and_radicals", fix(-x.wf * 0.1 / 1e5)],
    ["weekly_budget", list(...Array.from({ length: 13 }, (_, i) => fix(i === 0 ? 1.5 : 0)))]];
}
// Faktoren des Kursverlaufs je Ringspeicher-Platz (Platz 2 = aeltester Wert, Platz 1 = neuester): auf und ab
const HIST = [1.0, 1.5, 0.8, 1.1, 0.9, 1.2, 0.95, 1.05, 0.9, 1.1, 1.0, 0.85];
function gamestate(scale = 1, opts = {}) {
  const [Y, M, D] = opts.date || [1850, 3, 1];
  const STATES = 200;
  const owner = id => (id % 3 === 0 ? 8 : 7); // jeder dritte Staat gehoert Oesterreich
  const states = [];
  // Handel der Handelszentren wie im echten 1.15.3-Save (negativ = Einfuhr): Staat 1 (Preussen) fuehrt Stahl ein und Werkzeug aus,
  // Staat 3 (Oesterreich) fuehrt Stahl aus; dazu ein Preisbericht gleicher Form (nur positiv), der nicht gewinnen darf
  const tradeBlock = m => obj(["goods", { t: "obj", pairs: Object.entries(m).map(([g, v]) => [ORDER.indexOf(g), obj(["value", fix(v)], ["prestige_goods", list(fix(0), fix(0), fix(0))])]) }]);
  const TRADE = { 1: { steel: -40, tools: 12 }, 2: { steel: -5 }, 3: { steel: 30 } };
  // Kaufgewichte je Staat und Kultur wie im echten Save: { <Kultur>={ pop_need_entry_data={ { weights={<Ware>=<Gewicht>} } ... } } },
  // ein Eintrag je Beduerfnis, hier in umgekehrter Reihenfolge (die Zuordnung muss ueber die Warenmenge laufen)
  const NEEDS = require("../data/gamedata.json").popNeeds;
  const needsBlock = obj([96, obj(["pop_need_entry_data", list(...Object.values(NEEDS).reverse().map(n =>
    obj(["weights", { t: "obj", pairs: n.entries.map((e, i) => [ORDER.indexOf(e.goods), fix(i === 0 ? 1 : 0.5)]) }])))])]);
  const buildings = [];
  let id = 1000;
  const types = [["building_steel_mill", ["pm_blister_steel_process", "pm_automation_disabled"]],
    ["building_iron_mine", ["pm_picks_and_shovels_building_iron_mine", "pm_no_explosives", "pm_no_steam_automation", "pm_road_carts"]],
    ["building_logging_camp", ["pm_simple_forestry", "pm_no_hardwood", "pm_no_equipment", "pm_road_carts"]]];
  for (let rep = 0; rep < scale; rep++) for (let s = 0; s < 150; s++) {
    const [type, pms] = types[s % 3];
    const pairs = [["building", str(type)], ["state", u32(s)], ["levels", i32(1 + (s % 7))],
      ["workforce", fix(4999.5)], ["employed_levels", fix(1 + (s % 7))], ["built_date", i32(hours(1830 + (s % 5), 1, 1))],
      // Kasse: volle Kasse = runde Obergrenze je Stufe (jedes zweite Gebaeude), sonst krumm; Lohnsatz als Taeuschfeld
      ["cash_reserves", fix(s % 2 === 0 ? 25000 * (1 + (s % 7)) : 1234.5 + s)], ["salary_rate", fix(400 + (s % 50))],
      ["production_methods", list(...pms.map(str))], ["status", tok("producing")]];
    const [fin, full] = FLOWS[type](1 + (s % 7));
    const short = SHORTAGE[s] || 0;
    const fout = Object.fromEntries(Object.entries(full).map(([g, v]) => [g, v * (1 - short)]));
    if (short) pairs.push(["input_goods_shortage", fix(short)]);
    if (Object.keys(fin).length) pairs.push(["input_goods", flow(fin)]);
    pairs.push(["output_goods", flow(fout)]);
    const PRICE = { steel: 70, iron: 30, wood: 18 }; // je Markt gleicher Preis, leicht lokal gestreut
    const [og, ov] = Object.entries(fout)[0];
    // Finanzen je Woche: Erloes, Warenkosten (Eingaenge x Preis), Gewinn nach Ruecklagen (60 % von Erloes - Kosten - Loehne),
    // nach Investitionen (kleiner)
    const rev = ov * PRICE[og] * (1 + (s % 3) * 0.01);
    const cost = Object.entries(fin).reduce((a, [g, v]) => a + v * GOODS_COST[g], 0) * (1 + (s % 5) * 0.05);
    const profit = Math.round(0.6 * (rev - cost - 0.1 * rev) * 1000) / 1000;
    pairs.push(["revenue", fix(rev)], ["profit_after_reserves", fix(profit)], ["profit_after_investments", fix(Math.round(profit * 900) / 1000)]);
    if (cost) pairs.push(["goods_cost", fix(Math.round(cost * 1000) / 1000)]);
    if (s % 4 === 0) pairs.push(["subsidized", bool(false)], ["owner_slot", i32(2)]);
    buildings.push([id++, obj(...pairs)]);
    // Regierungsgebaeude (jeder zehnte Staat): kein Erloes, keine Kasse, negativer Gewinn = Kosten fuer den Staatshaushalt
    // (eigener Nummernbereich, damit die Arbeitsplaetze der Pops = Gebaeude 1000 + Staat bleiben)
    if (s % 10 === 4) buildings.push([900000 + rep * 1000 + s, obj(["building", str("building_government_administration")], ["state", u32(s)], ["levels", i32(2)],
      ["employed_levels", fix(2)], ["salary_rate", fix(450)], ["profit_after_reserves", fix(-(300 + s))], ["profit_after_investments", fix(-(300 + s))])]);
  }
  // Ein Bessemer-Stahlwerk mit mehr Stufen in Staat 1 (Preussen) -> Mehrheitsverfahren muss Bessemer sein
  buildings.push([id++, obj(["building", str("building_steel_mill")], ["state", u32(1)], ["levels", i32(40)],
    ["production_methods", list(str("pm_bessemer_process"), str("pm_automation_disabled"))], ["employed_levels", fix(40)],
    ["input_goods", flow({ iron: 2400, coal: 1200 })], ["output_goods", flow({ steel: 3600 })])]);
  buildings.push([id++, tok("none")]); // geloeschter Eintrag
  // Handelszentrum in Staat 1 mit Verfahren "hohe Handelsmenge" (+50 % gehandelte Menge je Kapazitaet)
  buildings.push([id++, obj(["building", str("building_trade_center")], ["state", u32(1)], ["levels", i32(5)],
    ["production_methods", list(str("pm_trade_center"), str("pm_trade_center_trade_quantity_high"))], ["employed_levels", fix(5)])]);
  // Verwaiste Eintraege ohne Staat (0xFFFFFFFF), wie sie echte Saves zu Dutzenden enthalten
  for (const type of ["building_iron_mine", "building_logging_camp"]) buildings.push([id++, obj(["building", str(type)], ["state", u32(0xFFFFFFFF)], ["levels", i32(1)], ["built_date", i32(hours(1836, 1, 1))])]);
  // Gebaeude aus einer Mod (Typ und Verfahren kennen die Spieldaten nicht) in einem Staat Oesterreichs
  buildings.push([id++, obj(["building", str("building_mod_cheese_factory")], ["state", u32(0)], ["levels", i32(2)], ["production_methods", list(str("pm_mod_cheese"))])]);
  // Staaten nach den Gebaeuden: Infrastrukturbedarf = Summe Stufen x Bedarf je Stufe (Spieldaten), wie im echten Save.
  // Infrastruktur steht direkt davor und deckt den Bedarf, ausser in den Staaten von ACCESS (Marktzugang < 1). Staat 5 mit
  // 10 % mehr Bedarf (Ernte-Modifikator). Taeuschfeld wie die Buerokratiekosten: in jedem Staat, > 0, deckt den Bedarf nur
  // in jedem zweiten Staat.
  const usage = {};
  for (const [, b] of buildings) {
    const f = Object.fromEntries((b.pairs || []).map(([k, v]) => [k, v.v]));
    if (f.state !== undefined && f.state !== 0xFFFFFFFF) usage[f.state] = (usage[f.state] || 0) + f.levels * (INFRA_USAGE[f.building] || 0);
  }
  for (let i = 0; i < STATES; i++) {
    const use = (usage[i] || 0) * (i === 5 ? 1.1 : 1);
    const infra = use ? (ACCESS[i] ? use * ACCESS[i] : use * 1.3 + 2) : 4.5;
    states.push([i, obj(["region", str("STATE_" + i)], ["country", u32(owner(i))], ["base_pop_bureaucracy_cost", fix(i % 2 ? use * 2 + 1 : use * 0.4 + 0.5)],
      ["infrastructure", fix(Math.round(infra * 1e5) / 1e5)], ...(use ? [["infrastructure_usage", fix(Math.round(use * 1e5) / 1e5)]] : []),
      // Handelskapazitaet nur im Staat mit Handelszentrum (Staat 1), genutzt 40 + 12 = 52; Taeuschfeld in mehreren Staaten
      ...(i === 1 ? [["trade_capacity", i32(80)], ["trade_capacity_usage", i32(52)]] : []), ...(i < 6 ? [["slave_import_marker", i32(239 + i)]] : []),
      ...(TRADE[i] ? [["trade", tradeBlock(TRADE[i])]] : []), ...(i < 5 ? [["price_report", tradeBlock({ steel: 60, tools: 70 })]] : []),
      ["pop_needs", needsBlock],
      ["provinces", list(i32(i * 3), i32(i * 3 + 1))])]);
  }
  const characters = [];
  for (let c = 0; c < 1000 * scale; c++) characters.push([c, obj(["first_name", str("Name" + c)], ["last_name", str("Nachname" + c)], ["country", u32(c % 2 ? 7 : 8)], ["culture", tok("north_german")], ["birth", i32(hours(1800, 1, 1))],
    ...(c === 1 ? [["formation", u32(100)]] : []))]);
  // Militaer wie im echten Spielstand: Bataillone (Typ, Land, Verband), Verbaende (Land, Art), Schiffe (Flotte, Entwurf)
  // und Entwuerfe verschachtelt unter den Schiffsklassen. Preussen: Armee 100 (3 Linieninfanterie, 2 Husaren), leere
  // Armee 103, Flotte 101 (2 Fregatten, 1 Linienschiff); Oesterreich: Armee 102 (4 Bataillone).
  const unitList = [["combat_unit_type_line_infantry", 7, 100], ["combat_unit_type_line_infantry", 7, 100], ["combat_unit_type_hussars", 7, 100],
    ["combat_unit_type_line_infantry", 7, 100], ["combat_unit_type_hussars", 7, 100],
    ...Array.from({ length: 4 }, () => ["combat_unit_type_irregular_infantry", 8, 102])];
  const units = unitList.map(([type, c, f], i) => [i, obj(["experience", fix(0.002)], ["type", str(type)], ["country", u32(c)], ["culture", u32(3)], ["formation", u32(f)], ["number", i32(i + 1)])]);
  const formation = (c, kind, comp) => obj(["country", u32(c)], ["hq", u32(5)], ["formation_kind", tok(kind)], ["name", str("")],
    ...(comp ? [["composition", obj(...comp.map((x, i) => [i, str(x)]))]] : []), ["supply", fix(100)]);
  const formations = [[100, formation(7, "army_formation", ["combat_unit_type_line_infantry"])], [101, formation(7, "fleet_formation")],
    [102, formation(8, "army_formation", ["combat_unit_type_irregular_infantry"])], [103, formation(7, "army_formation", ["combat_unit_type_hussars"])]];
  const ships = [[0, 101, 5], [1, 101, 5], [2, 101, 6]].map(([i, f, dsg]) => [i, obj(["ship_name", obj(["key", str("shipname_fallback")])], ["fleet", u32(f)], ["design", u32(dsg)], ["crew", fix(770)], ["condition", fix(80)])]);
  // Staatsfinanzen wie im echten Spielstand: Reserven ODER Schulden, Vermoegen der naechsten Woche (Reserven - Schulden
  // + Wochensaldo), Einnahmen- (16) und Ausgabenposten (22) je Woche mit Zinsposten (Platz 10) nur bei Schulden, BIP
  const posts = (n, total, extra = {}) => list(...Array.from({ length: n }, (_, i) =>
    fix(i === 0 ? total - Object.values(extra).reduce((a, v) => a + v, 0) : extra[i] || 0)));
  // Marktpreise des Marktfuehrers: Grundpreis x 1,1, Eisen 30,5
  const goodsCost = JSON.parse(require("node:fs").readFileSync(require("node:path").join(__dirname, "../data/gamedata.json"), "utf8")).goods;
  const pricesWith = iron => Object.fromEntries(ORDER.filter(g => goodsCost[g]?.cost).map(g => [g, g === "iron" ? iron : goodsCost[g].cost * 1.1]));
  const fin = ({ gdp, reserves, debt, prev, income, expenses, withPrices }) => obj(
    ...(withPrices ? [["market_prices", flow(pricesWith(withPrices))]] : []),
    ["avg_sol", fix(9.5)], ["base_wage", fix(25)], ...(reserves ? [["gold_reserves", fix(reserves)]] : []), ...(debt !== undefined ? [["principal", fix(debt)]] : []),
    ["credit", fix(100000 + gdp / 2)], ["net_history", obj(["samples", list(fix(1), fix(2))], ["value", fix(prev)])],
    ["income_items", posts(16, income)], ["expense_items", posts(22, expenses, debt ? { 10: Math.round(debt * 0.05 / 52) } : {})]);
  // BIP-Verlauf wie im echten Spielstand: {Takt, Groesse, {0={Datum, Anzahl, Wochenwerte}}}; das "gdp"-Feld im Finanzblock
  // weicht davon ab (im echten Save +12 %) und darf nicht gewinnen. 60 Wochen ab 1836.1.1 -> woechentlich.
  const gdpHist = vals => obj(["sample_days", i32(28)], ["size", i32(5214)], ["series", obj([0, obj(
    ["last_date", i32(hours(1836, 1, 1) + vals.length * 7 * 24)], ["samples", i32(vals.length)], ["values", list(...vals.map(fix))])])]);
  const countries = [
    [7, obj(["definition", str("PRU"), ], ["gdp_history", gdpHist(Array.from({ length: 60 }, (_, i) => 21100000 + i * 100000))], ["money", fix(10000.5)], ["capital", u32(1)], ["market", u32(0)], ["budget", obj(["weekly_income", list(fix(1), fix(2))])], ["color", tok("rgb")], ["color_values", obj(["r", i32(1)])],
      ["finances", fin({ gdp: 30000000, reserves: 500000, debt: 0, prev: 480000, income: 200000, expenses: 220000, withPrices: opts.iron ?? 30.5 })])],
    [8, obj(["definition", str("AUS")], ["gdp_history", gdpHist([20000000, 21000000, 22000000])], ["money", fix(500)], ["capital", u32(0)], ["market", u32(1)],
      ["finances", fin({ gdp: 25000000, debt: 300000, prev: -310000, income: 150000, expenses: 160000, withPrices: 36 })])],
    [9, obj(["definition", str("BAV")], ["capital", u32(5)], ["market", u32(0)],
      ["finances", fin({ gdp: 6000000, reserves: 80000, debt: 0, prev: 85000, income: 40000, expenses: 35000 })])],
  ];
  return [
    ["meta_data", obj(["save_game_version", i32(3)], ["version", str("1.15.3")], ["game_date", i32(hours(Y, M, D))],
      ["name", str("Königreich Preußen")], ["flag", str("PRU")], ["rules", obj(["rule", tok("on")])])],
    ["playthrough_id", str("1a2b3c4d-1111-2222-3333-444455556666")],
    ["speed", i32(2)],
    ["random_noise", obj(["big", u64(123456789012)], ["neg", i64(-5)], ["float", f32(1.25)], ["u", ustr("unquoted")],
      ["anon", list(obj(["a", i32(1)]), obj(["b", i32(2)]))], ["enum", tok("linear")])],
    ["player_manager", obj(["database", obj([0, obj(["user", str("Spieler")], ["country", u32(7)], ["id", i32(1)])])])],
    ["country_manager", obj(["database", obj(...countries)])],
    ["character_manager", obj(["database", { t: "obj", pairs: characters }])],
    // Pops wie im echten Spielstand: Beruf, Arbeitskraefte und Groesse (Festkomma / 100000), Staat, Beschaeftigung, Wohlstand
    ["pops", obj(["database", ({ t: "obj", pairs: Array.from({ length: 300 * scale }, (_, p) => [p, obj(...popFields(p))]) })])],
    ["states", obj(["database", obj(...states)])],
    ["technology", obj(["database", obj(
      [1, obj(["country", u32(8)], ["acquired_technologies", list(str("steelworking"), str("enclosure"))])],
      [2, obj(["country", u32(7)], ["research_technology", str("mechanical_tools")],
        ["research_queue", list(str("mechanical_tools"))],
        ["progressed_technologies", list(obj(["technology", str("mechanical_tools")], ["progress", fix(46.7)], ["is_researched", bool(false)]))],
        ["acquired_technologies", list(str("shaft_mining"), str("steelworking"), str("bessemer_process"), str("enclosure"), str("manufacturies"))])],
      [3, obj(["country", u32(9)], ["acquired_technologies", list(str("enclosure"))])],
    )])],
    ["building_manager", obj(["database", { t: "obj", pairs: buildings }])],
    ["combat_units", obj(["database", obj(...units)])],
    ["military_formations", obj(["database", obj(...formations)])],
    // Kleine Datenbank, die ebenfalls auf die Flotte verweist (wie Seeeinsaetze im echten Save von 1877) und im Save
    // VOR der Schiffsliste steht: darf nicht als Schiffsliste gelten
    ["naval_missions", obj(["database", obj([0, obj(["fleet", u32(101)], ["mission", tok("patrol")])], [1, obj(["fleet", u32(101)], ["target", u32(5)])])])],
    ["ships", obj(["database", obj(...ships)])],
    ["ship_classes", obj(["database", obj([0, obj(["type", str("ship_type_frigate")], ["country", u32(7)], ["variants", list(str("default"))], ["year", i32(1836)])])],
      ["designs", obj(["database", obj([5, obj(["spec", obj(["type", str("ship_type_frigate")], ["mods", list(str("ship_mod_a"))])])],
        [6, obj(["spec", obj(["type", str("ship_type_ship_of_the_line")], ["mods", list(str("ship_mod_b"))])])])])])],
    ["market_manager", obj(["database", obj([0, obj(["owner", u32(7)], ["prices_dirty", bool(false)])], [1, obj(["owner", u32(8)])])],
      // Kursverlauf des Weltmarkts: 12 Wochenwerte je Ware im Ringspeicher; 734 Wochen seit 1836 -> Schreibposition 2
      ["world_market", obj(["history", obj(["sample_days", i32(28)], ["size", i32(12)], ["goods", { t: "obj", pairs: ORDER.map((g, i) => [i, obj(
        ["last_date", i32(hours(1850, 2, 26))], ["samples", i32(734)],
        ["values", list(...Array.from({ length: 12 }, (_, k) => fix(Math.round((goodsCost[g]?.cost || 20) * HIST[k] * 100) / 100)))])]) }])])])],
    ["laws", obj(["database", obj(
      [0, obj(["law", str("law_slavery_banned")], ["country", u32(7)], ["active", bool(true)])],
      [1, obj(["law", str("law_serfdom")], ["country", u32(7)])],
      [2, obj(["law", str("law_free_trade")], ["country", u32(8)], ["active", bool(true)])])])],
    ["trailing_flag", bool(true)],
  ];
}

function zipOne(name, content) {
  const data = zlib.deflateRawSync(content);
  const nameBuf = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(nameBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20); central.writeUInt32LE(content.length, 24); central.writeUInt16LE(nameBuf.length, 28);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + nameBuf.length, 12); eocd.writeUInt32LE(30 + nameBuf.length + data.length, 16);
  return Buffer.concat([local, nameBuf, data, central, nameBuf, eocd]);
}

/** Autosave-Aufbau: 24-Byte-Kopf (Flags 0103) + roher Meta-Block + ZIP mit "gamestate". */
function binaryAutosave(seed = 42, scale = 1, opts = {}) {
  const enc = encoder(seed);
  const gs = enc.encode(gamestate(scale, opts));
  const meta = enc.encode([gamestate(1, opts)[0]]);
  const header = Buffer.from("SAV0103" + "1234abcd" + meta.length.toString(16).padStart(8, "0") + "\n", "latin1");
  return { file: Buffer.concat([header, meta, zipOne("gamestate", gs)]), gamestate: gs, tokens: enc.tokens };
}

module.exports = { binaryAutosave, zipOne, hours, popOf, POP_ORDER, ACCESS };

if (require.main === module) {
  const out = process.argv[2];
  require("node:fs").writeFileSync(out, binaryAutosave().file);
  console.log("geschrieben:", out);
}
