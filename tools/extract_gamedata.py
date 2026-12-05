"""Erzeugt data/gamedata.json direkt aus einer Victoria-3-Installation (fuer neue Spielversionen).

    python tools/extract_gamedata.py "C:/Program Files (x86)/Steam/steamapps/common/Victoria 3/game" --version 1.16

Liest common/goods, common/buildings, common/production_method_groups, common/production_methods,
common/technology/technologies, common/laws, common/country_definitions sowie die deutsche und englische
Lokalisierung; ausserdem (falls vorhanden, auch aus weiteren Ordnern) map_data/state_regions, common/state_traits,
common/building_groups und common/defines.
Symbole und Laenderliste werden aus der vorhandenen data/gamedata.json uebernommen (neue Waren erhalten
kein Symbol, bis man es nachliefert).

STATUS: Gegen ein Datei-Abbild im Paradox-Format getestet (tests/test_extract.py) und mit den echten Dateien
von 1.15.3 gelaufen. Bei neuen Versionen die Ausgabe (Zaehler am Ende) mit dem bisherigen Stand vergleichen.
Nur Python-Standardbibliothek.
"""
import argparse
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
# Ein Durchlauf: zuerst Zeichenketten (duerfen # enthalten), dann Kommentare, Klammern, Operatoren, Woerter
TOKEN = re.compile(r'"(?:\\.|[^"\\])*"|#[^\n]*|[{}]|[<>!?=]=|[<>=]|[^\s{}="#<>!?]+')
OPERATORS = ("=", "?=", "<=", ">=", "<", ">", "!=", "==")


# ---------- Paradox-Skript ----------
def tokenize(text):
    out = []
    for t in TOKEN.findall(text):
        if t.startswith("#"):
            continue
        out.append(t[1:-1].replace('\\"', '"') if t.startswith('"') else t)
    return out


def parse(text):
    """Liefert eine Liste von (Schluessel, Wert)-Paaren; Bloecke werden zu Listen, lose Werte zu (None, Wert)."""
    tokens = tokenize(text)
    pos = 0

    def block():
        nonlocal pos
        items = []
        while pos < len(tokens):
            tok = tokens[pos]
            if tok == "}":
                pos += 1
                return items
            if tok == "{":
                pos += 1
                items.append((None, block()))
                continue
            if pos + 1 < len(tokens) and tokens[pos + 1] in OPERATORS:
                op = tokens[pos + 1]
                if op in ("<", ">", "<=", ">=", "!=", "=="):
                    tok += op  # Vergleich im Schluessel behalten (z. B. "wealth>="), "=" und "?=" bleiben unsichtbar
                pos += 2
                if tokens[pos] == "{":
                    pos += 1
                    items.append((tok, block()))
                else:
                    items.append((tok, tokens[pos]))
                    pos += 1
            else:
                items.append((None, tok))
                pos += 1
        return items

    return block()


def get(items, key, default=None):
    for k, v in items:
        if k == key:
            return v
    return default


def values(items):
    return [v for k, v in (items or []) if k is None and isinstance(v, str)]


def read_folder(folder):
    entries = {}
    for path in sorted(Path(folder).glob("*.txt")):
        for key, value in parse(path.read_text(encoding="utf-8-sig")):
            if key and isinstance(value, list):
                entries[key] = value
    return entries


def localization(game, lang):
    table = {}
    for path in (game / "localization" / lang).rglob("*.yml"):
        for m in re.finditer(r'^\s*([\w.\-]+):\d*\s+"(.*)"\s*(?:#.*)?$', path.read_text(encoding="utf-8-sig"), re.M):
            table[m[1]] = m[2].replace('\\"', '"')

    # Verweise wie "$slave_exploitation$" aufloesen (mehrstufig), Formatierungen wie #b ... #! entfernen
    def resolve(text, depth=0):
        if depth > 5:
            return text
        text = re.sub(r"\$(\w+)\$", lambda m: resolve(table[m[1]], depth + 1) if m[1] in table else m[0], text)
        return re.sub(r"#\w+\s|#!", "", text)
    return {k: resolve(v) for k, v in table.items()}


