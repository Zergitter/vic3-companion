/* Wirtschaft -> Bevoelkerung: Schichten und Berufe als Flowchart mit Aufstiegswegen und -voraussetzungen.
 * Schichten, Formeln und Texte stammen aus den Spieldateien (pop_types, social_classes, Lokalisierung), Arbeitskraefte
 * aus dem Spielstand, Stellen aus den Gebaeuden deines Landes (Stufen x Arbeitsplaetze der Verfahren). */
(function (root) {
  "use strict";
  const { h, iconSrc } = root.V3.ui;
  const { t, num, getLang } = root.V3.i18n;
  const NS = "http://www.w3.org/2000/svg";

  // Schicht je Beruf kommt aus den Spieldaten (pop_types: strata). Fest ist nur die Reihenfolge innerhalb einer Schicht,
  // so gewaehlt, dass sich die Aufstiegswege moeglichst wenig kreuzen; unbekannte Berufe (Mods) stehen alphabetisch dahinter.
  const LAYOUT = ["aristocrats", "capitalists", "farmers", "shopkeepers", "clergymen", "officers", "bureaucrats", "academics", "engineers",
    "peasants", "slaves", "laborers", "soldiers", "machinists", "clerks"];
  const STRATA = ["upper", "middle", "lower"];
  const rowsOf = popTypes => STRATA.map(st => [st, Object.keys(popTypes).filter(k => popTypes[k].strata === st)
    .sort((a, b) => ((LAYOUT.indexOf(a) + 1 || 99) - (LAYOUT.indexOf(b) + 1 || 99)) || a.localeCompare(b))]);
  const W = 1200, BW = 150, BH = 100, ROW_Y = { upper: 46, middle: 258, lower: 470 }, H = 630;

  function s(tag, attrs, ...kids) {
    const el = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v !== null && v !== undefined && v !== false) el.setAttribute(k, v);
    for (const c of kids.flat(Infinity)) if (c !== null && c !== undefined && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
    return el;
  }

  root.V3.population = function createPopulation(app) {
    const { model } = app;
    let selected = null;
    const P = () => model.data.popTypes || {};
    const nameOf = k => { const p = P()[k]; return p ? (getLang() === "en" ? p.en : p.de) : k; };
    const dec = x => num(x, x % 1 ? 2 : 0).replace(/^-/, "−");
    // Subsistenz: Berufe, die nie arbeitslos werden (pop_types: unemployment = no, im Spiel die Kleinbauern). Sie arbeiten auf
    // Subsistenzhoefen, deren "Stellen" (je Stufe Ackerland) keine offenen Stellen sind.
    const subsistence = () => Object.keys(P()).filter(k => P()[k].unemployment === false);
    const short = v => (v >= 1e6 ? num(v / 1e6, v >= 1e7 ? 1 : 2) + " " + t("unitM") : v >= 1e3 ? num(v / 1e3, v >= 1e4 ? 0 : 1) + " " + t("unitK") : num(v, 0));

    /** Stellen je Beruf: Stufen x Arbeitsplaetze der genutzten Verfahren, ueber alle Gebaeude deines Landes. */
    function jobsOf(data) {
      const out = {};
      for (const b of data.buildings || []) for (const pm of b.pms || []) {
        for (const [pt, n] of Object.entries(model.methods[pm]?.jobs || {})) out[pt] = (out[pt] || 0) + n * (b.levels || 0);
      }
      return out;
    }

    /** Formel lesbar machen: Platzhalter durch Begriffe, Dezimalpunkt je Sprache. */
    function formula(f) {
      if (!f) return null;
      const de = getLang() !== "en";
      return f.replace(/\{literacy\}/g, t("popLiteracy")).replace(/\{wealth\}/g, t("popWealth"))
        .replace(/\d+\.\d+/g, x => (de ? x.replace(".", ",") : x));
    }
    function atom(a) {
      if (a.or) return a.or.map(atom).join(" " + t("popOr") + " ");
      if (a.var === "literacy") return t("popLiteracy") + " " + a.op.replace(">=", "≥") + " " + num(a.value * 100, 0) + " %";
      if (a.var === "wealth") return t("popWealth") + " " + a.op.replace(">=", "≥") + " " + dec(a.value);
      if (a.popType) return nameOf(a.popType);
      if (a.acceptedCulture) return t("popAcceptedCulture");
      return a.raw || "?";
    }

    function edges() {
      const out = [];
      for (const [target, p] of Object.entries(P())) for (const [src, f] of Object.entries(p.qual?.favored || {})) out.push({ src, target, f });
      // Ohne Qualifikation: Gebaeude stellen Subsistenz-Berufe (Kleinbauern) als Standardberuf (Arbeiter) ein (can_always_hire)
      const dflt = model.data.defines?.defaultPopType;
      if (P()[dflt]?.canAlwaysHire) for (const src of subsistence()) out.push({ src, target: dflt, f: null, hire: true });
      return out;
    }
    /** Herkunft ohne Qualifikation (Spieldateien: can_always_hire, unemployment_wealth, DEFAULT_POP_TYPE). */
    function origins(k) {
      const p = P()[k], out = [];
      if (!p) return out;
      if (p.wageWeight === 0) return [t("popOriginSlaves")]; // unbezahlt (Sklaven): entstehen nicht durch Einstellung
      if (p.canAlwaysHire) out.push(root.V3.i18n.STRINGS["popOriginHire_" + k] ? t("popOriginHire_" + k) : t("popOriginHire"));
      if (p.unemploymentWealth) out.push(t("popOriginDemotion", { w: dec(p.unemploymentWealth) }));
      if (model.data.defines?.defaultPopType === k) out.push(t("popOriginDefault"));
      return out;
    }

    function chart(data, wf, jobs) {
      const pos = {};
      const rows = rowsOf(P());
      for (const [stratum, list] of rows) {
        const gap = (W - list.length * BW) / (list.length + 1);
        list.forEach((k, i) => { pos[k] = { x: gap + i * (BW + gap), y: ROW_Y[stratum], stratum }; });
      }
      const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, class: "pop-chart", role: "group", "aria-label": t("popChartLabel") });
      svg.append(s("defs", {},
        ["normal", "hi"].map(id => s("marker", { id: "pop-arrow-" + id, viewBox: "0 0 10 10", refX: 9, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" },
          s("path", { d: "M0,0 L10,5 L0,10 z", class: "arrow " + id })))));
      // Schicht-Baender
      for (const [stratum] of rows) {
        const y = ROW_Y[stratum];
        svg.append(s("rect", { x: 4, y: y - 34, width: W - 8, height: BH + 52, rx: 8, class: "band band-" + stratum }));
        svg.append(s("text", { x: 16, y: y - 14, class: "band-label" }, t("strata_" + stratum)));
      }
      // Aufstiegswege: Herkunft -> Ziel; Anschluesse auf der Kastenkante verteilt
      const list = edges().filter(e => pos[e.src] && pos[e.target]);
      const ports = {};
      const side = (k, which) => (ports[k + which] = ports[k + which] || []);
      for (const e of list) {
        const a = pos[e.src], b = pos[e.target];
        e.kind = a.y === b.y ? "same" : a.y > b.y ? "up" : "down";
        const sa = e.kind === "same" ? "bottom" : e.kind === "up" ? "top" : "bottom";
        const sb = e.kind === "same" ? "bottom" : e.kind === "up" ? "bottom" : "top";
        side(e.src, sa).push(e); side(e.target, sb).push(e);
        e.sa = sa; e.sb = sb;
      }
      const portX = (k, which, e) => {
        const arr = side(k, which).slice().sort((x, y) => (pos[x.src === k ? x.target : x.src].x) - (pos[y.src === k ? y.target : y.src].x));
        const i = arr.indexOf(e), n = arr.length;
        return pos[k].x + BW * (0.2 + 0.6 * (n === 1 ? 0.5 : i / (n - 1)));
      };
      const g = s("g", { class: "pop-edges" });
      for (const e of list) {
        const a = pos[e.src], b = pos[e.target];
        const x1 = portX(e.src, e.sa, e), x2 = portX(e.target, e.sb, e);
        const y1 = e.sa === "top" ? a.y : a.y + BH, y2 = e.sb === "top" ? b.y : b.y + BH;
        let d;
        if (e.kind === "same") { const dip = 26 + Math.abs(x2 - x1) * 0.06; d = `M${x1},${y1} C${x1},${y1 + dip} ${x2},${y2 + dip} ${x2},${y2 + 2}`; }
        else { const my = (y1 + y2) / 2; d = `M${x1},${y1} C${x1},${my} ${x2},${my} ${x2},${y2 + (e.sb === "bottom" ? 2 : -2)}`; }
        const on = selected && (e.src === selected || e.target === selected);
        const path = s("path", { d, class: "edge" + (e.hire ? " hire" : "") + (on ? " hi" : "") + (selected && !on ? " dim" : ""), "marker-end": "url(#pop-arrow-" + (on ? "hi" : "normal") + ")",
          "data-edge": e.src + ">" + e.target });
        path.append(s("title", {}, nameOf(e.src) + " → " + nameOf(e.target) + ": " + (e.hire ? t("popHireEdge") : "×" + dec(e.f))));
        g.append(path);
        if (on) {
          const label = e.hire ? t("popHireEdge") : "×" + dec(e.f), tw = e.hire ? 8 + label.length * 6.4 : 32;
          const lx = (x1 + x2) / 2, ly = e.kind === "same" ? y1 + 22 + Math.abs(x2 - x1) * 0.045 : (y1 + y2) / 2;
          g.append(s("rect", { x: lx - tw / 2, y: ly - 10, width: tw, height: 18, rx: 4, class: "edge-tag" }));
          g.append(s("text", { x: lx, y: ly + 3, "text-anchor": "middle", class: "edge-label" }, label));
        }
      }
      svg.append(g);
      // Abstieg: Arbeitslose aller Berufe mit niedrigem Wohlstand wechseln in diesen Beruf (gestrichelter Pfeil von oben)
      for (const [k, p] of Object.entries(pos)) {
        const uw = P()[k]?.unemploymentWealth;
        if (!uw) continue;
        const cx = p.x + BW * 0.5, on = selected === k;
        const label = t("popDemotionMark", { w: dec(uw) }), tw = 12 + label.length * 6.2;
        svg.append(s("path", { d: `M${cx},${p.y - 40} L${cx},${p.y - 2}`, class: "edge hire" + (on ? " hi" : "") + (selected && !on ? " dim" : ""),
          "marker-end": "url(#pop-arrow-" + (on ? "hi" : "normal") + ")" }, s("title", {}, t("popOriginDemotion", { w: dec(uw) }))));
        svg.append(s("rect", { x: cx - tw / 2, y: p.y - 58, width: tw, height: 18, rx: 4, class: "edge-tag demote" + (on ? " on" : "") }));
        svg.append(s("text", { x: cx, y: p.y - 45, "text-anchor": "middle", class: "edge-label" }, label));
      }
      // Kaesten je Beruf
      for (const [k, p] of Object.entries(pos)) {
        const w = wf[k] || 0, j = jobs[k] || 0;
        const qual = P()[k]?.qual;
        const box = s("g", { class: "pop-box" + (k === selected ? " sel" : ""), tabindex: 0, role: "button", "data-pop": k,
          "aria-pressed": String(k === selected), "aria-label": nameOf(k) });
        box.append(s("rect", { x: p.x, y: p.y, width: BW, height: BH, rx: 6, class: "box" }));
        const ic = P()[k]?.icon;
        if (ic) box.append(s("image", { href: iconSrc(ic), x: p.x + 8, y: p.y + 7, width: 30, height: 30 }));
        const nm = nameOf(k);
        box.append(s("text", { x: p.x + (ic ? 44 : 10), y: p.y + 27, class: "box-title" + (nm.length > 12 ? " long" : "") }, nm));
        box.append(s("text", { x: p.x + 10, y: p.y + 56, class: "box-line" }, t("popWorkforceShort") + " " + short(w)));
        const sub = subsistence().includes(k);
        box.append(s("text", { x: p.x + 10, y: p.y + 73, class: "box-line" }, sub ? t("popSubsistence") : t("popJobsShort") + " " + short(j)));
        const gap = j - w;
        if (!sub && j > 0 && gap > Math.max(500, j * 0.05)) box.append(s("text", { x: p.x + 10, y: p.y + 91, class: "box-line warn" }, t("popMissing", { n: short(gap) })));
        else if (!qual) box.append(s("text", { x: p.x + 10, y: p.y + 91, class: "box-line muted" }, t("popNoQual")));
        box.append(s("title", {}, nameOf(k)));
        const pick = () => { selected = selected === k ? null : k; app.rerender(); };
        box.addEventListener("click", pick);
        box.addEventListener("keydown", ev => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pick(); } });
        svg.append(box);
      }
      return h("div", { class: "pop-chart-wrap" }, svg);
    }

    function details(k, wf, jobs, data) {
      const p = P()[k];
      if (!p) return h("p", { class: "muted" }, t("popPick"));
      const lang = getLang();
      const q = p.qual;
      const into = edges().filter(e => e.src === k);
      const row = (label, ...v) => h("div", { class: "kv" }, h("span", { class: "muted" }, label), h("span", {}, ...v));
      const desc = lang === "en" ? p.descEn : p.descDe;
      return h("div", { class: "pop-detail" },
        h("div", { class: "pop-detail-head" }, p.icon ? h("img", { class: "pop-icon", src: iconSrc(p.icon), alt: "" }) : null, h("h2", {}, nameOf(k)), h("span", { class: "pill" }, t("strata_" + p.strata))),
        desc ? h("p", {}, desc) : null,
        h("div", { class: "pop-grid" },
          h("div", {},
            h("h3", {}, t("popRequirements")),
            q ? [
              row(t("popRequires"), q.requires.length ? q.requires.map(atom).join(" · ") : t("popNone")),
              row(t("popFormula"), h("code", {}, formula(q.formula) || "–")),
              q.decay !== null && q.decay !== undefined ? row(t("popDecay"), t("popDecayText", { v: dec(q.decay) })) : null,
              Object.keys(q.favored).length ? row(t("popFavored"), Object.entries(q.favored).sort((a, b) => b[1] - a[1])
                .map(([src, f]) => h("button", { type: "button", class: "chip-btn", "data-key": "pop-go-" + src, onclick: () => { selected = src; app.rerender(); } }, nameOf(src) + " ×" + dec(f)))) : null,
              q.factors.length ? row(t("popFactors"), h("ul", { class: "plain" }, q.factors.map(f => h("li", {}, "×" + dec(f.factor) + " " + ((lang === "en" ? f.en : f.de) || f.key))))) : null,
              q.serfs !== null && q.serfs !== undefined ? row(t("popSerfs"), "×" + dec(q.serfs)) : null,
              h("p", { class: "muted small" }, t("popQualNote")),
            ] : h("p", {}, t("popAlways")),
            origins(k).length ? row(t("popOrigin"), h("ul", { class: "plain" }, origins(k).map(x => h("li", {}, x)))) : null,
            into.length ? row(t("popLeadsTo"), into.map(e => h("button", { type: "button", class: "chip-btn", "data-key": "pop-go-" + e.target,
              onclick: () => { selected = e.target; app.rerender(); } }, nameOf(e.target) + " " + (e.hire ? "(" + t("popHireEdge") + ")" : "×" + dec(e.f))))) : null),
          h("div", {},
            h("h3", {}, t("popInCountry")),
            row(t("popWorkforce"), num(wf[k] || 0, 0)),
            data.popTypes?.[k] ? row(t("popEmployed"), num(data.popTypes[k].employed || 0, 0)) : null,
            data.popTypes?.[k] && (wf[k] || 0) > (data.popTypes[k].employed || 0) ? row(t("popUnemployed"), num((wf[k] || 0) - (data.popTypes[k].employed || 0), 0)) : null,
            q && data.popTypes?.[k]?.qualified !== undefined ? [row(t("popQualified"), num(data.popTypes[k].qualified, 0)),
              h("p", { class: "muted small" }, t("popQualifiedNote"))] : null,
            data.popTypes?.[k] ? row(t("popSize"), num(data.popTypes[k].size || 0, 0)) : null,
            subsistence().includes(k) ? row(t("popJobs"), t("popSubsistence")) : row(t("popJobs"), num(jobs[k] || 0, 0)),
            h("h3", {}, t("popTraits")),
            row(t("popWageWeight"), dec(p.wageWeight)),
            p.literacyTarget ? row(t("popLiteracyTarget"), num(p.literacyTarget * 100, 0) + " %") : null,
            p.educationAccess ? row(t("popEducation"), num(p.educationAccess * 100, 0) + " %") : null,
            p.consumptionMult !== 1 ? row(t("popConsumption"), num(p.consumptionMult * 100, 0) + " %") : null,
            p.workingAdultRatio ? row(t("popWorkingAdults"), num(p.workingAdultRatio * 100, 0) + " %") : null)));
    }

    function render(data) {
      if (!Object.keys(P()).length) return h("p", { class: "muted" }, t("popNoData"));
      const wf = Object.fromEntries(Object.entries(data.popTypes || {}).map(([k, v]) => [k, v.workforce || 0]));
      const jobs = jobsOf(data);
      return h("div", {},
        h("p", { class: "muted small basis" }, t("popIntro")),
        data.popTypes ? null : h("p", { class: "muted small" }, t("popReload")),
        h("section", { class: "card" }, chart(data, wf, jobs),
          h("p", { class: "muted small" }, t("popLegend"))),
        h("section", { class: "card" }, details(selected, wf, jobs, data)));
    }

    return { render };
  };

  /** Seite "Bevoelkerung" (eigener Hauptbereich): Kopf mit Land und Save, darunter der Flowchart. */
  root.V3.views = root.V3.views || {};
  root.V3.views.population = function (app) {
    const pop = root.V3.population(app);
    return { render: () => root.V3.savePage(app, t("popTitle"), "population-view", data => pop.render(data)) };
  };

  /** Gemeinsamer Seitenrahmen fuer Ansichten aus dem Spielstand: Titel, Land und Datum, ohne Save ein Hinweis. */
  root.V3.savePage = function (app, title, cls, body) {
    const { model, store } = app;
    const data = store.profile.economy;
    const c = data && model.data.countries[data.country];
    const head = h("div", { class: "page-head" }, h("h1", {}, title),
      data ? h("p", {}, h("b", {}, c ? (getLang() === "en" ? c.en : c.de) : data.country || ""), " · " + t("ecoFromSave", { date: data.date || "?" })) : null);
    if (!data) return h("div", { class: cls }, head, h("section", { class: "card empty-card" }, h("p", {}, t("saveEmpty")),
      h("a", { class: "button primary", href: "#/spiele" }, t("ecoToGames"))));
    return h("div", { class: cls }, head, body(data));
  };
})(window);
