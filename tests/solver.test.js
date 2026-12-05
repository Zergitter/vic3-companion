// Ausfuehren: node --test tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs");
const { createModel } = require("../src/js/model.js");
const { solve, minLevels } = require("../src/js/solver.js");

const data = JSON.parse(fs.readFileSync(path.join(__dirname, "../data/gamedata.json"), "utf8"));
const model = createModel(data);
const row = (res, good) => res.rows.find(r => r.good === good);

test("Stahl ohne Modifikatoren: Stufen und Vorprodukte stimmen", () => {
  const res = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: false });
  assert.ok(res.ok, JSON.stringify(res.errors));
  const steel = row(res, "steel");
  assert.equal(steel.building, "building_steel_mill");
  assert.equal(steel.levels, 10); // 650 / 65 = 10
  assert.equal(steel.inputs.iron, 400); // 10 * 40
  assert.equal(row(res, "iron").levels, 20); // 400 / 20
  assert.equal(row(res, "iron").building, "building_iron_mine");
});

test("Skaleneffekt erhoeht den Durchsatz und senkt die Stufenzahl", () => {
  const off = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: false });
  const on = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: true });
  assert.ok(row(on, "steel").levels <= row(off, "steel").levels);
  assert.ok(row(on, "steel").throughput.scale > 0);
});

test("Kreislauf Werkzeuge <-> Eisen wird aufgeloest statt abgelehnt", () => {
  const plan = {
    targets: [{ good: "steel", amount: 650 }],
    pms: { building_tooling_workshop: ["pm_pig_iron", "pm_automation_disabled"] },
    scale: true,
  };
  const res = solve(model, plan);
  assert.ok(res.ok, JSON.stringify(res.errors));
  const tools = row(res, "tools");
  assert.ok(tools.levels > 0);
  assert.ok(tools.inputs.iron > 0, "Werkzeuge verbrauchen Eisen");
  // Bilanz geschlossen: jede selbst hergestellte Ware deckt ihren Bedarf.
  for (const r of res.rows) if (r.source !== "market") assert.ok(r.supply + 1e-6 >= r.need, r.good);
});

test("Zukauf: Ware vom Markt erzeugt keine Gebaeude und keine Vorprodukte", () => {
  const res = solve(model, { targets: [{ good: "steel", amount: 650 }], source: { iron: "market" }, scale: false });
  assert.equal(row(res, "iron").source, "market");
  assert.equal(row(res, "iron").buy, 400);
  assert.ok(!row(res, "tools") || row(res, "tools").need < 100); // Werkzeuge nur noch fuer Kohle
});

test("Mehrere Ziele buendeln gemeinsame Vorprodukte", () => {
  const a = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: false });
  const b = solve(model, { targets: [{ good: "tools", amount: 300 }], scale: false });
  const both = solve(model, { targets: [{ good: "steel", amount: 650 }, { good: "tools", amount: 300 }], scale: false });
  assert.ok(row(both, "tools").need >= row(a, "tools").need + 300 - 1e-6);
  assert.ok(row(both, "tools").levels <= row(a, "tools").levels + row(b, "tools").levels);
});

test("Eigener Durchsatzbonus wirkt pro Gebaeude", () => {
  const res = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: false,
    throughput: { buildings: { building_steel_mill: 30 } } });
  assert.equal(row(res, "steel").levels, 8); // 650 / (65*1.3) = 7.7
});

test("Quelle, die die Ware im gewaehlten Verfahren nicht erzeugt, wird automatisch umgestellt", () => {
  // Holzfaellerlager erzeugt Hartholz nur mit passendem Verfahren.
  const res = solve(model, { targets: [{ good: "hardwood", amount: 100 }], scale: false });
  const r = row(res, "hardwood");
  assert.equal(r.building, "building_logging_camp");
  assert.ok(model.produces(r.methods, "hardwood"));
});

test("Ungueltige Menge wird gemeldet, nicht geworfen", () => {
  const res = solve(model, { targets: [{ good: "steel", amount: "abc" }] });
  assert.equal(res.ok, false);
  assert.equal(res.errors[0].code, "badAmount");
});

test("minLevels findet die kleinste ganze Stufenzahl", () => {
  assert.equal(minLevels(l => l * 10, 0), 0);
  assert.equal(minLevels(l => l * 10, 10), 1);
  assert.equal(minLevels(l => l * 10, 10.0001), 2);
  assert.equal(minLevels(l => l * 10 * (1 + Math.min(19, l - 1) * 0.01), 1000), 85);
});

test("Fehlende Forschung wird je Kette ausgewiesen", () => {
  const res = solve(model, { targets: [{ good: "steel", amount: 65 }], scale: false }, []);
  assert.ok(res.missingTech.includes("steelworking"));
  const res2 = solve(model, { targets: [{ good: "steel", amount: 65 }], scale: false }, ["steelworking", "shaft_mining"]);
  assert.ok(!res2.missingTech.includes("steelworking"));
});

test("Jede herstellbare Ware laesst sich berechnen", () => {
  for (const good of Object.keys(model.goods)) {
    const res = solve(model, { targets: [{ good, amount: 100 }], scale: true });
    assert.ok(res.ok, good + ": " + JSON.stringify(res.errors));
  }
});

test("PM-Liste aus Spielstand wird den Gruppen zugeordnet (Reihenfolge egal)", () => {
  assert.deepEqual(model.fromList("building_steel_mill", ["pm_automation_disabled", "pm_bessemer_process"]),
    ["pm_bessemer_process", "pm_automation_disabled"]);
});

