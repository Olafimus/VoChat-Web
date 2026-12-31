import { detectLang, langSegments, type LangCode, type UsageStats } from "@vochat/shared";
import { countWords } from "./analyze.js";
import type { Db, Param } from "./db/index.js";
import { lexemesByIds } from "./dictionary.js";
import { insertMany } from "./importers/common.js";

/**
 * Welche Wörter und Formen jemand in eigenen Chatnachrichten benutzt. Gezählt wird erst beim Ansehen: Das Senden bleibt
 * schnell, und ältere Nachrichten kommen von selbst dazu. Nur die Person selbst sieht ihre Auswertung.
 */
const BATCH = 400;
const TOP = 60;

/** Sprachen einer Person: Lernsprachen zuerst, dann die Muttersprache. */
export async function userLangs(db: Db, userId: string): Promise<{ native: LangCode | null; all: LangCode[] }> {
  const [user, learn] = await Promise.all([
    db.get<{ native_lang: LangCode }>("SELECT native_lang FROM users WHERE id = ?", [userId]),
    db.all<{ lang: LangCode }>("SELECT lang FROM user_learn_langs WHERE user_id = ? ORDER BY lang", [userId]),
  ]);
  return { native: user?.native_lang ?? null, all: [...learn.map((l) => l.lang), ...(user ? [user.native_lang] : [])] };
}

async function countPending(db: Db, me: string): Promise<void> {
  const langs = await userLangs(db, me);
  for (;;) {
    const rows = await db.all<{ id: number; body: string; lang: LangCode | null; created_at: number }>(
      "SELECT id, body, lang, created_at FROM chat_messages WHERE author_id = ? AND words_counted = 0 ORDER BY id LIMIT ?",
      [me, BATCH],
    );
    if (!rows.length) return;
    // Je Sprache in einem Zug nachschlagen; Texte in der Muttersprache sagen nichts über das Lernen aus.
    const byLang = new Map<LangCode, { row: (typeof rows)[number]; text: string }[]>();
    for (const row of rows) {
      const main = row.lang ?? detectLang(row.body, langs.all);
      for (const s of langSegments(row.body, main, langs.all)) {
        if (!s.lang || s.lang === langs.native) continue;
        byLang.set(s.lang, [...(byLang.get(s.lang) ?? []), { row, text: s.text }]);
      }
    }
    const out: Param[][] = [];
    for (const [lang, parts] of byLang) {
      const counted = await countWords(db, lang, parts.map((p) => p.text));
      const perMessage = new Map<string, Param[]>();
      counted.forEach((words, i) => {
        const { row } = parts[i]!;
        for (const w of words) {
          const id = `${row.id}|${w.key}`;
          const known = perMessage.get(id);
          if (known) known[6] = Number(known[6]) + 1;
          else perMessage.set(id, [Number(row.id), me, lang, w.key, w.lexemeId, w.slot, 1, Number(row.created_at)]);
        }
      });
      out.push(...perMessage.values());
    }
    const ids = rows.map((r) => Number(r.id));
    const marks = ids.map(() => "?").join(", ");
    await db.tx(async (t) => {
      await t.run(`DELETE FROM chat_words WHERE message_id IN (${marks})`, ids);
      await insertMany(t, "chat_words (message_id, author_id, lang, word_key, lexeme_id, slot, n, at)", out);
      // Zwischendurch bearbeitete Nachrichten bleiben offen und werden neu gezählt.
      for (const r of rows) await t.run("UPDATE chat_messages SET words_counted = 1 WHERE id = ? AND body = ?", [Number(r.id), r.body]);
    });
    if (rows.length < BATCH) return;
  }
}

export async function wordUsage(db: Db, me: string, lang: LangCode, native: LangCode, since: number): Promise<UsageStats> {
  await countPending(db, me);
  const args = [me, lang, since];
  const where = "author_id = ? AND lang = ? AND at >= ?";
  const [total, words, slots, unknown] = await Promise.all([
    db.get<{ messages: number; words: number | null }>(`SELECT COUNT(DISTINCT message_id) AS messages, SUM(n) AS words FROM chat_words WHERE ${where}`, args),
    db.all<{ id: number; n: number; last: number }>(`SELECT lexeme_id AS id, SUM(n) AS n, MAX(at) AS last FROM chat_words WHERE ${where} AND lexeme_id IS NOT NULL GROUP BY lexeme_id ORDER BY n DESC, last DESC`, args),
    db.all<{ slot: string; n: number }>(`SELECT slot, SUM(n) AS n FROM chat_words WHERE ${where} AND slot IS NOT NULL GROUP BY slot`, args),
    db.all<{ word: string; n: number }>(`SELECT word_key AS word, SUM(n) AS n FROM chat_words WHERE ${where} AND lexeme_id IS NULL GROUP BY word_key ORDER BY n DESC, word LIMIT 30`, args),
  ]);
  const top = words.slice(0, TOP);
  const summaries = new Map((await lexemesByIds(db, top.map((w) => Number(w.id)), native)).map((s) => [s.id, s]));
  return {
    lang,
    messages: Number(total?.messages ?? 0),
    words: Number(total?.words ?? 0),
    used: Object.fromEntries(words.map((w) => [Number(w.id), Number(w.n)])),
    top: top.flatMap((w) => {
      const lexeme = summaries.get(Number(w.id));
      return lexeme ? [{ lexeme, n: Number(w.n) }] : [];
    }),
    slots: Object.fromEntries(slots.map((s) => [s.slot, Number(s.n)])),
    unknown: unknown.map((u) => ({ word: u.word, n: Number(u.n) })),
  };
}