def country_color(body):
    """Farbe eines country_definitions-Eintrags als [r, g, b] oder None."""
    for i, (k, v) in enumerate(body):
        if k != "color":
            continue
        kind, block = "rgb", v
        if isinstance(v, str) and i + 1 < len(body) and body[i + 1][0] is None:
            kind, block = v, body[i + 1][1]
        if not isinstance(block, list):
            return None
        nums = [float(x) for x in values(block)][:3]
        if len(nums) < 3:
            return None
        if kind in ("hsv", "hsv360"):
            import colorsys
            h, s, val = nums if kind == "hsv" else (nums[0] / 360, nums[1] / 100, nums[2] / 100)
            return [round(c * 255) for c in colorsys.hsv_to_rgb(h, s, val)]
        if all(x <= 1 for x in nums) and any(x != int(x) for x in nums):
            return [round(x * 255) for x in nums]
        return [round(x) for x in nums]
    return None


# ---------- Auswertung ----------
def extract(game, version, previous):
    common = game / "common"
    en, de = localization(game, "english"), localization(game, "german")

    def names(key, old=None):
        """Namen aus der Lokalisierung; fehlt sie (Datei nicht mitgeliefert), bisherige Namen behalten."""
        old = old or {}
        e = en.get(key) or old.get("en") or key
        return {"en": e, "de": de.get(key) or old.get("de") or e}

    goods_raw = read_folder(common / "goods")
    pm_raw = read_folder(common / "production_methods")
    pmg_raw = read_folder(common / "production_method_groups")
    buildings_raw = read_folder(common / "buildings")
    tech_raw = read_folder(common / "technology" / "technologies")

    goods = {}
    for key, body in goods_raw.items():
        old = previous.get("goods", {}).get(key, {})
        category = get(body, "category", "")
        group = old.get("group") or ("military" if category == "military" else "industry")
        goods[key] = {**names(key, old), "group": group, "category": category, "cost": float(get(body, "cost", 0) or 0),
                      # Menge je Einheit Handelskapazitaet (Handel der Handelszentren steht im Save in diesen Einheiten)
                      **({"tradedQuantity": float(get(body, "traded_quantity"))} if get(body, "traded_quantity") else {}),
                      **({"icon": old["icon"]} if "icon" in old else {})}
    # Bauleistung ist im Spiel ein Landesmodifikator, keine Ware – fuer den Planer als Pseudo-Ware "construction" fuehren
    if "construction" in previous.get("goods", {}):
        goods["construction"] = previous["goods"]["construction"]

    flow_key = re.compile(r"^goods_(input|output)_(\w+)_add$")
    methods = {}
    for key, body in pm_raw.items():
        inp, out, jobs = {}, {}, {}
        for scope in ("workforce_scaled", "level_scaled", "unscaled"):
            for mk, mv in get(get(body, "building_modifiers", []), scope, []) or []:
                m = flow_key.match(mk or "")
                if m and m[2] in goods:
                    (inp if m[1] == "input" else out)[m[2]] = float(mv)
                j = re.match(r"^building_employment_(\w+)_add$", mk or "")
                if j and scope == "level_scaled":
                    jobs[j[1]] = float(mv)
        for mk, mv in get(get(body, "country_modifiers", []), "workforce_scaled", []) or []:
            if mk == "country_construction_add" and "construction" in goods:
                out["construction"] = float(mv)
        # Handelszentren: Verfahren aendern die gehandelte Menge je Kapazitaet im Staat (state_trade_quantity_mult)
        def state_mod(name):
            return sum(float(mv) for scope in ("unscaled", "workforce_scaled", "level_scaled")
                       for mk, mv in get(get(body, "state_modifiers", []), scope, []) or [] if mk == name)
        trade_mult = state_mod("state_trade_quantity_mult")
        # Eisenbahn und Hafen: Infrastruktur je voll besetzter Stufe; Handelszentrum: Handelskapazitaet je voll besetzter Stufe
        # (im Spiel workforce_scaled, also x Besetzung)
        infra, capacity = state_mod("state_infrastructure_add"), state_mod("state_trade_capacity_add")
        methods[key] = {**names(key, previous.get("methods", {}).get(key)), "in": inp, "out": out, "jobs": jobs,
                        **({"tradeQuantityMult": trade_mult} if trade_mult else {}),
                        **({"infra": infra} if infra else {}), **({"tradeCapacity": capacity} if capacity else {}),
                        "tech": values(get(body, "unlocking_technologies")),
                        "needsAny": values(get(body, "unlocking_production_methods")),
                        "blocks": values(get(body, "disallowing_production_methods")),
                        "principles": values(get(body, "unlocking_principles")),
                        "laws": values(get(body, "unlocking_laws")),
                        "blockingLaws": values(get(body, "disallowing_laws"))}

    # Skaleneffekt je Gebaeudegruppe (common/building_groups): economy_of_scale = yes/no, an Untergruppen vererbt;
    # laut Spiel nur fuer Nicht-Subsistenzgebaeude (am Save geprueft: Subsistenzhoefe haben keinen Skaleneffekt)
    groups_raw = read_folder(common / "building_groups") if (common / "building_groups").exists() else None

    def group_chain(g):
        seen = []
        while g and g not in seen and groups_raw is not None:
            seen.append(g)
            g = get(groups_raw.get(g, []), "parent_group")
        return seen

    def inherited(g, key):
        """Erster Wert von key entlang der Gruppenkette (eigene Gruppe vor Obergruppe)."""
        for x in group_chain(g):
            v = get(groups_raw.get(x, []), key)
            if v is not None:
                return v
        return None

    def subsistence(g):
        return any(get(groups_raw.get(x, []), "is_subsistence") == "yes" for x in group_chain(g))

    def has_scale(g):
        return not subsistence(g) and inherited(g, "economy_of_scale") == "yes"

    buildings = {}
    for key, body in buildings_raw.items():
        if get(body, "unique") == "yes":
            continue  # Monumente
        groups = []
        for pmg in values(get(body, "production_method_groups")):
            pms = [pm for pm in values(get(pmg_raw.get(pmg, []), "production_methods")) if pm in methods]
            if pms:
                old_g = next((g for g in previous.get("buildings", {}).get(key, {}).get("groups", []) if g.get("methods") == pms), None)
                groups.append({**names(pmg, old_g), "methods": pms, "default": pms[0]})
        produces = any(methods[pm]["out"] for g in groups for pm in g["methods"])
        if not produces:
            continue  # Regierung, Militaer, Kolonien u. a. ohne Warenausstoss
        old = previous.get("buildings", {}).get(key, {})
        buildings[key] = {**names(key, old), "tech": values(get(body, "unlocking_technologies")), "groups": groups,
                          "scale": has_scale(get(body, "building_group", "")) if groups_raw is not None else old.get("scale", True),
                          "group": get(body, "building_group", ""),
                          # Subsistenzbetriebe, Goldfelder u. a. entstehen nicht durch Bau -> keine Quelle im Planer
                          **({"buildable": False} if get(body, "buildable") == "no" else {}),
                          # nur in Kuestenstaaten (Haefen: port = yes bzw. potential = { is_coastal = yes })
                          **({"coastal": True} if get(body, "port") == "yes" or get(get(body, "potential", []) or [], "is_coastal") == "yes" else {}),
                          **({"icon": old["icon"]} if "icon" in old else {})}

    # Infrastrukturbedarf je Stufe fuer ALLE Gebaeudetypen (Gruppe, vererbt), auch ohne Warenausstoss (Kasernen, Haefen u. a.).
    # Subsistenzbetriebe belasten die Infrastruktur nicht (am Klartext-Save 1.15.3 geprueft). Dient dem Save-Leser zum
    # Erkennen des Bedarfsfelds je Staat (Marktzugang = Infrastruktur / Bedarf).
    infra_usage = previous.get("infraUsage", {})
    if groups_raw is not None:
        infra_usage = {}
        for key, body in buildings_raw.items():
            g = get(body, "building_group", "")
            v = num(inherited(g, "infrastructure_usage_per_level"))
            if v and not subsistence(g):
                infra_usage[key] = v

    techs = {}
    relevant_effect = re.compile(r"(_throughput_(add|mult)$|^goods_(input|output)_.+_(add|mult)$|^building_economy_of_scale_level_cap_add$)")
    unlocking = {t for b in buildings.values() for t in b["tech"]}
    unlocking |= {t for m in methods.values() if m["in"] or m["out"] for t in m["tech"]}
    for key, body in tech_raw.items():
        effects = {k: float(v) for k, v in get(body, "modifier", []) or [] if k and isinstance(v, str) and re.fullmatch(r"-?[\d.]+", v)}
        old = previous.get("techs", {}).get(key, {})
        techs[key] = {**names(key, old), "era": int(str(get(body, "era", "era_1")).removeprefix("era_")),
                      "category": get(body, "category", "production"),
                      "requires": values(get(body, "unlocking_technologies")),
                      "researchable": get(body, "can_research", "yes") != "no", "effects": effects,
                      "relevant": key in unlocking or any(relevant_effect.search(k) for k in effects),
                      **({"icon": old["icon"]} if "icon" in old else {})}

    # Landesfarben aus common/country_definitions (color = { r g b } | rgb { } | hsv { } | hsv360 { })
    # Alle Laender aus common/country_definitions, auch solche, die erst im Spiel entstehen (z. B. Deutschland,
    # Italien, Jugoslawien). Vorhandene Namen bleiben; neue kommen aus der Lokalisierung (Schluessel = Kuerzel).
    # Dynamische Platzhalter (D00 ...) bekommen Name und Farbe erst im Spielstand.
    countries = {k: dict(v) for k, v in previous.get("countries", {}).items()}
    for tag, body in read_folder(common / "country_definitions").items():
        if not re.fullmatch(r"[A-Z][A-Z0-9]{2}", tag) or get(body, "dynamic_country_definition") == "yes":
            continue
        if tag not in countries:
            if not (en.get(tag) or de.get(tag)):
                continue
            countries[tag] = names(tag)
        rgb = country_color(body)
        if rgb:
            countries[tag]["color"] = rgb

    # Gesetze: Gruppe, Namen und Zahlen-Modifikatoren (z. B. Durchsatz) – fuer Hinweise und Aufschluesselung
    laws = {}
    for key, body in read_folder(common / "laws").items():
        if not key.startswith("law_"):
            continue
        mods = {k: float(v) for k, v in get(body, "modifier", []) or [] if k and isinstance(v, str) and re.fullmatch(r"-?[\d.]+", v)}
        laws[key] = {**names(key), "group": get(body, "group", ""), "groupName": names(get(body, "group", "")),
                     "modifier": {k: v for k, v in mods.items() if re.search(r"throughput|goods_(input|output)|economy_of_scale", k)}}

    companies = list(read_folder(common / "company_types")) if (common / "company_types").exists() else []
    return {**previous, "version": version, "countries": countries, "laws": laws, "source": f"Extrahiert aus den Spieldateien {version}",
            "goodsOrder": list(goods_raw),  # Dateireihenfolge = Warennummer in Spielstaenden
            "goods": goods, "buildings": buildings, "methods": methods, "techs": techs, "infraUsage": infra_usage,
            # alle Gebaeudetypen des Spiels (auch ohne Warenausstoss), dazu die Firmensitze, die das Spiel je Firmentyp
            # erzeugt ("building_" bzw. "building_regional_" + Schluessel aus common/company_types); Save-Inhalte
            # ausserhalb davon stammen aus Mods oder einer anderen Spielversion
            "buildingTypes": sorted(set(buildings_raw) | {p + k for k in companies for p in ("building_", "building_regional_")}),
            # Namen fuer die Anzeige: Gebaeude ohne Warenausstoss (Verwaltung, Universitaet, Herrenhaeuser ...) und Firmen
            # (Platzhalter-Gebaeude tragen statt eines Namens einen Entwicklerhinweis: lange Texte fallen weg)
            "buildingNames": {k: nm for k in buildings_raw if k not in buildings and (en.get(k) or de.get(k))
                              for nm in [names(k)] if max(len(nm["en"]), len(nm["de"])) <= 60},
            "companyNames": {k: names(k) for k in companies if en.get(k) or de.get(k)}}


