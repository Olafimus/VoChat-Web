import { lemmaKey } from "@vochat/shared";
import type { Db } from "../db/index.js";
import { linkBaseForms } from "./forms.js";
import { recordRun } from "./common.js";

/**
 * Häufigkeitsliste im Format "wort anzahl" pro Zeile (z. B. hermitdave/FrequencyWords).
 * Rang = Zeilennummer. Vergibt nur Ränge an vorhandene Lexeme – über den Wortschlüssel des
 * Lemmas oder eine bekannte gebeugte Form – und legt keine neuen an: Untertitel-Listen enthalten
 * viele Formen, Umgangssprache und Satzzeichen, die ohne Bedeutung nur leere Einträge wären.
 * Ein Lexem behält den besten (kleinsten) Rang, z. B. wenn eine Form häufiger ist als die Grundform.
 */
/** Lexem hat eine Bedeutung aus einem Wörterbuch (nicht nur aus Wiktionary-Übersetzungstabellen) – oder gar keine. */
const PRIMARY = `(EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = $ID AND s.source NOT LIKE 'wiktionary-%')
  OR NOT EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = $ID))`;

/** Einzelne Kana, die wirklich Wörter sind (Partikeln, だ, た) – alle anderen in der Liste sind Bruchstücke gebeugter Formen. */
const JA_FUNCTION_KANA = "はがをにでともへやかねよなぞわのてただ";

export async function importFrequency(db: Db, lang: string, text: string, file: string, limit = 50000): Promise<number> {
  let rows = 0;
  await db.tx(async (t) => {
    // Ränge jedes Mal neu vergeben (sonst blieben alte, bessere Ränge aus früheren Läufen stehen).
    await t.run("UPDATE lexemes SET frequency_rank = NULL, frequency_count = NULL WHERE lang = ? AND frequency_rank IS NOT NULL", [lang]);
    let rank = 0;
    for (const line of text.split("\n")) {
      const [word, countStr] = line.trim().split(/\s+/);
      if (!word || !countStr) continue;
      rank++;
      if (rank > limit) break;
      // Satzzeichen und Zahlen (z. B. das persische Komma „،“) sind keine Wörter – der Rang zählt trotzdem.
      if (!/\p{L}/u.test(word)) continue;
      const count = Number(countStr);
      const value = Number.isFinite(count) ? count : null;
      const key = lemmaKey(word);
      // Die japanische Liste ist grob zerlegt: einzelne Kana sind meist Bruchstücke (っ, ん, ま). Echte Wörter dieser
      // Länge sind Partikeln und Hilfswörter (の, は, だ) – nur die bekommen den Rang, nicht gleichlautende Substantive (胃 „い“).
      const fragment = lang === "ja" && /^[\p{Script=Hiragana}\p{Script=Katakana}ー]$/u.test(word);
      if (fragment && !JA_FUNCTION_KANA.includes(word)) continue;
      const onlyFunction = fragment ? " AND pos IN ('particle', 'copula', 'auxiliary')" : "";
      const better = "(frequency_rank IS NULL OR frequency_rank > ?)";
      // Gleich geschriebene Wörter (Homographe): Der Rang gehört den Einträgen aus einem Wörterbuch, nicht den
      // Randbedeutungen, die nur aus Übersetzungstabellen stammen (ما „wir“ ist häufig, ما „muh“ nicht).
      const direct = await t.run(
        `UPDATE lexemes SET frequency_rank = ?, frequency_count = ?
         WHERE lang = ? AND lemma_key = ? AND ${better}${onlyFunction}
           AND (${PRIMARY.replaceAll("$ID", "lexemes.id")}
                OR NOT EXISTS (SELECT 1 FROM lexemes o WHERE o.lang = lexemes.lang AND o.lemma_key = lexemes.lemma_key AND ${PRIMARY.replaceAll("$ID", "o.id")}))`,
        [rank, value, lang, key, rank],
      );
      // Über gebeugte Formen nur, wenn das Wort selbst kein Eintrag ist und die Form genau einem Lexem gehört:
      // sonst bekämen z. B. persische Verben den Rang eines häufigen Wortes, nur weil eine ihrer vielen Formen
      // gleich geschrieben wird.
      const isLemma = direct.changes > 0 || !!(await t.get("SELECT 1 AS x FROM lexemes WHERE lang = ? AND lemma_key = ? LIMIT 1", [lang, key]));
      const owners = isLemma || fragment ? 0 : Number((await t.get<{ n: number }>("SELECT COUNT(DISTINCT lexeme_id) AS n FROM lexeme_forms WHERE lang = ? AND form_key = ?", [lang, key]))?.n ?? 0);
      const viaForm = owners !== 1
        ? { changes: 0 }
        : await t.run(
            `UPDATE lexemes SET frequency_rank = ?, frequency_count = ?
             WHERE id IN (SELECT lexeme_id FROM lexeme_forms WHERE lang = ? AND form_key = ?) AND ${better}`,
            [rank, value, lang, key, rank],
          );
      if (direct.changes + viaForm.changes > 0) rows++;
    }
    // Die Ränge entscheiden, welches Grundwort bei mehreren Kandidaten gilt – Zuordnung der Wortformen deshalb neu.
    await linkBaseForms(t, lang);
    await recordRun(t, "frequency", lang, file, rows);
  });
  return rows;
}
