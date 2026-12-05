/* Produktionsrechner.
   Bestimmt fuer Zielmengen die noetigen ganzen Gebaeudestufen ueber die gesamte Lieferkette.
   Kreislaeufe (z. B. Werkzeuge <-> Eisen) werden per Fixpunkt-Iteration aufgeloest.

   Annahmen (wie im Spiel):
   - Durchsatz skaliert Ein- UND Ausgaben eines Gebaeudes gleichermassen.
   - Skaleneffekt: +1 % Durchsatz je besetzter Stufe (ECONOMY_OF_SCALE_START_LEVEL = 0, anteilig), gedeckelt (Deckel + Forschung).
     Am echten 1.15.3-Save geprueft: Verfahren x besetzte Stufen x Durchsatz = gespeicherter Warenfluss (92 % exakt).
   - Braucht eine zweite Ware denselben Gebaeudetyp mit anderen Verfahren, bekommt sie eine eigene Konfiguration
     (Schluessel "gebaeude#ware"), statt die erste umzustellen.
   - Volle Belegschaft; Gebaeude verbrauchen ihre Eingaenge bei voller Stufenzahl.
*/
(function (root) {
  "use strict";

  const MAX_ITER = 500;
  /** Gebaeude-ID zu einem Konfigurationsschluessel ("building_x#ware" -> "building_x"). */
  const realOf = key => String(key).split("#")[0];
  const MAX_LEVELS = 1e6;
  const EPS = 1e-9;

  /** Summe aller Forschungseffekte mit dem gegebenen Schluessel. */
  function techSum(model, research, key) {
    let s = 0;
    for (const t of research) {
      const v = model.techs[t]?.effects?.[key];
      if (typeof v === "number") s += v;
    }
    return s;
  }

  /**
   * Durchsatz-Bestandteile eines Gebaeudes (Anteile, 0.1 = +10 %), ohne Skaleneffekt.
   */
  /** Durchsatz aus der Forschung fuer einen Gebaeudetyp: allgemein, Gebaeudetyp und seine Gebaeudegruppen (samt Obergruppen). */
  function techThroughput(model, research, buildingId) {
    let s = techSum(model, research, "building_throughput_add") + techSum(model, research, buildingId + "_throughput_add");
    const seen = new Set();
    for (let g = model.buildings[buildingId]?.group; g && !seen.has(g); g = model.data.groupParents?.[g]) {
      seen.add(g);
      s += techSum(model, research, "building_group_" + g + "_throughput_add");
    }
    return s;
  }

  function throughputParts(model, plan, research, buildingId) {
    const tech = techThroughput(model, research, buildingId);
    const global = (Number(plan.throughput?.global) || 0) / 100;
    const own = (Number(plan.throughput?.buildings?.[buildingId]) || 0) / 100;
    // Landesbonus laut Save (Gesetze, Firmen, Ereignisse, Staatsmerkmale – gemessen, ohne Forschung und Skaleneffekt)
    const country = (Number(plan.countryBonus?.[buildingId]) || 0) / 100;
    return { tech, global, own, country };
  }

  function scaleCap(model, research) {
    return model.data.scale.cap + techSum(model, research, "building_economy_of_scale_level_cap_add");
  }

  /**
   * Skaleneffekt: ab ECONOMY_OF_SCALE_START_LEVEL Stufen bringt jede besetzte Stufe (anteilig) perLevel Durchsatz, bis zur
   * Obergrenze (Grundwert + Forschung). Nur Gebaeude, deren Gruppe economy_of_scale hat (keine Subsistenz).
   * Am Save gemessen: 0,79 besetzte Stufen -> +0,79 %, 1 -> +1 %, 1,92 -> +1,92 %.
   */
  function scaleOf(model, research, buildingId, levels, staffed = levels) {
    const s = model.data.scale;
    if (!model.buildings[buildingId]?.scale || !(levels >= (s.start ?? 1))) return 0;
    return Math.min(scaleCap(model, research), Math.max(0, staffed)) * s.perLevel;
  }

  function scaleBonus(model, plan, research, buildingId, levels) {
    return plan.scale === false ? 0 : scaleOf(model, research, buildingId, levels);
  }

  /** Quelle einer Ware im Plan: Gebaeude-ID oder "market". */
  function sourceOf(model, plan, good, research) {
    const s = plan.source?.[good];
    if (s === "market") return "market";
    if (s && (model.producers[good] || []).includes(s)) return s;
    return model.defaultSource(good, research);
  }

  /** PM-Auswahl eines Gebaeudes im Plan (immer gueltig). */
  function methodsOf(model, plan, buildingId) {
    return model.normalize(buildingId, plan.pms?.[buildingId]);
  }

  /**
   * Hauptfunktion.
   * plan = { targets: [{good, amount}], source: {good: buildingId|"market"}, pms: {buildingId: [pm...]},
   *          throughput: {global: %, buildings: {id: %}}, existing: {buildingId: levels}, scale: bool }
   * research = Iterable von Technologie-IDs (fuer Modifikatoren und Hinweise)
   */
  function solve(model, plan, research = []) {
    research = new Set(research);
    const errors = [];
    const targets = {};
    for (const t of plan.targets || []) {
      const amount = Number(t.amount);
      if (!t.good || !model.goods[t.good]) continue;
      if (!Number.isFinite(amount) || amount < 0) { errors.push({ code: "badAmount", good: t.good }); continue; }
      if (amount > 0) targets[t.good] = (targets[t.good] || 0) + amount;
    }

    // Gebaeude-Konfiguration je Ware ermitteln; PM-Auswahl ggf. so anpassen, dass die Ware entsteht.
    // Schluessel = Gebaeude-ID; ist der Gebaeudetyp schon fuer eine andere Ware mit anderen Verfahren eingestellt,
    // bekommt diese Ware eine eigene Konfiguration "gebaeude#ware" (z. B. Werften fuer Klipper UND Dampfschiffe).
    const pmsByBuilding = {};
    const goodsOfBuilding = {};
    const sources = {};
    function configure(good) {
      if (good in sources) return;
      const src = sourceOf(model, plan, good, research);
      let key = src;
      if (src !== "market") {
        if (pmsByBuilding[src] && !model.produces(pmsByBuilding[src], good)) key = src + "#" + good;
        let pms = pmsByBuilding[key] || model.normalize(src, plan.pms?.[key]);
        if (!model.produces(pms, good)) {
          const fixed = model.ensureProduces(src, pms, good);
          if (fixed) pms = fixed; else key = "market";
        }
        if (key !== "market") {
          pmsByBuilding[key] = pms;
          (goodsOfBuilding[key] = goodsOfBuilding[key] || []).push(good);
        }
      }
      sources[good] = key;
      if (key !== "market") {
        for (const input of Object.keys(model.combo(pmsByBuilding[key]).input)) configure(input);
      }
    }
    Object.keys(targets).forEach(configure);

    // Grundraten je Gebaeude (pro Stufe, ohne Durchsatz).
    const base = {};
    const parts = {};
    for (const [bid, pms] of Object.entries(pmsByBuilding)) {
      base[bid] = model.combo(pms);
      parts[bid] = throughputParts(model, plan, research, realOf(bid));
    }
    /* Ausbau eines bestehenden Standorts (plan.sites[bid] = {staffed, residual}): Der Skaleneffekt ergibt sich aus
       alten + neuen Stufen, und die alten Stufen produzieren durch den hoeheren Durchsatz mit. Gerechnet wird der
       ZUWACHS gegenueber heute: eff(x) = (s+x)*(1+k+scale(s+x)) - s*(1+k+scale(s)), k = Forschung + Boni + Standortbonus. */
    const sites = plan.sites || {};
    // Standort-Ausbau nur fuer die Hauptkonfiguration eines Gebaeudetyps
    const siteOf = bid => (bid.includes("#") ? null : sites[bid] || null);
    function kOf(bid) {
      const p = parts[bid];
      const site = siteOf(bid);
      return p.tech + p.global + p.own + (site ? site.residual : p.country);
    }
    function effLevels(bid, levels) {
      const k = kOf(bid);
      const site = siteOf(bid);
      const real = realOf(bid);
      if (!site || !levels) return levels * Math.max(0, 1 + k + scaleBonus(model, plan, research, real, levels));
      const s = site.staffed;
      const now = s * Math.max(0, 1 + k + scaleBonus(model, plan, research, real, s));
      return (s + levels) * Math.max(0, 1 + k + scaleBonus(model, plan, research, real, s + levels)) - now;
    }
    function factor(bid, levels) {
      const site = siteOf(bid);
      return levels ? effLevels(bid, levels) / levels : Math.max(0, 1 + kOf(bid) + scaleBonus(model, plan, research, realOf(bid), site ? site.staffed + 1 : 1));
    }
    // Durchsatz 0 oder weniger (z. B. Bonus -100 %): verstaendlich melden statt "Kreislauf waechst"
    for (const bid of Object.keys(pmsByBuilding)) {
      if (1 + kOf(bid) <= 0) errors.push({ code: "zeroThroughput", building: realOf(bid) });
    }
    function outMult(good) {
      return Math.max(0, 1 + techSum(model, research, "goods_output_" + good + "_mult"));
    }
    function inMult(good) {
      return Math.max(0, 1 + techSum(model, research, "goods_input_" + good + "_mult"));
    }
    function production(bid, levels, good) {
      return (base[bid].output[good] || 0) * effLevels(bid, levels) * outMult(good);
    }
    function consumption(bid, levels, good) {
      return (base[bid].input[good] || 0) * effLevels(bid, levels) * inMult(good);
    }

    // Aktuelle Produktion: plan.balance = Bilanz je Ware laut Save (Herstellung - Verbrauch deiner Gebaeude).
    //   > 0 Ueberschuss wird vor dem Bau genutzt, < 0 bestehender Engpass wird mit ausgeglichen.
    // Ohne balance: plan.available = nur nutzbare Ueberschuesse.
    const baseline = good => (plan.balance ? Number(plan.balance[good]) || 0 : Math.max(0, Number(plan.available?.[good]) || 0));
    const avail = good => Math.max(0, baseline(good));

    // Fixpunkt-Iteration ueber die Stufen.
    let levels = Object.fromEntries(Object.keys(pmsByBuilding).map(b => [b, 0]));
    let converged = false, diverged = false, iterations = 0;
    let demand = {};
    for (; iterations < MAX_ITER; iterations++) {
      demand = { ...targets };
      for (const [bid, L] of Object.entries(levels)) {
        if (!L) continue;
        for (const g of Object.keys(base[bid].input)) demand[g] = (demand[g] || 0) + consumption(bid, L, g);
      }
      const next = {};
      for (const bid of Object.keys(levels)) {
        let need = 0;
        for (const good of goodsOfBuilding[bid]) {
          const d = (demand[good] || 0) - baseline(good);
          if (d <= EPS) continue;
          // Nebenprodukte anderer Gebaeude anrechnen.
          let other = 0;
          for (const [ob, L] of Object.entries(levels)) if (ob !== bid && L) other += production(ob, L, good);
          const rest = d - other;
          if (rest <= EPS) continue;
          need = Math.max(need, minLevels(l => production(bid, l, good), rest));
        }
        next[bid] = need;
      }
      if (Object.values(next).some(v => v >= MAX_LEVELS)) { diverged = true; levels = next; break; }
      const same = Object.keys(next).every(b => next[b] === levels[b]);
      levels = next;
      if (same) { converged = true; break; }
    }
    if (diverged && !errors.some(e => e.code === "zeroThroughput")) errors.push({ code: "diverged" });
    else if (!converged) errors.push({ code: "noConvergence" });

    // Endgueltige Bilanz.
    const supply = {};
    const used = { ...targets };
    for (const [bid, L] of Object.entries(levels)) {
      if (!L) continue;
      for (const g of Object.keys(base[bid].output)) supply[g] = (supply[g] || 0) + production(bid, L, g);
      for (const g of Object.keys(base[bid].input)) used[g] = (used[g] || 0) + consumption(bid, L, g);
    }

    // Tatsaechliche Verbraucher je Ware (fuer die Verbindungen im Baum).
    const consumersOf = {};
    for (const [bid, L] of Object.entries(levels)) {
      if (!L) continue;
      for (const g of Object.keys(base[bid].input)) {
        const a = consumption(bid, L, g);
        if (a > EPS) (consumersOf[g] = consumersOf[g] || []).push({ building: realOf(bid), config: bid, amount: a });
      }
    }

    // Reihenfolge: Breitensuche ab den Zielen (Kettenstufe).
    const depth = {};
    const queue = Object.keys(targets).map(g => [g, 0]);
    while (queue.length) {
      const [g, d] = queue.shift();
      if (g in depth) continue;
      depth[g] = d;
      const src = sources[g];
      if (src && src !== "market") for (const i of Object.keys(base[src].input)) queue.push([i, d + 1]);
    }

    const goodsRows = Object.keys(depth)
      .sort((a, b) => depth[a] - depth[b])
      .map(good => {
        const src = sources[good];
        const need = used[good] || 0;
        const have = supply[good] || 0;
        const row = { good, depth: depth[good], source: src === "market" ? "market" : realOf(src), need, supply: have, isTarget: good in targets, target: targets[good] || 0,
          fromStock: Math.min(avail(good), need), baseline: plan.balance || plan.available ? baseline(good) : null,
          shortage: Math.max(0, -baseline(good)) };
        row.feeds = [
          ...(good in targets ? [{ target: true, amount: targets[good] }] : []),
          ...(consumersOf[good] || []).slice().sort((a, b) => b.amount - a.amount),
          ...(row.shortage > EPS ? [{ balance: true, amount: row.shortage }] : []),
        ];
        if (src === "market") {
          row.buy = Math.max(0, need + row.shortage - have - row.fromStock);
          return row;
        }
        const L = levels[src] || 0;
        const p = parts[src];
        const real = realOf(src);
        row.building = real;
        row.config = src;
        row.methods = pmsByBuilding[src];
        row.levels = L;
        row.existing = src === real ? Number(plan.existing?.[real]) || 0 : 0;
        row.toBuild = Math.max(0, L - row.existing);
        const site = siteOf(src);
        row.site = site;
        row.throughput = { ...p, country: site ? site.residual : p.country,
          scale: scaleBonus(model, plan, research, real, site ? site.staffed + L : L), total: factor(src, L) - 1 };
        row.perLevel = { input: base[src].input, output: base[src].output };
        row.inputs = Object.fromEntries(Object.keys(base[src].input).map(g => [g, consumption(src, L, g)]));
        row.surplus = have + baseline(good) - need;
        row.sharedWith = goodsOfBuilding[src].filter(g => g !== good);
        const req = model.requiredTech(real, row.methods);
        row.missingTech = [...req].filter(t => !research.has(t));
        return row;
      });

    const buildingsSummary = Object.entries(levels)
      .filter(([, L]) => L > 0)
      .map(([bid, L]) => {
        const real = realOf(bid);
        const existing = bid === real ? Number(plan.existing?.[real]) || 0 : 0;
        return { building: real, config: bid, levels: L, existing, toBuild: Math.max(0, L - existing), methods: pmsByBuilding[bid] };
      });

    const missingTech = new Set();
    for (const r of goodsRows) (r.missingTech || []).forEach(t => r.levels > 0 && missingTech.add(t));

    return {
      ok: !errors.length, errors, iterations, targets, rows: goodsRows, buildings: buildingsSummary,
      purchases: goodsRows.filter(r => r.source === "market" && r.buy > EPS).map(r => ({ good: r.good, amount: r.buy })),
      missingTech: [...missingTech], scaleCap: scaleCap(model, research),
    };
  }

  /**
   * Baum der Lieferkette fuer die Anzeige: Jede Ware haengt unter ihrem groessten tatsaechlichen
   * Verbraucher (Kreislaeufe wie Werkzeuge <-> Eisen werden an der schwaechsten Kante aufgebrochen).
   * Wurzeln sind die Ziele; was nur Engpaesse aus dem Save deckt, bildet eigene Wurzeln.
   * Alle weiteren Abnehmer stehen in row.feeds. keep(row) blendet Zeilen aus (ohne Stufen = ohne Kinder).
   */
  function chainTree(res, keep = () => true) {
    const rows = res.rows.filter(keep);
    const byGood = new Map(rows.map(r => [r.good, r]));
    // Hauptzeile je Konfiguration (Gebaeudetyp bzw. "gebaeude#ware")
    const mainRow = {};
    for (const r of res.rows) { const key = r.config || r.building; if (key && !(key in mainRow)) mainRow[key] = r.good; }
    const targets = Object.keys(res.targets || {}).filter(g => byGood.has(g));
    const isTarget = new Set(targets);
    const cands = {}, choice = {};
    for (const r of rows) {
      choice[r.good] = 0;
      if (isTarget.has(r.good)) { cands[r.good] = []; continue; }
      cands[r.good] = (r.feeds || [])
        .map(f => ({ parent: mainRow[f.config || f.building], amount: f.amount }))
        .filter(c => c.parent && byGood.has(c.parent) && c.parent !== r.good)
        .sort((a, b) => b.amount - a.amount);
      // Nebenerzeugnis eines Gebaeudes, das fuer eine andere Ware gebaut wird: unter dessen Hauptzeile haengen
      const own = mainRow[r.config || r.building];
      if (own && own !== r.good && byGood.has(own) && !cands[r.good].some(c => c.parent === own)) cands[r.good].push({ parent: own, amount: 0 });
    }
    const parentOf = g => cands[g][choice[g]]?.parent;
    for (let guard = 0; guard < 10000; guard++) {
      let cycle = null;
      for (const r of rows) {
        const seen = [];
        let g = r.good;
        while (g !== undefined && !seen.includes(g)) { seen.push(g); g = parentOf(g); }
        if (g !== undefined) { cycle = seen.slice(seen.indexOf(g)); break; }
      }
      if (!cycle) break;
      // An der schwaechsten Verbindung aufbrechen, bevorzugt bei einer Ware, die noch einen anderen Abnehmer hat
      // (sonst wuerde sie ohne Not zur eigenen Wurzel)
      const weaker = (a, b) => (cands[a][choice[a]].amount <= cands[b][choice[b]].amount ? a : b);
      const withAlt = cycle.filter(g => choice[g] + 1 < cands[g].length);
      choice[(withAlt.length ? withAlt : cycle).reduce(weaker)]++;
    }
    const children = {}, parent = {};
    for (const r of rows) {
      const c = cands[r.good][choice[r.good]];
      if (!c) continue;
      parent[r.good] = c.parent;
      (children[c.parent] = children[c.parent] || []).push({ good: r.good, amount: c.amount });
    }
    for (const list of Object.values(children)) list.sort((a, b) => b.amount - a.amount);
    const balance = rows.filter(r => !isTarget.has(r.good) && !(r.good in parent))
      .sort((a, b) => (b.shortage || 0) - (a.shortage || 0)).map(r => r.good);
    return { targets, balance, children, parent, mainRow };
  }

  /** Kleinste ganze Stufenzahl l mit cap(l) >= need (cap monoton steigend). */
  function minLevels(cap, need) {
    if (need <= EPS) return 0;
    if (cap(1) <= 0) return MAX_LEVELS;
    let lo = 0, hi = 1;
    while (cap(hi) + EPS < need) {
      hi *= 2;
      if (hi >= MAX_LEVELS) return MAX_LEVELS;
    }
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (cap(mid) + EPS >= need) hi = mid; else lo = mid;
    }
    return hi;
  }

  const api = { solve, chainTree, throughputParts, techThroughput, scaleOf, scaleBonus, scaleCap, sourceOf, methodsOf, techSum, minLevels };
  root.V3 = root.V3 || {};
  root.V3.solver = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
