# Wörterbuch-Quellen

Stand der Recherche: Die Entwicklungsumgebung hatte nur Zugriff auf `raw.githubusercontent.com`,
die npm-Registry und `api.github.com` (eingeschränkt). kaikki.org, Hugging Face, Wikimedia-Dumps,
FreeDict-Download-Server und GitHub-Release-Assets waren **nicht erreichbar**. Alles unten mit
Status „geprüft“ wurde tatsächlich geladen und importiert; „nicht erreichbar“ heißt, dass die
Quelle hier nicht lag – sie ist aber lokal mit Internetzugang nutzbar.

Schritt-für-Schritt für neue Rechner: [SETUP_DICTIONARY_DATA.md](SETUP_DICTIONARY_DATA.md).

## Übersicht

| Sprache | Quelle | Inhalt | Status | Lizenz (zu prüfen) |
|---|---|---|---|---|
| alle | [hermitdave/FrequencyWords](https://github.com/hermitdave/FrequencyWords) (2018, OpenSubtitles; Japanisch: Jahrgang 2016, für 2018 gibt es keine 50k-Liste) | Top-50k Häufigkeitsrang je Sprache | **geprüft, importiert** (de, en, es, fa, ja) | Code MIT; Daten aus OpenSubtitles – Nutzungsbedingungen beachten |
| de, en, es | [natema/wordhoard](https://github.com/natema/wordhoard) – Beispiel-CSVs (Top 2000) | Lemma, Wortart, Genus, Häufigkeit, **CEFR-Schätzung** (Goethe-Anker für Deutsch) | **geprüft, importiert** | Daten CC BY-SA 4.0 |
| es → en | [freedict/fd-dictionaries](https://github.com/freedict/fd-dictionaries) `spa-eng` | 4.502 Lemmata mit englischen Übersetzungen (TEI XML) | **geprüft, importiert** | GPL-2.0+ |
| fa ↔ de | Bestehendes Repo: `FarsInGermanDictionary`-Export (`legacy-fa-de.json`) | 7.507 Vokabeln mit Aussprache, deutschen Bedeutungen, Phrasen | **geprüft, importiert** | eigene Daten des Nutzers |
| alle | [kaikki.org](https://kaikki.org) (Wiktextract, Wiktionary-Extrakt, JSONL) | Bedeutungen, **Beispielsätze mit Übersetzung**, Übersetzungen, Genus, Themen – für de, en, es, fa | **fa: importiert** (wird vom Seed-Job automatisch geladen, ~100 MB); de/en/es optional (1–3,5 GB, Datei von Hand in `backend/data/cache/`) | Wiktionary: CC BY-SA 4.0 / GFDL |
| de, en, es | [natema/wordhoard](https://github.com/natema/wordhoard) – vollständiger Datensatz (GitHub Releases, SQLite + CSV) | Alle Lemmata (~70k Deutsch), Formen, CEFR-Schätzung | **nicht erreichbar** (Release-Assets) – Importer nimmt die CSV direkt | CC BY-SA 4.0 |
| de ↔ en | FreeDict `deu-eng` / `eng-deu` | Zweisprachige Übersetzungswörterbücher | **nicht gefunden** – in `fd-dictionaries` liegen nur manuell gepflegte Wörterbücher; die generierten liegen unter download.freedict.org (nicht erreichbar) | GPL |
| fa ↔ de | Übersetzungstabellen aus englischem und deutschem Wiktionary (kaikki.org, `kaikki.org-dictionary-English.jsonl.gz`, `dewiktionary/raw-wiktextract-data.jsonl.gz`) | Persisch-Deutsch-Paare nur innerhalb derselben Bedeutungszeile, Wortart beachtet, Mundarten/Eigennamen/Affixe gefiltert; ~6.700 zusätzliche persische Wörter mit deutscher Bedeutung | **importiert** (Seed-Job lädt ~850 MB) | CC BY-SA 4.0 / GFDL |
| de → en, fa | Deutsches Wiktionary (kaikki.org, `dewiktionary/raw-wiktextract-data.jsonl.gz`, `importers/wiktionary-de.ts`) | Deutsche Grundwörter aus der Häufigkeitsliste und den Kursinhalten: Wortart, Genus, Formen, englische und persische Übersetzungen (keine deutschen Definitionen), kurze Beispielsätze; Quelle `dewiktionary:de` | Seed-Schritt `wiktionary-de` (dieselbe Datei wie oben) | CC BY-SA 4.0 / GFDL |
| fa ↔ en | FreeDict `eng-fas` / `fas-eng` | Persisch–Englisch | **nicht gefunden** (siehe oben) | GPL |
| de | GerVLPro (CEFR-Liste produktiven Wortschatzes, 4.015 Einträge) | CEFR-Niveaus | Veröffentlicht (LREC 2026), **kein Download gefunden** | prüfen |
| es | ELELex / CEFRLex Spanisch (14.290 Einträge, A1–C1) | CEFR-Niveaus, rezeptiv | Download bei UCLouvain CENTAL – **nicht erreichbar** | CC BY-NC? prüfen |
| fa | CEFR-Listen | – | **nichts gefunden** | – |

## Japanisch (Wörterbuch)

| Quelle | Inhalt | Status | Lizenz |
|---|---|---|---|
| [jmdict-simplified](https://github.com/scriptin/jmdict-simplified) Release 3.6.2 (JMdict, Stand 2026-10-26) | `jmdict-eng` (218.963 Einträge), `jmdict-ger` (129.105), `jmdict-examples-eng` (Tatoeba-Sätze) | **geprüft, importiert** | JMdict © EDRDG, CC BY-SA 4.0; Tatoeba CC BY 2.0 FR |
| FreeDict `jpn-eng` (JMdict-Stand 2016-02-26) | dieselben Daten, veraltet, ohne Deutsch und Beispiele | **bewusst nicht verwendet** | CC BY-SA 3.0 |

Lemma ist das häufigste Kanji (bei „meist in Kana geschrieben“ das Kana – ebenso, wenn alle Kanji-Schreibungen selten,
veraltet oder nur zum Suchen gedacht sind, z. B. `の` statt `乃`); die Lesung steht in `romanization`,
alle anderen Schreibweisen sind als Wortformen suchbar (`たべる` findet `食べる`, auch in der Schnellsuche).

JMdict kennzeichnet gebräuchliche Wörter („common“, rund 22.600 Einträge); das steht in `lexemes.common` und ordnet die
Suche dort, wo es keinen Häufigkeitsrang gibt. Die Häufigkeitsliste (Untertitel 2016) ist grob zerlegt: einzelne Kana
bekommen nur dann einen Rang, wenn sie Partikeln oder Hilfswörter sind (`の`, `は`, `だ`), nicht als Bruchstücke gebeugter Formen.

```bash
# Dateien aus dem Release laden (*.json.tgz), entpacken nach backend/data/cache/
npm run import:dictionary -- jmdict --file data/cache/jmdict-eng-3.6.2.json
npm run import:dictionary -- jmdict --file data/cache/jmdict-ger-3.6.2.json
npm run import:dictionary -- jmdict-examples --file data/cache/jmdict-examples-eng-3.6.2.json
```

Die importierte Version (`dictDate`) steht in `import_runs`. Eine gleiche oder ältere Datei wird übersprungen,
`--force` importiert trotzdem; eine neuere ersetzt die alten JMdict-Einträge.

### Umschrift (Romaji) und Furigana

Wörter werden zur Laufzeit aus ihrer Kana-Lesung umgeschrieben (`packages/shared/src/romaji.ts`). Für Sätze braucht es eine
Zerlegung in Wörter; die macht `scripts/build-romaji.mjs` einmalig mit [kuromoji.js](https://github.com/takuyaa/kuromoji.js) 0.1.2
(Apache-2.0, Wörterbuch IPADIC © NAIST). kuromoji ist keine Abhängigkeit der App, sondern liegt beim Erzeugen in einem eigenen Ordner:

```bash
npm install --prefix <ordner> kuromoji@0.1.2
node --import ./node_modules/tsx/dist/loader.mjs scripts/build-romaji.mjs <ordner>
```

Ergebnis: `backend/data/sources/ja-romaji.jsonl.gz` (Wörterbuch-Sätze, eingetragen vom Seed `course`),
`backend/reference/examples/ja-romaji.json` (Lernpfad) und `web/public/grammar/ja/readings.json` (Lektionen), jeweils Romaji und der Satz mit Furigana (`食[た]べる`). Gegen die 436 Kana-Lesungen
in den Lektionen stimmen 430 überein; einzelne Lesungen können also falsch sein. Nach neuen Sätzen oder Lektionen erneut ausführen.

## Zeichen (Kana und Kanji)

| Quelle | Inhalt | Status | Lizenz |
|---|---|---|---|
| [KanjiVG](https://kanjivg.tagaini.net) (Release r20250816) | Strichpfade in Strichreihenfolge (SVG, 109×109) für Kana und Kanji | **geprüft, eingebunden** (`web/public/glyphs/ja/strokes/`) | CC BY-SA 3.0 |
| [kanji-data](https://github.com/davidluzgouveia/kanji-data) (KANJIDIC2-Auszug) | Strichzahl, Schuljahr, Häufigkeitsrang, JLPT-Stufe (neu, N5–N1, inoffiziell), englische Bedeutungen, On/Kun-Lesungen | **geprüft, eingebunden** (`web/public/glyphs/ja/index.json`); WaniKani-Felder werden nicht übernommen | Code MIT, KANJIDIC2 CC BY-SA 4.0 (EDRDG) |

Neu erzeugen: `node web/scripts/build-glyph-data.mjs` (lädt von raw.githubusercontent.com) oder mit
`--kanjivg <entpackter kanji-Ordner> --kanjidata <kanji.json>`. Aufgenommen werden alle Jōyō-Kanji und alle Kanji mit JLPT-Stufe (2.383)
sowie 71 Hiragana und 71 Katakana. Deutsche Bedeutungen fehlen in KANJIDIC2; angezeigt wird Englisch.

Persisches Alphabet (`web/public/glyphs/fa/`): eigene Strichdaten und Texte, erzeugt mit `node scripts/build-glyphs-fa.mjs`, CC BY-SA 4.0.
Strichfolge und Hinweise sind maschinell erstellt und noch nicht von Muttersprachlern geprüft.

## Kursinhalte (maschinell erzeugt)

Der Seed-Schritt „Kursinhalte“ (`course`, `importers/course.ts`) bringt die Wörter der Lernpfade
(`backend/reference/paths/{de,ja}/*.json`) und die Themenbegriffe (`backend/data/seeds/themes.json`, de/en/fa/ja) ins
Wörterbuch; beides entsteht aus `backend/content/` mit `node backend/scripts/content.mjs build`. Quelle `ai:course`: von
einem Sprachmodell geschrieben und **nicht von Muttersprachlern geprüft**, Lizenz: eigene Daten des Projekts.
Bedeutungen der Pfadwörter stehen an erster Stelle; Einträge, an denen Menschen gearbeitet haben, bleiben unberührt.
Niveau: für Deutsch gilt die Stufe des Lernpfads, für Japanisch und Persisch wird nur Fehlendes ergänzt (Japanisch auch
aus der JLPT-Liste `reference/levels/ja.json`). Der Lauf ist idempotent und löscht keine Wörter.

Persische Pfadwörter haben je einen einfachen und einen längeren Satz (`backend/content/fa/examples/` →
`reference/examples/fa.json`, ebenfalls Quelle `ai:course`). Englisch übersetzte persische Beispielsätze haben zusätzlich eine maschinell
erstellte deutsche Übersetzung (`reference/examples/fa-de.json`, Quelle `ai:translation`); gezeigt wird die Muttersprache, sonst Englisch mit Kennzeichnung. Angezeigt werden Beispielsätze aller Sprachen vom einfachen zum
schwierigen (`orderExamples` in `packages/shared/src/examples.ts`): erst der Satz aus dem Lernpfad, dann übersetzte Sätze nach
Länge, dann Wendungen, Sätze ohne Übersetzung und zuletzt Dichtung, die beim Kennenlernen ganz wegfällt.

## Ergänzungen (maschinell erzeugt)

Nach allen Importen bleiben Lücken: persische Wörter, die Wiktionary nur englisch erklärt, japanische Grundwörter ohne
deutschen Eintrag in JMdict (`住む`, `書く`, `から`, `こんにちは` …) und Umgangssprache, die in keiner Quelle steht (`چیکار`, `اینجوری`).
Dafür gibt es `backend/data/sources/supplement-<sprache>.jsonl` und den Seed-Schritt „Ergänzungen“ (`importers/supplement.ts`):

| Sprache | Inhalt | Umfang | Quelle in `senses.source` |
|---|---|---|---|
| Persisch | deutsche Bedeutungen für Einträge, die sonst nur englische haben (alle mit Häufigkeitsrang, Länder/Städte/Namen, ein Teil der übrigen) | ca. 5.100 Lexeme | `ai:fa` |
| Persisch | fehlende Wörter mit Umschrift, deutscher und englischer Bedeutung (Umgangssprache, häufige Adverbien, gebrochene Plurale) | ca. 190 Lexeme | `ai:fa` |
| Japanisch | deutsche Bedeutungen für gebräuchliche Einträge und JLPT-Wörter ohne Eintrag in `jmdict-ger` | ca. 1.000 Einträge | `ai:ja` |
| Persisch | regelbasiert, ohne Sprachmodell: „plural of X“ → „Plural von X (Bedeutung von X)“, Verbformen, Vornamen | ca. 3.400 Lexeme | `derived:fa` |

- Die Texte unter `ai:*` hat ein Sprachmodell (Claude) aus dem eigenen Sprachwissen und den englischen Bedeutungen der
  Quelle geschrieben. **Sie sind nicht von Muttersprachlern geprüft.** Die Quelle ist im Experten-Review sichtbar
  (`ai:fa`, `ai:ja`) – das ist die Liste, die zuerst gegengelesen werden sollte. Lizenz: eigene Daten des Projekts.
- **Ergänzungen füllen nur Lücken:** Hat ein Lexem in der Sprache schon eine Bedeutung aus einer anderen Quelle, wird
  nichts hinzugefügt. Kommt später eine bessere Quelle dazu (z. B. eine neue JMdict-Version mit deutschem Eintrag),
  fällt die Ergänzung beim nächsten Lauf von selbst weg.
- Format, eine Zeile je Eintrag: `{"lemma":"…","pos":"noun","reading":"かな","rom":"…","de":["…"],"en":["…"],"forms":["…"],"create":true}`.
  `create` legt das Wort an, wenn es fehlt; `forms` sind weitere Schreibweisen (suchbar).
- Derselbe Schritt hinterlegt für Persisch Schreibungen ohne Hamza-Träger als Formen (`تاثیر` findet `تأثیر`) und trägt
  für Einträge, die nur aus der Legacy-Liste stammen, die Wortart nach, soweit sie an der deutschen Bedeutung sicher
  abzulesen ist (Substantiv, Verb).
- Offen: rund 2.800 seltene persische Einträge (veraltet, mundartlich, Fachwörter; alle ohne Häufigkeitsrang) haben
  weiterhin nur eine englische Bedeutung, ebenso die rund 88.000 nicht gebräuchlichen japanischen Einträge ohne
  deutschen JMdict-Eintrag. Englische Bedeutungen für rein deutsch erklärte persische Wörter fehlen ebenfalls.

```bash
npm run seed -w backend -- supplement        # nur die Ergänzungen neu einspielen (idempotent)
```

### Letzter Schritt für Persisch: Durchsicht (`importers/curate.ts`)

Läuft am Ende der Ergänzungen und lässt sich einzeln starten:
`npm run import:dictionary -w backend -- curate --lang fa --file data/sources/corrections-fa.jsonl`

1. **Umschrift:** alle Einträge in der Schreibweise der Lernpfade (ā š č ž x q j y v ow ey).
2. **Korrekturliste** `backend/data/sources/corrections-fa.jsonl`: falsche Bedeutungen entfernen (متر „Erbse“), Hauptbedeutung
   setzen, Wortart berichtigen, Mundartwörter aus Übersetzungstabellen entfernen. Format siehe Kopf der Datei `curate.ts`.
3. **Lernpfad-Wörter:** Bedeutung und Umschrift aus dem Lernpfad stehen an erster Stelle (`ai:paths-fa`), fehlende Wörter werden
   angelegt, doppelte Einträge ohne Wortart zusammengeführt.

IDs bleiben dabei gleich, und Einträge, die Menschen in der App geprüft oder geändert haben, werden nicht angefasst.
Durchgesehen (vom Sprachmodell, nicht von Muttersprachlern) sind alle Lernpfad-Wörter und -Sätze sowie die Einträge der
häufigsten 5.000 Wörter aus den freien Quellen; die maschinell ergänzten ab Rang 1.100 nur in Stichproben.

## Was das für „vollständig“ bedeutet

- **Deutsch, Englisch, Spanisch:** Häufigkeit für 50.000 Lemmata; CEFR nur für die Top-2000 (wordhoard).
  Vollständige Wörterbücher mit Beispielsätzen liefern kaikki.org-Extrakte – siehe „Nächster Schritt“.
- **Persisch:** rund 25.300 Lexeme, davon 22.500 mit deutscher und 19.700 mit englischer Bedeutung, 21.700 mit Umschrift;
  Häufigkeitsrang für 11.600. Keine CEFR-Daten (Niveaus werden aus der Häufigkeit geschätzt).
- **Japanisch:** rund 216.700 Lexeme, alle mit englischer, 128.700 mit deutscher Bedeutung; 22.660 als gebräuchlich markiert,
  24.600 mit Häufigkeitsrang.
- **Kategorien (A1…C2):** Derzeit nur CEFR-Schätzungen aus wordhoard (de/en/es, Top 2000).
  Die Datenstruktur erlaubt weitere Kategorien (`categories.kind`, z. B. `topic`).

## Nächster Schritt: vollständige Wiktionary-Daten lokal importieren

Auf deinem Rechner mit Internetzugang:

```bash
# JSONL pro Sprache von kaikki.org herunterladen (große Dateien, mehrere GB für Deutsch/Englisch)
# Beispiel-URL-Schema – bitte auf kaikki.org/dictionary/rawdata.html prüfen:
#   https://kaikki.org/dictionary/German/kaikki.org-dictionary-German.jsonl
#   https://kaikki.org/dictionary/Spanish/kaikki.org-dictionary-Spanish.jsonl
#   https://kaikki.org/dictionary/Persian/kaikki.org-dictionary-Persian.jsonl

cd backend
npm run import:dictionary -- kaikki --lang de --gloss-lang en --file ~/Downloads/kaikki.org-dictionary-German.jsonl
npm run import:dictionary -- kaikki --lang es --gloss-lang en --file ~/Downloads/kaikki.org-dictionary-Spanish.jsonl
npm run import:dictionary -- kaikki --lang fa --gloss-lang en --file ~/Downloads/kaikki.org-dictionary-Persian.jsonl
```

**Wichtig:** Der kaikki-Importer ist nach dem Wiktextract-Schema geschrieben (`word`, `pos`, `senses[].glosses`,
`senses[].examples[].english`, `senses[].topics`, `translations[]`; Letztere werden zu Bedeutungen in der jeweiligen Sprache), aber **noch nicht gegen einen echten Dump
getestet**, weil der hier nicht erreichbar war. Beim ersten Lauf bitte die Zahl der importierten Einträge und
ein paar Stichproben prüfen und Feldnamen anpassen, falls sie abweichen.

Der Import ist idempotent pro Quelle: ein erneuter Lauf ersetzt die Bedeutungen und Beispiele
dieser Quelle, ohne Duplikate zu erzeugen.

## Befehle

```bash
npm run import:dictionary -- starter                   # alle erreichbaren Quellen (ca. 15 s)
npm run import:dictionary -- wordhoard --lang de --file data/sources/wordhoard-de-top2000.csv
npm run import:dictionary -- frequency --lang de --url https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/de/de_50k.txt
npm run import:dictionary -- freedict --from es --to en --file pfad/spa-eng.tei
npm run import:dictionary -- legacy-fa-de --file data/sources/legacy-fa-de.json
npm run import:dictionary -- supplement --lang fa      # Ergänzungen (siehe oben), ebenso --lang ja
npm run seed -- initial                                # alles in der richtigen Reihenfolge, wie im Admin-Bereich
```

Die Reihenfolge ist wichtig: Lexeme mit Wortart entstehen zuerst, Häufigkeitslisten ordnen ihnen danach Ränge zu.
Ein Lexem ohne Wortart (z. B. aus einer Häufigkeitsliste) wird vom ersten Eintrag mit Wortart übernommen, so entstehen
keine Dubletten wie `haus` neben `Haus`.

## Persisch: Umschrift, Aussprache, Dubletten

- **Umschrift:** Wiktextract führt sie als Form mit dem Tag „romanization“, meist zweimal: klassisch (`kitāb`) und
  iranisch (`ketâb`). Übernommen wird die iranische. (Früher suchte der Import in `sounds[].roman`, das es fast nie gibt –
  zwei Drittel der Einträge blieben ohne Umschrift.) Einträge aus der Legacy-Liste behalten deren Umschrift (`ketāb`).
- **Lautschrift:** bevorzugt die iranische Aussprache (`[kʰʲe.t̪ʰɒ́ːb̥]`) statt der zuerst genannten klassischen (`/ki.ˈtaːb/`).
- **Legacy-Liste:** kennt keine Wortart. Auf einer leeren Datenbank entsteht ein Lexem ohne Wortart, das der erste
  Wiktionary-Eintrag mit gleichem Wortschlüssel übernimmt. Gibt es das Wort schon (erneuter Lauf, eingespielter Snapshot),
  wird der vorhandene Eintrag ergänzt; bei Homographen entscheidet die aus der deutschen Bedeutung geratene Wortart
  (`Rücken` → Substantiv `پشت`, nicht die Präposition). Vorher legte jeder weitere Lauf 7.500 Dubletten an.

## Bekannte Lücken

- Persische Schreibvarianten: Die Suche probiert ی/ي und ک/ك. Die Häufigkeitsliste nutzt teils arabische Zeichen.
- Wortformen (Flexion, z. B. „ist“ → „sein“) werden noch nicht ausgewertet; wordhoard liefert sie in der Spalte `forms`.
- Legacy-Phrasen (`hints`) werden als Beispielsätze mit deutscher Übersetzung gespeichert, nicht als eigene Lexeme.

## Niveau-Listen („Lernstand prüfen“) und kuratierte Inhalte

Referenzlisten liegen in `backend/reference/levels/<sprache>.json` (bewusst nicht unter `data/`, das im Container ein Volume ist).
Format: `{ source, levels: [{ id, label, words: ["Lemma|Lesung|Bedeutung"] }] }`. IDs `jlpt-n5` … bzw. `cefr-a1` … werden auf das
interne Niveau abgebildet (JLPT N5≈A1, N4≈A2, N3≈B1, N2≈B2, N1≈C1). Gibt es eine Datei, entfallen die geschätzten Wörterbuch-Niveaus.

| Sprache | Quelle | Stufen | Lizenz |
|---|---|---|---|
| Japanisch | [OpenJLPT](https://github.com/evanclan/OpenJLPT) 0.1.0, Stufen nach [Jonathan Waller](https://www.tanos.co.uk/jlpt/), Lesungen/Bedeutungen aus JMdict | N5–N1 (8.334 Wörter) | CC BY-SA 4.0 (Waller: CC BY); Hinweise in `ja.NOTICE.md`. Inoffiziell – die JLPT-Organisation veröffentlicht keine Wortlisten |
| Englisch | [CEFR-J Vocabulary Profile 1.5](https://github.com/openlanguageprofiles/olp-en-cefrj) (Tono Laboratory, TUFS) | A1–B2 | frei für Forschung und kommerzielle Nutzung mit Quellenangabe (`en.NOTICE.md`) |
| Englisch | Octanove Vocabulary Profile 1.0 (Open Language Profiles) | C1–C2 | CC BY-SA 4.0 |
| Spanisch | [iRead4Skills – Basic Lexicons per Complexity Level](https://zenodo.org/records/10889986) | „sehr leicht/leicht/einfach“ ≈ A1/A2/B1 | CC BY 4.0 |
| Persisch | Häufigkeit aus [Leipzig Corpora](https://wortschatz.uni-leipzig.de/) (Wikipedia, CC BY 4.0) und FrequencyWords (Untertitel, CC BY-SA 4.0), Formen über kaikki.org (CC BY-SA 4.0) auf Grundformen | A1–B2 **geschätzt** (Ränge 1–500, –1.200, –2.500, –4.000) | CC BY-SA 4.0 |
| Deutsch | [DAFlex](https://cental.uclouvain.be/cefrlex/daflex/) (CEFRLex) – `de.nc.json` | A1–C2 | **CC BY-NC-SA 4.0 – nur nicht-kommerziell** |
| Spanisch | [ELELex](https://cental.uclouvain.be/cefrlex/elelex/) (CEFRLex) – `es.nc.json`, ergänzt B2/C1 | B2–C1 | **CC BY-NC-SA 4.0 – nur nicht-kommerziell** |

Dateien `<sprache>.nc.json` sind nur nicht-kommerziell lizenziert. Für einen kommerziellen Betrieb: `LEVELS_NONCOMMERCIAL=off` setzen
(oder die Dateien löschen). Neu erzeugen: `node scripts/build-level-lists.mjs` mit `LEVEL_SOURCES=<Ordner mit den Rohdateien>`.
Alle Quellen stehen auch in der App unter **Profil → Quellen & Lizenzen** (`web/src/pages/AboutPage.tsx`) – neue Quellen dort mit eintragen.

Kuratierte Inhalte:
- **Einstiegsschritte** (`backend/src/starter-paths.ts`, Japanisch) und **Lernpfad-Stationen** (`ROADMAPS`): eigene Auswahl, von Muttersprachlern gegenzuprüfen.
- **Niveau-Pfade Persisch** (`backend/reference/paths/fa/a1.json` … `b2.json`): 99 Einheiten mit 4.230 Wörtern, eigene Zusammenstellung auf Grundlage der
  geschätzten Liste `levels/fa.json`. „Lernstand prüfen“ nutzt dieselben Wörter. Prüfen: `node backend/scripts/check-level-paths.mjs fa`.
  Von Muttersprachlern gegenzuprüfen.
- **Themen-Sammlungen** (`backend/data/seeds/public-themes-<sprache>.json`, Anlage mit `npm run seed:songs`): Japanisch gegen JMdict geprüft;
  Wochentage/Monate gegen [Unicode CLDR](https://github.com/unicode-org/cldr-json) (Unicode License v3); Persisch gegen `legacy-fa-de.json`
  (eigene Daten) und en.wiktionary (CC BY-SA 4.0).
