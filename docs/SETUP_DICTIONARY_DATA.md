# Wörterbuchdaten lokal einrichten (für Agenten und neue Rechner)

Die Datenbank (`backend/data/vochat.db`) und die Downloads (`backend/data/cache/`) sind **nicht im Git**.
Auf einem neuen Rechner oder nach einem Reset muss alles einmal importiert werden. Quellen und Lizenzen
stehen in [DICTIONARY_SOURCES.md](DICTIONARY_SOURCES.md).

## Reihenfolge

1. **Grundausstattung** (`starter`): wordhoard (de/en/es), FreeDict es-en, Legacy fa-de, Häufigkeitslisten. Braucht Internet, ca. 15 s.
2. **Japanisch (JMdict)** (`jmdict`): englisch, dann deutsch, dann Beispielsätze. Die Dateien müssen vorher in `backend/data/cache/` liegen (siehe unten).
3. **Lieder und Themen** (`public-collections`): öffentliche Sammlungen aus `backend/data/seeds/`. Läuft zuletzt, weil die Wörter mit dem Wörterbuch verknüpft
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

Fehlt eine davon, ist die Aufgabe nicht verfügbar und der Admin-Bereich nennt die fehlenden Dateien.

## Wichtig beim Japanisch-Import

- **Reihenfolge einhalten: erst `-eng`, dann `-ger`, dann die Beispiele.** Die Lexeme werden über (Lemma, Wortart)
  zusammengeführt; die deutsche Datei wird so dem englischen Lexem zugeordnet. Der Admin-Bereich hält die Reihenfolge selbst ein.
- Die importierte Version (`dictDate`) steht in `import_runs.file` (z. B. `jmdict-eng@2026-10-26`). Eine gleiche
  oder ältere Datei wird übersprungen, `--force` erzwingt den Import, eine neuere ersetzt die alten Einträge.
  Wer eine neuere JMdict-Version einspielt, nimmt einfach die neuen Dateien aus dem Release.
- Nicht verwenden: FreeDict `jpn-eng.tei` (derselbe Inhalt, Stand 2016, ohne Deutsch und Beispiele).
- Der Import ist pro Quelle idempotent (`jmdict:eng`, `jmdict:ger`, `jmdict-examples:eng`).
- Erwartete Größenordnung nach dem Import: ca. 218.000 japanische Lexeme (davon ca. 1.700 nur mit deutscher Bedeutung, weil die deutsche Datei dort eine andere Wortart führt), ca. 32.000 Beispielsätze.
  Prüfung: `select lemma, count(*) c from lexemes where lang='ja' group by lemma having c>1` zeigt echte Homographen (JMdict hat viele Einträge mit gleichem Lemma und anderer Wortart).

## Zeichen (Kana/Kanji)

Die Strichreihenfolge-Daten liegen eingecheckt in `web/public/glyphs/ja/`; neu erzeugen mit
`node web/scripts/build-glyph-data.mjs` (siehe DICTIONARY_SOURCES.md).