# ---------- Staaten, Staatsmerkmale, Konstanten ----------
DEFINES = {"PRICE_RANGE": "priceRange", "BUY_SELL_DIFF_AT_MAX_FACTOR": "buySellDiffAtMax", "POP_SIZE_PACKAGE": "popSizePackage",
           "MIN_GOODS_PRICE": "minGoodsPrice", "DEPENDENT_CONSUMPTION_RATIO": "dependentConsumptionRatio",
           "QUALIFICATIONS_UPDATE_FACTOR": "qualificationsUpdateFactor", "EMPLOYMENT_PROPORTIONALITY_LIMIT": "employmentProportionalityLimit",
           "GOODS_SHORTAGE_PENALTY_THRESHOLD": "shortagePenaltyThreshold", "GOODS_SHORTAGE_PENALTY_MIN": "shortagePenaltyMin",
           "GOODS_SHORTAGE_PENALTY_MAX": "shortagePenaltyMax", "GOODS_SHORTAGE_PENALTY_MISSING_INPUTS": "shortagePenaltyMissingInputs",
           "ECONOMY_OF_SCALE_START_LEVEL": "economyOfScaleStartLevel"}
# Grundwerte jedes Landes/Staats aus common/static_modifiers (Block base_values), die der Atlas nutzt
BASE_VALUES = {"building_economy_of_scale_level_cap_add": "economyOfScaleCap", "state_market_access_price_impact": "marketAccessPriceImpact",
               "country_loan_interest_rate_add": "loanInterestRate", "country_max_weekly_construction_progress_add": "maxWeeklyConstructionProgress",
               "state_literacy_growth_add": "literacyGrowth"}


