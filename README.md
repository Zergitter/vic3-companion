# Victoria 3 · Produktionsatlas

Inoffizielle Planungshilfe für Victoria 3 (Datenstand 1.15.3, Grundspiel, aus den Spieldateien extrahiert). Sie läuft offline im Browser und braucht keine Installation.

## Benutzen

**`Produktionsatlas.html` doppelklicken.** Das ist alles.

| Browser | Atlas, Planer, Wirtschaft, Forschung, Spiele, Save-Datei | Live-Verbindung zum Save-Ordner |
|---|---|---|
| Chrome, Edge | ja | ja |
| Brave | ja | ja, nach einmaligem Einschalten: `brave://flags/#file-system-access-api` → „Enabled“ → Brave neu starten (der Atlas zeigt die Anleitung an) |
| Firefox, Safari | ja (nicht getestet) | nein |

| Ansicht | Wofür |
|---|---|
| **Waren** | Woraus wird eine Ware hergestellt, wofür wird sie verwendet? Mit Flowchart über bis zu 3 Stufen. Jedes Symbol ist anklickbar. |
| **Planer** | Zielmenge pro Woche eingeben, z. B. 650 Stahl. Du siehst, wie viele Stufen von jedem Gebäude du brauchst, bis hinunter zu den Minen. Quelle (Gebäude oder Zukauf) und Verfahren stellst du direkt in der Zeile der jeweiligen Ware ein. |
| **Wirtschaft** | Nach dem Einlesen eines Spielstands: Engpässe (Gebäude verbrauchen mehr, als du herstellst), Überschüsse, schon erforschte bessere Verfahren mit Mehrausstoß und ein Ausgleichsplan („+11 Stahlwerke …“), der sich als eigener Plan im Planer öffnen lässt. Unter „Gebäude“ steht jedes deiner Gebäude einzeln: Staat, Stufen, besetzte Stufen, Durchsatz, Verfahren und Warenflüsse. Unter „Rentabilität“ stehen Erlös, Warenkosten, Gewinn, Gewinn je Stufe, Marge und Kasse je Gebäudetyp (schwächste zuerst), die Kosten der Regierungsgebäude für den Staatshaushalt und alle Gebäude mit Mangelstrafe samt verlorenem Ausstoß; im Gebäude-Tab steht der Gewinn je Gebäude. Unter „Marktzugang“ stehen je Staat Infrastruktur, Bedarf, Auslastung und Zugang, dazu Empfehlungen nach Wirkung sortiert: Eisenbahn oder Hafen (wie viele Stufen, mit dem stärksten Verfahren, das du nutzen kannst), unterbesetzte Eisenbahnen und Häfen, knappe Staaten, fehlende Forschung sowie volle oder unterbesetzte Handelszentren samt ihrer Ein- und Ausfuhr. Unter „Weltmarkt“ findest du die Gebäudebilanz aller Länder: Welt, dein Markt (mit Mitgliedern), dein Anteil sowie Bezugsquellen und Abnehmer je Ware. Unter „Börse“ gibt es Kerzencharts (grün steigend, rot fallend, dazu eine Linie durch die Schlusskurse) mit Angebot und Nachfrage (Herstellung + Einfuhr bzw. Verbrauch von Gebäuden und Bevölkerung + Ausfuhr). Ältere Saves derselben Partie lassen sich nachladen und verlängern den Verlauf nach hinten; Weltmarkt-Verläufe mehrerer Saves werden zusammengeführt. Dazu kommen die meistgefragten Waren (leuchten bei neuem Kurs grün/rot, neu in der Liste gelb) und einen Kurszettel, jeweils für drei Bereiche: **Dein Markt** (eine Kerze je eingelesenem Save), **Weltmarkt** (Kursverlauf der letzten 52 Wochen aus dem Save, Kerzen zu je 2 Wochen) und **Fremder Markt** per Auswahlfeld (Kurse im Vergleich zu deinem Markt; wo das Spiel keine Kurse speichert, geschätzt, typisch ± 25 %). Unter „Staatsfinanzen“ stehen für jedes Land Goldreserven oder Schulden, BIP, Einnahmen, Ausgaben und Saldo pro Woche, sortier- und durchsuchbar; für dein Land mit Reichweite der Reserven bzw. Schuldenentwicklung, BIP-Rang, Veränderung in 52 Wochen, Kreditlimit und dem ganzen Haushalt aufgeschlüsselt (jeder Einnahmen- und Ausgabenposten pro Woche). Das BIP ist der letzte Wochenwert der BIP-Kurve aus dem Spiel (im Spiel tagesaktuell, daher bis etwa 1 % Abweichung; geprüft: USA 1871 Platz 4 wie im Spiel). |
| **Bevölkerung** | Nach dem Einlesen eines Spielstands: Flowchart der drei Schichten mit allen Berufen und ihren Pop-Symbolen. Je Beruf Arbeitskräfte aus dem Save (davon beschäftigt und arbeitslos), wie viele Arbeitskräfte anderer Berufe schon dafür qualifiziert sind, Stellen aus deinen Gebäuden und offene Stellen; Pfeile für die Aufstiegswege (wer besonders leicht in einen Beruf kommt). Ein Klick zeigt Voraussetzung, Formel, Zusatzfaktoren und die Beschreibung aus dem Spiel. |
| **Militär** | Nach dem Einlesen eines Spielstands, umschaltbar zwischen **Armee** und **Flotte**: deine Verbände mit Art und Anzahl der Bataillone bzw. Schiffe, Befehlshaber, Aufteilung nach Gattung und alle Länder im Vergleich mit einer Spalte je Einheiten- bzw. Schiffstyp. Ein Klick auf ein Land in dieser Liste zeigt oben dessen Armee bzw. Flotte. Namen, Gattungen, Illustrationen und Silhouetten wie im Spiel. |
| **Forschung** | Erforschte Technologien anklicken; das Häkchen über einer Epoche markiert die ganze Spalte. Forschungsboni fließen automatisch in den Planer ein. |
| **Spiele** | Neues Spiel mit Land und dessen Startforschung von 1836, gespeicherte Pläne, Backup als Datei, Spielstand einlesen (experimentell). Die Länderauswahl ist durchsuchbar (Name oder Kürzel) und enthält alle 735 Länder der Spieldateien, auch formbare und freilassbare Nationen wie Deutschland oder Italien. |