test("Standardquelle bevorzugt bereits erforschte Gebaeude", () => {
  const all = Object.keys(model.techs);
  const withoutAniline = all.filter(t => t !== "aniline" && !model.prerequisites(t).has("aniline"));
  assert.equal(model.defaultSource("dye", new Set(withoutAniline)), "building_dye_plantation");
  assert.equal(model.defaultSource("dye", new Set(all)), model.defaultSource("dye"));
});

test("Verfuegbarer Ueberschuss wird vor dem Bau angerechnet", () => {
  const base = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: false });
  const res = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: false, available: { iron: 400 } });
  assert.equal(row(base, "iron").levels, 20);
  assert.equal(row(res, "iron").levels, 0, "400 Eisen aus Ueberschuss decken den ganzen Bedarf");
  assert.equal(row(res, "iron").fromStock, 400);
});

// ---------- Aktuelle Produktion & Landesboni ----------
test("Aktuelle Produktion: Ueberschuss wird genutzt, bestehender Engpass mit ausgeglichen", () => {
  const plan = { targets: [{ good: "steel", amount: 65 }], scale: false };
  const plain = solve(model, plan);
  assert.equal(row(plain, "steel").levels, 1);
  const short = solve(model, { ...plan, balance: { steel: -130, iron: 40 } });
  assert.equal(row(short, "steel").levels, 3, "65 neu + 130 bestehender Engpass = 195 -> 3 Stahlwerke");
  assert.equal(row(short, "steel").shortage, 130);
  // Eisenbedarf 3*40 = 120, davon 40 aus Ueberschuss -> 80 neu -> 4 Eisenminen
  assert.equal(row(short, "iron").levels, 4);
  assert.equal(row(short, "iron").fromStock, 40);
});

test("Landesbonus aus dem Save fliesst in den Durchsatz ein", () => {
  const res = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: false, countryBonus: { building_steel_mill: 30 } });
  assert.equal(row(res, "steel").levels, 8);
  assert.equal(row(res, "steel").throughput.country, 0.3);
});

test("Skaleneffekt: +1 % je besetzter Stufe ab der Schwelle, Werte aus den Spieldateien (wie im Save gemessen)", () => {
  const { scaleBonus, scaleOf } = require("../src/js/solver.js");
  assert.deepEqual(model.data.scale, { cap: 20, perLevel: 0.01, start: 1 }, "base_values, economy_of_scale, ECONOMY_OF_SCALE_START_LEVEL");
  assert.equal(scaleBonus(model, {}, [], "building_iron_mine", 1), 0.01);
  assert.equal(scaleBonus(model, {}, [], "building_iron_mine", 11), 0.11);
  assert.equal(scaleBonus(model, {}, [], "building_iron_mine", 50), 0.2);
  assert.equal(scaleBonus(model, { scale: false }, [], "building_iron_mine", 11), 0, "abschaltbar");
  // Save: eine Stufe, 0,79 besetzt -> +0,79 %; unter der Schwelle (0 Stufen) nichts
  assert.ok(Math.abs(scaleOf(model, [], "building_urban_center", 1, 0.79) - 0.0079) < 1e-12);
  assert.equal(scaleOf(model, [], "building_iron_mine", 0, 0), 0);
  // Subsistenz: keine Gruppe mit economy_of_scale (am Save: Reisfelder +20 % unabhaengig von der Besetzung)
  assert.equal(scaleOf(model, [], "building_subsistence_rice_farm", 52), 0);
});

// ---------- Wirtschaftsanalyse ----------
const eco = require("../src/js/economy.js");
test("Landesbonus wird gemessen: Durchsatz minus Skaleneffekt minus Forschung", () => {
  const b = (staffed, thr, levels = staffed) => ({ type: "building_textile_mill", levels, staffed, throughput: thr });
  const m = eco.measureCountryBonus(model, [b(5, 1.20), b(2, 1.17), b(4, 1.19)], []);
  assert.equal(m.building_textile_mill.pct, 15);
  assert.equal(m.building_textile_mill.sites, 3);
  const mixed = eco.measureCountryBonus(model, [b(4, 1.28), b(13, 1.64)], []);
  assert.equal(mixed.building_textile_mill.min, 24);
  assert.equal(mixed.building_textile_mill.max, 51);
});

test("Ueberschuss nur bei reinen Vorprodukten (aus den Beduerfnissen abgeleitet), Engpaesse immer", () => {
  const inter = eco.intermediateOf(model);
  assert.ok(inter("iron") && inter("artillery") && inter("tools"), "in keinem Beduerfnis");
  assert.ok(!inter("clothes") && !inter("silk") && !inter("clippers"), "Pops kaufen Kleidung, Seide (Luxus) und Klipper (Mobilitaet)");
  const flows = { produced: { artillery: 200, steel: 100, clothes: 50, iron: 500 }, consumed: { artillery: 5, steel: 300, iron: 100, clothes: 0 } };
  const m = eco.balanceMap(flows, inter);
  // Unterhalt der Armee verbrauchen die Logistikzentren; er steht als Gebaeudeverbrauch im Save
  assert.equal(m.artillery, 195);
  assert.equal(m.clothes, 0, "ohne Bevoelkerungskonsum ist ein Konsumgut-Ueberschuss nur scheinbar");
  assert.equal(m.steel, -200);
  assert.equal(m.iron, 400);
  assert.equal(eco.balanceMap({ ...flows, pop: { clothes: 20 } }, inter).clothes, 30, "mit Bevoelkerungskonsum zaehlt er");
});