def find(roots, rel):
    for r in roots:
        if (r / rel).exists():
            return r / rel
    return None


def num(v, default=0.0):
    try:
        return float(v)
    except (TypeError, ValueError):
        return default


def pretty(key, prefix):
    return key.removeprefix(prefix).replace("_", " ").title()


def extract_world(roots, buildings, previous, de=None, en=None):
    """Vorkommen je Staatsregion, Staatsmerkmale mit Durchsatz-/Ausstoss-Boni und Markt-Konstanten (falls Ordner vorhanden)."""
    out = {}
    de, en = de or {}, en or {}
    folder = find(roots, "common/state_traits")
    if folder:
        traits = {}
        for key, body in read_folder(folder).items():
            mods = {k: num(v) for k, v in get(body, "modifier", []) or [] if k and isinstance(v, str) and re.fullmatch(r"-?[\d.]+", v)}
            rel = {k: v for k, v in mods.items() if re.search(r"(_throughput_add|_throughput_mult)$|^goods_output_\w+_mult$", k)}
            if rel:
                e = en.get(key) or pretty(key, "state_trait_")
                traits[key] = {"en": e, "de": de.get(key) or e, "mods": rel, "disabledBy": values(get(body, "disabling_technologies"))}
        out["stateTraits"] = traits
    folder = find(roots, "map_data/state_regions")
    if folder:
        traits = out.get("stateTraits", previous.get("stateTraits", {}))
        states = {}
        for key, body in read_folder(folder).items():
            if not key.startswith("STATE_") or get(body, "id") is None:
                continue
            entry = {}
            arable = int(num(get(body, "arable_land", 0)))
            ar = [b for b in values(get(body, "arable_resources")) if b in buildings]
            if arable and ar:
                entry["arable"], entry["arableB"] = arable, ar
            capped = {k: int(num(v)) for k, v in get(body, "capped_resources", []) or [] if k in buildings}
            if capped:
                entry["capped"] = capped
            disc = {}
            for k, v in body:
                if k == "resource" and isinstance(v, list) and get(v, "type") in buildings:
                    d = {"amount": int(num(get(v, "amount", 0))), "undiscovered": int(num(get(v, "undiscovered_amount", 0)))}
                    if get(v, "depleted_type"):
                        d["depleted"] = get(v, "depleted_type")
                    disc[get(v, "type")] = d
            if disc:
                entry["discover"] = disc
            t = [x for x in values(get(body, "traits")) if x in traits]
            if t:
                entry["traits"] = t
            if get(body, "naval_exit_id") is not None:  # Kuestenstaat: Hafen moeglich
                entry["coastal"] = True
            if entry:
                states[key] = entry
        out["states"] = states
    folder = find(roots, "common/building_groups")
    out["groupParents"] = ({k: get(v, "parent_group") for k, v in read_folder(folder).items() if get(v, "parent_group")}
                           if folder else previous.get("groupParents", {}))
    # Bevoelkerungsbedarf: Kaufpakete je Wohlstandsstufe (Bedarf je 10.000 Pops und Woche) und welche Waren ein Bedarf deckt
    folder = find(roots, "common/buy_packages")
    if folder:
        packages = {}
        for key, body in read_folder(folder).items():
            m = re.fullmatch(r"wealth_(\d+)", key)
            if m:
                packages[int(m[1])] = {k: num(v) for k, v in get(body, "goods", []) or [] if k and isinstance(v, str)}
        out["buyPackages"] = {str(k): packages[k] for k in sorted(packages)}
    folder = find(roots, "common/pop_needs")
    if folder:
        needs = {}
        for key, body in read_folder(folder).items():
            entries = []
            for k, v in body:
                if k == "entry" and isinstance(v, list) and get(v, "goods"):
                    entries.append({"goods": get(v, "goods"), "weight": num(get(v, "weight", 1), 1),
                                    "max": num(get(v, "max_supply_share", 1), 1), "min": num(get(v, "min_supply_share", 0), 0)})
            if entries:
                needs[key] = {"default": get(body, "default"), "entries": entries}
        out["popNeeds"] = needs
    folder = find(roots, "common/defines")
    if folder:
        found = {}

        def walk(items):
            for k, v in items:
                if isinstance(v, list):
                    walk(v)
                elif k in DEFINES:
                    found[DEFINES[k]] = num(v)
                elif k == "DEFAULT_POP_TYPE":  # Beruf fuer Zuwanderer und neu erzeugte Pops
                    found["defaultPopType"] = v
        for path in sorted(folder.glob("*.txt")):
            walk(parse(path.read_text(encoding="utf-8-sig")))
        out["defines"] = found
    # Grundwerte und Skaleneffekt (common/static_modifiers): Obergrenze aus base_values, Bonus je Stufe aus economy_of_scale;
    # ab ECONOMY_OF_SCALE_START_LEVEL Stufen zaehlt jede besetzte Stufe (anteilig) – am Save gemessen.
    folder = find(roots, "common/static_modifiers")
    if folder:
        mods = read_folder(folder)
        base = {k: num(v) for k, v in mods.get("base_values", []) if k in BASE_VALUES}
        out["baseValues"] = {BASE_VALUES[k]: v for k, v in base.items()}
        per = num(get(mods.get("economy_of_scale", []), "building_throughput_add"), None)
        cap = out["baseValues"].get("economyOfScaleCap")
        if per is not None and cap is not None:
            start = out.get("defines", previous.get("defines", {})).get("economyOfScaleStartLevel", 1)
            out["scale"] = {"cap": cap, "perLevel": per, "start": start}
    return out


