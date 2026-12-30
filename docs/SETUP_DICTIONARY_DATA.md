# Wörterbuchdaten lokal einrichten (für Agenten und neue Rechner)

Die Datenbank (`backend/data/vochat.db`) und die Downloads (`backend/data/cache/`) sind **nicht im Git**.
Auf einem neuen Rechner oder nach einem Reset muss alles einmal importiert werden. Quellen und Lizenzen
stehen in [DICTIONARY_SOURCES.md](DICTIONARY_SOURCES.md).

## Reihenfolge

1. **Grundausstattung** (`starter`): wordhoard (de/en/es), FreeDict es-en, Legacy fa-de, Häufigkeitslisten. Braucht Internet, ca. 15 s.
2. **Japanisch (JMdict)** (`jmdict`): englisch, dann deutsch, dann Beispielsätze. Fehlende Dateien lädt der Admin-Bereich selbst aus dem neuesten jmdict-simplified-Release (siehe unten).
3. **Wiktionary Persisch** (`kaikki`) und **deutsche Bedeutungen für Persisch** (`translations`).
4. **Deutsche Wörter** (`wiktionary-de`): Grundwörter mit Genus, Formen und englischen/persischen Bedeutungen aus dem
   deutschen Wiktionary (CC BY-SA 4.0; dieselbe Datei wie bei `translations`), dazu die Häufigkeitsliste `de_50k.txt`.
5. **Ergänzungen** (`supplement`): füllt Lücken für Persisch und Japanisch (siehe DICTIONARY_SOURCES.md, „Ergänzungen“). Nach allen Wörterbüchern.
6. **Kursinhalte** (`course`): Wörter der Lernpfade und Themen (maschinell erzeugt, siehe DICTIONARY_SOURCES.md). Nach den Ergänzungen.
7. **Häufigkeiten** (`frequency`): Ränge nur für vorhandene Einträge – deshalb danach.
8. **Lieder und Themen** (`public-collections`): öffentliche Sammlungen aus `backend/data/seeds/`. Läuft zuletzt, weil die Wörter mit dem Wörterbuch verknüpft
   werden. Die kuratierte Bedeutung aus der Seed-Datei bleibt vorn; kurze Begriffe aus dem Wörterbuch werden ergänzt (höchstens vier Alternativen).

## Weg 1: im Admin-Bereich (empfohlen)

Als Admin: **Verwaltung → Daten**. Dort stehen die drei Aufgaben in genau dieser Reihenfolge, mit Quellen, Verfügbarkeit
(fehlende Dateien werden aufgelistet), letztem Lauf und einem Knopf „Ausführen“. Der Import läuft im Hintergrund des Servers,
das Protokoll wird live angezeigt. Es läuft immer nur ein Job; der dauerhafte Verlauf steht unter „Letzte Importe“ (Tabelle `import_runs`).

- Bei SQLite kann der Server während eines langen Imports (JMdict: einige Minuten) langsam antworten – das ist normal.
- „Erneut importieren, auch wenn die Version schon vorhanden ist“ entspricht `--force` beim JMdict-Import.
- Die Audio-Verknüpfung (`commons-audio`) ist bewusst nur über die Konsole verfügbar (viele Netzwerkabfragen).

## Weg 2: Konsole

1. **Dev-Server stoppen** (Backend `tsx watch` und Vite). Sie halten die SQLite-Datei offen, der Import hängt sonst.
2. Bei Bedarf zurücksetzen: `backend/data/vochat.db`, `vochat.db-shm`, `vochat.db-wal` löschen (nur wenn nichts Wichtiges drinliegt – enthält auch Nutzer).
3. Aus `backend/`:

```bash
# a) Grundausstattung – braucht Internet, ~15 s
npm run import:dictionary -- starter

# b) Japanisch: JMdict (jmdict-simplified), Dateien nach backend/data/cache/ entpacken
#    Release: https://github.com/scriptin/jmdict-simplified/releases/latest
#    Benötigt: jmdict-eng-*.json.tgz, jmdict-ger-*.json.tgz, jmdict-examples-eng-*.json.tgz
npm run import:dictionary -- jmdict --file data/cache/jmdict-eng-3.6.2.json
npm run import:dictionary -- jmdict --file data/cache/jmdict-ger-3.6.2.json
npm run import:dictionary -- jmdict-examples --file data/cache/jmdict-examples-eng-3.6.2.json

# c) Lieder und Themen
npm run seed:songs
```

4. **Dev-Server neu starten** (aus dem Repo-Root, zwei Terminals): `npm run dev:backend` und `npm run dev:web`.

## Dateien für den Admin-Bereich

Der JMdict-Import im Admin-Bereich sucht in `backend/data/cache/` nach den entpackten Dateien (jeweils die mit der höchsten Versionsnummer):

- `jmdict-eng-<version>.json`
- `jmdict-ger-<version>.json`
- `jmdict-examples-eng-<version>.json`