- **Einstellungen** (⚙ oben rechts): Sprache (Deutsch/English, Deutsch ist Standard) und Design (**Modern** oder **Viktorianisch**, an die Spieloberfläche angelehnt). Wird im Browser gespeichert.
- **Landesfarbe im viktorianischen Design:** Das Design übernimmt die Farbe des Landes im aktiven Plan. Die Farben aller 291 Länder sind aus den Spieldateien hinterlegt. Für neue Länder (D00 …) kommen sie aus dem Save. Für Mods lassen sie sich in den Einstellungen aus einem Spielordner nachladen.
- Pläne werden automatisch im Browser gespeichert. Für einen anderen Rechner oder Browser nimmst du sie mit **Spiele → Backup → Pläne exportieren** mit.
- **Feineinstellungen** je Gebäude im Planer: schon vorhandene Stufen und ein eigener Durchsatzbonus, z. B. für Firmen oder Staatsmerkmale.

### Planer mit Save: aktuelle Produktion und Landesboni

Sobald ein Save eingelesen ist, rechnet der Planer mit deinem echten Spielstand (beides in „Modifikatoren“ abschaltbar):

- **Aktuelle Produktion:** Die Stufenzahlen sind das, was du **zusätzlich bauen** musst. Vorhandene Gebäude sind schon ausgelastet und werden nicht abgezogen.
  - Bestehende **Engpässe** in der Kette (z. B. Stahl −1.343/Woche) werden mit ausgeglichen.
  - **Überschüsse** werden genutzt: mit eingerechnetem Bevölkerungskonsum bei allen Waren, sonst nur bei reinen Vorprodukten (Waren, die in keinem Bedürfnis der Pops vorkommen, laut `pop_needs`). Den Unterhalt des Militärs verbrauchen Logistikzentren und Werften; er steht als Gebäudeverbrauch im Save.
