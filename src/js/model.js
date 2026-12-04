/* Datenzugriff: Waren, Gebaeude, Produktionsverfahren (PM), Technologien.
   Reine Funktionen ohne DOM, damit sie auch unter Node getestet werden koennen. */
(function (root) {
  "use strict";

  function createModel(data) {
    const { goods, buildings, methods, techs } = data;

    /** Summe der Ein- und Ausgaenge einer PM-Auswahl, saldiert je Ware. */
    function combo(pms) {
      const flow = {};
      for (const pm of pms) {
        const m = methods[pm];
        for (const [g, v] of Object.entries(m.in)) flow[g] = (flow[g] || 0) - v;
        for (const [g, v] of Object.entries(m.out)) flow[g] = (flow[g] || 0) + v;
      }
      const input = {}, output = {};
      for (const [g, v] of Object.entries(flow)) {
        if (v > 1e-9) output[g] = v;
        else if (v < -1e-9) input[g] = -v;
      }
      return { input, output };
    }

    /** Prueft gegenseitige Voraussetzungen/Ausschluesse der Verfahren. */
    function valid(pms) {
      const active = new Set(pms);
      return pms.every(pm => {
        const m = methods[pm];
        return (!m.needsAny.length || m.needsAny.some(k => active.has(k))) && !m.blocks.some(k => active.has(k));
      });
    }

    function defaults(buildingId) {
      return buildings[buildingId].groups.map(g => g.default);
    }

    /** Liefert eine gueltige PM-Auswahl; ungueltige/fehlende Eintraege werden auf den Standard gesetzt. */
    function normalize(buildingId, pms) {
      const b = buildings[buildingId];
      const result = b.groups.map((g, i) => (pms && g.methods.includes(pms[i]) ? pms[i] : g.default));
      return valid(result) ? result : defaults(buildingId);
    }

    /** PM-Auswahl aus einer ungeordneten Liste (z. B. aus dem Spielstand) den Gruppen zuordnen. */
    function fromList(buildingId, list) {
      const set = new Set(list || []);
      return normalize(buildingId, buildings[buildingId].groups.map(g => g.methods.find(m => set.has(m)) || g.default));
    }

    function produces(pms, good) {
      return (combo(pms).output[good] || 0) > 0;
    }

    function allCombos(buildingId) {
      return buildings[buildingId].groups
        .reduce((acc, g) => acc.flatMap(c => g.methods.map(m => [...c, m])), [[]])
        .filter(valid);
    }

    /** Kleinste Aenderung an `pms`, damit das Gebaeude `good` erzeugt (oder null). */
    function ensureProduces(buildingId, pms, good) {
      const current = normalize(buildingId, pms);
      if (produces(current, good)) return current;
      let best = null, bestCost = Infinity;
      for (const c of allCombos(buildingId)) {
        if (!produces(c, good)) continue;
        const cost = c.reduce((n, pm, i) => n + (pm !== current[i] ? 1 : 0), 0);
        if (cost < bestCost) { best = c; bestCost = cost; }
      }
      return best;
    }

    /** Gebaeude, die eine Ware mit irgendeiner Verfahrenskombination herstellen koennen. */
    const producerIndex = {};
    const consumerIndex = {};
    for (const [bid, b] of Object.entries(buildings)) {
      for (const g of b.groups) {
        for (const pm of g.methods) {
          for (const good of Object.keys(methods[pm].out)) {
            (producerIndex[good] = producerIndex[good] || new Set()).add(bid);
          }
          for (const good of Object.keys(methods[pm].in)) {
            (consumerIndex[good] = consumerIndex[good] || new Set()).add(bid);
          }
        }
      }
    }
    // Nur Gebaeude, die die Ware tatsaechlich netto erzeugen koennen.
    const producers = {};
    for (const [good, set] of Object.entries(producerIndex)) {
      // nur baubare Gebaeude sind Quellen im Planer (Subsistenz, Goldfelder u. a. entstehen nicht durch Bau)
      producers[good] = [...set].filter(bid => buildings[bid].buildable !== false && ensureProduces(bid, null, good));
    }

    /** Standardquelle: bevorzugt Gebaeude, die mit der markierten Forschung schon baubar sind (Gebaeude + Standardverfahren);
        darunter das mit der hoechsten Menge im Standardverfahren. */
    function defaultSource(good, research) {
      const list = producers[good] || [];
      if (!list.length) return "market";
      const done = research && research.size ? research : null;
      const available = bid => !done || [...requiredTech(bid, defaults(bid))].every(t => done.has(t));
      const pool = list.filter(available).length ? list.filter(available) : list;
      let best = null, bestOut = 0;
      for (const bid of pool) {
        const out = combo(defaults(bid)).output[good] || 0;
        if (out > bestOut) { best = bid; bestOut = out; }
      }
      return best || pool[0];
    }

    /** Verwendungen einer Ware: je Gebaeude die Verfahren, die sie verbrauchen. */
    function usesOf(good) {
      const result = [];
      for (const bid of consumerIndex[good] || []) {
        const pms = [];
        for (const g of buildings[bid].groups) {
          for (const pm of g.methods) if (methods[pm].in[good]) pms.push(pm);
        }
        result.push({ building: bid, methods: pms });
      }
      return result;
    }

    /** Herstellungswege einer Ware: je Gebaeude die Verfahren, die sie ausgeben. */
    function makersOf(good) {
      return (producers[good] || []).map(bid => {
        const pms = [];
        for (const g of buildings[bid].groups) {
          for (const pm of g.methods) if (methods[pm].out[good]) pms.push(pm);
        }
        return { building: bid, methods: pms };
      });
    }

    /** Alle Voraussetzungen einer Technologie (transitiv). */
    function prerequisites(techId) {
      const seen = new Set();
      const stack = [...(techs[techId]?.requires || [])];
      while (stack.length) {
        const t = stack.pop();
        if (seen.has(t) || !techs[t]) continue;
        seen.add(t);
        stack.push(...techs[t].requires);
      }
      return seen;
    }

    /** Alle Technologien, die (transitiv) auf `techId` aufbauen. */
    const dependents = {};
    for (const [id, t] of Object.entries(techs)) {
      for (const r of t.requires) (dependents[r] = dependents[r] || []).push(id);
    }
    function successors(techId) {
      const seen = new Set();
      const stack = [...(dependents[techId] || [])];
      while (stack.length) {
        const t = stack.pop();
        if (seen.has(t)) continue;
        seen.add(t);
        stack.push(...(dependents[t] || []));
      }
      return seen;
    }

    /** Freischaltungen einer Technologie (Gebaeude und Verfahren mit Warenfluss). */
    const unlocks = {};
    for (const [bid, b] of Object.entries(buildings)) {
      for (const t of b.tech) (unlocks[t] = unlocks[t] || { buildings: [], methods: [] }).buildings.push(bid);
      for (const g of b.groups) {
        for (const pm of g.methods) {
          const m = methods[pm];
          if (!Object.keys(m.in).length && !Object.keys(m.out).length) continue;
          for (const t of m.tech) {
            const u = (unlocks[t] = unlocks[t] || { buildings: [], methods: [] });
            if (!u.methods.includes(pm)) u.methods.push(pm);
          }
        }
      }
    }

    function requiredTech(buildingId, pms) {
      const set = new Set(buildings[buildingId].tech);
      for (const pm of pms) methods[pm].tech.forEach(t => set.add(t));
      return set;
    }

    return {
      data, goods, buildings, methods, techs,
      combo, valid, defaults, normalize, fromList, produces, ensureProduces, allCombos,
      producers, defaultSource, usesOf, makersOf,
      prerequisites, successors, unlocks, requiredTech,
    };
  }

  const api = { createModel };
  root.V3 = root.V3 || {};
  root.V3.model = api;
  if (typeof module === "object" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