test("Gesetze: Sklaven-/Ausbeutungsverfahren werden nicht ungeprueft empfohlen", () => {
  const all = Object.keys(model.techs);
  const pms = { building_cotton_plantation: ["default_building_cotton_plantation"] };
  const ups = eco.upgrades(model, { building_cotton_plantation: 38 }, pms, all, { laws: ["law_slavery_banned", "law_no_workers_rights"], used: new Set() });
  assert.ok(!ups.some(u => /exploitation/.test(u.to)), JSON.stringify(ups.map(u => u.to)));
  assert.equal(eco.lawAllowed(model, "slave_exploitation_cotton", { laws: ["law_slavery_banned"] }), false);
  assert.equal(eco.lawAllowed(model, "worker_exploitation_cotton", { laws: [] }), true, "exakte Daten aus den Spieldateien: kein sperrendes Gesetz aktiv -> erlaubt");
  assert.equal(eco.lawAllowed(model, "worker_exploitation_cotton", { laws: ["law_right_to_associate"] }), false);
  assert.equal(eco.lawAllowed(model, "worker_exploitation_cotton", { laws: ["law_homesteading"] }), false, "USA 1861: Gehoeftbauern sperrt");
  assert.deepEqual(eco.lawBlockers(model, "worker_exploitation_cotton", ["law_homesteading", "law_poor_laws"]), ["law_homesteading"]);
  assert.equal(eco.lawAllowed(model, "slave_exploitation_cotton", { laws: ["law_debt_slavery"] }), false, "Schuldsklaverei sperrt Grobe Behandlung");
  assert.equal(eco.lawAllowed(model, "worker_exploitation_cotton", { laws: [], used: new Set(["worker_exploitation_cotton"]) }), true, "im Land genutzt = erlaubt");
});

test("Bilanz: Engpass, Ueberschuss und Endprodukt werden unterschieden", () => {
  const bal = eco.balance({ produced: { steel: 100, iron: 500, clothes: 300 }, consumed: { steel: 400, iron: 200, coal: 50 } }, undefined, eco.intermediateOf(model));
  assert.deepEqual(bal.deficits.map(r => r.good), ["steel", "coal"]);
  assert.deepEqual(bal.surpluses.map(r => r.good), ["iron"]);
  assert.deepEqual(bal.finals.map(r => r.good), ["clothes"]);
});

test("Ausgleichsplan: Engpaesse als Ziele, Ueberschuesse angerechnet, eigene Verfahren", () => {
  const bal = eco.balance({ produced: { steel: 100, iron: 500 }, consumed: { steel: 400, iron: 200 } }, undefined, eco.intermediateOf(model));
  const plan = eco.balancingPlan(model, bal, { building_steel_mill: ["pm_automation_disabled", "pm_bessemer_process"] });
  assert.deepEqual(plan.targets, [{ good: "steel", amount: 300 }]);
  assert.deepEqual(plan.available, { iron: 300 });
  const res = solve(model, plan, Object.keys(model.techs));
  const st = row(res, "steel");
  assert.equal(st.methods[0], "pm_bessemer_process");
  assert.ok(row(res, "iron").fromStock > 0);
});

test("Bessere Verfahren: erforschte Upgrades werden mit Mehrausstoss vorgeschlagen", () => {
  const research = ["shaft_mining", "steelworking", "bessemer_process", "atmospheric_engine"].flatMap(t => [t, ...model.prerequisites(t)]);
  const ups = eco.upgrades(model, { building_steel_mill: 10, building_iron_mine: 5 },
    { building_steel_mill: ["pm_blister_steel_process", "pm_automation_disabled"],
      building_iron_mine: ["pm_picks_and_shovels_building_iron_mine", "pm_no_explosives", "pm_no_steam_automation", "pm_road_carts"] }, research);
  const steel = ups.find(u => u.building === "building_steel_mill");
  assert.equal(steel.to, "pm_bessemer_process");
  assert.equal(steel.gain, 250); // (90 - 65) * 10
  const iron = ups.find(u => u.building === "building_iron_mine");
  assert.equal(iron.to, "pm_atmospheric_engine_pump_building_iron_mine");
  assert.equal(iron.gain, 100); // (40 - 20) * 5
  assert.equal(eco.upgrades(model, { building_steel_mill: 10 }, { building_steel_mill: ["pm_blister_steel_process"] }, []).length, 0, "ohne Forschung keine Vorschlaege");
});

test("Bessere Verfahren: Tausch eines Erzeugnisses gegen ein anderes gilt nicht als Upgrade", () => {
  const all = Object.keys(model.techs);
  const ups = eco.upgrades(model, { building_logging_camp: 10 },
    { building_logging_camp: ["pm_simple_forestry", "pm_hardwood", "pm_no_equipment", "pm_road_carts"] }, all);
  for (const u of ups) {
    const before = model.combo(model.fromList("building_logging_camp", ["pm_simple_forestry", "pm_hardwood", "pm_no_equipment", "pm_road_carts"])).output;
    const after = model.combo(u.methods).output;
    for (const g of Object.keys(before)) assert.ok((after[g] || 0) >= before[g], g + " darf nicht sinken");
  }
});