- **Landesboni:** Je Gebäudetyp wird gemessen, welchen Durchsatz deine Gebäude im Save haben, abzüglich Skaleneffekt und Forschung. Der Rest sind Gesetze, Firmen, Events, Staatsmerkmale usw. Er fließt als „Landesbonus (Save)“ in die Rechnung ein. Bei Gebäudetypen, die du noch nicht hast, gibt es nichts zu messen; dort ist der Landesbonus 0.
- **Skaleneffekt:** +1 % Durchsatz je besetzter Stufe (anteilig, ab 0), bis zur Obergrenze. So ist es im Save gemessen: 0,79 besetzte Stufen ergeben +0,79 %, eine Stufe +1 %. Neue Stufen werden beim stärksten bestehenden Standort angebaut und erhalten dessen Skaleneffekt.

### Lieferkette: Verbindungen

- Jede Vorstufe hängt unter ihrem **größten tatsächlichen Abnehmer**. Die Linie fällt unter dem Warensymbol des Abnehmers herab. Kreisläufe wie Werkzeuge ↔ Eisen werden an der schwächsten Verbindung aufgebrochen.
- **„Geht an“** listet alle Abnehmer mit Menge: Ziel, Gebäude der Kette, Engpass im Save. Ein Klick springt zur Zeile.
- Was nur gebaut wird, um Engpässe aus dem Save zu decken, steht getrennt unter **„Engpässe im Save ausgleichen“**.

### Wo bauen?

- Bewertet werden alle eigenen Staaten: Durchsatz nach dem Bau (Skaleneffekt des Standorts + dort gemessener Bonus) × lokaler Verkaufspreis ÷ Marktpreis × Anteil der Stufen, die sich besetzen lassen.
- **Arbeitskräfte:** Arbeitslose + Bauern je Staat aus dem Save (ohne Sklaven). ⚠ heißt: dort reichen sie nicht für alle neuen Stufen.
- **Rohstoffgebäude** (Minen, Plantagen, Holzfäller …) nur in Staaten mit bestehendem Standort, weil die Vorkommen je Staat (`map_data/state_regions`) noch nicht eingelesen sind.

### Preise

- **Gespeicherte Kurse:** Das Spiel speichert Kurse je Ware für deinen Markt (und weitere Märkte) sowie den Weltmarkt-Kursverlauf der letzten 52 Wochen. Diese Werte nutzt der Atlas direkt.
- **Geschätzte Kurse:** Für Märkte ohne gespeicherte Kurse (z. B. den britischen) rechnet er: Weltmarkt-Kurs × (Umsatz ÷ Menge der Gebäude im Markt) ÷ (Umsatz ÷ Menge weltweit). Gegen gespeicherte Kurse geprüft liegt das im Mittel 23 % daneben, deshalb steht dort „geschätzt“.

- **Lokaler Preis** im Staat (bei „Wo bauen?“): Marktkurs × (Umsatz ÷ Menge der Gebäude im Staat) ÷ (Umsatz ÷ Menge im Markt).
- **Preis nach dem Bau:** Preis = Grundpreis × (1 + 0,75 × (Nachfrage − Angebot) ÷ min(Nachfrage, Angebot)), höchstens ±75 %. Das Verhältnis Nachfrage/Angebot wird aus dem aktuellen Preis zurückgerechnet (der Verbrauch der Bevölkerung steht nicht im Save). Neue Stufen erhöhen das Angebot, ihr Verbrauch die Nachfrage der Vorstufen.
- **Warenmarge je Stufe** = Ausstoß × Preis − Eingänge × Preis, zu den Preisen nach dem Bau, ohne Löhne.

