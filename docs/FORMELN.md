# Victoria 3: Formeln und Modifikatoren (Version 1.15.3)

Arbeitsreferenz für den Produktionsatlas. Grundlage sind die Spieldateien von 1.15.3 (`game/common`, `00_defines.txt`, Lokalisierung), drei echte Spielstände (1861, 1870, 1871) und, wo die Dateien schweigen, Entwicklertagebücher und Community-Quellen.

**Kennzeichnung**
- **[SD]** steht so in den Spieldateien.
- **[SAVE]** ist am echten Spielstand nachgeprüft.
- **[DD]** stammt aus einem Entwicklertagebuch oder aus Patchnotes.
- **[CD]** ist aus der Community oder abgeleitet; plausibel, aber nicht belegt.
- **[?]** ist offen. Das betrifft meist Rechnungen im Programm des Spiels, die in keiner Datei stehen.

**Quellen**
- **Spieldateien und Spielstände:**
  - Spieldateien 1.15.3 vom Nutzer: `common/` komplett, Lokalisierung deutsch und englisch.
  - Echte Saves, nur lokal, nie im Repo.
- **Abgleich der Spieldateien:**
  - Öffentliche Datenauszüge 1.15.3, Stand jeweils identisch mit den Nutzerdateien:
    - github.com/settintotrieste/V3-Vanilla-Extract
    - github.com/jakeOmega/Vic3TimelineExtended (`vanilla_parsed`)
  - Save-Analysator Garibaldi, github.com/OakenTrader/Garibaldi. Seine Haushaltsposten sind auf 1.13 geeicht.
- **Entwicklertagebücher:**
  - #11 (Arbeitsplätze und Qualifikation)
  - #27 (Technologie)
  - #77 (Landkrieg)
  - #101 (Arbeitszufriedenheit, Patch 1.5.5)
  - #177 und #178 (Schiffsentwurf und Seekampf, Patch 1.13)
  - #196 (Patch 1.15)
- Wiki und Paradox-Forum waren aus der Arbeitsumgebung nicht erreichbar; davon gibt es nur Suchauszüge.

---

## 1. Grundregeln der Modifikatoren

- **Stapeln:** Alle Einträge desselben Schlüssels werden je Geltungsbereich addiert [SD].
- **Endwert:** `(Basis + Σ _add) × (1 + Σ _mult)`, danach begrenzt [SD, aus der Verwendung]. Beispiele für Grenzen: Angriff und Verteidigung mindestens 1, Baueffizienz mindestens 0,05.
- **`percent = yes`** ändert nur die Anzeige (×100 und %). `building_throughput_add = 0.25` heißt also +25 %, addiert zu allen anderen Durchsatzwerten [SD, `modifier_types.md`].
- **Geltungsbereich nach Präfix** (der längste Treffer gilt) [SD]:
  - `country_` wirkt nur aufs Land.
  - `state_` wirkt auf alle Staaten.
  - `goods_output_` erreicht Gebäude, Staaten und Länder, aber keine Militärverbände.
  - `goods_input_` erreicht auch Militärverbände; so entsteht der Unterhalt der Einheiten.
- **Skalierung in Produktionsverfahren** [SD]:
  - `level_scaled`: × Stufe (darüber werden auch die Arbeitsplätze gesetzt).
  - `workforce_scaled`: × besetzte Stufen (0 bis Stufe).
  - `unscaled`: unverändert.
  - `throughput_scaled`: für Monumente.
- `building_throughput_mult` gibt es in 1.15.3 nicht.
- `_factor` ist nur eine Namensvariante bei fünf Schlüsseln.
- **Im Save stehen keine zusammengerechneten Modifikatoren** [SAVE]. Nur zeitlich begrenzte Ereignis-Modifikatoren sind gespeichert (Name, Beginn, Ende). Den Landesbonus misst der Atlas deshalb am tatsächlichen Durchsatz.
- `script_docs` in der Spielkonsole schreibt `modifiers.log` mit allen Modifikator-Typen in den Ordner `Documents/Paradox Interactive/Victoria 3/logs`.

## 2. Markt und Preise

- **Preis** [SD, SAVE]:
  - Preis = Grundpreis × (1 + 0,75 × clamp((Kauf − Verkauf) / ((F − 1) × min(Kauf, Verkauf)), −1, 1)).
  - `PRICE_RANGE` = 0,75, also Preise zwischen 25 % und 175 % des Grundpreises.
  - F = `BUY_SELL_DIFF_AT_MAX_FACTOR` = 2: Doppelt so viel Kauf wie Verkauf ergibt den Höchstpreis. `MIN_GOODS_PRICE` = 1.
  - Mangelstrafe ab Angebot/Nachfrage < `GOODS_SHORTAGE_PENALTY_THRESHOLD` = 0,5. Sie liegt zwischen 0,05 und 0,5 und ändert sich um 0,01 pro Tag. Fehlt ein Eingang ganz, sind es 0,75. Militärgebäude reagieren 5× schneller [SD]. Die genaue Kurve ist [?].
- **Aufträge im Save** [SAVE]:
  - Weder Summen noch Aufschlüsselung (Gebäude, Pops, Handel) sind gespeichert.
  - Gespeichert sind die Ein- und Ausgänge jedes Gebäudes; die Verkaufsaufträge der Gebäude stimmen damit überein (Glas 1811 im Save, 1810 im Spiel).
  - Gespeichert sind außerdem Kurse je Markt (nicht für jeden Markt) und der Weltmarkt-Verlauf: 52 Wochen im Ringspeicher.