def loc_clean(text, loc, pop=None):
    """Lokalisierungstext fuer die Anzeige: Begriffe [concept_x], Gesetzesnamen und (falls bekannt) den Beruf einsetzen,
    Symbole (@x!) und uebrige dynamische Teile entfernen."""
    if not text:
        return text
    text = re.sub(r"\[concept_(\w+)\]", lambda m: loc.get("concept_" + m[1], m[1]), text)
    text = re.sub(r"\[GetLawType\('(\w+)'\)\.GetName\]", lambda m: loc.get(m[1], m[1]), text)
    if pop:
        text = text.replace("[Pop.GetPopType.GetName]", pop)
    else:  # Beruf unbekannt (gilt fuer jeden Pop): "durch Zugehoerigkeit zu X unter Y" -> "unter Y"
        text = re.sub(r"durch Zugehörigkeit zu „\[Pop\.GetPopType\.GetName\]“ unter", "unter", text)
        text = re.sub(r"from being \[Pop\.GetPopType\.GetName\] under", "under", text)
    text = text.replace("[Nbsp]", " ")
    text = re.sub(r"@\w+!", "", text)
    text = re.sub(r"\s*\(?\[[^\]]*\]\)?", "", text)
    text = re.sub(r"#\w+\s?|#!", "", text)
    return re.sub(r"\s{2,}", " ", text).strip()


