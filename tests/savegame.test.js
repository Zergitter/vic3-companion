// Tests mit einem synthetischen Spielstand (Aufbau nach Paradox-Schema, nicht aus einem echten Spiel).
const test = require("node:test");
const assert = require("node:assert/strict");
const zlib = require("node:zlib");
const sg = require("../src/js/savegame.js");

const GAMESTATE = require("node:fs").readFileSync(require("node:path").join(__dirname, "fixture_gamestate.txt"), "utf8");

function zipStored(name, content) {
  // Minimal-ZIP mit einem deflate-Eintrag.
  const data = zlib.deflateRawSync(Buffer.from(content));
  const nameBuf = Buffer.from(name);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(nameBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20); central.writeUInt32LE(content.length, 24); central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE(0, 42);
  const cdOffset = local.length + nameBuf.length + data.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(central.length + nameBuf.length, 12); eocd.writeUInt32LE(cdOffset, 16);
  return Buffer.concat([local, nameBuf, data, central, nameBuf, eocd]);
}

const inflate = async d => new Uint8Array(zlib.inflateRawSync(Buffer.from(d)));

test("Klartext-Spielstand ohne ZIP wird gelesen", async () => {
  const res = await sg.read(new Uint8Array(Buffer.from("SAV0103abcdef\n" + GAMESTATE)), { inflate });
  assert.ok(res.ok, JSON.stringify(res));
  assert.equal(res.country, "PRU");
  assert.equal(res.date, "1850.3.1");
  assert.deepEqual(res.research, ["shaft_mining", "steelworking", "bessemer_process"]);
  assert.equal(res.existing.building_steel_mill, 7);
  assert.equal(res.existing.building_iron_mine, 4, "nur eigene Staaten");
  assert.deepEqual(res.pms.building_steel_mill, ["pm_automation_disabled", "pm_bessemer_process"]);
  assert.equal(res.playthrough, "abc-123");
  // Marktzugang = Infrastruktur / Bedarf: Staat 100 nur 80 %, Staat 101 (Oesterreich) voll
  const { list, tradeCapacity, ...access } = res.access;
  assert.deepEqual(access, { states: [{ state: 100, stateName: null, access: 0.8 }], owned: 1, marketStates: 0, marketBelow: 0 });
  assert.deepEqual(list, [{ state: 100, stateName: null, infra: 20.4, usage: 25.5, access: 0.8 }], "Infrastruktur und Bedarf je eigenem Staat");
  assert.equal(tradeCapacity, false, "keine Handelskapazitaet im Klartext-Test");
});

test("ZIP-verpackter Spielstand mit Kopfzeile wird entpackt", async () => {
  const bytes = Buffer.concat([Buffer.from("SAV0103abcdef\n"), zipStored("gamestate", GAMESTATE)]);
  const res = await sg.read(new Uint8Array(bytes), { inflate });
  assert.equal(res.country, "PRU");
});

test("Unlesbare Binaerdaten fuehren zu Fehler statt Absturz", async () => {
  const bin = Buffer.alloc(5000);
  for (let i = 0; i < bin.length; i++) bin[i] = (i * 37) % 256;
  const res = await sg.read(new Uint8Array(Buffer.concat([Buffer.from("SAV0103\n"), bin])), { inflate });
  assert.equal(res.ok, false);
});

test("Diagnose listet Abschnitte und Feldnamen", async () => {
  const res = await sg.read(new Uint8Array(Buffer.from(GAMESTATE)), { inflate });
  assert.ok(res.diag.topKeys.includes("huge_section"));
  assert.equal(res.diag.sections.building_manager.entries, 4);
  assert.ok(res.diag.sections.building_manager.sampleKeys.includes("building"));
});

test("Fehlender Spieler fuehrt zu verstaendlichem Fehler", async () => {
  const res = await sg.read(new Uint8Array(Buffer.from("meta_data={ version=\"1.15.3\" }")), { inflate });
  assert.equal(res.ok, false);
  assert.equal(res.error, "noPlayer");
});