test("Ausbau eines bestehenden Standorts: Skaleneffekt aus alten + neuen Stufen, Mehrertrag der alten Stufen", () => {
  const plan = { targets: [{ good: "steel", amount: 650 }], scale: true, pms: { building_steel_mill: ["pm_blister_steel_process", "pm_automation_disabled"] } };
  const fresh = solve(model, plan);
  const site = solve(model, { ...plan, sites: { building_steel_mill: { staffed: 10, residual: 0 } } });
  // Zuwachs bei x neuen Stufen: (10+x)*(1+min(20,10+x)*1%) - 10*1.10 -> pro Stufe mehr als beim Neubau
  assert.ok(row(site, "steel").levels < row(fresh, "steel").levels, `${row(site, "steel").levels} < ${row(fresh, "steel").levels}`);
  const x = row(site, "steel").levels;
  const gain = (10 + x) * (1 + Math.min(20, 10 + x) * 0.01) - 10 * 1.1;
  assert.ok(gain * 65 >= 650 - 1e-6, "Zuwachs deckt das Ziel");
  const less = (10 + x - 1) * (1 + Math.min(20, 10 + x - 1) * 0.01) - 10 * 1.1;
  assert.ok(less * 65 < 650, "eine Stufe weniger reicht nicht");
  // Standortbonus wird statt des Landesdurchschnitts genutzt
  const bonus = solve(model, { ...plan, countryBonus: { building_steel_mill: 0 }, sites: { building_steel_mill: { staffed: 10, residual: 0.5 } } });
  assert.ok(row(bonus, "steel").levels < x);
  assert.equal(row(bonus, "steel").throughput.country, 0.5);
});

test("Staerkster Standort wird aus den Save-Gebaeuden gewaehlt (Standortbonus ohne Skaleneffekt)", () => {
  const b = (stateName, levels, staffed, throughput) => ({ type: "building_steel_mill", stateName, levels, staffed, throughput, state: 1 });
  const s = eco.bestSites(model, [b("STATE_VIRGINIA", 2, 2, 1.35), b("STATE_PENNSYLVANIA", 4, 4, 1.55)], []);
  assert.equal(s.building_steel_mill.stateName, "STATE_PENNSYLVANIA");
  assert.equal(s.building_steel_mill.residual, 0.51);
});

test("Preisreaktion nach Spielformel: mehr Angebot senkt, mehr Nachfrage hebt den Preis", () => {
  // Stahl: Grundpreis 50, heute 77,5 (+55 %) bei Verkauf 1000 -> Kauf ~ 1733
  const p1 = eco.priceAfter(50, 77.5, 1000, 700, 0, eco.priceParams(model));
  assert.ok(p1 < 77.5 && p1 > 50, String(p1));
  assert.ok(eco.priceAfter(50, 77.5, 1000, 0, 500, eco.priceParams(model)) > 77.5);
  assert.equal(eco.priceAfter(50, 50, 1000, 0, 0, eco.priceParams(model)), 50, "ausgeglichen bleibt Grundpreis");
  assert.equal(eco.priceAfter(50, 20, 1000, 5000, 0, eco.priceParams(model)), 12.5, "Untergrenze -75 %");
});

test("Baum der Lieferkette: jede Ware haengt unter ihrem groessten echten Verbraucher", () => {
  const { chainTree } = require("../src/js/solver.js");
  const res = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: true });
  const tree = chainTree(res, r => r.isTarget || r.levels > 0);
  assert.deepEqual(tree.targets, ["steel"]);
  assert.deepEqual(tree.balance, []);
  const kids = tree.children.steel.map(k => k.good);
  assert.ok(kids.includes("iron"), "Eisen haengt unter Stahl");
  for (const [g, p] of Object.entries(tree.parent)) {
    const pr = row(res, p);
    assert.ok(pr.inputs[g] > 0, `${p} verbraucht ${g}`);
    assert.ok(row(res, g).feeds.some(f => f.building === pr.building), `${g} geht an ${p}`);
  }
  // jede angezeigte Zeile genau einmal im Baum
  const shown = res.rows.filter(r => r.isTarget || r.levels > 0).map(r => r.good).sort();
  const inTree = [...tree.targets, ...Object.keys(tree.parent)].sort();
  assert.deepEqual(inTree, shown);
});

test("Baum: reine Engpass-Ausgleiche aus dem Save bilden eigene Wurzeln", () => {
  const { chainTree } = require("../src/js/solver.js");
  // Werkzeuge aus dem Ueberschuss gedeckt -> Werkstaetten bauen nichts -> Holz hat nur den Engpass als Abnehmer
  const res = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: false, balance: { tools: 1000, wood: -100 } });
  const tree = chainTree(res, r => r.isTarget || r.levels > 0);
  assert.equal(row(res, "tools").levels, 0);
  assert.ok(row(res, "wood").levels > 0);
  assert.deepEqual(tree.balance, ["wood"]);
  assert.ok(row(res, "wood").feeds.some(f => f.balance && f.amount === 100));
  assert.ok(!("wood" in tree.parent));
});

test("Baum: Kreislauf Werkzeuge <-> Eisen wird aufgebrochen", () => {
  const { chainTree } = require("../src/js/solver.js");
  const res = solve(model, { targets: [{ good: "steel", amount: 650 }], scale: true,
    pms: { building_tooling_workshop: ["pm_pig_iron", "pm_automation_disabled"] } });
  const tree = chainTree(res, r => r.isTarget || r.levels > 0);
  // vom Ziel aus erreichbar, keine Ware doppelt
  const seen = new Set();
  const walk = g => { assert.ok(!seen.has(g), g + " doppelt"); seen.add(g); (tree.children[g] || []).forEach(k => walk(k.good)); };
  tree.targets.forEach(walk); tree.balance.forEach(walk);
  assert.equal(seen.size, res.rows.filter(r => r.isTarget || r.levels > 0).length);
  assert.deepEqual(tree.balance, []);
});

