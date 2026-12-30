import type { Db } from "../db/index.js";

/**
 * Wörter, an denen in dieser Installation Menschen etwas entschieden haben: von Experten geprüft oder geändert (Protokoll,
 * Freigaben) oder durch angenommene Beiträge ergänzt. Datenpflege und Aktualisierungen lassen solche Einträge in Ruhe.
 */
export async function humanEditedLexemes(db: Db, lang?: string): Promise<Set<number>> {
  const only = lang ? " AND l.lang = ?" : "";
  const params = lang ? [lang] : [];
  const rows = [
    ...(await db.all<{ id: number }>(`SELECT DISTINCT a.lexeme_id AS id FROM audit_log a JOIN lexemes l ON l.id = a.lexeme_id WHERE (a.action LIKE 'sense.%' OR a.action LIKE 'pronunciation.%' OR a.action LIKE 'review.%')${only}`, params)),
    ...(await db.all<{ id: number }>(`SELECT r.lexeme_id AS id FROM entry_reviews r JOIN lexemes l ON l.id = r.lexeme_id WHERE r.status = 'approved'${only}`, params)),
    ...(await db.all<{ id: number }>(`SELECT DISTINCT c.result_lexeme_id AS id FROM contributions c JOIN lexemes l ON l.id = c.result_lexeme_id WHERE c.result_lexeme_id IS NOT NULL${only}`, params)),
    ...(await db.all<{ id: number }>(`SELECT DISTINCT s.lexeme_id AS id FROM senses s JOIN lexemes l ON l.id = s.lexeme_id WHERE (s.source LIKE 'community:%' OR s.source LIKE 'expert:%')${only}`, params)),
  ];
  return new Set(rows.map((r) => Number(r.id)));
}