# ---------- Pop-Typen: Schicht, Aufstiegsformel (qualifications) ----------
SV_OPS = {"add": "+", "subtract": "−", "multiply": "×", "divide": "÷"}
SV_VARS = {"literacy_rate": "{literacy}", "wealth": "{wealth}"}


def sv_expr(items):
    """Script-Value-Block -> (Text, Rang); Rang 1 = Summe, 2 = Produkt, 3 = Atom. Bedingungen (if/else) werden uebergangen."""
    expr, rank = None, 3

    def term(v):
        if isinstance(v, list):
            return sv_expr(v)
        return (SV_VARS.get(v, v), 3)

    for k, v in items:
        if k is None or k in ("desc", "if", "else_if", "else", "limit"):
            continue
        if k == "value":
            expr, rank = term(v)
        elif k in SV_OPS:
            t, tr = term(v)
            if t is None:
                continue
            if expr is None:
                expr, rank = (t, tr) if k == "add" else ("0 " + SV_OPS[k] + " " + t, 1)
                continue
            if k in ("multiply", "divide"):
                left = "(" + expr + ")" if rank == 1 else expr
                right = "(" + t + ")" if tr < 3 else t
                expr, rank = left + " " + SV_OPS[k] + " " + right, 2
            else:
                right = "(" + t + ")" if (k == "subtract" and tr == 1) else t
                expr, rank = expr + " " + SV_OPS[k] + " " + right, 1
        elif k == "min" and isinstance(v, str):
            expr, rank = "max(" + (expr or "0") + "; " + v + ")", 3
        elif k == "max" and isinstance(v, str):
            expr, rank = "min(" + (expr or "0") + "; " + v + ")", 3
    return expr, rank


def pop_types_only(limit):
    """Bedingung besteht nur aus Pop-Typen (auch per OR) -> Liste der Typen, sonst None."""
    out = []
    for k, v in limit:
        if k == "is_pop_type":
            out.append(v)
        elif k == "OR" and isinstance(v, list):
            sub = pop_types_only(v)
            if sub is None:
                return None
            out += sub
        else:
            return None
    return out or None


