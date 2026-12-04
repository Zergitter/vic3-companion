/* Ansicht "Forschung": Epochen-Spalten, Klick markiert als erforscht (mit Voraussetzungen), Epochen-Haekchen. */
(function (root) {
  "use strict";
  const { h, icon, goodChip, techChip, confirmButton } = root.V3.ui;
  const { t, n, num, pct } = root.V3.i18n;
  const ERA_ROMAN = ["", "I", "II", "III", "IV", "V"];
  const CATS = [["production", "catProduction"], ["military", "catMilitary"], ["society", "catSociety"]];

  function createResearchView(app) {
    const { model, store } = app;
    let onlyRelevant = true;
    let category = "production";
    let selected = null;
    let lastParam;

    function visible() {
      return Object.keys(model.techs).filter(id => {
        const tc = model.techs[id];
        return tc.category === category && (!onlyRelevant || tc.relevant);
      });
    }

    function mark(ids, on) {
      const set = new Set(store.profile.research);
      for (const id of ids) {
        if (on) { set.add(id); model.prerequisites(id).forEach(p => set.add(p)); }
        else { set.delete(id); model.successors(id).forEach(s => set.delete(s)); }
      }
      store.setResearch([...set]);
    }

    function detail(id) {
      if (!id || !Object.hasOwn(model.techs, id)) return h("aside", { class: "card tech-detail" }, h("p", { class: "muted" }, t("pickTech")));
      const tc = model.techs[id];
      const done = store.profile.research.includes(id);
      const unl = model.unlocks[id] || { buildings: [], methods: [] };
      const effects = Object.entries(tc.effects).filter(([k]) => model.data.modifiers[k]);
      const leads = Object.keys(model.techs).filter(x => model.techs[x].requires.includes(id));
      return h("aside", { class: "card tech-detail" },
        h("header", {}, icon(tc.icon, 56), h("div", {},
          h("small", { class: "eyebrow" }, t(CATS.find(c => c[0] === tc.category)?.[1] || "catProduction") + " · " + t("era") + " " + ERA_ROMAN[tc.era]),
          h("h2", {}, n(tc)))),
        h("button", { type: "button", class: done ? "ghost" : "primary", "data-key": "detail-toggle",
          onclick: () => mark([id], !done) }, done ? "✓ " + t("researched") + " · " + t("unmark") : t("markResearched")),
        tc.requires.length ? [h("h4", {}, t("requires")), h("div", { class: "chips" }, tc.requires.map(r => techChip(model, r, { done: store.profile.research.includes(r) })))] : null,
        effects.length ? [h("h4", {}, t("effects")), h("ul", { class: "plain" }, effects.map(([k, v]) =>
          h("li", {}, n(model.data.modifiers[k]) + ": " + (model.data.modifiers[k].percent ? pct(v) : (v > 0 ? "+" : "") + num(v)))))] : null,
        unl.buildings.length || unl.methods.length ? [h("h4", {}, t("unlocks")), h("ul", { class: "plain" },
          unl.buildings.map(b => h("li", {}, icon(model.buildings[b].icon, 20), " ", n(model.buildings[b]))),
          unl.methods.map(pm => {
            const outs = Object.keys(model.methods[pm].out);
            return h("li", {}, n(model.methods[pm]), outs.length ? h("span", { class: "muted" }, " → " + outs.map(g => n(model.goods[g])).join(", ")) : null);
          }))] : null,
        leads.length ? [h("h4", {}, t("leadsTo")), h("div", { class: "chips" }, leads.map(r => techChip(model, r, { done: store.profile.research.includes(r) })))] : null);
    }

    return {
      render(params) {
        // Link auf eine Technologie nur beim Wechsel der Adresse anwenden, danach gelten die Klicks in der Ansicht
        if (params[0] !== lastParam) {
          lastParam = params[0];
          if (params[0] && Object.hasOwn(model.techs, params[0])) {
            selected = params[0];
            category = model.techs[selected].category;
            if (!model.techs[selected].relevant) onlyRelevant = false;
          }
        }
        const research = new Set(store.profile.research);
        const ids = visible();
        const relevantTotal = Object.values(model.techs).filter(x => !onlyRelevant || x.relevant).length;
        const doneTotal = Object.keys(model.techs).filter(x => research.has(x) && (!onlyRelevant || model.techs[x].relevant)).length;
        const eras = [1, 2, 3, 4, 5].map(era => {
          const col = ids.filter(id => model.techs[id].era === era).sort((a, b) => n(model.techs[a]).localeCompare(n(model.techs[b])));
          if (!col.length) return null;
          const done = col.filter(id => research.has(id)).length;
          const all = done === col.length;
          return h("section", { class: "era" },
            h("header", {},
              h("label", { class: "check" },
                h("input", { type: "checkbox", checked: all, "data-key": "era-" + era,
                  indeterminate: done > 0 && !all, onchange: e => mark(col, e.target.checked) }),
                h("span", {}, t("era") + " " + ERA_ROMAN[era])),
              h("small", { class: "muted" }, done + "/" + col.length)),
            col.map(id => {
              const tc = model.techs[id];
              const isDone = research.has(id);
              return h("button", { type: "button", class: "tech" + (isDone ? " done" : "") + (id === selected ? " selected" : ""),
                "aria-pressed": String(isDone), "data-key": "tech-" + id, title: n(tc),
                onclick: () => { selected = id; mark([id], !isDone); } },
                icon(tc.icon, 28), h("span", {}, n(tc)), h("span", { class: "tick", "aria-hidden": "true" }, isDone ? "✓" : ""));
            }));
        });
        return h("div", { class: "research-view" },
          h("div", { class: "research-bar" },
            h("h1", {}, t("researchTitle")),
            h("div", { class: "seg", role: "group" }, CATS.map(([id, label]) => h("button", {
              type: "button", class: category === id ? "on" : null, "aria-pressed": String(category === id), "data-key": "cat-" + id,
              onclick: () => { category = id; app.rerender(); } }, t(label)))),
            h("label", { class: "check" }, h("input", { type: "checkbox", checked: onlyRelevant, "data-key": "only-relevant",
              onchange: e => { onlyRelevant = e.target.checked; app.rerender(); } }), t("onlyRelevant")),
            h("span", { class: "pill" }, t("researchedCount", { n: doneTotal, total: relevantTotal })),
            confirmButton(t("reset"), t("confirmReset"), () => store.setResearch([]))),
          h("p", { class: "muted intro" }, t("researchIntro")),
          h("div", { class: "research-body" }, h("div", { class: "eras" }, eras), detail(selected)));
      },
    };
  }

  root.V3.views = root.V3.views || {};
  root.V3.views.research = createResearchView;
})(window);