test("Defizit ausgleichen: krumme Engpaesse werden aufgerundet und nicht doppelt gezaehlt", () => {
  const eco = require("../src/js/economy.js");
  const flows = { produced: { steel: 100, iron: 500 }, consumed: { steel: 1442.3, iron: 200 } };
  assert.equal(eco.deficitOf(flows, "steel"), 1343);
  assert.equal(eco.deficitOf({ produced: { steel: 0 }, consumed: { steel: 1343 } }, "steel"), 1343, "ganze Zahl bleibt");
  assert.equal(eco.deficitOf(flows, "iron"), 0, "Ueberschuss ist kein Defizit");
  const balance = eco.balanceMap(flows, eco.intermediateOf(model));
  const targets = [{ good: "steel", amount: eco.deficitOf(flows, "steel"), deficit: true }];
  const res = solve(model, { targets, scale: false, balance: eco.balanceWithoutDeficitTargets(balance, targets) });
  const plain = solve(model, { targets: [{ good: "steel", amount: 1343 }], scale: false, balance });
  assert.equal(row(res, "steel").levels, Math.ceil(1343 / 65), "nur das Defizit");
  assert.ok(row(plain, "steel").levels > row(res, "steel").levels, "ohne Kennzeichnung doppelt");
});

test("Wo bauen: Vorkommen, freies Ackerland und Staatsmerkmale aus den Spieldateien", () => {
  const eco = require("../src/js/economy.js");
  const m = createModel({ ...data,
    states: {
      STATE_A: { capped: { building_iron_mine: 10 }, traits: ["t_iron"] },
      STATE_B: { capped: { building_iron_mine: 50 } },
      STATE_C: {},
    },
    stateTraits: { t_iron: { en: "Iron", de: "Eisen", mods: { building_iron_mine_throughput_add: 0.1 }, disabledBy: [] } },
  });
  const pms = m.data.buildings.building_iron_mine.groups.map(g => g.default);
  const ctx = {
    population: { 1: { stateName: "STATE_A", available: 1e6 }, 2: { stateName: "STATE_B", available: 1e6 }, 3: { stateName: "STATE_C", available: 1e6 } },
    buildings: [{ type: "building_iron_mine", state: 1, stateName: "STATE_A", levels: 8, staffed: 8, throughput: 1.18 }],
    research: [],
  };
  const opts = eco.siteOptions(m, "building_iron_mine", pms, 5, ctx);
  assert.deepEqual(opts.map(o => o.stateName).sort(), ["STATE_A", "STATE_B"], "ohne Vorkommen kein Standort");
  const a = opts.find(o => o.stateName === "STATE_A"), b = opts.find(o => o.stateName === "STATE_B");
  assert.equal(a.deposit.free, 2, "10 Vorkommen - 8 Stufen");
  assert.equal(a.staffShare, 2 / 5, "nur 2 von 5 Stufen passen");
  assert.equal(b.deposit.free, 50);
  assert.equal(b.traits.length, 0);
  // Landesbonus ohne Merkmal: Standort A misst 1.18 - 1 - Skaleneffekt(8) = 0.10 -> davon 0.10 Merkmal -> 0 fuer neue Staaten
  assert.ok(Math.abs(b.residual) < 1e-9, "Merkmal von A wird nicht auf B uebertragen: " + b.residual);
});

test("Zwei Waren aus einem Gebaeudetyp mit verschiedenen Verfahren: eigene Konfiguration statt Umstellen", () => {
  const { chainTree } = require("../src/js/solver.js");
  const ships = solve(model, { targets: [{ good: "clippers", amount: 100 }, { good: "steamers", amount: 100 }] });
  assert.ok(ships.ok, JSON.stringify(ships.errors));
  assert.ok(ships.buildings.some(b => b.config === "building_shipyard#steamers"), "eigene Werft-Konfiguration fuer Dampfschiffe");
  assert.ok(row(ships, "clippers").supply >= 100 && row(ships, "steamers").supply >= 100);
  // Holz + Hartholz: nicht alle Holzfaellerlager auf Hartholz umstellen
  const both = solve(model, { targets: [{ good: "wood", amount: 1000 }, { good: "hardwood", amount: 100 }] });
  const wood = solve(model, { targets: [{ good: "wood", amount: 1000 }] });
  const hard = solve(model, { targets: [{ good: "hardwood", amount: 100 }] });
  const total = r => r.buildings.filter(b => b.building === "building_logging_camp").reduce((a, b) => a + b.levels, 0);
  assert.ok(total(both) <= total(wood) + total(hard), `${total(both)} <= ${total(wood)} + ${total(hard)}`);
  // Zeilen kennen ihre Konfiguration; der Baum haengt jede Ware genau einmal ein
  assert.equal(row(both, "hardwood").config, "building_logging_camp#hardwood");
  assert.equal(row(both, "hardwood").building, "building_logging_camp");
  const tree = chainTree(both, r => r.isTarget || r.levels > 0);
  assert.deepEqual(tree.targets.sort(), ["hardwood", "wood"]);
});

test("Baum: Kreislauf wird bei der Ware aufgebrochen, die noch einen anderen Abnehmer hat", () => {
  const { chainTree } = require("../src/js/solver.js");
  const res = solve(model, { targets: [{ good: "artillery", amount: 10 }], pms: { building_tooling_workshop: ["pm_pig_iron", "pm_automation_disabled"] } });
  const tree = chainTree(res, r => r.isTarget || r.levels > 0);
  assert.deepEqual(tree.balance, [], "ohne Save keine Engpass-Wurzeln");
  assert.equal(tree.parent.iron, "artillery");
  assert.equal(tree.parent.tools, "iron");
});