def cond_atoms(limit):
    """Bedingungen einer Grenze als einfache Atome fuer die Anzeige."""
    atoms = []
    for k, v in limit:
        if k in ("literacy_rate>", "literacy_rate>="):
            atoms.append({"var": "literacy", "op": k[len("literacy_rate"):], "value": float(v)})
        elif k in ("wealth>", "wealth>="):
            atoms.append({"var": "wealth", "op": k[len("wealth"):], "value": float(v)})
        elif k == "is_peasant_under_serfdom" and v == "no":
            continue
        elif k == "OR" and isinstance(v, list):
            atoms.append({"or": cond_atoms(v)})
        elif k == "is_pop_type":
            atoms.append({"popType": v})
        elif k == "state" and isinstance(v, list) and get(v, "state_cultural_acceptance"):
            atoms.append({"acceptedCulture": True})
        else:
            atoms.append({"raw": k + ("=" + v if isinstance(v, str) else "")})
    return atoms


def qualification(items, loc_de, loc_en):
    """Aufstiegsformel eines Pop-Typs: Voraussetzungen, Formel, bevorzugte Herkunft, Auf- und Abschlaege, Abbau."""
    out = {"requires": [], "formula": None, "favored": {}, "factors": [], "decay": None, "serfs": None}
    body = items
    first = items[0] if items else (None, None)
    if first[0] == "if" and isinstance(first[1], list) and get(first[1], "limit") is not None:
        limit = get(first[1], "limit")
        out["requires"] = cond_atoms(limit)
        body = first[1]
        for k, v in items[1:]:
            if k in ("else_if", "else") and isinstance(v, list):
                lim = get(v, "limit") or []
                val = get(v, "value")
                n = get(val, "value") if isinstance(val, list) else val
                try:
                    n = float(n)
                except (TypeError, ValueError):
                    continue
                if any(a == "is_peasant_under_serfdom" for a, _ in lim):
                    out["serfs"] = n
                elif k == "else":
                    out["decay"] = n
    out["formula"] = sv_expr(body)[0]
    # Auf- und Abschlaege (if-Bloecke mit multiply) im Rumpf
    for k, v in body:
        if k not in ("if", "else_if") or not isinstance(v, list):
            continue
        limit, mult = get(v, "limit") or [], get(v, "multiply")
        if mult is None:
            continue
        factor = get(mult, "value") if isinstance(mult, list) else mult
        try:
            factor = float(factor)
        except (TypeError, ValueError):
            continue
        types = pop_types_only(limit)
        if types:
            for t in types:
                out["favored"][t] = factor
            continue
        desc = get(mult, "desc") if isinstance(mult, list) else None
        if any(a == "is_peasant_under_serfdom" for a, b in limit):  # Leibeigenschaft steht getrennt (serfs)
            out["serfs"] = factor if out["serfs"] is None else out["serfs"]
            continue
        pt = next((b for a, b in limit if a == "is_pop_type"), None)
        name = lambda loc: loc_clean(loc.get(pt + "_no_icon") or loc.get(pt), loc) if pt else None
        out["factors"].append({"factor": factor, "de": loc_clean(loc_de.get(desc, ""), loc_de, name(loc_de)) or None,
                               "en": loc_clean(loc_en.get(desc, ""), loc_en, name(loc_en)) or None, "key": desc})
    return out


def icon_id(prefix, path):
    """Symbol-Kennung fuer ein Spielbild, z. B. ("u_", "gfx/unit_illustrations/infantry_eu_line.dds") -> "u_infantry_eu_line"."""
    return prefix + Path(path).stem if path else None


