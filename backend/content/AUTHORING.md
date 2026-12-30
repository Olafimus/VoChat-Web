# Vorgaben für Autoren von Inhalten

Zielgruppe: Selbstlernende. Deutsch wird vor allem von persischen Muttersprachlern (Iran) gelernt, Persisch und Japanisch von
Deutschsprachigen; Englisch ist für alle die Brücke. Format: `README.md` in diesem Ordner.

## Qualität
- Nur Wörter und Sätze, die Muttersprachler heute wirklich so sagen. Im Zweifel das üblichere Wort.
- **Persisch:** iranisches Standardpersisch (nicht Dari/Tadschikisch), natürliche Übersetzung, kein Wort-für-Wort. Schriftsprachliche
  Verbformen (می‌خواهم, nicht می‌خوام), Halbabstand (ZWNJ) in می‌روم, کتاب‌ها, خانه‌ای. Buchstaben ی und ک, nie ي/ك. Zahlen im Fließtext ausgeschrieben
  oder in persischen Ziffern. Anrede in Sätzen mit شما, außer der Satz ist vertraut (du → تو).
- **Umschrift Persisch:** wie im Bestand: ā, š, č, ž, x, q, kurze Vokale a e o, langes i u; Ezafe `-e`/`-ye`. Beispiel: `jāru barqi kešidan`, `ketābxāne`.
- **Japanisch:** Lesung in Kana (Hiragana; Katakana-Wörter in Katakana). Beispielsätze in です/ます, außer die Einheit verlangt anderes.
- **Deutsch:** heutige Rechtschreibung, `ß`. Substantive im Beispiel mit Artikel oder in natürlicher Wendung, damit das Genus sichtbar ist.
- Bedeutungen kurz: 1–3 Begriffe, wichtigste zuerst, passend zur Einheit und zum Beispiel. Kein Erklärtext. Bei Verben im Englischen `to …`,
  im Persischen der Infinitiv (خوردن). Mehrdeutiges knapp klären: `Bank (Geld)`.
- Beispielsätze: 4–10 Wörter (ab B2 bis 14), enthalten genau das Lemma (gebeugt erlaubt), Wortschatz höchstens auf der Stufe der Einheit. Abwechslungsreich:
  nicht jeder Satz mit „Ich“, keine Namen-Schablonen. Alltagsnah, unverfänglich, keine echten Personen oder Marken.
- Übersetzungen des Beispiels müssen denselben Satz sagen.

## Arbeitsweise
- Datei für Datei mit dem Write-Werkzeug schreiben, nicht per Skript erzeugen. Keine Platzhalter, nichts auslassen, nichts „usw.“.
- Nach jeweils etwa 3 Dateien den zuständigen Prüfbefehl nur für die eigenen Dateien laufen lassen und Fehler sofort beheben.
- Nur die eigenen Dateien anlegen. Andere Autoren arbeiten gleichzeitig im selben Baum. Kein git-Befehl, der etwas verändert.
- Zum Schluss die eigenen Texte noch einmal kritisch lesen (Genus, Übersetzung, Lesung, Umschrift) und korrigieren.
- Bericht an den Auftraggeber: höchstens 10 Zeilen – Anzahl, Prüfergebnis, unsichere Stellen.

## Persische Beispielsätze (`fa/examples/<stufe>-<nr>.txt`)
Zu jedem Wort des persischen Lernpfads zwei Sätze, eine Zeile mit genau 7 Feldern:

`Lemma | einfacher Satz | Deutsch | Englisch | längerer Satz | Deutsch | Englisch`

- `node backend/scripts/content.mjs fa <stufe> <nr>` zeigt die Wörter eines Pakets (90 je Datei) mit Umschrift und Bedeutung. Lemma genau so
  übernehmen, Reihenfolge beibehalten. Der Satz zeigt genau die angegebene Bedeutung.
- **Einfacher Satz:** so leicht wie möglich, ein Hauptsatz, nur Grundwortschatz neben dem Wort, meist 3–5 Wörter (Obergrenze A1 6, A2 7, B1 8, B2 9).
  Ein vollständiger Satz mit Verb, keine Wortgruppe (Grüße und Ausrufe ausgenommen).
- **Längerer Satz:** andere Situation, gern Nebensatz, Vergangenheit oder Zeitangabe (Obergrenze A1 11, A2 12, B1 14, B2 16).
- Persische Satzzeichen (`؟` `،`), am Ende immer `.`, `!` oder `؟`. Kein `|` im Text. Keine Dichtung, keine veralteten Wendungen.
- Das Wort steht im Satz so geschrieben wie das Lemma (Endungen erlaubt); Verben gebeugt.
- Schriftsprache mit می‌خواهم usw.; nur wenn das Lemma selbst umgangssprachlich ist, darf der Satz es auch sein.

Bau: `content.mjs build` schreibt `reference/examples/fa.json`, der Seed-Schritt `course` hängt die Sätze an die Wörter.