### Konsum der Bevölkerung

Die gekauften Mengen speichert das Spiel nicht, wohl aber alles, woraus sie folgen. Der Atlas rechnet den Konsum daraus und bezieht ihn in Engpässe, Planer und Börse ein (abschaltbar):
- **Verbraucher:** jeder Pop im Save mit Arbeitskräften, Angehörigen, Wohlstand, Kultur und Staat. Angehörige zählen zur Hälfte (`DEPENDENT_CONSUMPTION_RATIO`), Kleinbauern kaufen nur 5 % am Markt.
- **Bedarf:** Kaufpaket der Wohlstandsstufe je 10.000 Verbraucher (`buy_packages`, `POP_SIZE_PACKAGE`).
- **Aufteilung auf die Waren:** mit den Kaufgewichten des Spiels je Staat und Kultur, die im Save stehen (seit 1.15). Ohne Eichung.
- **Geprüft** am echten Spielstand (USA 1864) gegen die aus Kurs und gespeichertem Handel zurückgerechnete Nachfrage: 20 von 30 Waren innerhalb von ± 20 %, die großen Konsumgüter meist innerhalb von 3 % (Lebensmittel, Dienstleistungen, Kleidung, Tabak, Getreide, Möbel, Holz, Fisch).
- **Ältere Saves** ohne Kaufgewichte: Schätzung nach Angebotsanteilen im Markt, je Ware am Weltmarkt geeicht.

### Handel und Aufträge (Mein Markt)

Kauf- und Verkaufsaufträge speichert das Spiel nicht, weder die Summen noch die Aufschlüsselung. Genau gespeichert sind die Ein- und Ausgänge jedes Gebäudes; die Verkaufsaufträge der Gebäude stimmen damit überein (Glas 1811 im Save, 1810 im Spiel).
- **Handel aus dem Save (seit 1.15):** Ein- und Ausfuhren der Handelszentren stehen je Staat und Ware im Spielstand, gezählt in Einheiten der Handelskapazität. Der Atlas rechnet sie in Mengen um (× gehandelte Menge der Ware × Verfahren des Handelszentrums) und zeigt sie für dein Land, deinen Markt, fremde Märkte und in der Börse; die Spalte „Handel“ zeigt + Einfuhr, − Ausfuhr pro Woche. Geprüft: Mit Handel und Bevölkerungskonsum trifft die Marktbilanz bei 43 von 44 Waren das Verhältnis, das der Kurs vorgibt.
- **Handel aus dem Kurs (ältere Saves):** Der Marktpreis zeigt das Verhältnis von Kauf- zu Verkaufsaufträgen (Preisformel oben). Reicht die eigene Herstellung (mindestens die Hälfte der Nachfrage), gilt Verkauf = Herstellung, und der Kauf folgt aus dem Kurs. Sonst gilt Kauf = Nachfrage (Gebäude + Bevölkerung), und der Verkauf samt Importen folgt aus dem Kurs. Nur mit gespeichertem Marktpreis; dort steht „≈“ vor dem Wert.
- **Marktzugang:** Wie im Spiel zählen Kauf und Verkauf jedes Staats nur × seinem Marktzugang = min(1, Infrastruktur ÷ Infrastrukturbedarf). Beides liest der Atlas je Staat aus dem Save, für jedes Land. Erkannt wird der Bedarf am Inhalt: Er ist die Summe aus Stufen × Bedarf je Stufe der Gebäudegruppe (aus den Spieldateien, ohne Subsistenzbetriebe). Übersicht, Weltmarkt und Börse zeigen deshalb Marktaufträge; der Gebäude-Tab zeigt die echten Mengen und markiert Staaten unter 100 %. Der Reiter „Marktzugang“ zeigt alle Staaten mit Empfehlungen; die Handelskapazität je Staat liest der Atlas ebenfalls aus dem Save. Geprüft an über 60 Saves aus 1.13 und 1.15 (mehrere Partien und Länder). Mit Marktzugang trifft die Marktbilanz den Kurs besser, am deutlichsten 1838 (Median der Abweichung 4,6 % → 1,2 %). Saves aus 1.11: ohne Marktzugang.
- **Gegenprobe der Kurs-Rechnung** mit dem Markt-Fenster im Spiel (Amerika, Save vom 1.2.1871), Saldo Verkauf − Kauf, Atlas / Spiel: Glas −533 / −650, Kleidung −400 / −410, Fleisch −273 / −270, Holz −206 / −240, Lebensmittel −190 / −210. Der Ausreißer Stahl (+47 / −130) kam von der Einfuhr über Handelszentren, die die Kurs-Rechnung nicht sieht; mit dem Handel aus dem Save entfällt er.

