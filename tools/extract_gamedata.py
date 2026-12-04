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
NO_SCALE_GROUPS = {"bg_infrastructure", "bg_construction", "bg_manufacturing_infrastructure"}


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
        methods[key] = {**names(key, previous.get("methods", {}).get(key)), "in": inp, "out": out, "jobs": jobs,
                        "tech": values(get(body, "unlocking_technologies")),
                        "needsAny": values(get(body, "unlocking_production_methods")),
                        "blocks": values(get(body, "disallowing_production_methods")),
                        "principles": values(get(body, "unlocking_principles")),
                        "laws": values(get(body, "unlocking_laws")),
                        "blockingLaws": values(get(body, "disallowing_laws"))}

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
                          "scale": old.get("scale", get(body, "building_group") not in NO_SCALE_GROUPS),
                          "group": get(body, "building_group", ""),
                          # Subsistenzbetriebe, Goldfelder u. a. entstehen nicht durch Bau -> keine Quelle im Planer
                          **({"buildable": False} if get(body, "buildable") == "no" else {}),
                          **({"icon": old["icon"]} if "icon" in old else {})}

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

    return {**previous, "version": version, "countries": countries, "laws": laws, "source": f"Extrahiert aus den Spieldateien {version}",
            "goodsOrder": list(goods_raw),  # Dateireihenfolge = Warennummer in Spielstaenden
            "goods": goods, "buildings": buildings, "methods": methods, "techs": techs}


# ---------- Staaten, Staatsmerkmale, Konstanten ----------
# Ohne common/building_groups: bekannte Untergruppe (Merkmale fuer bg_agriculture gelten auch fuer Grundnahrungs-Hoefe)
GROUP_PARENT_FALLBACK = {"bg_staple_crops": "bg_agriculture"}
DEFINES = {"PRICE_RANGE": "priceRange", "BUY_SELL_DIFF_AT_MAX_FACTOR": "buySellDiffAtMax", "POP_SIZE_PACKAGE": "popSizePackage",
           "GOODS_SHORTAGE_PENALTY_THRESHOLD": "shortagePenaltyThreshold", "ECONOMY_OF_SCALE_START_LEVEL": "economyOfScaleStartLevel"}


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
            if entry:
                states[key] = entry
        out["states"] = states
    folder = find(roots, "common/building_groups")
    parents = dict(GROUP_PARENT_FALLBACK)
    if folder:
        parents = {k: get(v, "parent_group") for k, v in read_folder(folder).items() if get(v, "parent_group")}
    out["groupParents"] = parents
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
        for path in sorted(folder.glob("*.txt")):
            walk(parse(path.read_text(encoding="utf-8-sig")))
        out["defines"] = found
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("game", type=Path, nargs="+", help="Ordner 'game' der Victoria-3-Installation (weitere Ordner: Teilkopien, z. B. map_data)")
    ap.add_argument("--version", required=True)
    ap.add_argument("--out", type=Path, default=ROOT / "data/gamedata.json")
    args = ap.parse_args()
    previous = json.loads((ROOT / "data/gamedata.json").read_text(encoding="utf-8"))
    data = extract(args.game[0], args.version, previous)
    data.update(extract_world(args.game, data["buildings"], previous,
                              localization(args.game[0], "german"), localization(args.game[0], "english")))
    args.out.write_text(json.dumps(data, ensure_ascii=False, indent=1, sort_keys=True), encoding="utf-8")
    for part in ("goods", "buildings", "methods", "techs", "states", "stateTraits"):
        print(f"{part}: vorher {len(previous.get(part, {}))}, jetzt {len(data.get(part, {}))}")
    print("defines:", data.get("defines"))


if __name__ == "__main__":
    main()
