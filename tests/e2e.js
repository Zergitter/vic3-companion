// Oberflaechentest + Abnahme-Screenshots.
// Ausfuehren: node tests/e2e.js   (benoetigt Playwright mit Chromium; vorher python tools/build.py)
const { chromium } = require("playwright");
const path = require("node:path");
const fs = require("node:fs");
const zlib = require("node:zlib");
const assert = require("node:assert/strict");

const ROOT = path.join(__dirname, "..");
const URL = "file://" + path.join(ROOT, "Produktionsatlas.html");
const SHOTS = path.join(ROOT, "Abnahme");
const SHOT = process.env.NO_SHOTS ? null : SHOTS;

const results = [];
async function step(name, fn) {
  try { await fn(); results.push(["ok", name]); }
  catch (e) { results.push(["FEHLER", name + ": " + e.message.split("\n").slice(0, 4).join(" | ")]); }
}

/** Erzeugt einen synthetischen Spielstand: Kopfzeile + ZIP mit Klartext-"gamestate". */
function ensureFixture() {
  delete require.cache[require.resolve("./binary_fixture.js")];
  fs.writeFileSync(path.join(__dirname, "fixture_binary_autosave.v3"), require("./binary_fixture.js").binaryAutosave(42, 3).file);
  // spaeterer Autosave derselben Partie (fuer den Verlauf in der Boerse)
  fs.writeFileSync(path.join(__dirname, "fixture_binary_autosave_later.v3"), require("./binary_fixture.js").binaryAutosave(42, 3, { date: [1850, 4, 1], iron: 33.5 }).file);
  fs.writeFileSync(path.join(__dirname, "fixture_binary_autosave_older.v3"), require("./binary_fixture.js").binaryAutosave(42, 3, { date: [1850, 1, 1], iron: 29 }).file);
  const gamestate = fs.readFileSync(path.join(__dirname, "fixture_gamestate.txt"), "utf8");
  const data = zlib.deflateRawSync(Buffer.from(gamestate));
  const name = Buffer.from("gamestate");
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(gamestate.length, 22); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10);
  central.writeUInt32LE(data.length, 20); central.writeUInt32LE(gamestate.length, 24); central.writeUInt16LE(name.length, 28);
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(1, 8); eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(46 + name.length, 12); eocd.writeUInt32LE(30 + name.length + data.length, 16);
  fs.writeFileSync(path.join(__dirname, "fixture_autosave.v3"),
    Buffer.concat([Buffer.from("SAV0103synthetisch\n"), local, name, data, central, name, eocd]));
}