### Armee und Flotte

Aus dem Save liest der Atlas jedes Bataillon (Typ, Land, Verband), jeden Verband (Armee oder Flotte), jedes Schiff (Flotte und Entwurf; der Entwurf trägt den Schiffstyp) und die Befehlshaber. Erkannt wird alles am Inhalt, ohne Token-Tabelle. Geprüft am Save vom 1.2.1871: USA mit 5 Armeen (409 Bataillone) und 2 Flotten (61 Schiffe), alle 893 Schiffe der Welt einem Typ zugeordnet. Namen, Gattungen und Werte der Einheiten- und Schiffstypen stammen aus den Spieldateien (`combat_unit_types`, `ship_types`, Lokalisierung). Unbekannte Typen (z. B. aus Mods) erscheinen mit dem Namen aus ihrem Schlüssel und einer geratenen Gattung.

### Bevölkerung und Aufstieg

Schichten (`social_classes`), Berufe und Aufstiegsformeln (`pop_types`, Abschnitt `qualifications`) liest der Extraktor aus den Spieldateien, samt den Beschreibungstexten des Spiels. Aufstieg heißt im Spiel: Die Qualifizierten eines Pops wachsen je Monat um Potenzial × 0,03 % seiner Arbeitskräfte; eingestellt in den neuen Beruf, spaltet sich der Teil als neuer Pop ab. Kleinbauern kaufen nur 5 % ihres Kaufpakets am Markt (`consumption_mult`); das rechnet der Atlas beim Konsum der Bevölkerung ein.

### Formel-Referenz

`docs/FORMELN.md` fasst die Rechenregeln des Spiels zusammen, mit Quelle je Angabe: Markt und Handel, Produktion, Arbeit und Aufstieg, Bevölkerung, Bauen, Staatshaushalt, Schulden und BIP, Bürokratie, Legitimität, Militär, Flotte und das Modifikator-System.

### Modifikatoren

Die Modifikator-Liste im Spiel (z. B. „Bürokratie +9116,7“, „Kompanie-Durchsatzbonus +28 %“) steht nicht im Save; das Spiel berechnet sie beim Laden. Im Save stehen nur zeitlich begrenzte Ereignis-Modifikatoren (Name, Beginn, Ende). Für die Produktion misst der Atlas deshalb den tatsächlichen Durchsatz je Gebäudetyp („Landesbonus“). Darin stecken alle Modifikatoren schon drin. Gegenprobe: Die Bauleistung aus Bausektoren × Verfahren × besetzten Stufen × Durchsatz ergibt 452,5, im Spiel stehen 462,5.

### Gesetze

Die aktiven Gesetze deines Landes liest der Atlas aus dem Save. Die Gesetzesbedingungen der Verfahren stammen exakt aus den Spieldateien (`unlocking_laws`/`disallowing_laws`), für 94 Verfahren.
- Gesperrte Verfahren werden nie empfohlen.
- Im Planer sind sie mit ⛔ markiert, mit dem sperrenden Gesetz im Hinweis, z. B. „Gesperrt durch dein Gesetz: Gehöftbauern“.