Fehlt eine davon, wird sie aus dem neuesten Release von https://github.com/scriptin/jmdict-simplified geladen
(Dateinamen über die GitHub-API, `.tgz` ~35 MB zusammen) und entpackt in den Cache gelegt. Liegt eine Datei schon im Cache,
wird nichts heruntergeladen – auch nicht, wenn es inzwischen ein neueres Release gibt. Für ein Update die alten
`jmdict-*.json` aus dem Cache löschen und den Import erneut starten.

## Weg 3: alles auf einmal, ohne Server (empfohlen für einen neuen Snapshot)

```bash
# aus backend/: baut das ganze Wörterbuch in eine eigene SQLite-Datei (ca. 3 Minuten, wenn die Downloads im Cache liegen)
npm run seed -- initial --db data/build.db
npm run snapshot:export -- data/snapshot/vochat-content.jsonl.gz --db data/build.db
```

`npm run seed -- <aufgabe>` startet dieselben Aufgaben wie der Admin-Bereich (`initial`, `starter`, `jmdict`, `kaikki`,
`translations`, `wiktionary-de`, `supplement`, `course`, `frequency`, `public-collections`, `snapshot`); `--db` wählt die Datenbank, sonst gilt
`DATABASE_URL` bzw. `data/vochat.db`. Den Snapshot danach in eine Datenbank mit leerem Wörterbuch einspielen
(`npm run db:reset` und Server starten – er wird automatisch geladen – oder `npm run snapshot:import`).
Über Postgres dauert derselbe Aufbau deutlich länger als mit SQLite; der Weg über den Snapshot ist der schnellere.

## Wichtig beim Japanisch-Import

- **Reihenfolge einhalten: erst `-eng`, dann `-ger`, dann die Beispiele.** Die Lexeme werden über (Lemma, Wortart)
  zusammengeführt; die deutsche Datei wird so dem englischen Lexem zugeordnet. Der Admin-Bereich hält die Reihenfolge selbst ein.
- Die importierte Version (`dictDate`) steht in `import_runs.file` (z. B. `jmdict-eng@2026-10-26`). Eine gleiche
  oder ältere Datei wird übersprungen, `--force` erzwingt den Import, eine neuere ersetzt die alten Einträge.
  Wer eine neuere JMdict-Version einspielt, nimmt einfach die neuen Dateien aus dem Release.
- Nicht verwenden: FreeDict `jpn-eng.tei` (derselbe Inhalt, Stand 2016, ohne Deutsch und Beispiele).
- Der Import ist pro Quelle idempotent (`jmdict:eng`, `jmdict:ger`, `jmdict-examples:eng`).
- Erwartete Größenordnung nach dem Import: ca. 217.000 japanische Lexeme, ca. 32.000 Beispielsätze.
  Prüfung: `select lemma, count(*) c from lexemes where lang='ja' group by lemma having c>1` zeigt echte Homographen (JMdict hat viele Einträge mit gleichem Lemma und anderer Wortart).

## Initial-Datenbank (Inhalts-Snapshot)

Statt alle Quellen auf jeder Installation neu zu importieren, einmal kuratieren und den Inhalt exportieren:

- **Export:** Verwaltung → Daten → „Snapshot herunterladen“ (signierter Link, 5 Minuten gültig) oder
  `npm run snapshot:export -w backend -- data/snapshot/vochat-content.jsonl.gz`.
- **Inhalt:** Lexeme mit Formen, Bedeutungen, Beispielen, Kategorien, Beugungen, Beziehungen, Commons-Aufnahmen,
  Experten-Bewertungen (ohne Prüfer), `import_runs` (damit spätere Importe die Versionen kennen) und die öffentlichen
  VoChat-Sammlungen des Systemkontos. **Nicht** enthalten: Konten, Sitzungen, Lernstände, Chats, Kommentare,
  Vorschläge, eigene Aufnahmen, `app_settings` (Geheimnis der Installation).
- **Format:** gzip-komprimiertes JSONL, unabhängig vom Dialekt (SQLite ↔ Postgres). Kopfzeile mit Schema-Version,
  je Tabelle Spaltenliste und Zeilen als Arrays, am Ende eine Prüfmarke mit den Zeilenzahlen. Fehlt sie, wird nichts übernommen.
- **Import:** nur in eine Datenbank mit leerem Wörterbuch, in einer Transaktion, IDs bleiben erhalten.
  Spalten, die das aktuelle Schema nicht mehr hat, werden mit Hinweis übergangen; neue Spalten bekommen ihren
  Standardwert. Ein Snapshot einer *neueren* Schema-Version wird abgelehnt.
  - Admin-Bereich: „Initial-Datenbank einspielen“
  - Konsole: `npm run snapshot:import -w backend -- <datei>`
  - automatisch beim Serverstart, wenn das Wörterbuch leer ist und `backend/data/snapshot/vochat-content.jsonl.gz`
    existiert (z. B. ins Image gebacken) oder `CONTENT_SNAPSHOT` auf eine Datei/https-URL zeigt. `AUTO_SNAPSHOT=off` schaltet das ab.

## Zeichen (Kana/Kanji)

Die Strichreihenfolge-Daten liegen eingecheckt in `web/public/glyphs/ja/`; neu erzeugen mit
`node web/scripts/build-glyph-data.mjs` (siehe DICTIONARY_SOURCES.md).
