# Rechtliches · Legal

*Deutsch unten · English below*

## Deutsch

**Inoffizielles Fan-Projekt.** Der Produktionsatlas ist ein kostenloses, nicht kommerzielles Hilfsmittel für Victoria 3. Er ist nicht mit Paradox Interactive AB verbunden und wird von Paradox weder unterstützt noch geprüft oder genehmigt.

**Marken.** „Victoria“, „Victoria 3“ und „Paradox Interactive“ sind Marken oder eingetragene Marken der Paradox Interactive AB. Der Name „Victoria 3“ wird nur beschreibend verwendet, um zu sagen, für welches Spiel das Werkzeug gedacht ist.

**Eigener Code: gemeinfrei.** Quellcode, Tests, Werkzeuge und Dokumentation dieses Projekts stehen unter der [Unlicense](LICENSE). Du darfst alles ohne Bedingung nutzen, ändern und weitergeben, auch ohne Namensnennung.

**Spielinhalte: nicht von der Lizenz erfasst.** Folgende Teile stammen aus Victoria 3 und gehören Paradox Interactive AB:
- `data/icons/` (Symbole von Waren, Gebäuden und Technologien, Einheiten-Illustrationen, Schiffs-Silhouetten und Pop-Symbole),
- `data/gamedata.json` (Namen, Zahlen und Texte, die aus einer rechtmäßig erworbenen Installation ausgelesen wurden),
- die Kopien davon in `Produktionsatlas.html`.

Für diese Inhalte erhebt das Projekt keinerlei Rechte. Die Unlicense gilt für sie nicht. Grundlage ist die [Paradox-Nutzervereinbarung](https://legal.paradoxplaza.com/eula):
- **Abschnitt 5 (User Generated Content):** Paradox erlaubt, nutzergenerierte Inhalte für nicht kommerzielle Zwecke zu erstellen und öffentlich bereitzustellen, kostenlos und frei zugänglich. Der Atlas ist ein solcher Inhalt: kostenlos, ohne Bezahlschranke, nicht kommerziell.
- **Abschnitt 6 (Paradox Game Content):** Die Bildschirmfotos in `Abnahme/` zeigen den Atlas mit Inhalten aus dem veröffentlichten Spiel. Sie sind frei zugänglich und erwecken nicht den Eindruck einer offiziellen Verbindung zu Paradox.

Mit `tools/extract_gamedata.py` lassen sich die Daten aus der eigenen Installation selbst erzeugen.

**Nicht kommerziell.** Das Projekt hat keine Werbung, keine Bezahlfunktionen und kein Spendenangebot.

**Spielstände.** Der Atlas liest deine eigenen Spielstände lokal im Browser. Er liefert keine Token-Tabelle des Spiels mit und umgeht keine Schutzmaßnahmen. Die Bedeutung der Felder erkennt er aus dem Inhalt des jeweiligen Spielstands.

**Datenschutz.** Der Atlas ist eine einzelne HTML-Datei ohne Server, ohne Tracking, ohne Cookies und ohne Netzwerkzugriffe. Spielstände und Einstellungen bleiben auf deinem Gerät. Einstellungen und Pläne liegen im Speicher deines Browsers (`localStorage`). Die Verbindung zum Save-Ordner liegt in `IndexedDB`. Beides kannst du über die Browser-Einstellungen löschen.

**Keine Gewähr.** Berechnungen sind Schätzungen auf Grundlage der Spieldateien und deines Spielstands. Die Nutzung erfolgt auf eigene Gefahr; siehe [LICENSE](LICENSE).

**Entfernung auf Anfrage.** Wenn Paradox Interactive oder andere Rechteinhaber Inhalte entfernt haben möchten, genügt ein Issue in diesem Repository. Die betroffenen Inhalte werden dann umgehend entfernt.

## English

**Unofficial fan project.** Produktionsatlas is a free, non-commercial helper for Victoria 3. It is not affiliated with, endorsed, sponsored or approved by Paradox Interactive AB.

**Trademarks.** VICTORIA, Victoria 3 and PARADOX INTERACTIVE are trademarks and/or registered trademarks of Paradox Interactive AB. The name "Victoria 3" is used only to describe which game this tool is for.

**Own code: public domain.** The source code, tests, tools and documentation of this project are released under [The Unlicense](LICENSE). No conditions, no attribution required.

**Game content: not covered by the license.** These parts come from Victoria 3 and belong to Paradox Interactive AB:
- `data/icons/` (goods, building and technology icons, unit illustrations, ship silhouettes and pop icons),
- `data/gamedata.json` (names, numbers and texts read from a lawfully owned installation),
- the copies of both embedded in `Produktionsatlas.html`.

No rights in them are claimed and the Unlicense does not apply to them. The basis is the [Paradox User Agreement](https://legal.paradoxplaza.com/eula):
- **Section 5 (User Generated Content):** Paradox allows creating and making publicly available UGC for non-commercial purposes, provided for free and freely available. This tool is such content: free, no paywall, non-commercial.
- **Section 6 (Paradox Game Content):** The screenshots in `Abnahme/` show the tool with content from the released game. They are freely available and do not imply any official affiliation with Paradox.

`tools/extract_gamedata.py` rebuilds the data from your own installation.

**Non-commercial.** The project has no ads, no paid features and no donations.

**Save files.** Your saves are read locally in the browser. No game token table is shipped and no protection measures are circumvented. Field meanings are inferred from the content of each save.

**Privacy.** The tool is a single HTML file with no server, no tracking, no cookies and no network requests. Saves and settings never leave your device. Settings and plans are kept in your browser's `localStorage`. The save-folder connection is kept in `IndexedDB`. You can clear both through your browser settings.

**No warranty.** Results are estimates based on the game files and your save. Use at your own risk; see [LICENSE](LICENSE).

**Takedown.** If Paradox Interactive or another rights holder wants content removed, please open an issue in this repository. The content will be removed promptly.