### Wirtschaft: was sie kann und was nicht

Grundlage sind die tatsächlichen Warenflüsse aller Gebäude deines Landes, so wie sie im Spielstand stehen (pro Woche). Den Verbrauch der Bevölkerung speichert das Spiel nicht; der Atlas schätzt ihn aus Pops und Kaufpaketen (siehe oben). Den Handel der Handelszentren liest er seit 1.15 direkt aus dem Save, bei älteren Saves rechnet er ihn aus dem Marktpreis zurück. Alle Mengen zählen wie im Markt-Fenster je Staat × Marktzugang. Ohne Bevölkerungskonsum zeigt er Engpässe nur bei Waren, die deine Gebäude verbrauchen (Vorprodukte wie Stahl, Glas, Werkzeuge); Konsumgüter wie Kleidung erscheinen dann getrennt als „Endprodukte“. „Bessere Verfahren“ rechnet mit Grundwerten ohne Boni; Löhne, Arbeitskräfte und Zufriedenheit sind nicht berücksichtigt.

### Savegame einlesen (experimentell)

Unter **Spiele → Savegame einlesen** wählst du eine `.v3`-Datei, z. B. `Dokumente/Paradox Interactive/Victoria 3/save games/autosave.v3`. Oder du stellst mit **„Live mit Save-Ordner verbinden“** eine Dauerverbindung zum Ordner `save games` her (Chrome, Edge, Brave). Der Dialog öffnet sich in „Dokumente“; es genügt, „Paradox Interactive“ zu wählen, den Rest des Pfads (`Victoria 3/save games`) findet der Atlas selbst. Einen Pfad direkt öffnen darf ein Browser nicht, und den Ordner „Dokumente“ selbst lässt er nicht zu. Dann wird alle 20 s der neueste Spielstand gesucht und automatisch übernommen, auch während du spielst und der Browser im Hintergrund ist. Der Ordner wird gemerkt. Nach dem Neuladen genügt ein Klick auf „Wieder verbinden“, dann fragt der Browser einmal nach der Erlaubnis. Gelesen werden normale (binäre) Spielstände und Autosaves, außerdem Klartext- und mit Rakaly umgewandelte Spielstände. Stammt ein Save aus einer anderen Spielversion als die Spieldaten des Atlas oder enthält er Mod-Inhalte, steht beim Einlesen ein Hinweis (mit Liste der unbekannten Inhalte). Übernommen werden Forschung, vorhandene Gebäudestufen und die meistgenutzten Verfahren deines Landes, je Partie in einen eigenen Plan. Ist das Land nicht eindeutig, wählst du es aus. Gründest du im Spiel eine Nation (z. B. Preußen → Deutschland), folgt der Plan der Partie dem neuen Land, mit Namen und Landesfarbe. Dynamisch entstandene Länder (Kürzel D00 … D98) haben im Spielstand keinen lesbaren Namen und erscheinen als „Neues Land D04“. Geprüft an echten 1.15.3-Spielständen, manuell gespeichert und Autosaves, siehe „Bekannte Grenzen“.

## Ordner

```
Produktionsatlas.html     fertige App (eine Datei, offline)
LICENSE · NOTICE          Unlicense für den eigenen Code; Spielinhalte ausgenommen
LEGAL.md                  Rechtliches: Marken, Spielinhalte, Datenschutz, Entfernung auf Anfrage
src/                      Quellcode: index.html, css/app.css, js/*.js
data/gamedata.json        alle Spieldaten in einem Modell (aus den Spieldateien, © Paradox)
data/icons/               Spielsymbole (WebP, © Paradox)
tools/build.py            baut Produktionsatlas.html (nur Python-Standardbibliothek)
tools/extract_gamedata.py erzeugt gamedata.json aus den Spieldateien (für neue Versionen)
tests/                    Rechen-, Spielstand-, Extraktor- und Oberflächentests
```

