"""Baut den Atlas zu EINER offline lauffaehigen HTML-Datei (nur Python-Standardbibliothek).

Aufruf:  python tools/build.py            -> Produktionsatlas.html im Projektordner
         python tools/build.py -o x.html  -> anderer Zielpfad
"""
import argparse
import base64
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCRIPTS = ["i18n", "store", "colors", "model", "solver", "savegame", "ui", "chart",
           "economy", "units", "view_goods", "view_plan", "view_exchange", "view_access", "view_profit", "view_military", "view_population", "view_economy", "view_research", "view_games", "app"]


def safe(text):
    """Verhindert, dass eingebetteter Inhalt das <script>-Tag vorzeitig beendet."""
    return text.replace("</", "<\\/")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("-o", "--output", default=str(ROOT / "Produktionsatlas.html"))
    args = parser.parse_args()

    template = (ROOT / "src/index.html").read_text(encoding="utf-8")
    css = (ROOT / "src/css/app.css").read_text(encoding="utf-8")
    data = json.loads((ROOT / "data/gamedata.json").read_text(encoding="utf-8"))
    icons = {p.stem: "data:image/webp;base64," + base64.b64encode(p.read_bytes()).decode("ascii")
             for p in sorted((ROOT / "data/icons").glob("*.webp"))}
    scripts = "\n".join(
        f"<script>/* {name}.js */\n{safe((ROOT / 'src/js' / (name + '.js')).read_text(encoding='utf-8'))}\n</script>"
        for name in SCRIPTS)
    data_block = ("<script>window.V3_DATA=" + safe(json.dumps(data, ensure_ascii=False, separators=(",", ":"))) + ";\n"
                  "window.V3_ICONS=" + json.dumps(icons, separators=(",", ":")) + ";</script>")

    html = (template.replace("<!--STYLES-->", "<style>\n" + css + "\n</style>")
            .replace("<!--DATA-->", data_block)
            .replace("<!--SCRIPTS-->", scripts))
    out = Path(args.output)
    out.write_text(html, encoding="utf-8")
    print(f"{out} ({out.stat().st_size // 1024} KiB, {len(icons)} Symbole)")


if __name__ == "__main__":
    main()