test("Durchsatz 0 wird verstaendlich gemeldet statt als wachsender Kreislauf", () => {
  const res = solve(model, { targets: [{ good: "steel", amount: 100 }], throughput: { global: -100, buildings: {} } });
  assert.ok(res.errors.some(e => e.code === "zeroThroughput"));
  assert.ok(!res.errors.some(e => e.code === "diverged"));
});

test("Gesetze unbekannt: Verfahren mit sperrenden Gesetzen gelten nicht als erlaubt; Kleinstbetraege sind kein Engpass", () => {
  const eco = require("../src/js/economy.js");
  const pm = Object.keys(model.methods).find(k => model.methods[k].blockingLaws?.length);
  assert.equal(eco.lawAllowed(model, pm, { laws: null }), null);
  assert.deepEqual(eco.balanceMap({ produced: { steel: 100 }, consumed: { steel: 100.3 } }), { steel: 0 });
  assert.equal(eco.deficitOf({ produced: { steel: 100 }, consumed: { steel: 100.3 } }, "steel"), 0);
});

test("Bevoelkerungskonsum: Kaufpaket je 10.000 Verbraucher, Aufteilung nach Angebot, Eichung am Weltmarkt", () => {
  const eco = require("../src/js/economy.js");
  const m = createModel({ ...data,
    buyPackages: { 5: { popneed_test: 200 } },
    popNeeds: { popneed_test: { default: "grain", entries: [
      { goods: "grain", weight: 1, max: 1, min: 0 }, { goods: "fish", weight: 1, max: 0.5, min: 0 }] } },
    defines: { ...data.defines, popSizePackage: 10000 } });
  // 20.000 Verbraucher -> Wert 400; Angebot Getreide 300, Fisch 100 -> Anteile 0,75 / 0,25 (Fisch unter max 0,5)
  const raw = eco.popDemandRaw(m, { 5: 20000 }, { grain: 300, fish: 100 });
  const g = m.goods.grain.cost, f = m.goods.fish.cost;
  assert.ok(Math.abs(raw.grain - 400 * 0.75 / g) < 1e-9 && Math.abs(raw.fish - 400 * 0.25 / f) < 1e-9, JSON.stringify(raw));
  // ohne Angebot: alles auf die Standardware
  assert.deepEqual(Object.keys(eco.popDemandRaw(m, { 5: 20000 }, {})), ["grain"]);
  // Eichung: Weltbevoelkerung soll genau den Rest nach dem Gebaeudeverbrauch kaufen
  const world = { popWealth: { world: { 5: 20000 } }, goods: { grain: { wp: 300, wc: 100 }, fish: { wp: 100, wc: 0 } } };
  const k = eco.popCalibration(m, world);
  assert.deepEqual(k.perGood, {}, "ohne Weltmarkt-Kurse nur der globale Faktor");
  const fitted = eco.popDemand(m, { 5: 20000 }, { grain: 300, fish: 100 }, k);
  const value = (fitted.grain || 0) * g + (fitted.fish || 0) * f;
  assert.ok(Math.abs(value - (200 * g + 100 * f)) / value < 0.01, "geeicht auf den Rest des Angebots");
  // in der Bilanz: Bevoelkerung zaehlt zum Verbrauch, Konsumgut-Ueberschuss wird dann aussagekraeftig
  const bal = eco.balance({ produced: { clothes: 500 }, consumed: {}, pop: { clothes: 600 } });
  assert.equal(bal.deficits[0].good, "clothes");
  assert.equal(bal.deficits[0].pop, 600);
});

test("Bevoelkerungskonsum je Ware am Weltmarkt-Kurs geeicht (Preisformel rueckwaerts)", () => {
  const eco = require("../src/js/economy.js");
  const m = createModel({ ...data,
    buyPackages: { 5: { popneed_test: 200 } },
    popNeeds: { popneed_test: { default: "grain", entries: [{ goods: "grain", weight: 1, max: 1, min: 0 }, { goods: "fish", weight: 1, max: 1, min: 0 }] } } });
  // Getreide zum Grundpreis -> Nachfrage = Angebot 300 -> Bevoelkerung 300 - 100 (Gebaeude) = 200
  const world = { popWealth: { world: { 5: 20000 } }, goods: { grain: { wp: 300, wc: 100 }, fish: { wp: 100, wc: 0 } } };
  const k = eco.popCalibration(m, world, { grain: m.goods.grain.cost, fish: m.goods.fish.cost * 1.375 });
  const d = eco.popDemand(m, { 5: 20000 }, { grain: 300, fish: 100 }, k);
  assert.ok(Math.abs(d.grain - 200) < 0.2, "Getreide " + d.grain);
  // Fisch: Kurs +37,5 % -> x = 0,5 -> Nachfrage = 100 x 1,5 = 150 (ohne Gebaeude) -> Bevoelkerung 150
  assert.ok(Math.abs(d.fish - 150) < 0.2, "Fisch " + d.fish);
});