### Quellcode-Module (`src/js`)

| Datei | Aufgabe |
|---|---|
| `model.js` | Datenzugriff: Verfahrenskombinationen, Hersteller/Verbraucher, Forschungsabhängigkeiten |
| `solver.js` | Rechenkern: Stufen über die ganze Kette, Kreisläufe, Nebenprodukte, Modifikatoren |
| `savegame.js` | Spielstand lesen: Container/ZIP, Binär-Leser ohne Token-Tabelle, Klartext-Parser, Auswertung je Land, Diagnose |
| `economy.js` | Wirtschaftsanalyse: Bilanz je Ware, bessere Verfahren, Ausgleichsplan |
| `store.js` | Pläne/Spiele speichern, Export/Import |
| `i18n.js` | Oberflächentexte DE/EN, Zahlenformat |
| `ui.js` | DOM-Helfer, Symbole, Fokus-Erhalt beim Neuzeichnen |
| `view_*.js`, `app.js` | die vier Ansichten, Navigation |

`model.js`, `solver.js`, `savegame.js`, `store.js` und `i18n.js` kommen ohne Browser aus und sind unter Node testbar.

## Entwickeln

```bash
python tools/build.py
```

```bash
node --test tests/*.test.js
```

```bash
python -m unittest discover tests
```

```bash
node tests/e2e.js
```

Mit einem echten Spielstand zusätzlich: `V3_REAL_SAVE="<Pfad>.v3" V3_REAL_TAG=USA node --test tests/*.test.js`.

Der letzte Test braucht Playwright mit Chromium und erzeugt nebenbei Bildschirmfotos in `Abnahme/`. Die bleiben lokal und werden nicht eingecheckt.

### Neue Spielversion

```bash
python tools/extract_gamedata.py "<Steam>/steamapps/common/Victoria 3/game" --version 1.16
```

```bash
python tools/build.py
```

Gelesen werden `common/goods`, `buildings`, `production_method_groups`, `production_methods`, `technology`, `laws`, `country_definitions`, `state_traits`, `defines` (Preisformel, Konsum, Skaleneffekt), `static_modifiers` (Grundwerte, Skaleneffekt), `building_groups` (Gruppen und Skaleneffekt je Gebäude), `buy_packages`, `pop_needs`, `pop_types`, Einheiten- und Schiffstypen, `map_data/state_regions` (Vorkommen je Staat) und die deutsche und englische Lokalisierung. Liegen die Ordner in Teilkopien, gibt man mehrere Ordner an; der erste muss `common/goods` usw. enthalten.

Danach die ausgegebenen Zähler (vorher/jetzt) prüfen und die Tests laufen lassen. Geprüft mit den echten Dateien von 1.15.3.

## Rechenannahmen

- Durchsatz skaliert Ein- und Ausgänge eines Gebäudes gleichermaßen.
- Skaleneffekt: +1 % je besetzter Stufe (`ECONOMY_OF_SCALE_START_LEVEL` = 0), bis zur Obergrenze (20 % + Forschung). Für Eisenbahn, Hafen und Bausektor gilt er nicht.
- Geprüft am echten Save (9909 Gebäude aller Länder): Verfahren × besetzte Stufen × Durchsatz ergibt bei 92 % der Warenflüsse genau den gespeicherten Wert. Die übrigen erklären sich durch Mangelstrafen (Ausstoß bis −75 %), Unterhalt von Armee und Flotte über Logistikzentren und Werften, Bausektoren (verbrauchen nur für genutzte Baupunkte), Waren-Multiplikatoren einzelner Staaten (z. B. Wein) und Handelszentren.
- Volle Belegschaft. Gebäude verbrauchen ihre Eingänge bei der gerundeten Stufenzahl, so wie im Spiel.
- Haushalte, Militär und Staat als Verbraucher sind nicht Teil der Rechnung. Gerechnet wird, was du als Ziel einträgst.

