/* Wirtschaftsanalyse aus dem Spielstand.
   Grundlage: die tatsaechlichen Warenfluesse (pro Woche) aller Gebaeude deines Landes laut Spielstand.
   Nicht im Spielstand gespeichert und daher nicht enthalten: Verbrauch der Bevoelkerung, Handel, Maerkte anderer Laender.
   Reine Funktionen (unter Node testbar). */
(function (root) {
  "use strict";

  /* Ohne Bevoelkerungskonsum duerfen Ueberschuesse nur bei reinen Vorprodukten angerechnet werden: Waren, die in keinem
     Beduerfnis der Pops vorkommen (common/pop_needs). Den Unterhalt des Militaers verbrauchen Logistikzentren und Werften;
     er steht als Gebaeudeverbrauch im Save. Engpaesse werden immer angerechnet. */
  const intermediateCache = new WeakMap();
  function intermediateOf(model) {
    if (!intermediateCache.has(model)) {
      const consumer = new Set(Object.values(model.data.popNeeds || {}).flatMap(n => n.entries.map(e => e.goods)));
      intermediateCache.set(model, g => !!model.goods[g] && !consumer.has(g));
    }
    return intermediateCache.get(model);
  }
  const NONE = () => false;
  const MIN_GAP = 1;        // kleinere Fehlbetraege (pro Woche) ignorieren
  const MIN_SHARE = 0.02;   // ... und solche unter 2 % des Verbrauchs

  /**
   * Bilanz je Ware.
   * kind: "deficit" (Gebaeude verbrauchen mehr als hergestellt), "surplus" (Vorprodukt mit Ueberschuss),
   *       "final" (wird von keinem deiner Gebaeude verbraucht: Konsum-, Militaer- oder Exportware – Bedarf unbekannt)
   */
  /**
   * flows.pop (optional): geschaetzter Bevoelkerungskonsum je Ware; zaehlt dann zum Verbrauch. Mit Bevoelkerung sind auch
   * Ueberschuesse bei Konsumguetern aussagekraeftig (ohne sie waere jeder Konsumgut-Ueberschuss nur scheinbar).
   */
  function balance(flows, isKnown = () => true, isIntermediate = NONE) {
    const pops = flows.pop || null;
    const goods = new Set([...Object.keys(flows.produced || {}), ...Object.keys(flows.consumed || {}), ...Object.keys(pops || {}), ...Object.keys(flows.trade || {})].filter(isKnown));
    const rows = [];
    for (const good of goods) {
      const produced = flows.produced?.[good] || 0;
      const pop = pops?.[good] || 0;
      const buildings = flows.consumed?.[good] || 0;
      const consumed = buildings + pop;
      // Handel (nur Marktsicht): Importe zaehlen zum Angebot, Exporte zur Nachfrage
      const trade = flows.trade?.[good] || 0;
      const net = produced - consumed + trade;
      const sell = produced + Math.max(0, trade), buy = consumed + Math.max(0, -trade);
      let kind = "balanced";
      if (buy <= 0) kind = "final";
      else if (-net >= MIN_GAP && -net >= buy * MIN_SHARE) kind = "deficit";
      else if (net >= MIN_GAP && net >= buy * MIN_SHARE) kind = isIntermediate(good) || pops ? "surplus" : "final";
      rows.push({ good, produced, consumed, buildings, pop, trade, net, coverage: buy > 0 ? sell / buy : null, kind });
    }
    return {
      rows,
      deficits: rows.filter(r => r.kind === "deficit").sort((a, b) => a.net - b.net),
      surpluses: rows.filter(r => r.kind === "surplus").sort((a, b) => b.net - a.net),
      finals: rows.filter(r => r.kind === "final" && r.produced > 0).sort((a, b) => b.produced - a.produced),
    };
  }

  /** Haupterzeugnis einer Verfahrenskombination (groesste Ausgangsmenge). */
  function primaryGood(model, pms) {
    const out = model.combo(pms).output;
    let best = null;
    for (const [g, v] of Object.entries(out)) if (!best || v > out[best]) best = g;
    return best;
  }

  /**
   * Ist ein Verfahren nach Gesetzeslage nutzbar? true | false | null (unbekannt).
   * ctx = { laws: [aktive Gesetze] | null, used: Set der im Land genutzten Verfahren }
   */
  function lawAllowed(model, pm, ctx = {}) {
    const m = model.methods[pm];
    if (!m) return null;
    if (ctx.used && ctx.used.has(pm)) return true; // wird im Land bereits genutzt
    const active = ctx.laws ? new Set(ctx.laws) : null;
    if (m.blockingLaws?.length && !ctx.laws) return null; // Gesetze unbekannt: nicht als erlaubt werten
    if (lawBlockers(model, pm, ctx.laws).length) return false;
    if (m.laws?.length) return active ? m.laws.some(l => active.has(l)) : null;
    if (m.lawRestricted) return null; // Bedingungen evtl. unvollstaendig bekannt
    return true;
  }

  /** Aktive Gesetze, die ein Verfahren sperren. */
  function lawBlockers(model, pm, laws) {
    const m = model.methods[pm];
    if (!m || !m.blockingLaws?.length || !laws) return [];
    const active = new Set(laws);
    return m.blockingLaws.filter(l => active.has(l));
  }

  /**
   * Erforschte, aber ungenutzte bessere Verfahren je Gebaeudetyp (Grundwerte ohne Boni).
   * Bewertet nach Mehrausstoss des Haupterzeugnisses ueber alle vorhandenen Stufen.
   */
  function upgrades(model, existing, pmsByBuilding, research, lawCtx = {}) {
    research = new Set(research || []);
    const result = [];
    for (const [bid, levels] of Object.entries(existing || {})) {
      const b = model.buildings[bid];
      if (!b || !levels) continue;
      const current = model.fromList(bid, pmsByBuilding?.[bid]);
      const primary = primaryGood(model, current);
      if (!primary) continue;
      const cur = model.combo(current);
      let bestUp = null;
      b.groups.forEach((grp, gi) => {
        for (const pm of grp.methods) {
          if (pm === current[gi]) continue;
          if (model.methods[pm].tech.some(t => !research.has(t))) continue;
          if (model.methods[pm].principles.length) continue; // Prinzipien nicht pruefbar
          if (lawAllowed(model, pm, lawCtx) !== true) continue; // Gesetzeslage verbietet es oder ist unklar
          const trial = current.slice(); trial[gi] = pm;
          if (!model.valid(trial)) continue;
          const next = model.combo(trial);
          const gainPerLevel = (next.output[primary] || 0) - (cur.output[primary] || 0);
          if (gainPerLevel <= 1e-9) continue;
          // Kein echtes Upgrade, wenn ein anderes Erzeugnis dafuer wegfaellt (z. B. Hartholz gegen Holz).
          if (Object.keys(cur.output).some(g => (next.output[g] || 0) < cur.output[g] - 1e-9)) continue;
          const extra = {};
          for (const g of new Set([...Object.keys(next.input), ...Object.keys(cur.input)])) {
            const d = ((next.input[g] || 0) - (cur.input[g] || 0)) * levels;
            if (Math.abs(d) > 1e-9) extra[g] = d;
          }
          const cand = { building: bid, levels, group: gi, from: current[gi], to: pm, good: primary,
            gain: gainPerLevel * levels, gainPct: cur.output[primary] ? gainPerLevel / cur.output[primary] : null, extraInputs: extra, methods: trial };
          if (!bestUp || cand.gain > bestUp.gain) bestUp = cand;
        }
      });
      if (bestUp) result.push(bestUp);
    }
    return result.sort((a, b) => b.gain - a.gain);
  }

  /**
   * Plan, der die Engpaesse mit deinen eigenen Verfahren schliesst. Ueberschuesse werden als verfuegbar angerechnet.
   * Gibt ein Plan-Objekt fuer den Planer zurueck.
   */
  function balancingPlan(model, bal, pmsByBuilding) {
    const targets = bal.deficits.filter(r => (model.producers[r.good] || []).length)
      .map(r => ({ good: r.good, amount: Math.ceil(-r.net) }));
    const available = Object.fromEntries(bal.surpluses.map(r => [r.good, Math.floor(r.net)]));
    const pms = {};
    for (const [bid, list] of Object.entries(pmsByBuilding || {})) if (model.buildings[bid]) pms[bid] = model.fromList(bid, list);
    return { targets, source: {}, pms, throughput: { global: 0, buildings: {} }, existing: {}, available, scale: true };
  }

  /**
   * Landesbonus je Gebaeudetyp, gemessen am Save: tatsaechlicher Durchsatz minus Skaleneffekt (1 % je besetzter
   * Stufe bis zur Obergrenze) minus Forschungsboni. Was bleibt, sind Gesetze, Firmen, Ereignisse, Staatsmerkmale usw.
   * Gewichtet nach Stufen; min/max zeigen Unterschiede zwischen Staaten.
   */
  const solverOf = () => root.V3?.solver || (typeof require === "function" ? require("./solver.js") : null);
  /** Standortbonus eines Gebaeudes laut Save: Durchsatz minus 1 minus Skaleneffekt minus Forschung (null ohne Messwerte). */
  function residualOf(model, b, research) {
    if (!model.buildings[b.type] || b.throughput === null || b.throughput === undefined || b.staffed === null || !b.levels) return null;
    const solver = solverOf();
    return b.throughput - 1 - solver.scaleOf(model, research, b.type, b.levels, b.staffed) - solver.techThroughput(model, research, b.type);
  }

  function measureCountryBonus(model, buildings, research) {
    research = new Set(research || []);
    const acc = {};
    for (const b of buildings || []) {
      const residual = residualOf(model, b, research);
      if (residual === null) continue;
      const a = (acc[b.type] = acc[b.type] || { sum: 0, levels: 0, min: Infinity, max: -Infinity, sites: 0 });
      a.sum += residual * b.levels; a.levels += b.levels; a.sites++;
      a.min = Math.min(a.min, residual); a.max = Math.max(a.max, residual);
    }
    const out = {};
    for (const [type, a] of Object.entries(acc)) {
      const r = x => Math.round(x * 1000) / 10; // in Prozent, 1 Nachkommastelle
      out[type] = { pct: r(a.sum / a.levels), min: r(a.min), max: r(a.max), sites: a.sites, levels: a.levels };
    }
    return out;
  }

  /**
   * Staerkster Standort je Gebaeudetyp (hoechster tatsaechlicher Durchsatz) fuer "Neubau als Ausbau":
   * {type: {state, stateName, levels, staffed, residual}}; residual = Standortbonus ohne Skaleneffekt und Forschung.
   */
  function bestSites(model, buildings, research) {
    research = new Set(research || []);
    const out = {};
    for (const b of buildings || []) {
      const residual = residualOf(model, b, research);
      if (residual === null) continue;
      const cand = { state: b.state, stateName: b.stateName, levels: b.levels, staffed: b.staffed,
        residual: Math.round(residual * 1000) / 1000, current: b.throughput };
      const prev = out[b.type];
      if (!prev || cand.current > prev.current || (cand.current === prev.current && cand.levels > prev.levels)) out[b.type] = cand;
    }
    return out;
  }

  /** Arbeitsplaetze je Stufe fuer eine Verfahrenskombination (aus den Spieldateien). */
  function jobsPerLevel(model, pms) {
    const jobs = {};
    for (const pm of pms || []) for (const [k, v] of Object.entries(model.methods[pm]?.jobs || {})) jobs[k] = (jobs[k] || 0) + v;
    return Math.max(0, Object.values(jobs).reduce((a, b) => a + b, 0));
  }

  /**
   * Wo bauen? Bewertet die eigenen Staaten fuer x neue Stufen eines Gebaeudetyps:
   * Durchsatz nach dem Bau (Standortbonus + Skaleneffekt aus alten + neuen Stufen) x Anteil, der mit freien
   * Arbeitskraeften (Arbeitslose + Bauern) besetzt werden kann. Rohstoffgebaeude nur dort, wo es sie schon gibt
   * (Vorkommen bekannt); Kartendaten mit Vorkommen sind nicht im Save.
   */
  function siteOptions(model, type, pms, x, ctx) {
    const solver = solverOf();
    const def = model.buildings[type];
    if (!def || !ctx.population) return [];
    const research = new Set(ctx.research || []);
    const tech = solver.techThroughput(model, research, type);
    const scale = n => solver.scaleOf(model, research, type, n);
    const jobs = jobsPerLevel(model, pms);
    const states = model.data.states || null;
    // Vorkommen aus map_data/state_regions: gedeckelt (Minen, Holz, Fischerei), Ackerland (Hoefe, Plantagen) oder entdeckbar (Oel, Gummi, Gold)
    const depositOf = sn => {
      const st = states?.[sn];
      if (!st) return null;
      if (st.capped?.[type] !== undefined) return { kind: "capped", cap: st.capped[type] };
      if (st.arableB?.includes(type)) return { kind: "arable", cap: st.arable, shares: st.arableB };
      if (st.discover?.[type]) return { kind: "discover", cap: st.discover[type].amount, undiscovered: st.discover[type].undiscovered };
      return null;
    };
    // Rohstoffgebaeude: Typen mit Vorkommen in den Kartendaten (gedeckelt, Ackerland oder entdeckbar)
    const resourceBound = !!states && Object.values(states).some(st => st.capped?.[type] !== undefined || st.arableB?.includes(type) || st.discover?.[type]);
    // Staatsmerkmale (z. B. "Appalachian Coal" +10 % Kohleminen); abgeschaltet durch erforschte Technologien
    const groups = []; for (let g = def.group; g && !groups.includes(g); g = model.data.groupParents?.[g]) groups.push(g);
    const traitsOf = sn => (states?.[sn]?.traits || []).map(k => [k, model.data.stateTraits?.[k]])
      .filter(([, tr]) => tr && !(tr.disabledBy || []).some(t => research.has(t)))
      .map(([k, tr]) => ({ key: k, name: tr, bonus: (tr.mods[type + "_throughput_add"] || 0) + groups.reduce((a, g) => a + (tr.mods["building_group_" + g + "_throughput_add"] || 0), 0) }))
      .filter(x => x.bonus);
    const traitBonus = sn => traitsOf(sn).reduce((a, x) => a + x.bonus, 0);
    const levelsIn = {}; // je Staat: Stufen je Gebaeudetyp (fuer freies Ackerland/Vorkommen)
    for (const b of ctx.buildings || []) { const m = levelsIn[b.state] = levelsIn[b.state] || {}; m[b.type] = (m[b.type] || 0) + (b.levels || 0); }
    const sitesByState = {};
    // Lokaler Preis des Haupterzeugnisses je Staat (Umsatz / Menge der dortigen Gebaeude mit genau dieser Ware)
    const main = (() => { const o = model.combo(pms).output; return Object.keys(o).sort((a, b) => o[b] - o[a])[0]; })();
    const localPrice = {};
    for (const b of ctx.buildings || []) {
      const outs = Object.entries(b.output || {}).filter(([, v]) => v > 1);
      if (b.revenue > 0 && outs.length === 1 && outs[0][0] === main) (localPrice[b.state] = localPrice[b.state] || []).push(b.revenue / outs[0][1]);
      if (b.type !== type || b.staffed === null || b.throughput === null) continue;
      const residual = b.throughput - 1 - scale(b.staffed) - tech;
      sitesByState[b.state] = { levels: b.levels, staffed: b.staffed, residual, stateName: b.stateName };
    }
    // Lokaler Preis: Verhaeltnis Umsatz/Menge im Staat zu Umsatz/Menge im Markt (beides geschaetzt, Fehler heben sich auf),
    // angewendet auf den gespeicherten Marktpreis
    const marketPrice = ctx.marketPrice?.[main] || null;
    const marketEstimate = ctx.marketPriceEstimate?.[main] || marketPrice;
    // Landesbonus ohne Staatsmerkmale: aus den bestehenden Standorten gemessen (nach Stufen gewichtet), sonst der Durchschnitt
    const siteList = Object.values(sitesByState);
    const lv = siteList.reduce((a, s) => a + s.levels, 0);
    const avgBonus = lv > 0 && states ? siteList.reduce((a, s) => a + (s.residual - traitBonus(s.stateName)) * s.levels, 0) / lv
      : (Number(ctx.countryBonus?.[type]) || 0) / 100;
    const out = [];
    for (const [state, pop] of Object.entries(ctx.population)) {
      const site = sitesByState[state];
      const deposit = depositOf(pop.stateName);
      if (resourceBound && !site && !(deposit && (deposit.cap > 0 || deposit.kind === "discover"))) continue;
      let free = null;
      if (deposit) {
        const here = levelsIn[state] || {};
        const used = deposit.kind === "arable" ? deposit.shares.reduce((a, b) => a + (here[b] || 0), 0) : (here[type] || 0);
        free = deposit.kind === "discover" && deposit.cap <= used ? null : Math.max(0, deposit.cap - used);
        if (free === 0 && resourceBound) continue;
      }
      const staffed = site ? site.staffed : 0;
      const traits = traitsOf(pop.stateName);
      const residual = site ? site.residual : avgBonus + traits.reduce((a, t) => a + t.bonus, 0);
      const thr = 1 + residual + tech + scale(staffed + x);
      const need = x * jobs;
      const staffShare = Math.min(need > 0 ? Math.min(1, pop.available / need) : 1, free !== null && x > 0 ? Math.min(1, free / x) : 1);
      const lp = localPrice[state] ? localPrice[state].reduce((a, b) => a + b, 0) / localPrice[state].length : null;
      const priceFactor = lp && marketEstimate ? lp / marketEstimate : 1;
      out.push({ state: Number(state), stateName: pop.stateName, existing: site ? site.levels : 0, staffed,
        residual: Math.round(residual * 1000) / 1000, throughput: Math.round(thr * 1000) / 1000,
        localPrice: lp ? Math.round((marketPrice ? marketPrice * priceFactor : lp) * 100) / 100 : null, good: main,
        deposit: deposit ? { kind: deposit.kind, cap: deposit.cap, free, undiscovered: deposit.undiscovered || 0 } : null,
        traits: traits.map(t => ({ key: t.key, name: t.name, bonus: t.bonus })),
        jobsNeeded: Math.round(need), available: pop.available, staffShare, score: thr * priceFactor * staffShare + (site ? 1e-3 : 0) });
    }
    return out.sort((a, b) => b.score - a.score).map(o => ({ ...o, resourceBound, depositsKnown: !!states }));
  }

  /**
   * Preisformel des Spiels (common/defines: PRICE_RANGE = E, BUY_SELL_DIFF_AT_MAX_FACTOR = F):
   *   Preis = Grundpreis x (1 + E x clamp((Kauf - Verkauf) / ((F - 1) x min(Kauf, Verkauf)), -1, +1))
   */
  function priceParams(model) {
    const d = model.data.defines || {};
    return { range: d.priceRange, k: Math.max(1e-6, d.buySellDiffAtMax - 1) };
  }
  /** Umkehrung: Verhaeltnis Kauf / Verkauf, das zu einem Preis gehoert (am Anschlag: das Grenzverhaeltnis). */
  function buySellRatio(price, base, p) {
    const x = Math.max(-1, Math.min(1, (price / base - 1) / p.range));
    return x >= 0 ? 1 + p.k * x : 1 / (1 - p.k * x);
  }
  /**
   * Preis nach dem Bau: Aus dem heutigen Preis und dem heutigen Verkauf (Ausstoss der Gebaeude im Markt) wird der Kauf
   * geschaetzt, dann der Preis nach zusaetzlichem Angebot dSell und zusaetzlicher Nachfrage dBuy berechnet.
   */
  function priceAfter(base, price, sell, dSell, dBuy, p) {
    if (!(base > 0) || !(price > 0) || !(sell > 0)) return price || null;
    const B = Math.max(0, sell * buySellRatio(price, base, p) + dBuy), S = Math.max(0, sell + dSell);
    const m = Math.min(B, S);
    const x2 = m > 0 ? Math.max(-1, Math.min(1, (B - S) / (p.k * m))) : (B > S ? 1 : -1);
    return Math.round(base * (1 + p.range * x2) * 100) / 100;
  }

  /** Bilanz je Ware fuer den Planer: Engpaesse immer, Ueberschuesse bei reinen Vorprodukten oder mit Bevoelkerungskonsum (wie balance()). */
  function balanceMap(flows, isIntermediate = NONE) {
    const out = {};
    for (const g of new Set([...Object.keys(flows?.produced || {}), ...Object.keys(flows?.consumed || {}), ...Object.keys(flows?.pop || {}), ...Object.keys(flows?.trade || {})])) {
      const consumed = (flows.consumed?.[g] || 0) + (flows.pop?.[g] || 0);
      const tr = flows.trade?.[g] || 0;
      const net = Math.round(((flows.produced?.[g] || 0) - consumed + tr) * 10) / 10;
      // dieselben Schwellen wie balance(): Kleinstbetraege (Rundung, Rauschen) sind weder Engpass noch Ueberschuss
      if (Math.abs(net) < MIN_GAP || Math.abs(net) < (consumed + Math.max(0, -tr)) * MIN_SHARE) { out[g] = 0; continue; }
      out[g] = net < 0 || isIntermediate(g) || flows.pop ? net : 0;
    }
    return out;
  }

  /**
   * Bevoelkerungskonsum je Ware und Woche (Modell aus den Spieldateien):
   *   Bedarf = Verbraucher / POP_SIZE_PACKAGE x Kaufpaket[Wohlstand][Beduerfnis]   (Verbraucher = Arbeitskraefte + 0,5 x Angehoerige)
   *   Aufteilung eines Beduerfnisses auf Waren: Gewicht x Anteil am Angebot im Markt, begrenzt durch
   *   min_supply_share / max_supply_share; ohne Angebot die Standardware. Menge = Wert / Grundpreis.
   * wealth: {Wohlstand: Verbraucher}, supply: {Ware: Angebot im Markt}
   */
  function popDemandRaw(model, wealth, supply) {
    const pk = model.data.buyPackages, needs = model.data.popNeeds;
    if (!pk || !needs || !wealth) return null;
    const per = model.data.defines.popSizePackage;
    const needValue = {};
    for (const [w, consumers] of Object.entries(wealth)) {
      for (const [need, v] of Object.entries(pk[w] || {})) needValue[need] = (needValue[need] || 0) + consumers / per * v;
    }
    const out = {};
    for (const [need, value] of Object.entries(needValue)) {
      const def = needs[need];
      if (!def || !(value > 0)) continue;
      const total = def.entries.reduce((a, e) => a + (supply?.[e.goods] || 0), 0);
      let parts = def.entries.map(e => {
        const share = total > 0 ? (supply?.[e.goods] || 0) / total : 0;
        return { g: e.goods, w: e.weight * Math.min(e.max, e.min > 0 ? Math.max(share, e.min) : share) };
      });
      let sum = parts.reduce((a, x) => a + x.w, 0);
      if (!(sum > 0)) { parts = [{ g: def.default, w: 1 }]; sum = 1; }
      for (const x of parts) {
        if (!(x.w > 0) || !model.goods[x.g]) continue;
        out[x.g] = (out[x.g] || 0) + value * (x.w / sum) / (model.goods[x.g].cost || 1);
      }
    }
    return out;
  }

  /**
   * Eichung am Weltmarkt (geschlossen, ohne Aussenhandel):
   *   global: ein Faktor, so dass der Bevoelkerungskonsum weltweit dem Rest des Angebots nach dem Verbrauch der Gebaeude entspricht;
   *   perGood: je Ware Faktor = (aus dem Weltmarkt-Kurs zurueckgerechnete Nachfrage - Verbrauch der Gebaeude) / Modell.
   *   Die Nachfrage aus dem Kurs folgt der Preisformel: Kurs = Grundpreis x (1 + 0,75 x (Nachfrage - Angebot) / min(...)).
   *   Geprueft an zwei echten Spielstaenden: je Ware geeicht liegen deutlich mehr Waren innerhalb von +-20 % als mit einem Faktor.
   * world: {goods: {g: {wp, wc}}, popWealth: {world}}, worldPrices: {g: letzter Weltmarkt-Kurs}
   */
  function popCalibration(model, world, worldPrices) {
    const supply = Object.fromEntries(Object.entries(world?.goods || {}).map(([g, w]) => [g, w.wp]));
    const raw = popDemandRaw(model, world?.popWealth?.world, supply);
    if (!raw) return null;
    let avail = 0, dem = 0;
    for (const [g, d] of Object.entries(raw)) {
      const w = world.goods[g];
      if (!w) continue;
      avail += Math.max(0, (w.wp || 0) - (w.wc || 0)) * (model.goods[g]?.cost || 1);
      dem += d * (model.goods[g]?.cost || 1);
    }
    if (!(dem > 0)) return null;
    const global = avail / dem;
    const pp = priceParams(model);
    const perGood = {};
    for (const [g, d] of Object.entries(raw)) {
      const w = world.goods[g], base = model.goods[g]?.cost, p = worldPrices?.[g];
      if (!w || !base || !p || !(w.wp > 0) || !(d > 0)) continue;
      const pops = w.wp * buySellRatio(p, base, pp) - (w.wc || 0);
      if (pops > 0) perGood[g] = Math.max(global * 0.2, Math.min(global * 3, pops / d)); // Ausreisser begrenzen
    }
    return { global, perGood };
  }

  /** Bevoelkerungskonsum fuer Land/Markt (Verbraucher je Wohlstand), mit Angebot des Markts und Eichung (je Ware, sonst global). */
  function popDemand(model, wealth, supply, calib) {
    const raw = popDemandRaw(model, wealth, supply);
    const k = typeof calib === "number" ? { global: calib, perGood: {} } : calib;
    if (!raw || !k?.global) return null;
    return Object.fromEntries(Object.entries(raw).map(([g, v]) => [g, Math.round(v * (k.perGood?.[g] ?? k.global) * 10) / 10]).filter(([, v]) => v >= 0.1));
  }

  /** Engpass einer Ware laut Save als ganze Zahl, krumme Werte aufgerundet (1.342,3 -> 1.343); 0 ohne Engpass. */
  function deficitOf(flows, good) {
    const net = balanceMap(flows)[good] || 0;
    return net < 0 ? Math.ceil(-net - 1e-9) : 0;
  }

  /** Ziele, die ausdruecklich ein Defizit decken, ersetzen den Engpass der Bilanz (sonst wuerde er doppelt gezaehlt). */
  function balanceWithoutDeficitTargets(balance, targets) {
    if (!balance) return balance;
    const out = { ...balance };
    for (const tg of targets || []) if (tg.deficit && out[tg.good] < 0) out[tg.good] = 0;
    return out;
  }

  /**
   * Verkaufs- und Kaufauftraege eines Markts inklusive Handel, aus dem Kurs zurueckgerechnet (Preisformel):
   *   Kurs = Grundpreis x (1 + 0,75 x (Kauf - Verkauf) / ((F - 1) x min(Kauf, Verkauf)))
   * Ueberwiegt die eigene Herstellung (P >= 0,5 x geschaetzte Nachfrage D), gilt Verkauf = P und der Kauf folgt aus dem Kurs
   * (deckt Exporte ab); sonst (Importware) gilt Kauf = D und der Verkauf folgt aus dem Kurs (deckt Importe ab).
   * Gegen das Markt-Fenster im Spiel geprueft: Saldo meist innerhalb von 10-20 % statt Abweichungen bis zum Siebenfachen.
   */
  function ordersFromPrice(model, good, P, D, price) {
    const base = model.goods[good]?.cost;
    if (!base || !(price > 0) || !(P > 0 || D > 0)) return null;
    const ratio = buySellRatio(price, base, priceParams(model)); // Kauf / Verkauf
    if (P >= 0.5 * D && P > 0) return { sell: P, buy: P * ratio, mode: "supply" };
    return { sell: D / ratio, buy: D, mode: "demand" };
  }

  /**
   * Handel je Ware im eigenen Markt, aus dem Kurs: (Verkauf - Kauf) - (Herstellung - Verbrauch).
   * Plus = Importe, Minus = Exporte bzw. Nachfrage, die das Modell nicht kennt. Nur mit gespeichertem Marktpreis
   * (geschaetzte Preise liegen bis 25 % daneben und wuerden den Handel erfinden).
   */
  function marketTrade(model, goods, pop) {
    const trade = {};
    for (const [g, w] of Object.entries(goods || {})) {
      if (w.priceSource !== "market") continue;
      const P = w.mp || 0, C = (w.mc || 0) + (pop?.[g] || 0);
      const o = ordersFromPrice(model, g, P, C, w.price);
      if (!o) continue;
      const tr = Math.round(((o.sell - o.buy) - (P - C)) * 10) / 10;
      if (tr) trade[g] = tr;
    }
    return trade;
  }

  /** Warenfluesse deines Landes aus dem Save; mit usePops (Standard) samt geschaetztem Bevoelkerungskonsum. */
  function economyFlows(economy, usePops = true) {
    if (!economy) return null;
    return { produced: economy.produced || {}, consumed: economy.consumed || {}, pop: usePops && economy.popConsumed ? economy.popConsumed : null };
  }

  // ---------- Marktzugang: Uebersicht und Empfehlungen ----------
  const ACCESS_TIGHT = 0.9;   // ab diesem Verhaeltnis Bedarf / Infrastruktur gilt ein Staat als knapp
  const TC_FULL = 0.98;       // Handelszentrum gilt ab diesem Anteil genutzter Kapazitaet als voll
  const TC_IDLE = 0.5;        // ... unter diesem Anteil als wenig genutzt
  const STAFF_LOW = 0.8;      // Besetzung darunter: Arbeitskraefte fehlen
  const ALT_MAX = 3;          // Alternative nur, wenn sie hoechstens so viele Stufen braucht (oder das Doppelte der Empfehlung)

  /**
   * Marktzugang deiner Staaten mit Empfehlungen (Eisenbahn, Hafen, Besetzung, Handelszentren).
   * economy: gespeicherte Wirtschaftsdaten (access.list, buildings, world); research: erforschte Technologien.
   * Infrastruktur und Handelskapazitaet der Gebaeude wirken im Spiel je besetzter Stufe (workforce_scaled); Modifikatoren
   * des Staats (Markthauptstadt +25 %, nicht eingegliedert -25 % u. a.) kennt der Atlas nicht, die Stufenzahl ist ein Richtwert.
   */
  function accessAdvice(model, economy, research, ctx = {}) {
    const acc = economy?.access;
    if (!acc?.list?.length) return null;
    const have = new Set(research || []);
    const own = economy.buildings || [];
    const used = new Set(own.flatMap(b => b.pms));
    const ownTypes = new Set(own.map(b => b.type));
    const price = g => economy.world?.goods?.[g]?.price ?? model.goods[g]?.cost ?? 0;
    const meth = pm => model.methods[pm] || {};
    const available = pm => used.has(pm) || ((meth(pm).tech || []).every(t => have.has(t)) && !(meth(pm).principles || []).length && lawAllowed(model, pm, ctx) !== false);
    // Gebaeude, die Infrastruktur bringen (aus den Spieldaten: Verfahren mit state_infrastructure_add), mit dem staerksten
    // verfuegbaren Verfahren
    const builders = Object.entries(model.buildings)
      .filter(([id, b]) => b.buildable !== false && (ownTypes.has(id) || b.tech.every(t => have.has(t))))
      .map(([id, b]) => {
        const pm = b.groups.flatMap(g => g.methods).filter(x => meth(x).infra && available(x)).sort((x, y) => meth(y).infra - meth(x).infra)[0];
        return pm ? { building: id, pm, perLevel: meth(pm).infra, coastal: !!b.coastal } : null;
      }).filter(Boolean);
    // Noch nicht nutzbare Infrastruktur-Gebaeude: fehlende Technologien bis zum ersten Verfahren mit Infrastruktur
    const locked = Object.entries(model.buildings).filter(([id, b]) => b.buildable !== false && !builders.some(x => x.building === id)).map(([id, b]) => {
      const c = b.groups.flatMap(g => g.methods).filter(x => meth(x).infra && !(meth(x).principles || []).length)
        .map(pm => ({ pm, missing: [...new Set([...b.tech, ...(meth(pm).tech || [])])].filter(x => !have.has(x)) }))
        .sort((x, y) => x.missing.length - y.missing.length || meth(y.pm).infra - meth(x.pm).infra)[0];
      return c ? { building: id, pm: c.pm, perLevel: meth(c.pm).infra, missing: c.missing, coastal: !!b.coastal } : null;
    }).filter(Boolean);
    const byState = {};
    for (const b of own) (byState[b.state] = byState[b.state] || []).push(b);
    const r1 = x => Math.round(x * 10) / 10;
    const states = acc.list.map(s => {
      const bs = byState[s.state] || [];
      const infraB = {}; // Gebaeudetyp -> Stufen, besetzt, Infrastruktur jetzt, fehlende durch unbesetzte Stufen
      let tcLevels = 0, tcStaffed = 0, value = 0;
      for (const b of bs) {
        const st = b.staffed ?? b.levels;
        const per = b.pms.reduce((a, pm) => a + (meth(pm).infra || 0), 0);
        if (per) {
          const e = (infraB[b.type] = infraB[b.type] || { levels: 0, staffed: 0, infra: 0, idle: 0, pm: b.pms.find(pm => meth(pm).infra) });
          e.levels += b.levels; e.staffed += st; e.infra += per * st; e.idle += per * Math.max(0, b.levels - st);
        }
        if (b.pms.some(pm => meth(pm).tradeCapacity)) { tcLevels += b.levels; tcStaffed += st; }
        for (const [g, v] of [...Object.entries(b.output || {}), ...Object.entries(b.input || {})]) value += v * price(g);
      }
      const coastal = !!model.data.states?.[s.stateName]?.coastal;
      const deficit = Math.max(0, s.usage - s.infra);
      const util = s.infra > 0 ? s.usage / s.infra : 0;
      const status = s.access < 1 ? "short" : s.usage > 0 && util >= ACCESS_TIGHT ? "tight" : "ok";
      const idle = Object.values(infraB).reduce((a, e) => a + e.idle, 0);
      const after = add => (s.usage > 0 ? Math.min(1, (s.infra + add) / s.usage) : 1);
      // Bauoptionen: wenigste Stufen, dann geringster Ueberschuss (reicht und kostet am wenigsten)
      const need = status === "short" ? deficit : status === "tight" ? Math.max(0.01, s.usage / ACCESS_TIGHT - s.infra) : 0;
      const options = need > 0 ? builders.filter(o => !o.coastal || coastal).map(o => {
        const levels = Math.max(1, Math.ceil(need / o.perLevel - 1e-9));
        return { ...o, levels, adds: levels * o.perLevel, accessAfter: after(levels * o.perLevel) };
      }).sort((a, b) => a.levels - b.levels || a.adds - b.adds) : [];
      // Je Staat eine Empfehlung: Reicht volle Besetzung der vorhandenen Infrastruktur-Gebaeude, steht sie vorn (Neubau als
      // Alternative); sonst der Neubau, mit Hinweis auf unbesetzte Stufen
      const advice = [];
      const altOf = (main, o) => (o && o.levels <= Math.max(ALT_MAX, 2 * (main?.levels || 0)) ? o : null);
      const topIdle = Object.entries(infraB).filter(([, e]) => e.idle > 0).sort((a, b) => b[1].idle - a[1].idle)[0];
      const staff = status !== "ok" && idle > 0.5 ? { building: topIdle[0], staffed: r1(topIdle[1].staffed), levels: topIdle[1].levels, adds: r1(idle), accessAfter: after(idle) } : null;
      if (status === "short" && staff && idle >= need) advice.push({ kind: "staff", ...staff, alt: options[0] || null });
      else if (status === "short" && options.length) advice.push({ kind: "build", ...options[0], alt: altOf(options[0], options[1]), staff });
      else if (status === "short" && staff) advice.push({ kind: "staff", ...staff, alt: null });
      else if (status === "short") {
        // nichts gebaut und nichts erforscht, das Infrastruktur bringt: Forschung empfehlen (wenigste fehlende Technologien)
        const r = locked.filter(o => !o.coastal || coastal).sort((a, b) => a.missing.length - b.missing.length || b.perLevel - a.perLevel)[0];
        if (r) advice.push({ kind: "research", ...r });
      }
      if (status === "tight") advice.push({ kind: "buffer", headroom: r1(s.infra - s.usage), util, option: options[0] || null, staff });
      return { ...s, coastal, deficit: r1(deficit), util, status, headroom: r1(s.infra - s.usage), value: Math.round(value),
        offMarket: Math.round((1 - s.access) * value), infraB, tcLevels, tcStaffed: r1(tcStaffed), advice };
    });
    // Handelszentren: Kapazitaet, Nutzung und was sie handeln (Wert = Menge x Marktpreis)
    const tradeCenters = states.filter(s => s.tcLevels > 0 || s.tradeCap !== undefined).map(s => {
      const cap = s.tradeCap ?? null, usedCap = s.tradeUsed || 0;
      const trade = Object.entries(s.trade || {}).map(([g, q]) => ({ good: g, q, value: Math.abs(q) * price(g) })).sort((a, b) => b.value - a.value);
      const util = cap ? usedCap / cap : null;
      const staffShare = s.tcLevels ? s.tcStaffed / s.tcLevels : 1;
      const advice = s.tcLevels && staffShare < STAFF_LOW ? "staff" : util !== null && util >= TC_FULL ? "full" : util !== null && util < TC_IDLE ? "idle" : null;
      return { state: s.state, stateName: s.stateName, levels: s.tcLevels, staffed: s.tcStaffed, cap, used: usedCap, util, staffShare,
        imports: trade.filter(x => x.q < 0).slice(0, 3), exports: trade.filter(x => x.q > 0).slice(0, 3), advice };
    }).sort((a, b) => b.used - a.used);
    // Ohne Handelszentrum (nur Saves mit Handelskapazitaet): Vorschlag fuer einen Standort (groesster Hafen, sonst meiste Infrastruktur)
    let newTradeCenter = null;
    if (acc.tradeCapacity && !tradeCenters.some(t => t.levels > 0)) {
      const portOf = s => Object.entries(s.infraB).filter(([id]) => model.buildings[id]?.coastal).reduce((a, [, e]) => a + e.levels, 0);
      const site = states.slice().sort((a, b) => portOf(b) - portOf(a) || b.infra - a.infra)[0];
      if (site) newTradeCenter = { state: site.state, stateName: site.stateName };
    }
    const usage = states.reduce((a, s) => a + s.usage, 0), covered = states.reduce((a, s) => a + Math.min(s.infra, s.usage), 0);
    const summary = { access: usage > 0 ? covered / usage : 1, owned: states.length, short: states.filter(s => s.status === "short").length,
      tight: states.filter(s => s.status === "tight").length, missing: r1(states.reduce((a, s) => a + s.deficit, 0)),
      offMarket: states.reduce((a, s) => a + s.offMarket, 0), tradeCenters: tradeCenters.filter(t => t.levels > 0).length };
    // Empfehlungen nach Wirkung: fehlender Zugang (Warenwert abseits des Markts), volle Handelszentren, knappe Staaten, Rest
    const list = [];
    for (const s of states.filter(x => x.status === "short").sort((a, b) => b.offMarket - a.offMarket || b.deficit - a.deficit))
      for (const a of s.advice) list.push({ ...a, state: s.state, stateName: s.stateName, access: s.access, status: s.status, deficit: s.deficit, offMarket: s.offMarket,
        regain: Math.round(s.value * Math.max(0, (a.accessAfter ?? s.access) - s.access)) });
    const full = tradeCenters.filter(x => x.advice === "full");
    if (full.length) list.push({ kind: "tcFull", state: full[0].state, stateName: full[0].stateName, states: full.map(x => ({ state: x.state, stateName: x.stateName, cap: x.cap })),
      cap: full.reduce((a, x) => a + x.cap, 0), used: full.reduce((a, x) => a + x.used, 0) });
    if (newTradeCenter) list.push({ kind: "tcNew", ...newTradeCenter });
    for (const s of states.filter(x => x.status === "tight").sort((a, b) => a.headroom - b.headroom))
      for (const a of s.advice) list.push({ ...a, state: s.state, stateName: s.stateName, access: s.access, status: s.status });
    for (const t of tradeCenters.filter(x => x.advice === "staff")) list.push({ kind: "tcStaff", state: t.state, stateName: t.stateName, staffShare: t.staffShare, levels: t.levels });
    return { summary, states, tradeCenters, advice: list, builders, tradeCapacity: !!acc.tradeCapacity, tightAt: ACCESS_TIGHT };
  }

  // ---------- Rentabilitaet und Mangelstrafe je Gebaeude ----------
  /**
   * Finanzen deiner Gebaeude aus dem Save, je Gebaeudetyp zusammengefasst, dazu Gebaeude mit Mangelstrafe.
   * Gewinn = Gewinn nach Ruecklagen (pro Woche; bei Privatgebaeuden nie negativ, Verluste traegt die Kasse). Gebaeude ohne
   * Kasse sind Regierungsgebaeude: ihr negativer Gewinn sind die Kosten fuer den Staatshaushalt (Waren und Loehne).
   * Mangelstrafe x: Ausstoss = voller Ausstoss x (1 - x); verloren je Woche = Ausstoss x x / (1 - x), bewertet zum Marktpreis.
   */
  function profitability(model, economy) {
    const bs = (economy?.buildings || []).filter(b => b.profit !== null && b.profit !== undefined);
    if (!bs.length) return null;
    const price = g => economy.world?.goods?.[g]?.price ?? model.goods[g]?.cost ?? 0;
    const types = {}, shortages = [];
    for (const b of bs) {
      const pub = b.cash === null || b.cash === undefined;
      const e = (types[b.type] = types[b.type] || { type: b.type, public: pub, sites: 0, levels: 0, revenue: 0, cost: 0, profit: 0, cash: 0, short: 0, lost: 0, worst: null });
      e.sites++; e.levels += b.levels; e.revenue += b.revenue || 0; e.cost += b.cost || 0; e.profit += b.profit; e.cash += b.cash || 0;
      const perLevel = b.profit / Math.max(1, b.levels);
      if (!pub && (!e.worst || perLevel < e.worst.perLevel)) e.worst = { state: b.state, stateName: b.stateName, perLevel: Math.round(perLevel), cash: b.cash };
      if (b.shortage > 0 && b.shortage < 1) {
        const lost = Object.entries(b.output || {}).reduce((a, [g, v]) => a + v * b.shortage / (1 - b.shortage) * price(g), 0);
        e.short++; e.lost += lost;
        const inputs = Object.entries(b.input || {}).map(([g, v]) => ({ good: g, amount: v, priceRatio: model.goods[g]?.cost ? price(g) / model.goods[g].cost : null }))
          .sort((x, y) => (y.priceRatio ?? 0) - (x.priceRatio ?? 0));
        shortages.push({ type: b.type, state: b.state, stateName: b.stateName, levels: b.levels, shortage: b.shortage, lost: Math.round(lost), inputs });
      }
    }
    const rows = Object.values(types).map(e => ({ ...e, revenue: Math.round(e.revenue), cost: Math.round(e.cost), profit: Math.round(e.profit), cash: Math.round(e.cash),
      lost: Math.round(e.lost), perLevel: Math.round(e.profit / Math.max(1, e.levels)), margin: e.revenue > 0 ? e.profit / e.revenue : null,
      cashPerLevel: e.public ? null : Math.round(e.cash / Math.max(1, e.levels)) }));
    const priv = rows.filter(r => !r.public), pub = rows.filter(r => r.public);
    // Marge nur ueber Gebaeude mit Warenverkauf (Herrenhaeuser, Firmensitze, Finanzviertel leben von Beteiligungen)
    const summary = { profit: priv.reduce((a, r) => a + r.profit, 0), revenue: priv.reduce((a, r) => a + r.revenue, 0),
      salesProfit: priv.filter(r => r.revenue > 0).reduce((a, r) => a + r.profit, 0),
      publicCost: -pub.reduce((a, r) => a + Math.min(0, r.profit), 0), cash: priv.reduce((a, r) => a + r.cash, 0),
      noProfit: bs.filter(b => b.cash !== null && b.cash !== undefined && b.profit <= 0).length,
      shortages: shortages.length, lost: shortages.reduce((a, s) => a + s.lost, 0) };
    return { summary, rows, shortages: shortages.sort((a, b) => b.lost - a.lost) };
  }

  const api = { profitability, accessAdvice, priceParams, buySellRatio, ordersFromPrice, marketTrade, economyFlows, popDemandRaw, popCalibration, popDemand, deficitOf, balanceWithoutDeficitTargets, priceAfter, jobsPerLevel, siteOptions, bestSites, lawAllowed, lawBlockers, balance, upgrades, balancingPlan, primaryGood, measureCountryBonus, balanceMap, intermediateOf, residualOf };
  root.V3 = root.V3 || {};
  root.V3.economy = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