// ---------- Binaerformat (normale Spielstaende) ----------
const path = require("node:path");
const fs = require("node:fs");
const { binaryAutosave, ACCESS } = require("./binary_fixture.js");
const accOf = s => ACCESS[s] ?? 1; // Marktzugang je Staat im Test-Save
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-6, (msg || "") + ` ${a} != ${b}`);
const data = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/gamedata.json"), "utf8"));
const known = sg.knownFromData(data); // dieselbe Quelle wie in der App
const cmOf = type => data.popTypes[type]?.consumptionMult ?? 1; // Kleinbauern kaufen nur einen Bruchteil am Markt
const depR = data.defines.dependentConsumptionRatio, per = data.defines.popSizePackage;

function expectedPrussia() {
  let iron = 0, logging = 0, ironA = 0, loggingA = 0; // Stufen; mit A: x Marktzugang des Staats (Marktauftraege)
  for (let s = 0; s < 150; s++) {
    if (s % 3 === 0) continue; // Oesterreich
    const lv = 1 + (s % 7);
    if (s % 3 === 1) { iron += lv; ironA += lv * accOf(s); } else { logging += lv; loggingA += lv * accOf(s); }
  }
  return { iron, logging, ironA, loggingA };
}

for (const seed of [42, 7, 2024]) {
  test(`Binaerer Autosave wird ohne Token-Tabelle gelesen (zufaellige Tokens, Seed ${seed})`, async () => {
    const { file, gamestate, tokens } = binaryAutosave(seed);
    const res = await sg.read(new Uint8Array(file), { inflate, known });
    assert.ok(res.ok, JSON.stringify(res.error || res.diag));
    assert.equal(res.kind, "binary");
    assert.equal(res.country, "PRU");
    assert.equal(res.detected, "PRU");
    assert.equal(res.version, "1.15.3");
    assert.equal(res.date, "1850.3.1");
    // Inhalte, die die Spieldaten nicht kennen (Mods): Gebaeudetyp und Verfahren; Vanilla-Inhalte (auch Firmensitze) nicht
    assert.deepEqual(res.unknown, { buildings: ["building_mod_cheese_factory"], methods: ["pm_mod_cheese"] });
    assert.equal(res.playthrough, "1a2b3c4d-1111-2222-3333-444455556666");
    assert.deepEqual(res.research, ["shaft_mining", "steelworking", "bessemer_process", "enclosure", "manufacturies"]);
    const exp = expectedPrussia();
    assert.equal(res.existing.building_iron_mine, exp.iron);
    assert.equal(res.existing.building_logging_camp, exp.logging);
    assert.equal(res.existing.building_steel_mill, 40);
    assert.deepEqual(res.pms.building_steel_mill, ["pm_automation_disabled", "pm_bessemer_process"]);
    // Die erkannten Token-Nummern muessen den zufaellig vergebenen entsprechen.
    const hex = n => "0x" + n.toString(16).padStart(4, "0");
    const t = res.diag.found.tokens;
    assert.equal(t.building, hex(tokens.get("building")));
    assert.equal(t.state, hex(tokens.get("state")));
    assert.equal(t.levels, hex(tokens.get("levels")));
    assert.equal(t.country, hex(tokens.get("country")));
    assert.equal(t.acquired_technologies, hex(tokens.get("acquired_technologies")));
    assert.equal(res.diag.walkEnd, gamestate.length, "Binaer-Durchlauf endet exakt am Dateiende");
    // Verwaiste Gebaeude (Staat 0xFFFFFFFF) senken die Abdeckung nicht und tauchen nicht auf
    assert.equal(res.diag.found.stateCoverage, 1);
    assert.ok(res.buildings.every(b => b.state !== 0xFFFFFFFF && b.stateName), "keine Gebaeude ohne Staat");
    // Warenfluesse: Eingang/Ausgang erkannt und fuer Preussen summiert, als Marktauftraege (je Staat x Marktzugang)
    assert.equal(t.input_goods, hex(tokens.get("input_goods")));
    assert.equal(t.output_goods, hex(tokens.get("output_goods")));
    near(res.flows.produced.iron, exp.ironA * 20);
    near(res.flows.consumed.tools, exp.ironA * 5);
    assert.equal(res.flows.produced.steel, 3600);
    assert.equal(res.flows.consumed.iron, 2400);
    near(res.flows.produced.wood, exp.loggingA * 30, "Staat 2 (Zugang 80 %) zaehlt nur zu 80 %");
    // Marktzugang: Bedarf (= Summe Stufen x Bedarf je Stufe) und Infrastruktur (steht direkt davor) ohne Token-Tabelle
    // erkannt, nicht das Taeuschfeld (Buerokratiekosten). Die Gebaeudeliste behaelt die echten Mengen.
    assert.equal(res.diag.found.access.usage, hex(tokens.get("infrastructure_usage")));
    assert.equal(res.diag.found.access.infrastructure, hex(tokens.get("infrastructure")));
    const { list: _list, tradeCapacity: _tc, ...access } = res.access;
    assert.deepEqual(access, { states: [{ state: 2, stateName: "STATE_2", access: 0.8 }], owned: 133, marketStates: 133, marketBelow: 1 });
    assert.equal(res.buildings.find(b => b.state === 2).output.wood, 90, "echte Menge im Gebaeude");
    // Uebersicht Marktzugang: Infrastruktur und Bedarf je eigenem Staat; Handelskapazitaet ohne Token-Tabelle erkannt
    // (Ganzzahlfeld nur im Staat mit Handelszentrum, >= genutzter Kapazitaet = Summe |Handelswert|)
    assert.equal(res.diag.found.tradeCapacity.token, hex(tokens.get("trade_capacity")));
    const st1 = res.access.list.find(s => s.state === 1);
    assert.deepEqual({ infra: st1.infra, usage: st1.usage, access: st1.access, tradeCap: st1.tradeCap, tradeUsed: st1.tradeUsed },
      { infra: 140.45, usage: 106.5, access: 1, tradeCap: 80, tradeUsed: 52 }, "Bedarf = 2 x 2 (Eisenmine) + 40 x 2,5 (Stahlwerk) + 5 x 0,5 (Handelszentrum)");
    assert.equal(res.access.list.length, 133);
    assert.equal(res.access.tradeCapacity, true);
    // Gebaeudefinanzen und Mangelstrafe ohne Token-Tabelle erkannt (Lohnsatz, Gewinn nach Investitionen sind Taeuschfelder)
    const bf = res.diag.found.buildingFinance;
    assert.deepEqual(bf, { goodsCost: hex(tokens.get("goods_cost")), profit: hex(tokens.get("profit_after_reserves")),
      cash: hex(tokens.get("cash_reserves")), shortage: hex(tokens.get("input_goods_shortage")) });
    const camp2 = res.buildings.find(b => b.state === 2 && b.type === "building_logging_camp");
    assert.equal(camp2.cash, 75000, "volle Kasse 25 000 x 3 Stufen");
    assert.equal(camp2.profit, Math.round(0.6 * 0.9 * 90 * 18 * 1.02 * 1000) / 1000, "Gewinn nach Ruecklagen");
    assert.equal(camp2.cost, 0, "ohne Eingaenge keine Warenkosten");
    const gov = res.buildings.find(b => b.type === "building_government_administration");
    assert.equal(gov.cash, null, "Regierungsgebaeude ohne Kasse");
    assert.ok(gov.profit < 0, "Kosten fuer den Staatshaushalt");
    assert.deepEqual(res.forCountry("AUS").buildings.filter(b => b.shortage > 0).map(b => [b.state, b.shortage]), [[0, 0.75], [30, 0.75], [60, 0.75]]);
    // Einzelne Gebaeude: besetzte Stufen per Gegenprobe erkannt, Staatsname gelesen
    assert.equal(t.staffed_levels, hex(tokens.get("employed_levels")));
    const mill = res.buildings.find(b => b.type === "building_steel_mill");
    assert.equal(mill.levels, 40);
    assert.equal(mill.staffed, 40);
    assert.equal(mill.stateName, "STATE_1");
    assert.deepEqual(mill.output, { steel: 3600 });
    // Gesetze und Markt
    assert.deepEqual(res.laws, ["law_slavery_banned"]);
    assert.deepEqual(res.world.marketMembers.sort(), ["BAV", "PRU"]);
    assert.equal(res.world.goods.steel.mp, 3600, "Stahl im Markt Preussen+Bayern");
    assert.ok(res.world.goods.steel.wp > 3600, "Welt enthaelt auch Oesterreich");
    assert.equal(res.world.goods.steel.surplus[0][0], "AUS");
    // Staatsfinanzen aller Laender, ohne Token-Tabelle erkannt
    assert.equal(res.diag.found.finance.reserves, hex(tokens.get("gold_reserves")));
    assert.equal(res.diag.found.finance.debt, hex(tokens.get("principal")));
    assert.equal(res.diag.found.finance.gdpHistory, hex(tokens.get("gdp_history")), "BIP aus dem Wochenverlauf");
    assert.equal(res.diag.found.finance.gdpStepDays, 7);
    assert.equal(res.diag.found.finance.income, hex(tokens.get("income_items")));
    assert.equal(res.diag.found.finance.expenses, hex(tokens.get("expense_items")));
    assert.equal(res.diag.found.finance.interestSlot, 10, "Zinsposten nur bei Laendern mit Schulden");
    const fin = Object.fromEntries(res.finance.map(f => [f.tag, f]));
    // BIP = letzter Wochenwert (nicht das abweichende Feld im Finanzblock), Veraenderung gegen 52 Wochen davor
    const { incomeItems, expenseItems, ...pru } = fin.PRU;
    assert.deepEqual(pru, { tag: "PRU", gdp: 27000000, gdpChange: 5200000, reserves: 500000, debt: 0, credit: 15100000, income: 200000, expenses: 220000, balance: -20000 });
    assert.equal(res.diag.found.finance.credit, hex(tokens.get("credit")), "Kreditlimit, nicht BIP");
    assert.equal(incomeItems.length, 16);
    assert.equal(expenseItems.length, 22);
    assert.equal(incomeItems.reduce((a, v) => a + v, 0), 200000, "Posten ergeben die Einnahmen");
    assert.equal(fin.AUS.expenseItems[10], Math.round(300000 * 0.05 / 52), "Zinsposten (Platz 10)");
    // Handel der Handelszentren je Staat (negativ = Einfuhr); der Preisbericht gleicher Form gewinnt nicht.
    // Gespeichert in Kapazitaetseinheiten: Menge = Wert x gehandelte Menge der Ware x (1 + Verfahren des Handelszentrums)
    assert.equal(res.diag.found.trade.token, hex(tokens.get("trade")));
    assert.equal(res.diag.found.trade.units, "quantity");
    const q = g => data.goods[g].tradedQuantity;
    // Staat 1 mit Handelszentrum "hoch"; Staat 2 (Zugang 80 %) und Staat 3 (50 %) zaehlen x Marktzugang
    const r1t = x => Math.round(x * 10) / 10;
    const pruTrade = { steel: r1t(-40 * q("steel") * 1.5 - 5 * q("steel") * accOf(2)), tools: r1t(12 * q("tools") * 1.5) };
    assert.deepEqual(res.savedTrade, { country: pruTrade, market: pruTrade });
    assert.deepEqual(res.forCountry("AUS").savedTrade.country, { steel: r1t(30 * q("steel") * accOf(3)) });
    assert.equal(fin.AUS.gdp, 22000000);
    assert.equal(fin.AUS.gdpChange, null, "zu kurzer Verlauf");
    assert.equal(fin.BAV.gdp, null, "ohne Verlauf kein geratenes BIP");
    assert.equal(fin.AUS.debt, 300000);
    assert.equal(fin.AUS.reserves, 0);
    assert.equal(fin.BAV.balance, 5000);
    // Militaer: Armeen mit Bataillonen je Typ, Flotten mit Schiffen ueber den verschachtelten Entwurf, Befehlshaber
    const dbPath = name => "#" + tokens.get(name).toString(16) + "/#" + tokens.get("database").toString(16);
    assert.equal(res.diag.found.military.formations, dbPath("military_formations"));
    assert.equal(res.diag.found.ships.db, dbPath("ships"));
    assert.equal(res.diag.found.ships.candidates, 2, "Seeeinsaetze verweisen auch auf die Flotte, gewinnen aber nicht");
    assert.deepEqual(res.military.armies, [
      { id: 100, commander: "Name1 Nachname1", units: { combat_unit_type_line_infantry: 3, combat_unit_type_hussars: 2 } },
      { id: 103, commander: null, units: {} }]);
    assert.deepEqual(res.military.fleets, [{ id: 101, commander: null, ships: { ship_type_frigate: 2, ship_type_ship_of_the_line: 1 } }]);
    const mc = Object.fromEntries(res.military.countries.map(c => [c.tag, c]));
    assert.deepEqual(mc.PRU, { tag: "PRU", armies: 2, battalions: 5, fleets: 1, ships: 3,
      units: { combat_unit_type_line_infantry: 3, combat_unit_type_hussars: 2 }, shipTypes: { ship_type_frigate: 2, ship_type_ship_of_the_line: 1 },
      armyList: res.military.armies, fleetList: res.military.fleets });
    assert.deepEqual(mc.AUS.armyList, [{ id: 102, commander: null, units: { combat_unit_type_irregular_infantry: 4 } }], "Verbaende fremder Laender");
    assert.equal(mc.AUS.battalions, 4);
    // Marktpreise aus dem Umsatzfeld
    assert.equal(t.revenue, hex(tokens.get("revenue")));
    // Kursverlauf: chronologisch ab der Schreibposition (2): aeltester Wert zuerst, neuester (Index 1 -> x1,5) zuletzt
    assert.equal(res.diag.found.priceHistory.end, "1850.2.26");
    assert.equal(res.diag.found.priceHistory.stepDays, 7, "woechentlich");
    assert.equal(res.priceHistory.goods.steel.length, 12);
    assert.equal(res.priceHistory.goods.steel[0], data.goods.steel.cost * 0.8, "aeltester Wert (Index 2)");
    assert.equal(res.priceHistory.goods.steel[11], data.goods.steel.cost * 1.5, "neuester Wert (Index 1)");
    // Pops: Groesse und Wohlstand erkannt; Verbraucher = Arbeitskraefte + 0,5 x Angehoerige je Wohlstand (Land, Markt, Welt)
    const pf = res.diag.found.pops;
    assert.equal(pf.workforce, hex(tokens.get("workforce")));
    assert.equal(pf.dependents, hex(tokens.get("dependents")), "Angehoerige (nicht Alphabetisierte, nicht Loyale/Radikale)");
    assert.equal(pf.workplace, hex(tokens.get("workplace")), "Arbeitsplatz = Gebaeude im selben Staat (nicht Kultur, nicht Ort)");
    assert.equal(pf.qualifications, hex(tokens.get("qualifications")), "{ 15 Index=Personen }, nicht die Bewegungs-Unterstuetzung");
    assert.equal(pf.wealth, hex(tokens.get("wealth")));
    const { popOf } = require("./binary_fixture.js");
    // Beschaeftigung und Qualifizierte je Beruf (Preussen): Pop mit Arbeitsplatz ist ganz beschaeftigt
    const wantT = {};
    for (let p = 0; p < 300; p++) {
      const x = popOf(p);
      if (x.state % 3 === 0) continue;
      const t = (wantT[x.type] = wantT[x.type] || { workforce: 0, size: 0, employed: 0, qualified: 0 });
      t.workforce += x.wf; t.size += x.size; t.employed += x.employed ? x.wf : 0;
      for (const [target, v] of Object.entries(x.qual)) {
        const tt = (wantT[target] = wantT[target] || { workforce: 0, size: 0, employed: 0, qualified: 0 });
        tt.qualified += v;
      }
    }
    assert.deepEqual(res.popTypes, Object.fromEntries(Object.entries(wantT).map(([k, v]) => [k, { workforce: v.workforce, size: Math.round(v.size), employed: v.employed, qualified: v.qualified }])));
    const unemp1 = [...Array(300).keys()].map(popOf).filter(x => x.state === 1 && !x.employed && x.type !== "peasants").reduce((a, x) => a + x.wf, 0);
    assert.equal(res.population[1].unemployed, unemp1, "Arbeitslose = Pops ohne Arbeitsplatz");
    const want = { PRU: {}, all: {} };
    for (let p = 0; p < 300; p++) {
      const x = popOf(p), c = (x.wf + depR * (x.size - x.wf)) * cmOf(x.type) * accOf(x.state);
      want.all[x.wealth] = (want.all[x.wealth] || 0) + c;
      if (x.state % 3 !== 0) want.PRU[x.wealth] = (want.PRU[x.wealth] || 0) + c;
    }
    const rnd = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)]));
    assert.deepEqual(res.world.popWealth.country, rnd(want.PRU));
    assert.deepEqual(res.world.popWealth.world, rnd(want.all));
    // Konsum aus den Kaufgewichten im Save: Verbraucher x Kaufpaket(Wohlstand, Beduerfnis) x Anteil / Grundpreis
    assert.equal(res.diag.found.pops.popNeeds.token, hex(tokens.get("pop_needs")));
    assert.equal(res.diag.found.pops.popNeeds.needsMatched, Object.keys(data.popNeeds).length, "alle Beduerfnisse ueber die Warenmenge zugeordnet");
    assert.equal(res.diag.found.pops.culture, hex(tokens.get("culture")));
    const wantG = {};
    for (let p = 0; p < 300; p++) {
      const x = popOf(p);
      if (x.state % 3 === 0) continue;
      const consumers = (x.wf + depR * x.dep) * cmOf(x.type) / per * accOf(x.state), pk = data.buyPackages[x.wealth];
      for (const [need, def] of Object.entries(data.popNeeds)) {
        const val = pk?.[need]; if (!val) continue;
        const w = def.entries.map((e, i) => [e.goods, i === 0 ? 1 : 0.5]), sum = w.reduce((a, [, v]) => a + v, 0);
        for (const [g, v] of w) wantG[g] = (wantG[g] || 0) + consumers * val * (v / sum) / (data.goods[g]?.cost || 1);
      }
    }
    const r1 = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v >= 0.05).map(([g, v]) => [g, Math.round(v * 10) / 10]));
    assert.deepEqual(res.world.popGoods.country, r1(wantG));
    // gespeicherter Marktpreis des Marktfuehrers (Preussen) geht vor der Schaetzung aus Umsatz/Menge (30)
    assert.equal(res.diag.found.finance.prices, hex(tokens.get("market_prices")));
    assert.equal(res.world.goods.iron.price, 30.5);
    assert.equal(res.world.goods.iron.priceSource, "market");
    assert.equal(res.forCountry("AUS").world.goods.iron.price, 36, "Oesterreichs Markt hat eigene Kurse");
    // alle Maerkte fuer "fremde Maerkte": eigener Markt markiert, Oesterreich mit Kursen und Gebaeudebilanz
    const mk = Object.fromEntries(res.world.markets.map(m => [m.leader, m]));
    assert.equal(mk.PRU.own, true);
    assert.deepEqual(mk.PRU.members.sort(), ["BAV", "PRU"]);
    assert.equal(mk.AUS.own, false);
    assert.equal(mk.AUS.prices.iron, 36);
    assert.ok(mk.AUS.supply.steel > 0, "Angebot im fremden Markt");
  });
}