## Bekannte Grenzen

- **Spielstände:** Geprüft an über 60 echten Spielständen aus 1.13 und 1.15.3 (manuell gespeichert und Autosaves, mehrere Partien, Spieljahre 1837 bis 1922) und einem Klartext-Save aus dem Debug-Modus. Die Feldbedeutungen erkennt der Atlas aus dem Inhalt; jede Erkennung ist gegen den Klartext-Save desselben Spielstands geprüft. Neue Spielversionen können das ändern. Saves aus 1.11 werden gelesen, die Gegenprobe der besetzten Stufen passt dort aber nur zu 43–76 %.
- **Verbrauch der Bevölkerung** steht nicht als Menge im Save; der Atlas rechnet ihn aus Pops, Kaufpaketen und den Kaufgewichten (siehe oben). Abgeschaltet zeigt er Engpässe nur bei Waren, die Gebäude verbrauchen.
- **Waren-Multiplikatoren einzelner Staaten** (z. B. Wein +7 %) und Mangelstrafen bildet der Planer bei neuen Stufen nicht ab. Neue Stufen zählen im Planer voll, auch in Staaten mit Marktzugang unter 100 %.
- **Marktzugang:** Der Atlas nimmt Infrastruktur ÷ Bedarf aus dem Save. Ob Besetzung (bis −50 %) und eine fehlende Hafenverbindung von Überseestaaten darin schon stecken, ist ungeprüft. Die empfohlene Stufenzahl für Eisenbahn und Hafen ist ein Richtwert ohne Modifikatoren des Staats (z. B. Markthauptstadt +25 %, nicht eingegliedert −25 %).
- **Vorkommen:** Aus den Spieldateien kommen gedeckelte Vorkommen und Ackerland je Staat. Wie viel von Öl, Gummi und Gold im Spiel schon entdeckt oder erschöpft ist, liest der Atlas nicht.
- **Warenmarge** im Planer: ohne Löhne. Die Rentabilität zeigt den gespeicherten Gewinn je Gebäude; Löhne rechnet der Atlas nicht nach.
- **Andere Spielversion oder Mods:** Der Atlas rechnet mit den Spieldaten von 1.15.3 und weist beim Einlesen darauf hin, wenn ein Save aus einer anderen Version stammt oder Gebäude, Verfahren oder Technologien enthält, die das Spiel ohne Mods nicht kennt.
- **Live-Verbindung:** Der echte Ordner-Dialog lässt sich nicht automatisch testen; geprüft ist die Logik mit einem nachgebauten Ordner. Brave ist nur nachgestellt getestet.
- **Browser:** getestet in Chromium (Desktop 1440 px, Mobil 390 px). Firefox und Safari sind ungetestet. „Ordner beobachten“ gibt es nur in Chrome, Edge und Brave; die Dateiauswahl funktioniert überall.

## Lizenz und Rechtliches

- **Eigener Code und Doku:** gemeinfrei unter der [Unlicense](LICENSE). Nutzen, ändern und weitergeben ohne Bedingung.
- **Spielinhalte** (`data/icons/`, `data/gamedata.json` und deren Kopien in der HTML) gehören Paradox Interactive AB und sind von der Lizenz ausgenommen; siehe [NOTICE](NOTICE).
- Inoffizielles, nicht kommerzielles Fan-Werkzeug, nicht mit Paradox Interactive verbunden. „Victoria 3“ und „Paradox Interactive“ sind Marken der Paradox Interactive AB.
- Läuft nur lokal im Browser, ohne Server und ohne Tracking.

Alles Weitere steht in [LEGAL.md](LEGAL.md), auch zum Datenschutz, zu Spielständen und zur Entfernung auf Anfrage.