def extract_people(roots, de, en):
    """Pop-Typen (Schicht, Aufstiegsformel), Einheiten- und Schiffstypen mit Namen aus der Lokalisierung."""
    out = {}
    folder = find(roots, "common/pop_types")
    classes = find(roots, "common/social_classes")
    if folder:
        strata = {}
        if classes:
            for key, body in read_folder(classes).items():
                if get(body, "social_hierarchy") in (None, "default_social_hierarchy") and get(body, "strata"):
                    for p in values(get(body, "allowed_professions")):
                        strata[p] = get(body, "strata")
        pops = {}
        for key, body in read_folder(folder).items():
            q = get(body, "qualifications")
            desc = get(body, "qualifications_growth_desc")
            nm = lambda loc: loc_clean(loc.get(key + "_no_icon") or loc.get(key) or pretty(key, ""), loc)
            entry = {"de": nm(de), "en": nm(en), "strata": strata.get(key),
                     "wageWeight": num(get(body, "wage_weight", 0)), "literacyTarget": num(get(body, "literacy_target", 0)),
                     "educationAccess": num(get(body, "education_access", 0)),
                     "workingAdultRatio": num(get(body, "working_adult_ratio", 0)) or None,
                     "consumptionMult": num(get(body, "consumption_mult", 1)),
                     "unemployment": get(body, "unemployment") == "yes", "icon": icon_id("p_", get(body, "texture")),
                     # ohne Qualifikation einstellbar; Arbeitslose mit Wohlstand <= unemploymentWealth wechseln in diesen Beruf
                     "canAlwaysHire": get(body, "can_always_hire") == "yes",
                     "unemploymentWealth": num(get(body, "unemployment_wealth")) if get(body, "unemployment_wealth") else None,
                     "qual": qualification(q, de, en) if isinstance(q, list) and q else None}
            if desc:
                entry["descDe"], entry["descEn"] = loc_clean(de.get(desc), de), loc_clean(en.get(desc), en)
            pops[key] = entry
        out["popTypes"] = pops
    folder = find(roots, "common/combat_unit_types")
    if folder:
        units = {}
        for key, body in read_folder(folder).items():
            bm = get(body, "battle_modifier") or []
            # Standardbild = Illustration ohne Bedingung (die uebrigen gelten fuer bestimmte Kulturen)
            images = [get(v, "texture") for k, v in body if k == "combat_unit_image" and isinstance(v, list) and get(v, "trigger") is None]
            units[key] = {"icon": icon_id("u_", images[-1] if images else None),"de": loc_clean(de.get(key), de) or pretty(key, "combat_unit_type_"), "en": loc_clean(en.get(key), en) or pretty(key, "combat_unit_type_"),
                          "group": get(body, "group"), "offense": num(get(bm, "unit_offense_add", 0)), "defense": num(get(bm, "unit_defense_add", 0)),
                          "manpower": num(get(body, "max_manpower", 0))}
        out["unitTypes"] = units
        out["unitGroups"] = {g: {"de": loc_clean(de.get(g), de) or pretty(g, "combat_unit_group_"), "en": loc_clean(en.get(g), en) or pretty(g, "combat_unit_group_")}
                             for g in dict.fromkeys(u["group"] for u in units.values() if u["group"])}
    folder = find(roots, "common/ship_types")
    if folder:
        ships = {}
        for key, body in read_folder(folder).items():
            mod = get(body, "modifier") or []
            ships[key] = {"icon": icon_id("s_", get(body, "profile_texture")), "groupIcon": icon_id("sg_", get(body, "icon")),"de": loc_clean(de.get(key), de) or pretty(key, "ship_type_"), "en": loc_clean(en.get(key), en) or pretty(key, "ship_type_"),
                          "group": get(body, "ship_group"), "hp": num(get(mod, "ship_hit_points_max_add", 0)), "crew": num(get(mod, "ship_crew_max_add", 0)),
                          "armor": num(get(mod, "ship_armor_add", 0)), "hullDamage": num(get(mod, "ship_hull_damage_add", 0)),
                          "speed": num(get(mod, "ship_movement_speed_add", 0))}
        out["shipTypes"] = ships
        out["shipGroups"] = {g: {"de": loc_clean(de.get(g), de) or pretty(g, "ship_group_"), "en": loc_clean(en.get(g), en) or pretty(g, "ship_group_")}
                             for g in dict.fromkeys(u["group"] for u in ships.values() if u["group"])}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("game", type=Path, nargs="+", help="Ordner 'game' der Victoria-3-Installation (weitere Ordner: Teilkopien, z. B. map_data)")
    ap.add_argument("--version", required=True)
    ap.add_argument("--out", type=Path, default=ROOT / "data/gamedata.json")
    args = ap.parse_args()
    previous = json.loads((ROOT / "data/gamedata.json").read_text(encoding="utf-8"))
    data = extract(args.game[0], args.version, previous)
    de, en = localization(args.game[0], "german"), localization(args.game[0], "english")
    data.update(extract_world(args.game, data["buildings"], previous, de, en))
    data.update(extract_people(args.game, de, en))
    args.out.write_text(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
    for part in ("goods", "buildings", "methods", "techs", "states", "stateTraits", "popTypes", "unitTypes", "shipTypes"):
        print(f"{part}: vorher {len(previous.get(part, {}))}, jetzt {len(data.get(part, {}))}")
    print("defines:", data.get("defines"))


if __name__ == "__main__":
    main()