test("Handel aus dem Kurs: Exportware (Herstellung reicht) und Importware (Nachfrage ueberwiegt)", () => {
  const eco = require("../src/js/economy.js");
  // Glas (Grundpreis 40) bei 50,8: x = 0,36 -> Kauf = 1,36 x Verkauf. Herstellung 1811, Verbrauch 2240.
  const glass = eco.ordersFromPrice(model, "glass", 1811, 2240, 50.8);
  assert.equal(glass.mode, "supply");
  assert.equal(glass.sell, 1811);
  assert.ok(Math.abs(glass.buy - 1811 * 1.36) < 0.01);
  // Kaffee (Grundpreis 50) bei 52: kaum Herstellung, also Kauf = Nachfrage, Verkauf (inkl. Importe) aus dem Kurs
  const coffee = eco.ordersFromPrice(model, "coffee", 10, 603, 52);
  assert.equal(coffee.mode, "demand");
  assert.equal(coffee.buy, 603);
  assert.ok(Math.abs(coffee.sell - 603 / (1 + 0.04 / 0.75)) < 0.01);
  // Handel = (Verkauf - Kauf) - (Herstellung - Verbrauch); nur mit gespeichertem Marktpreis
  const goods = { glass: { mp: 1811, mc: 2000, price: 50.8, priceSource: "market" }, coffee: { mp: 10, mc: 3, price: 52, priceSource: "market" },
    steel: { mp: 4800, mc: 4700, price: 60, priceSource: "estimate" } };
  const tr = eco.marketTrade(model, goods, { glass: 240, coffee: 600 });
  assert.ok(Math.abs(tr.glass - (2240 - 1811 * 1.36)) < 0.1, "Glas: zusaetzliche Kaufauftraege = Exporte");
  assert.ok(tr.coffee > 0, "Kaffee wird importiert");
  assert.equal(tr.steel, undefined, "geschaetzter Preis: kein erfundener Handel");
  const bal = eco.balance({ produced: { glass: 1811 }, consumed: { glass: 2000 }, pop: { glass: 240 }, trade: { glass: tr.glass } });
  const row = bal.rows.find(r => r.good === "glass");
  assert.ok(Math.abs(row.net - (1811 - 1811 * 1.36)) < 0.1, "Saldo = Verkauf - Kauf");
  assert.equal(eco.deficitOf({ produced: { glass: 1811 }, consumed: { glass: 2000 }, pop: { glass: 240 }, trade: { glass: tr.glass } }, "glass"), Math.ceil(1811 * 0.36 - 1e-9));
});

test("Einheitentypen: Namen und Gattungen aus den Spieldaten, Unbekanntes aus dem Schluessel", () => {
  const U = require("../src/js/units.js");
  assert.deepEqual([U.info("combat_unit_type_hussars", "de", data).name, U.info("combat_unit_type_hussars", "de", data).group], ["Husaren", "cavalry"]);
  assert.equal(U.info("combat_unit_type_irregular_infantry", "de", data).name, "Uneinheitliche Infanterie");
  assert.equal(U.info("combat_unit_type_mid_tier_marines", "en", data).name, "Landing Marines");
  assert.equal(U.info("ship_type_troop_ship", "de", data).name, "Eisentruppentransporter");
  assert.equal(U.info("ship_type_troop_ship", "de", data).group, "cruisers", "Gruppe laut ship_types");
  assert.equal(U.info("ship_type_ship_of_the_line", "de", data).stats.hp, 1600);
  assert.equal(U.groupName("army", "marines", "de", data), "Seesoldaten");
  const unknown = U.info("combat_unit_type_rocket_infantry", "de", data);
  assert.deepEqual([unknown.name, unknown.group, unknown.color], ["Rocket infantry", "infantry", U.COLORS[0]]);
  assert.equal(U.info("ship_type_battlecruiser").group, "capital");
  assert.equal(U.info("combat_unit_type_mystery").group, "other");
});

test("Spielversion des Saves gegen den Datenstand: nur Haupt- und Nebenversion zaehlen", () => {
  const { versionGap } = require("../src/js/savegame.js");
  assert.equal(versionGap("1.16.0", "1.15.3"), "newer");
  assert.equal(versionGap("2.0", "1.15.3"), "newer");
  assert.equal(versionGap("1.13.6", "1.15.3"), "older");
  assert.equal(versionGap("1.15.4", "1.15.3"), null, "Patch-Stand zaehlt nicht");
  assert.equal(versionGap(null, "1.15.3"), null);
  assert.equal(versionGap("unbekannt", "1.15.3"), null);
});