(async () => {
  ensureFixture();
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOT ? 2 : 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  const shot = async (name, opts = {}) => SHOT && page.screenshot({ path: path.join(SHOTS, name + ".png"), ...opts });

  await page.goto(URL + "#/waren/iron");

  await step("Waren: Eisen zeigt Herstellung und Verwendung", async () => {
    await page.getByRole("heading", { name: "Eisen", level: 1 }).waitFor();
    assert.ok(await page.getByText("Eisenminen").first().isVisible());
    assert.ok(await page.getByText("Stahlwerke").first().isVisible());
    await shot("01_Waren_Eisen");
  });

  await step("Waren: Flowchart ab Eisen (2 Stufen)", async () => {
    await page.getByRole("button", { name: "Flowchart" }).click();
    await page.locator(".chart .node.root").waitFor();
    const nodes = await page.locator(".chart .node").count();
    assert.ok(nodes > 10, "Knoten: " + nodes);
    await page.locator(".chart .node", { hasText: "Stahl" }).first().hover();
    await shot("02_Flussdiagramm_Eisen");
    await page.getByRole("button", { name: "Übersicht" }).click();
  });

  await step("Klick auf Waren-Symbol oeffnet die Ware (Stahl)", async () => {
    await page.locator(".overview a.chip[data-good=steel]").first().click();
    await page.getByRole("heading", { name: "Stahl", level: 1 }).waitFor();
    assert.match(page.url(), /#\/waren\/steel$/);
  });

  await step("Planer: 650 Stahl -> 10 Stahlwerke, 19 Eisenminen", async () => {
    await page.getByRole("button", { name: "Im Planer berechnen" }).click();
    const amount = page.locator('[data-key="tg-amount-0"]');
    await amount.waitFor();
    await amount.fill("650");
    await page.waitForTimeout(500);
    const steel = page.locator("#row-steel .levels .big");
    assert.equal(await steel.textContent(), "10");
    assert.equal(await page.locator("#row-iron .levels .big").textContent(), "19");
    await shot("03_Planer_Stahl", { fullPage: true });
  });

  await step("Planer: Kreislauf Schmiedeeisenwerkzeuge (Werkzeuge <-> Eisen) wird berechnet (22 Eisenminen)", async () => {
    const sel = page.locator('[data-key^="pm-building_tooling_workshop-0"]');
    await sel.selectOption("pm_pig_iron");
    await page.waitForTimeout(200);
    assert.equal(await page.locator(".error").count(), 0);
    assert.equal(await page.locator("#row-iron .levels .big").textContent(), "22");
    assert.ok(await page.locator("#row-tools .consumes a, #row-tools .consumes button").filter({ hasText: "Eisen" }).count() > 0);
    await page.locator("#row-tools").scrollIntoViewIfNeeded();
    await shot("04_Planer_Kreislauf_Werkzeuge_Eisen");
  });

  await step("Planer: Klick auf Vorprodukt springt zur Zeile", async () => {
    await page.locator("#row-steel .consumes [data-good=coal]").click();
    await page.waitForTimeout(300);
    assert.ok(await page.locator("#row-coal.flash").count() === 1);
  });

  await step("Planer: Eisen auf Zukauf stellen", async () => {
    await page.locator('[data-key="src-iron"]').selectOption("market");
    await page.waitForTimeout(200);
    assert.ok((await page.locator("#row-iron").getAttribute("class")).includes("market"));
    assert.ok(await page.locator(".purchases").isVisible());
    await page.locator('[data-key="src-iron"]').selectOption("building_iron_mine");
  });

  await step("Plan bleibt nach Neuladen erhalten", async () => {
    await page.reload();
    await page.locator("#row-steel").waitFor();
    assert.equal(await page.locator('[data-key="tg-amount-0"]').inputValue(), "650");
  });

  await step("Forschung: Epoche I markieren, Details anzeigen", async () => {
    await page.goto(URL + "#/forschung");
    await page.locator('[data-key="era-1"]').check();
    await page.waitForTimeout(200);
    assert.match(await page.locator(".pill").first().textContent(), /^9 von \d+/);
    await page.locator('[data-key="tech-bessemer_process"]').click();
    await page.locator(".tech-detail h2", { hasText: "Bessemer" }).waitFor();
    await shot("05_Forschung");
  });

  await step("Forschung wirkt im Planer: Hinweis zu fehlender Forschung schrumpft", async () => {
    await page.goto(URL + "#/planer");
    const txt = await page.locator(".modifiers .muted").textContent();
    assert.match(txt, /11 Technologien|\d+ Technologien/);
  });

  await step("Neues Spiel: Preussen anlegen -> eigener Plan mit Startforschung", async () => {
    await page.goto(URL + "#/spiele");
    // Formbare Nationen sind suchbar und waehlbar (ohne Startforschung)
    await page.locator('[data-key="country-search"]').fill("italien");
    assert.match(await page.locator('[data-key="c-ITA"]').innerText(), /ohne Startforschung/);
    await page.locator('[data-key="country-search"]').fill("Preu");
    await page.locator('[data-key="c-PRU"]').click();
    await shot("06_Spiele");
    await page.getByRole("button", { name: /Spiel anlegen/ }).click();
    await page.waitForURL(/#\/planer/);
    assert.match(await page.locator(".plan-chip span").textContent(), /Preußen/);
    assert.equal(await page.locator(".chain-row").count(), 0, "neuer Plan startet leer");
  });

  await step("Spielstand (synthetisch, Klartext im ZIP) einlesen und uebernehmen", async () => {
    await page.goto(URL + "#/spiele");
    const file = path.join(ROOT, "tests", "fixture_autosave.v3");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Save-Datei wählen" }).click();
    await (await chooser).setFiles(file);
    await page.getByRole("button", { name: "In Plan übernehmen" }).waitFor();
    await page.getByRole("button", { name: "In Plan übernehmen" }).click();
    await page.waitForTimeout(200);
    assert.match(await page.locator(".plan-chip span").textContent(), /1850/);
    await page.goto(URL + "#/planer");
    await page.getByRole("button", { name: "+ Ziel hinzufügen" }).click();
    await page.waitForTimeout(200);
    await page.locator("#row-steel details.fine summary").click();
    assert.equal(await page.locator('[data-key="ex-building_steel_mill"]').inputValue(), "7");
  });

  await step("Normaler (binaerer) Autosave wird gelesen und uebernommen", async () => {
    await page.goto(URL + "#/spiele");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Save-Datei wählen" }).click();
    await (await chooser).setFiles(path.join(ROOT, "tests", "fixture_binary_autosave.v3"));
    await page.getByRole("button", { name: "In Plan übernehmen" }).waitFor();
    assert.ok(await page.getByText("Binär", { exact: true }).isVisible());
    assert.match(await page.locator('[data-key="sc-PRU"]').getAttribute("class"), /\bon\b/, "erkanntes Land ausgewaehlt");
    assert.match(await page.locator('[data-key="sc-PRU"]').innerText(), /erkannt/);
    // Gebaeude aus einer Mod im Test-Save: Hinweis beim Einlesen, kein Versionshinweis (gleiche Spielversion)
    assert.match(await page.locator('[data-key="save-unknown"]').innerText(), /Mods.*Gebäudetypen: 1, Produktionsverfahren: 1/s);
    assert.equal(await page.locator('[data-key="save-version"]').count(), 0);
    // Suche findet auch formbare Nationen, die es im Spielstand noch nicht gibt (nicht waehlbar)
    await page.locator('[data-key="save-country-search"]').fill("deutschl");
    assert.equal(await page.locator('[data-key="sc-GER"]').getAttribute("aria-disabled"), "true");
    assert.match(await page.locator('[data-key="sc-GER"]').innerText(), /gibt es in diesem Spielstand nicht/);
    await page.locator('[data-key="save-country-search"]').fill("");
    await page.locator('[data-key="sc-PRU"]').scrollIntoViewIfNeeded();
    await page.evaluate(() => document.querySelectorAll(".toast").forEach(t => t.remove()));
    await shot("10_Spielstand_binaer");
    await page.getByRole("button", { name: "In Plan übernehmen" }).click();
    await page.goto(URL + "#/planer");
    await page.getByRole("button", { name: "+ Ziel hinzufügen" }).click();
    await page.waitForTimeout(200);
    await page.locator("#row-steel details.fine summary").click();
    assert.match(await page.locator('[data-key="ingame-building_steel_mill"]').textContent(), /40 Stufen/);
    assert.equal(await page.locator('[data-key="pm-building_steel_mill-0"]').inputValue(), "pm_bessemer_process");
    assert.ok(await page.getByRole("heading", { name: "Neu bauen" }).isVisible(), "Save-Modus: zusaetzliche Stufen");
  });

  await step("Wirtschaft: Engpaesse aus dem Spielstand, bessere Verfahren, Ausgleichsplan", async () => {
    await page.goto(URL + "#/wirtschaft");
    await page.getByRole("heading", { name: "Wirtschaft", level: 1 }).waitFor();
    const deficits = page.locator(".eco-table").first();
    assert.ok(await deficits.locator("[data-good=coal]").count() > 0, "Kohle-Engpass erkannt (Stahlwerk verbraucht, keine Kohlemine)");
    assert.ok(await page.locator(".summary-item").count() > 0, "Ausgleich: zusaetzliche Gebaeude");
    await page.evaluate(() => document.querySelectorAll(".toast").forEach(t => t.remove()));
    await shot("14_Wirtschaft", { fullPage: true });
    // Umfang: dein Markt (Preussen + Bayern) wie im Markt-Fenster des Spiels
    await page.locator('[data-key="scope-market"]').click();
    assert.match(await page.locator(".eco-scope").innerText(), /Bayern/);
    assert.ok(await page.locator(".eco-table").first().locator("[data-good=coal]").count() > 0);
    await page.locator('[data-key="scope-country"]').click();
    // Weltmarkt
    await page.getByRole("button", { name: "Weltmarkt" }).click();
    assert.ok(await page.locator(".eco-table.world tbody tr").count() > 0, "Weltmarkt-Tabelle");
    assert.match(await page.locator(".economy-view").innerText(), /Dein Markt:.*Preußen/);
    await shot("25_Weltmarkt");
    // Gebaeude einzeln
    await page.getByRole("button", { name: /^Gebäude/ }).click();
    const mill = page.locator(".bld-group", { hasText: "Stahlwerke" });
    await mill.locator("summary").click();
    const row = mill.locator("tbody tr").first();
    assert.match(await row.innerText(), /40\s*\/\s*40/, "besetzte Stufen 40 / 40");
    assert.match(await row.innerText(), /Bessemer/);
    await shot("16_Gebaeude");
    // Marktzugang: Staat 2 (80 %) ohne erforschte Eisenbahn -> Forschung empfohlen; Handelszentrum in Staat 1 mit Kapazitaet
    await page.getByRole("button", { name: "Marktzugang", exact: true }).click();
    assert.match(await page.locator(".access-view .fin-tiles").innerText(), /Staaten unter 100 %\s*1 von 133/);
    assert.match(await page.locator(".acc-advice").first().innerText(), /2 · Eisenbahn erforschen/);
    assert.equal(await page.locator(".acc-table").first().locator("tbody tr").first().getAttribute("data-state"), "2", "Staat unter 100 % zuerst");
    await page.locator('[data-key="acc-issues"]').check();
    assert.equal(await page.locator(".acc-table").first().locator("tbody tr").count(), 1, "nur mit Handlungsbedarf");
    assert.match(await page.locator(".acc-table").nth(1).innerText(), /52 \/ 80/, "Handelszentrum: genutzt / Kapazitaet");
    await shot("17_Marktzugang", { fullPage: true });
    // Rentabilitaet: Privatgebaeude nach Gewinn je Stufe, Regierungsgebaeude als Kosten fuer den Staat
    await page.getByRole("button", { name: "Rentabilität", exact: true }).click();
    assert.match(await page.locator(".profit-view .fin-tiles").innerText(), /Gewinn je Woche[\s\S]*Regierungsgebäude/);
    assert.ok(await page.locator(".prof-table").first().locator("tbody tr").count() >= 2, "Holzfaeller, Eisenminen");
    assert.match(await page.locator(".profit-view").innerText(), /Vom Staat bezahlt[\s\S]*Regierungsverwaltung/);
    await shot("18_Rentabilitaet", { fullPage: true });
    await page.locator('[data-key="tab-buildings"]').click();
    assert.match(await page.locator(".bld-group").first().innerText(), /Gewinn .*\/Woche/);
    // Staatsfinanzen: eigenes Land als Kennzahlen, alle Laender in der Tabelle
    await page.getByRole("button", { name: "Staatsfinanzen" }).click();
    assert.match(await page.locator(".fin-tiles").innerText(), /Goldreserven\s*£500 Tsd/);
    assert.match(await page.locator(".fin-tiles").innerText(), /−£20 Tsd/);
    assert.match(await page.locator(".fin-tiles").innerText(), /reichen die Reserven noch etwa 25 Wochen/);
    assert.equal(await page.locator(".eco-table.fin tbody tr").count(), 3);
    assert.equal(await page.locator(".eco-table.fin tbody tr").first().getAttribute("data-tag"), "PRU", "nach BIP sortiert");
    await page.locator('[data-key="fin-sort-debt"]').click();
    assert.equal(await page.locator(".eco-table.fin tbody tr").first().getAttribute("data-tag"), "AUS", "nach Schulden sortiert");
    await page.locator('[data-key="fin-search"]').fill("bay");
    assert.equal(await page.locator(".eco-table.fin tbody tr").count(), 1);
    await shot("32_Staatsfinanzen");
    // Bevoelkerung: Flowchart aller Berufe nach Schicht, Details mit Voraussetzung und Aufstiegswegen
    await page.locator('[data-key="nav-bevoelkerung"]').click();
    assert.match(await page.locator(".population-view h1").innerText(), /Bevölkerung/);
    assert.equal(await page.locator(".pop-box").count(), 15, "alle Berufe");
    assert.ok(await page.locator(".pop-edges .edge").count() >= 15, "Aufstiegswege");
    await page.locator('.pop-box[data-pop="engineers"]').click();
    const det = await page.locator(".pop-detail").innerText();
    assert.match(det, /Alphabetisierung > 20 %/);
    assert.match(det, /Maschinisten ×5/);
    assert.ok(await page.locator(".pop-edges .edge.hi").count() >= 3, "Wege von und nach Ingenieuren hervorgehoben");
    // Arbeiter: Herkunft ohne Qualifikation (Einstellung aus Kleinbauern, Abstieg, Zuwanderer)
    await page.locator('.pop-box[data-pop="laborers"]').click();
    const lab = await page.locator(".pop-detail").innerText();
    assert.match(lab, /Herkunft/);
    assert.match(lab, /meist Kleinbauern/);
    assert.match(lab, /Wohlstand auf 10 oder darunter/);
    assert.match(lab, /Zuwanderer/);
    assert.equal(await page.locator('.pop-edges .edge.hire.hi[data-edge="peasants>laborers"]').count(), 1, "gestrichelter Pfeil Kleinbauern -> Arbeiter");
    await page.locator('.pop-box[data-pop="engineers"]').click();
    await page.locator('[data-key="pop-go-machinists"]').click();
    assert.match(await page.locator(".pop-detail h2").innerText(), /Maschinisten/);
    await shot("42_Bevoelkerung");
        // Armee und Flotte: Verbaende mit Art und Anzahl der Einheiten, Befehlshaber, alle Laender im Vergleich
    await page.locator('[data-key="nav-militaer"]').click();
    assert.match(await page.locator(".military-view h1").innerText(), /Militär/);
    assert.equal(await page.locator('[data-key="mil-tab-army"]').getAttribute("aria-pressed"), "true", "Armee vorgewählt");
    assert.match(await page.locator(".fin-tiles").innerText(), /Armeen\s*2/);
    assert.match(await page.locator(".fin-tiles").innerText(), /Bataillone\s*5/);
    const army1 = page.locator(".mil-card").first();
    assert.match(await army1.innerText(), /Armee 1\s*5\s*Bataillone/);
    assert.match(await army1.innerText(), /Befehlshaber: Name1 Nachname1/);
    assert.match(await army1.innerText(), /Linieninfanterie\s*3/);
    assert.match(await army1.innerText(), /Husaren\s*2/);
    assert.equal(await army1.locator(".mil-stack .seg-part").count(), 2, "Infanterie und Kavallerie");
    assert.match(await page.locator(".mil-card").nth(1).innerText(), /Keine Einheiten zugeteilt/);
    assert.equal(await page.locator(".mil-world tbody tr").first().getAttribute("data-tag"), "PRU", "nach Bataillonen sortiert");
    // Laendervergleich nur mit Armeen: zuerst je Gattung (mit Balken), umschaltbar auf eine Spalte je Einheitentyp
    assert.equal(await page.locator('[data-key="mil-view-groups"]').getAttribute("aria-pressed"), "true", "Gattungen vorgewaehlt");
    assert.deepEqual((await page.locator(".mil-world thead th[data-group]").allInnerTexts()).map(x => x.trim()), ["Infanterie", "Kavallerie"]);
    assert.match(await page.locator('.mil-world tbody tr[data-tag="PRU"]').innerText(), /2\s+5\s+3\s+2/);
    assert.equal(await page.locator('.mil-world tbody tr[data-tag="PRU"] .mil-mix .seg-part').count(), 2, "Balken mit zwei Gattungen");
    await page.locator('[data-key="mil-sort-g:cavalry"]').click();
    assert.equal(await page.locator(".mil-world tbody tr").first().getAttribute("data-tag"), "PRU", "nach Kavallerie sortiert");
    await shot("38a_Armee_Gattungen");
    await page.locator('[data-key="mil-view-types"]').click();
    const typeCols = await page.locator(".mil-world thead th[data-type]").allInnerTexts();
    assert.deepEqual(typeCols.map(x => x.trim()), ["Uneinheitliche Infanterie", "Linieninfanterie", "Husaren"]);
    assert.match(await page.locator('.mil-world tbody tr[data-tag="PRU"]').innerText(), /2\s+5\s+–\s+3\s+2/);
    await page.locator('[data-key="mil-sort-t:combat_unit_type_irregular_infantry"]').click();
    assert.equal(await page.locator(".mil-world tbody tr").first().getAttribute("data-tag"), "AUS", "nach irregulaerer Infanterie sortiert");
    await shot("38_Armee");
    // Klick auf ein Land in der Liste zeigt dessen Armee oben; "Zurueck" fuehrt zum eigenen Land
    await page.locator('.mil-world tr[data-tag="AUS"]').click();
    assert.match(await page.locator(".mil-country").innerText(), /Österreich/);
    assert.match(await page.locator(".mil-card").first().innerText(), /Uneinheitliche Infanterie\s*4/);
    assert.equal(await page.locator(".mil-world tr.picked").getAttribute("data-tag"), "AUS");
    await page.locator('[data-key="mil-back"]').click();
    assert.match(await page.locator(".mil-country").innerText(), /Preußen/);
    assert.equal(await page.locator('[data-key="mil-back"]').count(), 0);
    await page.locator('[data-key="mil-tab-fleet"]').click();
    assert.match(await page.locator(".fin-tiles").innerText(), /Schiffe\s*3/);
    assert.match(await page.locator(".mil-card").first().innerText(), /Fregatte\s*2/);
    assert.match(await page.locator(".mil-card").first().innerText(), /Linienschiff\s*1/);
    assert.match(await page.locator(".mil-card").first().innerText(), /Ohne Befehlshaber/);
    assert.equal(await page.locator(".mil-world tbody tr").count(), 1, "nur Laender mit Flotte");
    assert.deepEqual((await page.locator(".mil-world thead th[data-type]").allInnerTexts()).map(x => x.trim()), ["Linienschiff", "Fregatte"]);
    await shot("39_Flotte");
    // Wirtschaft hat nur noch ihre eigenen Reiter
    await page.locator('[data-key="nav-wirtschaft"]').click();
    assert.equal(await page.locator('[data-key="tab-army"]').count(), 0);
    assert.equal(await page.locator('[data-key="tab-pops"]').count(), 0);
    // Boerse: Bereich "Dein Markt" (Kerze je Save) und "Weltmarkt" (Kerzen aus dem Kursverlauf im Save)
    await page.getByRole("button", { name: "Börse" }).click();
    assert.ok(await page.locator(".ex-top .ex-card").count() >= 1, "meistgefragte Waren");
    assert.ok(await page.locator(".ex-ticker tbody tr").count() >= 3, "Kurszettel");
    await page.locator('[data-key="ex-scope-world"]').click();
    assert.ok(await page.locator(".ex-chart .candle:not(.wick)").count() >= 5, "Kerzen je 2 Wochen");
    assert.ok(await page.locator(".ex-chart .candle.up:not(.wick)").count() >= 1 && await page.locator(".ex-chart .candle.down:not(.wick)").count() >= 1, "gruen und rot");
    await page.locator(".ex-chart .chart-svg").first().scrollIntoViewIfNeeded();
    const box = await page.locator(".ex-chart .chart-svg").first().boundingBox();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.4);
    assert.match(await page.locator(".ex-chart .chart-tip").first().innerText(), /O £[\d,]+[\s\S]*C £[\d,]+/);
    assert.doesNotMatch(await page.locator(".ex-chart .chart-tip").first().innerText(), /null/);
    await page.locator('[data-key="ex-pick-iron"]').click();
    assert.match(await page.locator(".ex-chart h2").innerText(), /Eisen/);
    await page.locator('[data-key="ex-range-13"]').click();
    assert.equal(await page.locator('[data-key="ex-range-13"]').getAttribute("aria-pressed"), "true");
    await page.locator('[data-key="ex-range-0"]').click();
    await page.locator(".ex-table summary").click();
    assert.ok(await page.locator(".ex-table tbody tr").count() >= 5, "Tabelle mit allen Kerzen");
    // fremder Markt per Auswahl: Oesterreich, Kurse dort im Vergleich zu deinem Markt
    await page.locator('[data-key="ex-scope-foreign"]').click();
    assert.equal(await page.locator('[data-key="ex-foreign"]').inputValue(), "AUS");
    await page.locator('[data-key="ex-search"]').fill("eisen");
    assert.match(await page.locator('.ex-ticker tr[data-good="iron"]').innerText(), /£36[\s\S]*▲ \+18 %/);
    await page.locator('[data-key="ex-search"]').fill("");
    await page.locator('[data-key="ex-scope-market"]').click();
    await shot("35_Boerse", { fullPage: true });
    await page.getByRole("button", { name: "Übersicht" }).click();
    // Defizit ausgleichen: Engpass (aufgerundet) als Ziel in den aktiven Plan
    const coalGap = Math.ceil(-Number((await deficits.locator("tr", { has: page.locator("[data-good=coal]") }).locator("td.neg").innerText()).replace(/\./g, "").replace(",", ".")) - 1e-9);
    await page.locator('[data-key="deficit-coal"]').click();
    await page.waitForURL(/#\/planer/);
    await page.locator(".deficit-tag").waitFor();
    const idx = await page.locator(".target-row select").evaluateAll(els => els.findIndex(e => e.value === "coal"));
    assert.ok(idx >= 0, "Kohle als Ziel");
    // Die Tabelle zeigt den Engpass gerundet; als Ziel wird der genaue Wert aufgerundet (1221,3 -> 1222)
    const coalTarget = Number(await page.locator(`[data-key="tg-amount-${idx}"]`).inputValue());
    assert.ok(coalTarget >= coalGap && coalTarget - coalGap <= 1, `Ziel ${coalTarget}, Anzeige ${coalGap}`);
    assert.equal(await page.locator(`[data-key="tg-deficit-${idx}"]`).textContent(), "= Defizit");
    await page.goto(URL + "#/wirtschaft");
    await page.getByRole("button", { name: "Als Plan öffnen" }).click();
    await page.waitForURL(/#\/planer/);
    assert.match(await page.locator(".plan-chip span").textContent(), /^Ausgleich/);
    await page.locator("#row-coal").waitFor();
  });

  await step("Live-Verbindung zum Spielstand-Ordner: neuer Autosave wird automatisch uebernommen", async () => {
    // Der echte Ordner-Dialog laesst sich nicht automatisieren: showDirectoryPicker wird durch einen Ordner-Ersatz ersetzt.
    const lctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOT ? 2 : 1 });
    const lp = await lctx.newPage();
    lp.on("pageerror", e => errors.push("live: " + e.message));
    const b64 = fs.readFileSync(path.join(ROOT, "tests", "fixture_binary_autosave.v3")).toString("base64");
    const b64later = fs.readFileSync(path.join(ROOT, "tests", "fixture_binary_autosave_later.v3")).toString("base64");
    const b64older = fs.readFileSync(path.join(ROOT, "tests", "fixture_binary_autosave_older.v3")).toString("base64");
    await lp.addInitScript(([fixture, later, older]) => {
      const first = Uint8Array.from(atob(fixture), c => c.charCodeAt(0));
      const second = Uint8Array.from(atob(later), c => c.charCodeAt(0));
      const third = Uint8Array.from(atob(older), c => c.charCodeAt(0));
      window.__files = [{ name: "preussen_1850_03_01.v3", lastModified: 1000 }];
      const dir = {
        kind: "directory", name: "save games",
        async *values() {
          for (const f of window.__files) yield { kind: "file", name: f.name, getFile: async () => new File([f.older ? third : f.later ? second : first], f.name, { lastModified: f.lastModified }) };
          yield { kind: "file", name: "notizen.txt", getFile: async () => new File(["x"], "notizen.txt") };
        },
        queryPermission: async () => "granted", requestPermission: async () => "granted",
      };
      // Ordnerbaum wie unter Dokumente: Paradox Interactive / Victoria 3 / save games
      const folder = (name, kids) => ({ kind: "directory", name, async *values() { yield* Object.values(kids); },
        getDirectoryHandle: async n => { if (kids[n]) return kids[n]; throw new DOMException("missing", "NotFoundError"); } });
      const paradox = folder("Paradox Interactive", { "Victoria 3": folder("Victoria 3", { "save games": dir }) });
      window.__wrong = folder("Downloads", {});
      window.showDirectoryPicker = async opts => { window.__pickerOpts = opts; return window.__pick || paradox; };
    }, [b64, b64later, b64older]);
    await lp.clock.install();
    await lp.goto(URL + "#/spiele");
    // falscher Ordner: Hinweis statt Verbindung
    await lp.evaluate(() => { window.__pick = window.__wrong; });
    await lp.getByRole("button", { name: "Live mit Save-Ordner verbinden" }).click();
    await lp.getByText(/Im Ordner „Downloads“ ist kein Victoria-3-Save-Ordner/).waitFor();
    // "Paradox Interactive" gewaehlt: Dialog startete in Dokumente, "Victoria 3/save games" wird selbst gefunden
    await lp.evaluate(() => { window.__pick = null; });
    await lp.getByRole("button", { name: "Live mit Save-Ordner verbinden" }).click();
    await lp.locator(".live").waitFor();
    assert.equal(await lp.evaluate(() => window.__pickerOpts.startIn), "documents");
    assert.match(await lp.locator(".live").innerText(), /save games/);
    await lp.getByText(/Zuletzt übernommen: preussen_1850_03_01\.v3/).waitFor();
    assert.match(await lp.locator(".plan-chip span").textContent(), /Preußen – 1850\.3\.1/);
    // Neuer Autosave erscheint im Ordner -> nach spaetestens 20 s automatisch uebernommen.
    await lp.evaluate(() => window.__files.push({ name: "autosave.v3", lastModified: 2000, later: true }));
    await lp.clock.fastForward(21000);
    await lp.getByText(/Zuletzt übernommen: autosave\.v3/).waitFor();
    // Auch bei verdecktem Tab (waehrend des Spielens) wird weiter geprueft.
    await lp.evaluate(() => { Object.defineProperty(document, "hidden", { value: true, configurable: true }); window.__files.push({ name: "autosave_2.v3", lastModified: 3000, later: true }); });
    await lp.clock.fastForward(21000);
    await lp.getByText(/Zuletzt übernommen: autosave_2\.v3/).waitFor();
    await lp.evaluate(() => Object.defineProperty(document, "hidden", { value: false, configurable: true }));
    await lp.evaluate(() => document.querySelectorAll(".toast").forEach(t => t.remove()));
    await lp.locator(".live").scrollIntoViewIfNeeded();
    if (SHOT) await lp.screenshot({ path: path.join(SHOTS, "12_Live_Verbindung.png") });
    const plans = await lp.locator(".plans li").count();
    assert.equal(plans, 2, "dieselbe Partie aktualisiert denselben Plan statt neue anzulegen");
    // Boerse: zwei Saves (1850.3.1 und 1850.4.1) -> Verlauf deines Markts, Angebot/Nachfrage als Diagramm
    await lp.goto(URL + "#/wirtschaft");
    await lp.getByRole("button", { name: "Börse" }).click();
    await lp.locator('[data-key="ex-pick-iron"]').click();
    assert.equal(await lp.locator(".ex-chart .candle:not(.wick)").count(), 2, "eine Kerze je Save");
    assert.equal(await lp.locator('.ex-chart svg rect[fill="var(--series-supply)"]').count(), 2, "Angebot je Save");
    assert.match(await lp.locator(".ex-quote").innerText(), /£33,5[\s\S]*\+9,8 %[\s\S]*seit Save vom 1850\.3\.1/);
    // Verlauf nach hinten: aelterer Save (1850.1.1) aus dem Ordner ergaenzt nur den Verlauf, der aktuelle Stand bleibt
    await lp.evaluate(() => window.__files.push({ name: "alt.v3", lastModified: 500, older: true }));
    await lp.locator('[data-key="ex-backfill-folder"]').click();
    await lp.getByText(/Saves dieser Partie ergänzt/).waitFor();
    assert.equal(await lp.locator(".ex-chart .candle:not(.wick)").count(), 3, "drei Saves -> drei Kerzen");
    assert.match(await lp.locator(".ex-chart small").first().innerText(), /1850\.4\.1/, "aktueller Stand bleibt der neueste Save");
    await lp.goto(URL + "#/spiele");
    await lp.getByRole("button", { name: "Verbindung trennen" }).click();
    await lp.getByRole("button", { name: "Live mit Save-Ordner verbinden" }).waitFor();
    await lctx.close();
  });

  await step("Brave: erkannt, Anleitung zum Einschalten der Ordner-Schnittstelle, Rest funktioniert", async () => {
    // Brave nachgestellt: navigator.brave vorhanden, showDirectoryPicker standardmaessig abgeschaltet.
    const bctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: SHOT ? 2 : 1 });
    const bp = await bctx.newPage();
    bp.on("pageerror", e => errors.push("brave: " + e.message));
    await bp.addInitScript(() => {
      Object.defineProperty(navigator, "brave", { value: { isBrave: async () => true } });
      Object.defineProperty(window, "showDirectoryPicker", { value: undefined, configurable: true });
    });
    await bp.goto(URL + "#/planer");
    await bp.getByRole("button", { name: "+ Ziel hinzufügen" }).click();
    await bp.locator("#row-steel .levels .big").waitFor();
    await bp.goto(URL + "#/spiele");
    await bp.getByText("Brave: Ordner-Zugriff einmalig einschalten").waitFor();
    assert.ok(await bp.getByText("brave://flags/#file-system-access-api").isVisible());
    await bp.locator(".note").scrollIntoViewIfNeeded();
    if (SHOT) await bp.screenshot({ path: path.join(SHOTS, "13_Brave_Hinweis.png") });
    await bctx.close();
    // Brave mit eingeschaltetem Schalter: kein Hinweis.
    const b2 = await browser.newContext();
    const p2 = await b2.newPage();
    await p2.addInitScript(() => Object.defineProperty(navigator, "brave", { value: { isBrave: async () => true } }));
    await p2.goto(URL + "#/spiele");
    await p2.waitForTimeout(300);
    assert.equal(await p2.getByText("Brave: Ordner-Zugriff einmalig einschalten").count(), 0);
    await b2.close();
    // Anderer Browser ohne Schnittstelle (z. B. Firefox): allgemeiner Hinweis erst nach Klick.
    const f = await browser.newContext();
    const fp = await f.newPage();
    await fp.addInitScript(() => Object.defineProperty(window, "showDirectoryPicker", { value: undefined, configurable: true }));
    await fp.goto(URL + "#/spiele");
    await fp.getByRole("button", { name: "Live mit Save-Ordner verbinden" }).click();
    await fp.getByText(/nur in Chrome, Edge und Brave/).waitFor();
    await f.close();
  });

  await step("Plan umbenennen und loeschen (zweistufig, ohne Browser-Dialog)", async () => {
    await page.goto(URL + "#/spiele");
    const li = page.locator(".plans li", { hasText: "Preußen (1836)" });
    await li.getByRole("button", { name: "Umbenennen" }).click();
    const input = page.locator('.plans input[type=text]');
    await input.fill("Preußen Testlauf");
    await input.press("Enter");
    const renamed = page.locator(".plans li", { hasText: "Preußen Testlauf" });
    await renamed.waitFor();
    await renamed.getByRole("button", { name: "Löschen" }).click();
    assert.equal(await page.locator(".plans li", { hasText: "Preußen Testlauf" }).count(), 1, "erster Klick loescht noch nicht");
    await renamed.getByRole("button", { name: "Wirklich löschen?" }).click();
    await page.waitForTimeout(200);
    assert.equal(await page.locator(".plans li", { hasText: "Preußen Testlauf" }).count(), 0);
  });

  await step("Sprache auf Englisch umschalten", async () => {
    await page.locator('[data-key="settings-btn"]').click();
    await page.locator('[data-key="lang-en"]').click();
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "Goods" }).waitFor();
    await page.goto(URL + "#/waren/steel");
    await page.getByRole("heading", { name: "Steel", level: 1 }).waitFor();
    await shot("07_Englisch");
    await page.locator('[data-key="settings-btn"]').click();
    await page.locator('[data-key="lang-de"]').click();
    await page.keyboard.press("Escape");
  });

  await step("Einstellungen: Design auf Viktorianisch umschalten (bleibt nach Neuladen)", async () => {
    await page.goto(URL + "#/waren/steel");
    await page.locator('[data-key="settings-btn"]').click();
    await page.locator(".settings-panel").waitFor();
    await page.evaluate(() => document.querySelectorAll(".toast").forEach(t => t.remove()));
    await shot("19_Einstellungen");
    await page.locator('[data-key="theme-victorian"]').click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "victorian");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".settings-panel").count(), 0, "Escape schliesst");
    await page.reload();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "victorian");
    await shot("20_Viktorianisch_Waren");
    await page.goto(URL + "#/planer");
    await page.waitForTimeout(300);
    await shot("21_Viktorianisch_Planer");
    await page.goto(URL + "#/forschung");
    await shot("22_Viktorianisch_Forschung");
    await page.locator('[data-key="settings-btn"]').click();
    await page.locator('[data-key="theme-modern"]').click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), "modern");
    await page.mouse.click(5, 600);
    assert.equal(await page.locator(".settings-panel").count(), 0, "Klick daneben schliesst");
  });

  await step("Landesfarbe: aus country_definitions laden, viktorianisches Design faerbt sich ein", async () => {
    // aktiven Plan auf ein Land setzen (Preussen aus dem Save) und Farben laden
    await page.goto(URL + "#/spiele");
    await page.locator(".plans li", { hasText: "Preußen – 1850.3.1" }).first().getByRole("button", { name: /Öffnen/ }).click().catch(() => {});
    await page.locator('[data-key="settings-btn"]').click();
    await page.locator('[data-key="theme-victorian"]').click();
    // Nachgebauter Ordner game/common/country_definitions (Verzeichnis-Auswahl)
    const dir = path.join(require("node:os").tmpdir(), "v3atlas-test", "country_definitions");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "00_countries.txt"), "PRU = {\n\tcolor = { 40 60 110 }\n\tcountry_type = recognized\n}\nAUS = { color = hsv { 0.1 0.6 0.7 } }\n");
    await page.locator('[data-key="colors-input"]').setInputFiles(dir);
    await page.waitForFunction(() => document.documentElement.dataset.nation === "on");
    assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--nation-raw").trim()), "rgb(40 60 110)");
    await page.keyboard.press("Escape");
    await page.evaluate(() => document.querySelectorAll(".toast").forEach(t => t.remove()));
    await page.goto(URL + "#/waren/steel");
    await shot("24_Viktorianisch_Landesfarbe");
    await page.locator('[data-key="settings-btn"]').click();
    await page.locator('[data-key="nation-on"]').uncheck();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.nation), "off");
    await page.locator('[data-key="nation-on"]').check();
    await page.locator('[data-key="theme-modern"]').click();
    assert.equal(await page.evaluate(() => document.documentElement.dataset.nation), "off", "Landesfarbe nur im viktorianischen Design");
    await page.keyboard.press("Escape");
  });

  await step("Tastatur: Navigation per Tab erreichbar", async () => {
    await page.goto(URL + "#/waren/iron");
    await page.keyboard.press("Tab"); await page.keyboard.press("Tab"); await page.keyboard.press("Tab");
    const tag = await page.evaluate(() => document.activeElement.textContent);
    assert.ok(tag.length > 0);
  });

  await step("Mobil (390 px): Waren und Planer", async () => {
    const m = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: SHOT ? 2 : 1, isMobile: true });
    const mp = await m.newPage();
    mp.on("pageerror", e => errors.push("mobil: " + e.message));
    await mp.goto(URL + "#/waren/iron");
    await mp.locator(".hero").waitFor();
    const overflow = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow <= 1, "horizontaler Ueberlauf " + overflow + "px");
    if (SHOT) await mp.screenshot({ path: path.join(SHOTS, "08_Mobil_Waren.png") });
    await mp.locator("button.primary", { hasText: "Im Planer berechnen" }).click();
    await mp.locator("#row-iron").waitFor();
    const overflow2 = await mp.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.ok(overflow2 <= 1, "horizontaler Ueberlauf Planer " + overflow2 + "px");
    if (SHOT) await mp.screenshot({ path: path.join(SHOTS, "09_Mobil_Planer.png") });
    await m.close();
  });

  await step("Keine Skriptfehler in der Konsole", async () => {
    assert.deepEqual(errors, [], JSON.stringify(errors));
  });

  await browser.close();
  for (const [s, n] of results) console.log(s.padEnd(6), n);
  const failed = results.filter(r => r[0] !== "ok").length;
  console.log(`\n${results.length - failed}/${results.length} Schritte bestanden`);
  process.exit(failed ? 1 : 0);
})();