- **Handel aus dem Kurs** (Atlas) [SAVE]:
  - Kauf/Verkauf folgt aus dem Kurs.
  - Reicht die eigene Herstellung für mindestens die Hälfte der Nachfrage, gilt Verkauf = Herstellung. Sonst gilt Kauf = Nachfrage.
  - Gegen das Markt-Fenster meist innerhalb von 10–20 %. Ausreißer: Stahl.
- **Handel in 1.15** [SD]:
  - Gehandelt wird über Handelszentren und Welthandels-Knoten (bis 4 je Marktgebiet).
  - Knoten-Wertung je Staat:
    - 10 je Hafenstufe
    - 1 je £100 000 Staats-BIP
    - 0,1 je Handelskapazität
    - 100 für die Markthauptstadt
    - Mäßige Kälte ×0,75, strenge Kälte ×0,5
  - Handelsvorteil: Basis 100. Er wird zu einem Preisaufschlag von 1 + (relativer Vorteil − 1) × 0,25.
  - Was den Vorteil verschiebt:
    - Produktion im Marktgebiet bis +200
    - Prestigegüter bis +100
    - Handelsabkommen bis +100
    - Vertragshäfen bis +200
    - Embargo bis −100
    - Krieg bis −75
  - Einen entfernten Knoten zu nutzen senkt den Weltmarktzugang linear, höchstens bis ×0,25.
- **Zölle und Subventionen** [SD]:
  - Satz aus dem Handelsgesetz × Stufe (0,25 / 0,5 / 1,0).
  - Protektionismus: Importe und Exporte +50 %. Merkantilismus: Importe +50 %, Exporte +20 %. Freihandel: keine Zölle.
- **Meerengen und Piraterie** [SD]:
  - Meerengen-Zoll: 5 / 10 / 20 % des Warenwerts, ×2 bei Kontrolle beider Ufer.
  - Piraterie: Ware zum halben Wert verkauft.
- **Marktzugang und lokaler Preis** [SD für die Werte; die Verknüpfung ist CD]:
  - Marktzugang = min(1, Infrastruktur / Infrastrukturbedarf).
  - Lokaler Preis: Der Marktpreis wird mit Marktzugang × 0,75 gewichtet, der Rest ist der lokale Ausgleichspreis.
  - Nicht eingegliederte Staaten −0,1, Naturhafen +0,05, Bankrott −0,1.
  - Besetzung senkt den Marktzugang um bis zu 50 %.
- **Aufträge im Markt** [SD, Tooltip-Texte]: Kauf und Verkauf eines Staats zählen nur × seinem Marktzugang.
  - **Kauf:**
    - Gebäudeeingänge (auch Regierung, Militär, Bausektor)
    - Konsum der Pops (Kleinbauern nur 5 %)
    - Schiffsunterhalt
    - Exporte der Handelszentren
    - Sklavenwaren
  - **Verkauf:**
    - Gebäudeausstoß
    - Importe der Handelszentren (wirken wie eigene Herstellung)
    - Piraterie
  - Mobilisierte Bataillone verdoppeln die Eingänge ihrer Kasernen.
- **Monopol** [SD]: Preis +0,2 × monopolisierter Anteil.
- **Handelszentrum je Stufe** [SD]:
  - 800 Angestellte, 200 Ladenbesitzer.
  - +10 Handelskapazität, +1 Handelsänderung pro Woche.
  - Handelsflotte als Eingang: 3–6 je nach Verfahren. Das Verfahren ändert die Menge je Kapazität um −50 % bis +100 %.
  - Menge je Kapazität = Handelsmenge der Ware × (1 + Mult). Beispiele: Getreide 12, Kohle 7, Stahl 4; Standard 10.
  - Gewinn je Kapazität = (|Handelspreis − lokaler Preis| + Exportsubvention − Zoll) × Menge. Die Zentren verschieben Kapazität zu den einträglichsten Waren.
  - Handelspreis = Weltpreis × (1 ± (relativer Vorteil − 1) × 0,25), jeweils zugunsten des Zentrums. Im Schnitt ergibt das den Weltpreis.
  - Weitere Vorteile: Markthauptstadt ×1,05, Freihandel ×1,25, je Kapazität +0,0005 (bis +0,2).
- **Weltpreis** [SD, Form CD]: aus Importen gegen Exporte, dazu eine feste Nachfrage von 10 × Handelsmenge.
- **Konsum der Bevölkerung** [SD; die Aufteilung ist CD]:
  - Ausgaben je Bedürfnis = Kaufpaket(Wohlstand) × (Arbeitskräfte + 0,5 × Angehörige) / 10 000 × `consumption_mult`.
  - Kaufpaket gesamt in £ je 10 000 und Woche:

    | Wohlstand | 1 | 10 | 20 | 30 | 40 | 50 |
    |---|---|---|---|---|---|---|
    | Kaufpaket | 151 | 355 | 921 | 2428 | 6215 | 16 010 |

  - Anteil einer Ware ∝ Gewicht × max(min-Anteil, min(Angebotsanteil, max-Anteil)). Lokale Herstellung zählt zum Angebot.
  - Anteile ändern sich je Schritt höchstens um 0,01 + 0,09 × |Δ|. Preise spielen bei der Wahl keine Rolle.
  - Menge = Ausgaben × Anteil / Grundpreis. Bezahlt wird zum lokalen Preis plus Verbrauchssteuer.
  - Obsession: Nachfrage ×1,5, Ausgaben +25 %. Tabu: ×0,5. Prestigegüter: Nachfrage × (1 + 0,5 × Anteil).
