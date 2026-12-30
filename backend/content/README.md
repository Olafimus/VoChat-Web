# Inhalte: Lernpfade und Themen

Quelltexte für Lernpfade (`de`, `ja`) und Themen-Sammlungen. Eine Datei je Einheit bzw. Thema, damit sie sich leicht
gegenlesen lassen. Prüfen und bauen: `node backend/scripts/content.mjs check` und `node backend/scripts/content.mjs build`.

Trennzeichen ist überall ` | ` (senkrechter Strich mit Leerzeichen). Er darf in den Texten nicht vorkommen.
Ein leeres Feld wird als `-` geschrieben. Mehrere Bedeutungen durch Komma, die wichtigste zuerst, höchstens drei.

## Plan (`<lang>/plan/<stufe>.txt`)

Legt fest, welches Wort in welcher Einheit steht. Jedes Wort genau einmal über alle Stufen.

```
## erste-saetze | Erste Sätze
ich; du; er; sie; heißen; kommen; aus; ...
```

Deutsche Nomen im Plan ohne Artikel, japanische Wörter in der Schreibung der Niveauliste.

## Einheit (`<lang>/<stufe>/<NN>-<id>.txt`)

```
title: Erste Sätze | First sentences | جمله‌های اول
description: Sich vorstellen und erste Fragen stellen. | Introduce yourself … | …
grammar: present.1s, present.3s
== sentences
Ich heiße Maryam. | My name is Maryam. | اسم من مریم است.
== words
Tisch | m | table | میز | Der Tisch ist zu klein. | The table is too small. | این میز خیلی کوچک است.
```

- `title`/`description`: Deutsch | Englisch | Persisch.
- `sentences` (6 Stück): Deutsch: `de | en | fa`. Japanisch: `ja | de | en`.
- `words` Deutsch (7 Felder): `Lemma | Art | Englisch | Persisch | Beispiel | Beispiel en | Beispiel fa`
- `words` Japanisch (9 Felder): `Lemma | Lesung (Kana) | Art | Deutsch | Englisch | Persisch | Beispiel | Beispiel de | Beispiel en`
- `Art`: `m f n pl` (deutsche Nomen, Genus; `pl` = nur Mehrzahl), `noun` (japanische Nomen), `verb adj adv pron det prep conj part num intj aux expr name suffix prefix counter`

## Thema (`themes/<slug>.txt`)

Eine Zeile je Begriff, nutzbar in jeder Lernrichtung.

```
group: haushalt
title: Hausarbeit | Housework | کارهای خانه
description: Putzen, saugen, bügeln … | … | …
langs: de, en, fa, ja
== words
staubsaugen | verb | A2 | to vacuum | B1 | جارو برقی کشیدن | jāru barqi kešidan | B1 | 掃除機をかける | そうじきをかける | N4
```

Felder (11): `Deutsch | Art | Niveau | Englisch | Niveau | Persisch | Umschrift | Niveau | Japanisch | Lesung | Niveau (N5–N1)`.
`langs` nennt die Lernsprachen, für die eine Sammlung entsteht. Gibt es in einer Sprache kein übliches Wort: alle Felder dieser Sprache `-`.