test("Marktzugang: je Staat eine Empfehlung (Neubau, Besetzung, Puffer) und volle Handelszentren", () => {
  const eco = require("../src/js/economy.js");
  const coastal = Object.keys(data.states).find(k => data.states[k].coastal); // Kuestenstaat: Hafen moeglich
  const inland = Object.keys(data.states).find(k => !data.states[k].coastal);
  const economy = {
    access: { tradeCapacity: true, list: [
      { state: 1, stateName: coastal, infra: 10, usage: 20, access: 0.5 },   // fehlt 10, keine Infrastruktur-Gebaeude
      { state: 2, stateName: inland, infra: 20, usage: 30, access: 0.667 },  // Eisenbahn unterbesetzt: Besetzung reicht
      { state: 3, stateName: inland, infra: 50, usage: 47, access: 1 },      // knapp (94 %)
      { state: 4, stateName: inland, infra: 50, usage: 10, access: 1, tradeCap: 20, tradeUsed: 20, trade: { steel: -40, tools: 12 } }] },
    buildings: [
      { type: "building_steel_mill", state: 1, levels: 4, staffed: 4, pms: ["pm_blister_steel_process"], input: { iron: 100 }, output: { steel: 100 } },
      { type: "building_railway", state: 2, levels: 2, staffed: 0.5, pms: ["pm_early_trains", "pm_no_passenger_trains"], input: {}, output: {} },
      { type: "building_trade_center", state: 4, levels: 2, staffed: 2, pms: ["pm_trade_center"], input: {}, output: {} }],
    world: { goods: { steel: { price: 50 }, iron: { price: 40 } } },
  };
  const res = eco.accessAdvice(model, economy, ["railways", "navigation"]);
  // verfuegbar: fruehe Zuege (+20) und einfacher Hafen (+3); bessere Verfahren brauchen weitere Forschung
  assert.deepEqual(res.builders.map(b => [b.building, b.pm, b.perLevel]).sort(), [["building_port", "pm_basic_port", 3], ["building_railway", "pm_early_trains", 20]]);
  const s1 = res.states.find(s => s.state === 1);
  assert.equal(s1.status, "short");
  assert.equal(s1.offMarket, 4500, "(1 - 0,5) x (100 x 50 + 100 x 40)");
  assert.deepEqual(s1.advice.map(a => [a.kind, a.building, a.levels, a.alt]), [["build", "building_railway", 1, null]], "Hafen +4 Stufen ist keine echte Alternative (hoechstens 3 bzw. doppelt so viele Stufen)");
  assert.equal(s1.advice[0].accessAfter, 1);
  const s2 = res.states.find(s => s.state === 2);
  assert.deepEqual(s2.advice.map(a => [a.kind, a.adds, a.accessAfter, a.alt?.building]), [["staff", 30, 1, "building_railway"]], "1,5 unbesetzte Stufen x 20");
  const s3 = res.states.find(s => s.state === 3);
  assert.equal(s3.status, "tight");
  assert.deepEqual(s3.advice.map(a => [a.kind, a.headroom, a.option?.building]), [["buffer", 3, "building_railway"]], "im Binnenland kein Hafen");
  assert.deepEqual(res.tradeCenters.map(t => [t.state, t.levels, t.cap, t.used, t.advice]), [[4, 2, 20, 20, "full"]]);
  assert.deepEqual(res.tradeCenters[0].imports.map(x => x.good), ["steel"]);
  // Reihenfolge nach Wirkung: fehlender Zugang (Warenwert abseits des Markts), volle Handelszentren, knappe Staaten
  assert.deepEqual(res.advice.map(a => [a.kind, a.state]), [["build", 1], ["staff", 2], ["tcFull", 4], ["buffer", 3]]);
  assert.equal(res.advice[0].regain, 4500);
  assert.deepEqual({ ...res.summary, access: Math.round(res.summary.access * 1000) / 1000 },
    { access: 0.813, owned: 4, short: 2, tight: 1, missing: 20, offMarket: 4500, tradeCenters: 1 });
  assert.equal(eco.accessAdvice(model, { access: null }, []), null, "ohne Daten keine Uebersicht");
  // Nichts erforscht, das Infrastruktur bringt: Forschung empfehlen (Eisenbahn vor Hafen: gleich viele fehlende Technologien, mehr je Stufe)
  const none = eco.accessAdvice(model, { ...economy, buildings: economy.buildings.filter(b => b.type !== "building_railway") }, []);
  assert.deepEqual(none.states.find(s => s.state === 1).advice.map(a => [a.kind, a.building, a.missing]), [["research", "building_railway", ["railways"]]]);
});

test("Rentabilitaet: Gewinn je Gebaeudetyp, Staatsgebaeude als Kosten, verlorener Ausstoss durch Mangelstrafe", () => {
  const eco = require("../src/js/economy.js");
  const economy = {
    buildings: [
      { type: "building_steel_mill", state: 1, stateName: "STATE_A", levels: 4, revenue: 9000, cost: 6000, profit: 2000, cash: 100000, shortage: 0, input: { iron: 100 }, output: { steel: 100 } },
      { type: "building_steel_mill", state: 2, stateName: "STATE_B", levels: 2, revenue: 1500, cost: 1400, profit: 50, cash: 3000, shortage: 0.75, input: { iron: 50, coal: 20 }, output: { steel: 20 } },
      { type: "building_government_administration", state: 1, stateName: "STATE_A", levels: 3, revenue: 0, cost: 400, profit: -600, cash: null, shortage: 0, input: { paper: 10 }, output: {} },
      { type: "building_iron_mine", state: 1, levels: 1, profit: null }, // ohne Finanzdaten: zaehlt nicht
    ],
    world: { goods: { steel: { price: 50 }, iron: { price: 60 }, coal: { price: 30 } } },
  };
  const res = eco.profitability(model, economy);
  const mill = res.rows.find(r => r.type === "building_steel_mill");
  assert.deepEqual({ sites: mill.sites, levels: mill.levels, profit: mill.profit, perLevel: mill.perLevel, cashPerLevel: mill.cashPerLevel, short: mill.short },
    { sites: 2, levels: 6, profit: 2050, perLevel: 342, cashPerLevel: 17167, short: 1 });
  assert.equal(Math.round(mill.margin * 1000), 195, "2050 / 10500");
  assert.deepEqual(mill.worst, { state: 2, stateName: "STATE_B", perLevel: 25, cash: 3000 }, "schwaechster Standort nach Gewinn je Stufe");
  assert.equal(res.rows.find(r => r.type === "building_government_administration").public, true);
  // Mangelstrafe 0,75: voller Ausstoss waere 80, verloren 60 Stahl x 50
  assert.deepEqual(res.shortages.map(s => [s.state, s.lost, s.inputs[0].good]), [[2, 3000, "iron"]], "teuerste Vorprodukt zuerst (Eisen 60 / Grundpreis)");
  assert.deepEqual(res.summary, { profit: 2050, revenue: 10500, salesProfit: 2050, publicCost: 600, cash: 103000, noProfit: 0, shortages: 1, lost: 3000 });
  assert.equal(eco.profitability(model, { buildings: [{ type: "x", profit: null }] }), null, "ohne Finanzdaten keine Ansicht");
});