test("Binaer: anderes Land waehlbar (Oesterreich)", async () => {
  const res = await sg.read(new Uint8Array(binaryAutosave().file), { inflate, known, preferTag: "AUS" });
  assert.equal(res.country, "AUS");
  assert.ok(res.existing.building_steel_mill > 0);
  assert.deepEqual(res.research, ["steelworking", "enclosure"]);
  assert.deepEqual(res.countries.map(c => c.tag).sort(), ["AUS", "PRU"]);
  assert.equal(res.forCountry("PRU").existing.building_steel_mill, 40);
});

test("Datumskodierung: 1836.1.1 = 59883360 Stunden", () => {
  assert.equal(sg.decodeDate(59883360), "1836.1.1");
  assert.equal(sg.decodeDate(59883360 + 8760 * 14 + (31 + 28) * 24), "1850.3.1");
});

// Optional: echter Spielstand (wird nicht mitgeliefert). Aufruf z. B.:
//   V3_REAL_SAVE="C:/.../save games/meinspiel.v3" V3_REAL_TAG=USA node --test tests/
test("Echter Spielstand (nur mit V3_REAL_SAVE)", { skip: !process.env.V3_REAL_SAVE }, async () => {
  const res = await sg.read(new Uint8Array(fs.readFileSync(process.env.V3_REAL_SAVE)), { inflate, known });
  assert.ok(res.ok, JSON.stringify(res.diag));
  if (process.env.V3_REAL_TAG) assert.equal(res.detected, process.env.V3_REAL_TAG);
  assert.ok(res.research.length > 0 && Object.keys(res.existing).length > 0);
  assert.ok(res.flows && Object.keys(res.flows.produced).length > 10, "Warenfluesse gelesen");
  if (res.kind !== "binary") return; // Klartext (Debug-Modus): die folgenden Kennzahlen gibt es nur beim Binaer-Leser
  assert.equal(res.diag.walkEnd, res.diag.bytes, "Binaer-Durchlauf vollstaendig");
  assert.equal(res.diag.found.stateCoverage, 1);
  assert.ok(res.diag.found.staffingCheck >= 0.9, "Gegenprobe besetzte Stufen x Durchsatz");
  assert.ok(res.buildings.length > 0 && res.buildings.every(b => b.stateName), "Gebaeude mit Staatsnamen");
  // Pops (am Klartext-Save geprueft): Arbeitsplatz, Angehoerige und Qualifizierte erkannt; Beschaeftigte <= Arbeitskraefte
  const pf = res.diag.found.pops;
  assert.ok(pf && pf.workforce && pf.dependents && pf.workplace && pf.qualifications, JSON.stringify(pf));
  const pt = Object.values(res.popTypes || {});
  assert.ok(pt.length && pt.every(v => v.employed <= v.workforce), "Beschaeftigte <= Arbeitskraefte");
  // Marktzugang (ab 1.13 geprueft): Bedarf passt zur Summe Stufen x Bedarf je Stufe, Infrastruktur erkannt, Zugang meist voll
  const ac = res.diag.found.access;
  assert.ok(ac && ac.usageMatch >= 0.75 && ac.infrastructure, JSON.stringify(ac));
  assert.ok(res.access && res.access.states.every(s => s.access >= 0 && s.access < 1) && res.access.states.length < res.access.owned / 2, JSON.stringify(res.access.states));
  assert.equal(res.access.list.length, res.access.owned, "Infrastruktur und Bedarf fuer jeden eigenen Staat");
  // Gebaeudefinanzen (ab 1.13 geprueft): Warenkosten, Gewinn und Kasse erkannt; Erloes nicht mit den Warenkosten verwechselt
  const bf = res.diag.found.buildingFinance;
  assert.ok(bf.goodsCost && bf.profit && bf.cash && bf.goodsCost !== res.diag.found.tokens.revenue, JSON.stringify(bf));
});