- **Wohlstand** [SD; die Form ist CD]:
  - Er steigt, wenn das Einkommen mindestens 1,02 × Kaufpaket der nächsten Stufe beträgt (Tempo 0,2 × Abstand).
  - Er sinkt, wenn das Einkommen unter 0,98 × Kaufpaket der eigenen Stufe liegt (Tempo 0,1 × Abstand).
- **Lebensstandard** [SD]:
  - Grundlage ist der Wohlstand, dazu Zu- und Abschläge (z. B. Verschmutzung −3).
  - Prestigegüter: bis +20 %.
  - Mangel an Nicht-Nahrung wirkt nur über Preis und Wohlstand.
- **Ernährungssicherheit** [DD #131]:
  - 1 − (Ausgaben für Grundnahrung ÷ erwartete Gesamtausgaben) − Mangel an Grundnahrung.
  - Hunger unter 0,4, schwerer Hunger unter 0,2.
- **Lohn eines Pops** [SD]: Grundlohn des Gebäudes × Lohngewicht × Diskriminierung × Subsistenzfaktor.
  - Aristokraten und Kapitalisten leben von Dividenden.
  - Normallohn = Durchschnittslohn der Industrie (Ersatzwert 500). 1,0 Subsistenzertrag zählt wie Lohnsatz 150.
  - Mindestlohn-Ziel `building_minimum_wage_mult`: Arbeitsschutz +0,1, Lohnzuschüsse +0,1, Altersrente +0,15.
- **Gebäudefinanzen** [SD]:
  - Umsatz = Ausstoß × lokaler Preis. Saldo = Umsatz − Eingänge − Löhne.
  - Rücklagen:
    - Von positivem Gewinn fließen 25–50 % in die Rücklagen.
    - Obergrenze £25 000 je Stufe, Eigentümergebäude £10 000, Subsistenz £0.
    - Der Rest wird Dividende.
  - Reinvestition = Dividende × Beitrag des Berufs (Kapitalisten 0,30 …) × (1 + Gesetzes-Effizienz).
  - Regierungsgebäude zahlen Normallohn × (1 + Regierungslohn-Stufe −0,3 … +0,3). Ihre Waren zahlt der Staatshaushalt.

## 3. Produktion

- **Ausstoß je Ware** [SD für die Teile; Reihenfolge CD]:
  - Ausstoß = besetzte Stufen × Σ Verfahren `goods_output_add` × (1 + T) × (1 + `goods_output_<ware>_mult`).
  - Eingang = besetzte Stufen × Σ `goods_input_add` × (1 + T).
  - Durchsatz T = Σ `building_throughput_add` (allgemein, Gebäudetyp, Gebäudegruppe samt Obergruppen) + Skaleneffekt.
- **Skaleneffekt** [SD]:
  - +0,01 Durchsatz je Stufe über der ersten, gerechnet mit den besetzten Stufen (Patch 1.7).
  - Obergrenze `building_economy_of_scale_level_cap_add`: Basis 20.
    - +10 durch die Technologie „Mechanisierte Werkstätten“
    - +20 durch „Schichtarbeit“
    - +10 durch ein Machtblock-Prinzip (Verkehr 3)
    - +10 durch die Unternehmer-Eigenschaft eines Firmenleiters
    - Höchstens also 70.
  - Nur für Gruppen mit `economy_of_scale = yes`: Industrie, Landwirtschaft, Viehzucht, Plantagen, Rohstoffe, Stadtzentrum, Versorger, Energie, Regierung.
  - Nicht für Subsistenz, Handel, Marine, Eigentümergebäude, Monumente.
- **Weitere Durchsatzquellen** [SD]:
  - Zahlungsausfall −50 %. 10 % davon wirken sofort, die volle Strafe nach 365 Tagen.
  - Nicht eingegliederter Staat −10 % (Industrie, Regierung, Militär).
  - Verwüstung −25 %. Blockade −75 % × Blockadestufe.
  - Prestigegüter als Eingang: +20 % × ihr Anteil am Eingangswert.
  - Firmenbonus: 0,1 Basis, je +0,1 für Prestige- und Spitzenrang, × Anteil der Stufen im Besitz der Firmenzentrale.
  - Staatsmerkmale, Gesetze und Technologien.
- **Produktivität** [SD]:
  - (Wochenumsatz − Materialkosten) / Beschäftigte × 52.
  - „Hoch“ ab 1,5×, „niedrig“ unter 0,66× des Durchschnitts desselben Gebäudetyps.

## 4. Arbeit, Löhne, Aufstieg

- **Einstellen** [SD]:
  - Je Beruf wöchentlich 1–10 % der Vollbeschäftigung. Die Rate ändert sich um 0,01 pro Woche.
  - Eingestellt wird nur bei mindestens 15 % Gewinnmarge (Eigentümergebäude 50 %) und mindestens £3 Jahresertrag je Beschäftigtem.
  - Beschäftigte wechseln erst ab 10 % mehr Lohn (`MIN_RAISE_TO_HIRE`).
  - Entlassene: 10 % werden radikal.
- **Löhne** [SD]:
  - Höchstens 10 % Änderung pro Woche. In den ersten 2 Wochen bleibt der Lohn fest.
  - Ziel: 0,67 × erwarteter Lebensstandard der Beschäftigten.
  - Lohnerhöhung, wenn Beschäftigte unter 0,9 × Ziel liegen und die Marge über 20 % ist.
  - Lohnsenkung, wenn alle über 1,2 × Ziel liegen oder die Marge unter 10 % fällt.
  - Ausländische Eigentümer: Lohnziel −25 % × Fremdanteil.
  - Mindestlohnsatz £10 je 10 000 Beschäftigte pro Woche.
- **Arbeitszufriedenheit** (seit 1.5.5) [SD, DD]:

  | Bestandteil | Wert |
  |---|---|
  | Basis | −130 |
  | Neu eingestellt | +1000 |
  | Je Punkt Lebensstandard über dem erwarteten | +3 |
  | Je % Lohn über dem Normallohn | +1 |
  | Kaufpaket leistbar | +1000 |
  | Kaufpaket nicht leistbar | −100 |
  | Regierungsstelle | +50 |

  Davon hängt ab, wer sucht oder auswandert.
- **Schichten** [SD, `social_classes`]:

  | Schicht | Pop-Typen |
  |---|---|
  | Oberschicht | Aristokraten, Kapitalisten |
  | Mittelschicht | Akademiker, Bürokraten, Geistliche, Ingenieure, Bauern (farmers), Offiziere, Ladenbesitzer |
  | Unterschicht | Angestellte (clerks), Arbeiter, Maschinisten, Kleinbauern (peasants), Sklaven, Soldaten |

  Abweichende Ordnungen gelten für das britisch-indische Kastensystem und das Edo-System.
- **Erwarteter Lebensstandard** [SD]:
  - Unterschicht 5, Mittelschicht 10, Oberschicht 15.
  - Dazu 5 × Alphabetisierung (bei Subsistenz × 0,25).
  - Steuerstufe: von −1/−2/−3 bei sehr niedrig bis +3/+5/+7 bei sehr hoch (Unter-/Mittel-/Oberschicht).
- **Aufstieg ist Einstellung** [DD #11, SD]:
  - Wer für einen besser bezahlten Beruf qualifiziert ist und eingestellt wird, spaltet sich als neuer Pop gleicher Kultur, Religion und gleichen Staats ab.
  - Ohne Qualifikation einstellbar: Arbeiter, Kleinbauern, Sklaven, Soldaten.
  - Abstieg: Arbeitslose bleiben in ihrem Beruf. Fällt ihr Wohlstand auf 10 oder darunter, werden sie Arbeiter.
- **Qualifikation** [SD]:
  - Jeder Pop-Typ hat ein Skript, das je Pop einen Monatswert V ergibt.
  - Qualifizierte = clamp(Qualifizierte + V × 0,0003 × Arbeitskräfte × (1 + Σ `state_pop_qualifications_mult`), 0, Arbeitskräfte).
  - Bei Spielstart sind 60 Monate vorgerechnet.
  - Schlägt die Voraussetzung fehl, ist V = −1 oder −2: Qualifikationen bauen sich ab.
  - Multiplikatoren:
    - Erlass „Soziale Mobilität fördern“ +25 %
    - Zunftsystem −20 %
    - Staatsbürgerschaftsgesetze je Akzeptanzstufe −10 % bis −50 %
  - Im Save steht je Pop eine Liste mit 8 Einträgen, vermutlich die Qualifizierten je Ziel-Beruf; die Zuordnung ist [?].
  - Beispiel: Arbeiter mit 25 % Alphabetisierung, Ziel Angestellte: V = 0,25 × 20 × 2 = 10, also 0,3 % der Arbeitskräfte pro Monat.
- **Formeln je Beruf** [SD, `pop_types/*.txt`]:
  - A = Alphabetisierung (0–1), W = Wohlstand (1–99).
  - In allen Fällen gilt außerdem:
    - Leibeigene Kleinbauern: 0 bzw. stark gekürzt.
    - Kultur mit Akzeptanz unter Stufe 4: meist × 0,1.

  | Beruf | Voraussetzung | Wert V | Bevorzugt (×) |
  |---|---|---|---|
  | Akademiker | A > 0,2 | (A − 0,2) × 20 + W/10 | Angestellte 5, Aristokraten 5 |
  | Aristokraten | W ≥ 15 | ((W − 14)/20 + max(0, (W − 20)/5)) × (0,5 + A/2) | Bürokraten 2, Offiziere 3, Bauern/Geistliche 5 |
  | Bürokraten | A > 0,2 | (A − 0,2) × 20, × 2 (Akzeptanz 5) bzw. × 1,5 (Akzeptanz 4) | Angestellte 5, Geistliche 5 |
  | Kapitalisten | W > 10 | (W − 10)/5 + 2 × A | Ladenbesitzer 5, Ingenieure 5 |
  | Geistliche | A > 0,2 | (A − 0,2) × 20 | Akademiker 5, Aristokraten 5 |
  | Angestellte | keine | A × 20 | Arbeiter 2 |
  | Ingenieure | A > 0,2 | (A − 0,2) × 10 + W/20 | Maschinisten 5, Angestellte 4 |
  | Bauern | keine | min(W, 30)/2 | Kleinbauern 2, Arbeiter 2 |
  | Maschinisten | keine | max(0, A − 0,1) × 20 | Arbeiter 2 |
  | Offiziere | akzeptierte Kultur oder Soldat | max(0, A − 0,2) × 10 | Aristokraten 5 |
  | Ladenbesitzer | keine | max(0, W − 5) | Angestellte 5, Bauern 4 |

  Sonderregeln:
  - Geistliche: × 0,2 bei Religion mit geringer Akzeptanz, × 0,5 bei völliger Trennung von Kirche und Staat, × 0,1 bei Atheisten.
  - Offiziere: × 5 für Soldaten im Krieg und im Einsatz, × 0,1 unter Bauernaufgeboten, × 0 unter Kriegerkaste (außer Oberschicht).
  - Arbeiter, Kleinbauern, Sklaven und Soldaten brauchen keine Qualifikation.
- **Pop-Eigenschaften** [SD]:

  | Beruf | Lohngewicht | Ziel-Alphabetisierung | Bildungszugang |
  |---|---|---|---|
  | Aristokraten, Kapitalisten, Offiziere | 5 | | |
  | Akademiker, Bürokraten | 4 | | 0,5 |
  | Geistliche | 3 | | 0,5 |
  | Ingenieure | 3 | | 0,25 |
  | Ladenbesitzer | 3 | | |
  | Angestellte | 1,5 | | 0,25 |
  | Kleinbauern | 0,2 | | |
  | Akademiker, Geistliche, Ingenieure | | 0,8 | |
  | Kapitalisten | | 0,7 | |
  | Aristokraten | | 0,6 | |
  | Offiziere | | 0,5 | |
  | Bürokraten | | 0,4 | |

  - Arbeitende Erwachsene: Basis 25 %. Aristokraten 20 %, Sklaven 50 %. Frauenrechte bis +15 %.
  - Kleinbauern verbrauchen nur 5 % (`consumption_mult` 0,05).

## 5. Bevölkerung

- **Konsum** [SD, SAVE-geeicht]:
  - Verbraucher = Arbeitskräfte + 0,5 × Angehörige.
  - Bedarf = Verbraucher / 10 000 × Kaufpaket[Wohlstand][Bedürfnis].
  - Aufteilung auf die Waren eines Bedürfnisses nach Gewicht × Angebotsanteil, begrenzt durch min/max-Anteil.
  - Menge = Wert / Grundpreis. Der Atlas eicht das je Ware am Weltmarkt.
- **Geburten und Sterbefälle je Monat** nach Lebensstandard (stückweise linear) [SD]:

  | Lebensstandard | 0 | 5 | 10 | 15 | 20 | ≥25 |
  |---|---|---|---|---|---|---|
  | Geburten ‰ | 4,5 | 4,5 | 4,5 | 3,2 | 1,9 | 0,6 |
  | Sterbefälle ‰ | 5,5 | 4,5 | 2,81 | 1,12 | 0,79 | 0,45 |
  | Netto %/Jahr | −1,2 | 0 | +2,0 | +2,5 | +1,3 | +0,2 |

  Zu- und Abschläge:
  - Alphabetisierung: Geburten −10 % × A.
  - Arbeitslosigkeit: Geburten −40 % × Quote.
  - Dünn besiedelt: Geburten +50 %.
  - Hunger: Geburten bis −70 %, Sterbefälle bis +60 %. Schwerer Hunger: −90 % / +100 %.
  - Verwüstung: Sterbefälle +100 %.
- **Alphabetisierung** [DD #27, SD]:
  - Sie strebt über Geburten und Sterbefälle zum Bildungszugang.
  - Wachstum 0,002 Basis.
  - Bildungszugang durch:
    - Pop-Typ (s. o.)
    - Wohlstand × Technologie
    - Religionsschulen +0,10
    - Öffentliche Schulen +0,125 je Stufe
  - Die genaue Gleichung ist [?].
- **Binnenwanderung** [SD; die Verknüpfung ist CD]:
  - Sog = 2 × Ø Lebensstandard + min(30, 30 × offene Stellen / Beschäftigte) + min(10, …) − min(50, 50 × Arbeitslose / Beschäftigte), × (1 + `state_migration_pull_mult`).
  - Ziel muss mindestens 75 % des besten Sogs haben.
  - Obergrenze je Woche: 500 + 5 × Infrastruktur, höchstens 0,5 % der Bevölkerung.
- **Massenmigration** [SD]: ab Kulturunruhe 0,15 und mindestens 100 000 Auswanderern. 2 % pro Woche × Unruhe. Dauer 12 Monate.

## 6. Bauen, Infrastruktur, Verstädterung

- **Baupunkte je besetzter Stufe Bausektor** [SD]:

  | Verfahren | Baupunkte | Eingänge |
  |---|---|---|
  | Holz | 2 | 75 Holz, 25 Stoff |
  | Eisenrahmen | 5 | 40 Holz, 20 Stoff, 50 Eisen, 10 Werkzeuge |
  | Stahlrahmen | 10 | 50 Stahl, 40 Glas, 10 Sprengstoff, 20 Werkzeuge |
  | Lichtbogen | 15 | wie Stahlrahmen, dazu Strom und Kupfer |

  Dazu kostenlos: +10 Baupunkte × min(1, 0,2 + 0,8 × BIP / 2 000 000). Die genaue Rechnung ist [CD]; Spieler sind per Spielregel von dieser Skalierung ausgenommen.
- **Baukosten** [SD]:

  | Stufe | Punkte | Beispiel |
  |---|---|---|
  | Sehr niedrig | 100 | Verwaltung |
  | Niedrig | 200 | Weizenfarm |
  | Mittel | 400 | Eisenmine, Hafen |
  | Hoch | 600 | Lebensmittelindustrie |
  | Sehr hoch | 800 | Stahlwerk, Eisenbahn |
  | Monument | 2500 | |
  | Kanal | 5000 | |

- **Fortschritt je Projekt und Woche** [SD]:
  - Höchstens 10 Basis, je +10 / +5 durch vier Technologien, also bis 40.
  - × Effizienz (mindestens 0,05).
  - Effizienz:
    - Bausektor-Verfahren je Stufe
    - Bürokratieüberschuss +10 %
    - Unruhe −33 %
    - Verwüstung −50 %
- **Privat zuerst** [SD]: Diesen Anteil der wöchentlichen Bauleistung bekommen private Projekte zuerst:

  | Wirtschaftssystem | Anteil privat |
  |---|---|
  | Planwirtschaft | 10 % |
  | Traditionalismus | 25 % |
  | Genossenschaften | 35 % |
  | Interventionismus | 50 % |
  | Laissez-faire | 75 % |

- **Investitionsfonds-Beitrag je Beruf** [SD]: Kapitalisten 30 %; Aristokraten, Geistliche, Ladenbesitzer 20 %; Ingenieure, Bürokraten 15 %; Maschinisten, Bauern 10 %.
- **Infrastruktur** [SD]:
  - Basis 3 + Häfen (3/4/5) + Eisenbahn (20–55 je Stufe) + Bevölkerungsanteil, × (1 + Mult).
  - Mult: Markthauptstadt +25 %, nicht eingegliedert −25 %.
  - Bedarf = Σ Stufen × Gruppenwert. Schwerindustrie 2,5, Leichtindustrie 1,5, Bergbau 2, Landwirtschaft 1, Handel 0,5, Militär 0,2.
- **Verstädterung** [SD]:
  - Σ Stufen × Gruppenwert: Industrie und Regierung 20, Bergbau 10, ländlich 5, Kanäle 100.
  - Stadtzentrum ≈ Verstädterung / 100 (Technologien senken den Teiler).

## 7. Staatshaushalt

- **Im Save** [SAVE]:
  - Je Land zwei Wochenlisten: Einnahmen (16 Plätze) und Ausgaben (22 Plätze).
  - Beweis: Ausgaben-Platz 10 (Zinsen) ist in allen drei Saves genau bei den Ländern mit Schulden belegt (50 von 50) und bei keinem ohne (0 von 290).
  - Der Verlaufswert im Finanzblock ist das Vermögen der nächsten Woche (Vermögen + Saldo).
- **Belegung laut Garibaldi (1.13)** [CD]:

  | Liste | Platz und Posten |
  |---|---|
  | Einnahmen | 1 Einkommensteuer · 2 Kopfsteuern · 3 Verbrauchssteuern · 4 Dividendensteuer · 5 Diplomatiepakte · 7 Investitionsfonds · 8 Gelddruck · 9 Zölle · 10 Staatsdividenden · 11 Reparationen · 12 Verträge · 13 Meerengen-Zoll · 15 Versorgungsnetz |
  | Ausgaben | 0 Zusätzliches · 1 Regierungssklaven · 2 Regierungswaren · 3 Regierungsgehälter · 4 Militärsklaven · 5 Militärwaren · 6 Militärgehälter · 7 Bauwaren · 8 Subventionen · 9 Exportsubventionen · 10 Zinsen · 11 Diplomatiepakte · 13 Sozialhilfe · 14 Verluste Staatsanteile · 15/16 Verträge · 17/18 Schiffbau · 19/20 Schiffsunterhalt · 21 Schifffahrtswege |

  USA 1871 passt dazu: Bauwaren 284 862, Zinsen 8 947, Schiffsunterhalt 769 + 329.
- **Steuersätze nach Gesetz** (sehr niedrig → sehr hoch) [SD]:
  - Verbrauchssteuer: 15–35 %.
  - Einkommensteuer: proportional 10–30 %, progressiv 10–20 %, Kopfsteuersystem 5–15 %.
  - Dividendensteuer: proportional 2,5–20 %, progressiv 10–30 %.
  - Kopfsteuer: £0,40–1,00 je Kopf. Bodensteuer: £0,40–1,00 (Landsteuer-Gesetz).
  - Bauern und Kleinbauern zahlen Bodensteuer statt Kopfsteuer.
- **Steuerstufe** [SD]: von sehr niedrig bis sehr hoch Legitimität +10 bis −20, Radikale aus Bewegungen −20 % bis +100 %.
- **Steuerkapazität** [SD]:
  - Bedarf = Bevölkerung / 10 000.
  - Kapazität = 100 je Staat + 25 je Technologie (5 Stück) + Verwaltung (2/10/15/30 je Stufe).
  - Multiplikatoren: Hauptstadt +25 %, ernannte Bürokraten +25 %.
  - Fehlende Kapazität mindert die Steuererhebung bis −100 %.
- **Verbrauchssteuer** [SD]:
  - Preisaufschlag; gezahlt nur von Pops, nicht von Gebäuden.
  - Kostet Autorität je Ware: Getreide 500; Fisch, Stoff, Holz, Lebensmittel, Kleidung, Möbel 300; Papier, Dienstleistungen u. a. 200.
- **Steuerverschwendung** [SD]:
  - Bürokratiemangel bis +100 %.
  - Unruhe +25 / 50 / 75 % ab 0,25 / 0,5 / 0,75.
- **Gelddruck** [SD]:
  - (500 + min(BIP / 1000, 200 000) + Goldminen) × (1 + Mult).
  - Goldminen 250–1000 je Stufe, Goldfelder 500. +10 % je Finanztechnologie.
  - Nur das inländisch gehaltene BIP zählt.
- **Staatsdividenden** [SD]: Gewinn der Staatsanteile × (1 − Reinvestition) × Effizienz − Verschwendung. Effizienz 0,25 Basis, bis +0,4 bei Planwirtschaft.

## 8. Schulden, Reserven, BIP

- **Wochenfluss** [SD, SAVE]: Überschuss tilgt erst Schulden, dann füllt er die Goldreserven. Fehlbetrag leert erst die Reserven, dann wachsen die Schulden.
- **Goldreserven-Obergrenze** [SD]: 0,2 × Jahres-BIP, mindestens 1000. Darüber bringt jedes Pfund weniger Gold.
- **Kreditlimit** [SD]: Σ Rücklagen aller Gebäude + 100 000 + 0,5 × BIP.
- **Zinsen** [SD; die Verknüpfung ist CD]:
  - Jahreszins = (0,20 − 0,02 je Finanztechnologie) × (1 + Σ Mult); wöchentlich ÷ 52.
  - Rang-Mult: Großmacht −0,5, Großmacht-Anwärter −0,25, kleine Macht 0, unbedeutend +0,25, nicht anerkannt bis +1,0. Laissez-faire −0,25.
- **Zahlungsausfall** [SD]:
  - Tritt ein, wenn die Schulden das Kreditlimit übersteigen.
  - Durchsatz −50 %, Angriff und Verteidigung −50 % (voll nach 365 Tagen). Der Bau stoppt.
- **Bankrott** [SD]:
  - Löscht die Schulden und die verliehenen Rücklagen.
  - 10 % aller Pops werden radikal.
  - 10 Jahre Strafen: Prestige −75 %, Zins ×1,5 u. a.
- **BIP** [SD, SAVE]:
  - Jahreswert der Produktion zu Marktpreisen abzüglich der Eingänge (laut Spieltext).
  - Im Save steht je Land ein Wochenverlauf; er ist die Kurve im BIP-Fenster. Der Atlas nimmt den letzten Wert. USA 1871: 67,4 Mio im Save, 68,0 Mio im Spiel zehn Tage später, Platz 4 wie im Spiel.
  - Das größte Feld im Finanzblock ist nicht das BIP.
  - Verwendung:
    - Prestige 3 je £1 Mio
    - Kredit 0,5×
    - Reservengrenze 0,2×
    - Gelddruck ÷ 1000
    - Knoten-Wertung

## 9. Bürokratie, Autorität, Einfluss

- **Überschuss und Mangel** [SD]: Die Wirkung ist voll bei 2× Produktion zu Verbrauch bzw. umgekehrt.

  | Kapazität | Überschuss | Mangel |
  |---|---|---|
  | Bürokratie | Bau +10 % | Steuerverschwendung +100 % |
  | Autorität | Gesetze +25 % | Opposition −10, Radikale +20 % |
  | Einfluss | Druckmittel +25 % | Prestige −50 % |

- **Bürokratie** [SD]:
  - Produktion: 100 + Verwaltung (10/50/65/100 je besetzter Stufe), × (1 + Mult).
  - Verbrauch je eingegliedertem Staat: 10 + 4 × Bevölkerung / 100 000.
  - Weitere Kosten: Institutionen; je verstaatlichter Gebäudestufe 1; Befehlshaber.
- **Autorität** [SD]:
  - Produktion: 100 + Gesetze (Autokratie +200, Staatsreligion +200 …) + Beliebtheit des Herrschers, × (1 + Mult).
  - Kosten:
    - Interessengruppe unterdrücken oder fördern: 200
    - Erlass: 100
    - Firmenprivileg: 100
    - Verbrauchssteuern: siehe Abschnitt 7
- **Einfluss** [SD]:
  - Produktion: 100 + Rang (Großmacht 1000, Großmacht-Anwärter 750, kleine Macht 600, unbedeutend 500), × (1 + Mult).
  - Paktkosten richten sich nach dem Rang des Partners (Großmacht ×2,0).

## 10. Legitimität, Interessengruppen, Gesetze

- **Legitimität** [SD für die Teile; die Verknüpfung ist CD]:
  - Basis + Staatsoberhaupt-Bonus + Regierungsanteil an Schlagkraft × Faktor + Stimmenanteil × Faktor − Inkohärenz − 20 je Gruppe über der Regierungsgröße.
  - Begrenzt auf 0–100.
- **Stufen der Legitimität** [SD]:

  | Stufe | Ab | Wirkung |
  |---|---|---|
  | Illegitim | 0 | Gesetze nur mit Bewegung |
  | Inakzeptabel | 25 | Gesetze −25 % |
  | Umstritten | 50 | |
  | Legitim | 75 | Loyale |
  | Rechtmäßig | 90 | Gesetze +25 % |

- **Interessengruppen** [SD]:
  - Mächtig ab 20 % Schlagkraft, marginal unter 5 %.
  - Zustimmung ±20: Gesetze ±5, laufende Änderungen bis 20, Loyale/Radikale ±15, Löhne.
- **Gesetzgebung** [SD; die Verknüpfung ist CD]:
  - Prüfabstand 100 Tage (Regierungsform 200, Machtverteilung/Wirtschaft/Sklaverei 150) ÷ (1 + Tempo).
  - Fortschritt = 2 × Erfolg − Blockade.
  - Drei Rückschläge: Das Gesetz scheitert, 730 Tage Pause.

## 11. Militär

- **Einheiten** [SD]:

  | Einheit | Angriff | Verteidigung | Unterhalt je Bataillon/Woche |
  |---|---|---|---|
  | Uneinheitliche Infanterie | 10 | 10 | keiner |
  | Linieninfanterie | 20 | 25 | 1 Handfeuerwaffen |
  | Plänklerinfanterie | 25 | 35 | 2 Handfeuerwaffen, 1 Munition |
  | Kanonenartillerie | 25 | 15 | 1 Artillerie |
  | Mobile Artillerie | 30 | 15 | 2 Artillerie |
  | Schrapnellartillerie | 45 | 25 | 3 Artillerie, 3 Munition |
  | Husaren | 15 | 10 | 1 Getreide |
  | Dragoner | 20 | 25 | 1 Getreide, 2 Handfeuerwaffen |
  | Kürassiere | 25 | 20 | 1 Getreide, 2 Handfeuerwaffen |
  | Lanzenreiter | 30 | 20 | 2 Getreide, 2 Handfeuerwaffen, 2 Eisen |
  | Schiffsseesoldaten | 20 | 25 | 1,5 Handfeuerwaffen |
  | Landeseesoldaten | 25 | 35 | 2,5 Handfeuerwaffen, 1,5 Munition |

  Jedes Bataillon hat 1000 Mann.
- **Schlachtgröße** [SD]:
  - Aus Bataillonen an der Front, mit Zufallsabzug.
  - Obergrenze ⌈(5 + Infrastruktur/2) × Geländebreite⌉. Geländebreite: Ebene 1,5 … Gebirge 0,4.
  - Zahlenvorteil nur mit General, × bis 3.
- **Verluste je Runde** [SD für die Konstanten; Formel ?]: Tödlichkeit 0,001–0,005, 50 % aus Truppenstärke, 150 % aus Angriff gegen Verteidigung.
- **Befehlsgrenze** [SD]:
  - Generäle je Rang: 30 / 60 / 80 / 125 / 200 Bataillone.
  - Darüber: Organisation −50 %.
- **Mobilisierung** [SD]:
  - 5–20 Tage, abhängig von der Infrastruktur.
  - Pflicht-Paket: +0,75 Getreide je Bataillon und +50 % Waffen.
  - Zusatzoptionen: Extra-Versorgung, Erste Hilfe und andere.
- **Flotte** (seit 1.13, einzelne Schiffe mit Entwürfen) [SD, DD]:

  | Schiff | Gruppe | Trefferpunkte | Besatzung | Panzerung |
  |---|---|---|---|---|
  | Fregatte | Kreuzer | 700 | 500 | 5 |
  | Linienschiff | Großkampfschiffe | 1600 | 800 | 12 |
  | Truppentransporter | Kreuzer | 750 | 150 | 3 |
  | Eisentruppentransporter | Kreuzer | 1500 | 200 | 8 |
  | Frühes Panzerschiff | Großkampfschiffe | 2800 | 1000 | 35 |
  | Panzerfregatte | Kreuzer | 1200 | 600 | 17 |
  | Turmschiff | Großkampfschiffe | 1600 | 200 | 20 |
  | Versorgungsschiff | Versorgungsschiffe | 1000 | 300 | 8 |

  - Seekampf: Bereitschaft bis 100, dann Schuss. Fehlschuss 5–90 %. Abschirmung lenkt bis 90 % der Treffer um. Kritische Treffer halbieren die Panzerung.
  - Marineverwaltung je Stufe: 1000 Matrosen.

## 12. Offene Punkte

- **Nur am Bildschirm oder per Abgleich zu klären:**
  - Reihenfolge der Haushaltsposten in 1.15.3. Dafür reicht ein Screenshot des aufgeklappten Haushalts in derselben Woche wie ein Save.
  - Zuordnung der Qualifikationsliste je Pop im Save.
  - Formel für Verluste je Kampfrunde.
  - Kurve der Mangelstrafe.
  - Gleichung der Alphabetisierung.
- **Aus dem Save messbar:**
  - Reihenfolge von Durchsatz und Waren-Multiplikator.
  - Bataillone je Kasernenstufe.
