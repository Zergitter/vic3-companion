"""Wandelt die Spielbilder fuer Armee, Flotte und Bevoelkerung (DDS) in kleine WebP-Symbole unter data/icons um.

    python tools/import_images.py <Ordner mit gfx/...>

Welche Bilder gebraucht werden, steht in data/gamedata.json (Felder "icon" der Einheiten-, Schiffs- und Pop-Typen,
"groupIcon" der Schiffe); dazu das Bataillons-Symbol. Kennung = Praefix + Dateiname: u_ Einheiten-Illustration,
s_ Schiffs-Silhouette, sg_ Schiffsgruppe, p_ Pop-Typ. Braucht Pillow (nur fuer diesen Schritt, nicht fuer die App).
"""
import json
import sys
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
FOLDERS = {"u_": ("gfx/unit_illustrations", 160), "s_": ("gfx/interface/icons/ships/ship_types", 240),
           "sg_": ("gfx/interface/icons/ships/ship_category", 64), "p_": ("gfx/interface/icons/pops_icons", 64)}


def convert(src, dst, max_side):
    im = Image.open(src).convert("RGBA")
    im.thumbnail((max_side, max_side), Image.LANCZOS)
    im.save(dst, "WEBP", quality=82, method=6)


def main():
    gfx = Path(sys.argv[1])
    data = json.loads((ROOT / "data/gamedata.json").read_text(encoding="utf-8"))
    wanted = set()
    for part in ("unitTypes", "shipTypes", "popTypes"):
        for entry in data.get(part, {}).values():
            for key in ("icon", "groupIcon"):
                if entry.get(key):
                    wanted.add(entry[key])
    done, missing = 0, []
    for icon in sorted(wanted):
        prefix = next(p for p in sorted(FOLDERS, key=len, reverse=True) if icon.startswith(p))
        folder, size = FOLDERS[prefix]
        src = gfx / folder / (icon[len(prefix):] + ".dds")
        if not src.exists():
            missing.append(icon)
            continue
        convert(src, ROOT / "data/icons" / (icon + ".webp"), size)
        done += 1
    bat = gfx / "gfx/interface/icons/generic_icons/battalions.dds"
    if bat.exists():
        convert(bat, ROOT / "data/icons/mil_battalions.webp", 64)
        done += 1
    print(f"umgewandelt: {done}, fehlend: {len(missing)} {missing}")


if __name__ == "__main__":
    main()
