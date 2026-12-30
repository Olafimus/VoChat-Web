# Oberflächensprachen (de, en, fa)

- Der deutsche Text ist der Schlüssel. `t("Text")`, `t("Noch {count} offen", { count })`, `tn(n, "{n} Wort", "{n} Wörter")`,
  `tx("Starte mit dem {link}.", { link: <Link …>{t("Lernpfad")}</Link> })` für Sätze mit Elementen. Alles aus `web/src/lib/i18n.tsx`
  (in `packages/shared` und `backend` aus `i18n.js`).
- Ganze Sätze als ein Schlüssel, nie aus Stücken zusammensetzen. Werte immer als Platzhalter; Zahlen als `number` übergeben (persische Ziffern).
  Prozent: `t("{n} % richtig", …)`.
- Konstanten auf Modulebene: in Web-Dateien direkt `t("…")` (der Katalog ist vor dem Import geladen). In `packages/shared` und bei Server-Texten mit
  `msg("…")` markieren und erst bei der Anzeige `t(wert)` aufrufen; fertige Server-Meldungen mit `translateMessage(text)`.
- Vergleiche und gespeicherte Daten nie übersetzen (IDs, Status, Vorgabenamen, die in der Datenbank landen). Zeilen, die absichtlich deutsch bleiben: Kommentar `// i18n-ok`.
- Sprachnamen: `langName(code)`. Datum/Zahl: `uiLocale()` statt `"de-DE"`, `num(n)` für Zahlen.
- Kataloge: `en/<bereich>.json`, `fa/<bereich>.json`, flach `{ "Deutscher Text": "Übersetzung" }`; Mehrzahl unter dem Mehrzahl-Schlüssel als `{ "one": …, "other": … }`.
  Steht derselbe Schlüssel in mehreren Bereichen, muss die Übersetzung gleich sein.
- Stil: Englisch knapp und natürlich (Knöpfe im Imperativ). Persisch: heutiges iranisches Persisch, höflich (شما), kurze Knopftexte, ZWNJ, ی/ک.
- Richtung: Persisch läuft rechts-nach-links (`dir="rtl"` am Dokument). CSS nur mit logischen Eigenschaften (`margin-inline-start`, `inset-inline-end`,
  `text-align: start`). Wörter der Lernsprache tragen `lang` und `dir`. Pfeile und „zurück/weiter“-Symbole spiegeln (Klasse `flip-rtl`).
- Prüfen: `node scripts/check-i18n.mjs [datei …]`.

Einheitliche Begriffe:

| Deutsch | English | فارسی |
|---|---|---|
| Lernen (Menü) | Learn | یادگیری |
| Wortschatz | Vocabulary | واژگان |
| Wort / Wörter | word / words | واژه |
| Lernpfad | Learning path | مسیر یادگیری |
| Sammlung(en) | Collection(s) | مجموعه / مجموعه‌ها |
| Grammatik | Grammar | دستور زبان |
| Bedeutung | meaning | معنی |
| Übersetzung | translation | ترجمه |
| Wiederholung | review | مرور |
| Lernblock | study session | جلسهٔ یادگیری |
| Niveau / Stufe | level | سطح |
| Muttersprache | native language | زبان مادری |
| Karteikarte | flashcard | فلش‌کارت |
| Aussprache | pronunciation | تلفظ |
| Einstellungen | settings | تنظیمات |
| Statistik | statistics | آمار |
| Ziele | goals | هدف‌ها |
| Notizen | notes | یادداشت‌ها |
| Community | Community | جامعهٔ کاربران |
| Challenge | challenge | چالش |
| Konto | account | حساب کاربری |
| Weiter / Zurück | Next / Back | بعدی / بازگشت |
| Speichern / Abbrechen | Save / Cancel | ذخیره / انصراف |
