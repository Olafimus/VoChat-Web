import { detectLang, langSegments, lemmaKey, STAGE_ORDER, wordStage, type LangCode, type StageCard, type UnknownStage, type UnknownWords, type UsageStats, type WordStage } from "@vochat/shared";
import { countWords } from "./analyze.js";
import type { Db, Param } from "./db/index.js";
import { lexemesByIds } from "./dictionary.js";
import { insertMany } from "./importers/common.js";

/**
 * Welche Wörter und Formen in Chatnachrichten vorkommen. Gezählt wird erst beim Ansehen: Das Senden bleibt schnell, und ältere
 * Nachrichten kommen von selbst dazu. Wie man selbst schreibt, sieht nur man selbst; unbekannte Wörter nur, wer im Chat ist.
 */
const BATCH = 400;
const TOP = 60;
/** So viele Nachrichten wertet eine Anfrage nach unbekannten Wörtern höchstens aus, und so lange höchstens. */
const MAX_PER_CALL = 2000;
const MAX_MS = 2000;

/** Sprachen einer Person: Lernsprachen zuerst, dann die Muttersprache. */
export async function userLangs(db: Db, userId: string): Promise<{ native: LangCode | null; all: LangCode[] }> {
  const [user, learn] = await Promise.all([
    db.get<{ native_lang: LangCode }>("SELECT native_lang FROM users WHERE id = ?", [userId]),
    db.all<{ lang: LangCode }>("SELECT lang FROM user_learn_langs WHERE user_id = ? ORDER BY lang", [userId]),
  ]);
  return { native: user?.native_lang ?? null, all: [...learn.map((l) => l.lang), ...(user ? [user.native_lang] : [])] };
}

type Pending = { id: number; author_id: string | null; body: string; lang: LangCode | null; created_at: number };
const PENDING = "SELECT id, author_id, body, lang, created_at FROM chat_messages";

/** Wörter dieser Nachrichten zählen, in allen Sprachen; erkannt wird mit den Sprachen ihres Verfassers. */
async function countRows(db: Db, rows: Pending[]): Promise<void> {
  const authors = new Map<string, LangCode[]>();
  const byLang = new Map<LangCode, { row: Pending; text: string }[]>();
  for (const row of rows) {
    let prefer = authors.get(row.author_id ?? "");
    if (!prefer) authors.set(row.author_id ?? "", (prefer = row.author_id ? (await userLangs(db, row.author_id)).all : []));
    const main = row.lang ?? detectLang(row.body, prefer);
    for (const s of langSegments(row.body, main, prefer)) {
      if (s.lang) byLang.set(s.lang, [...(byLang.get(s.lang) ?? []), { row, text: s.text }]);
    }
  }
  // Je Sprache in einem Zug nachschlagen.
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
        else perMessage.set(id, [Number(row.id), row.author_id, lang, w.key, w.lexemeId, w.slot, 1, Number(row.created_at)]);
      }
    });
    for (const v of perMessage.values()) out.push(v);
  }
  const ids = rows.map((r) => Number(r.id));
  const marks = ids.map(() => "?").join(", ");
  await db.tx(async (t) => {
    await t.run(`DELETE FROM chat_words WHERE message_id IN (${marks})`, ids);
    await insertMany(t, "chat_words (message_id, author_id, lang, word_key, lexeme_id, slot, n, at)", out);
    // Zwischendurch bearbeitete Nachrichten bleiben offen und werden neu gezählt.
    for (const r of rows) await t.run("UPDATE chat_messages SET words_counted = 1 WHERE id = ? AND body = ?", [Number(r.id), r.body]);
  });
}

/** Zwischen zwei Blöcken kommen andere Anfragen dran. */
const breathe = () => new Promise((r) => setImmediate(r));

/** Eigene Nachrichten auswerten, die noch offen sind. */
async function countOwn(db: Db, me: string): Promise<void> {
  for (;;) {
    const rows = await db.all<Pending>(`${PENDING} WHERE author_id = ? AND words_counted = 0 ORDER BY id LIMIT ?`, [me, BATCH]);
    if (!rows.length) return;
    await countRows(db, rows);
    if (rows.length < BATCH) return;
    await breathe();
  }
}

/** Offene Nachrichten aller eigenen Chats, neueste zuerst; je Aufruf begrenzt. Liefert, wie viele noch offen sind. */
async function countChats(db: Db, me: string): Promise<number> {
  const mine = "conversation_id IN (SELECT conversation_id FROM conversation_members WHERE user_id = ?) AND words_counted = 0";
  const until = Date.now() + MAX_MS;
  for (let done = 0; done < MAX_PER_CALL && Date.now() < until; done += BATCH) {
    const rows = await db.all<Pending>(`${PENDING} WHERE ${mine} ORDER BY id DESC LIMIT ?`, [me, BATCH]);
    if (rows.length) await countRows(db, rows);
    if (rows.length < BATCH) return 0;
    await breathe();
  }
  const left = await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM chat_messages WHERE ${mine}`, [me]);
  return Number(left?.n ?? 0);
}

export async function wordUsage(db: Db, me: string, lang: LangCode, native: LangCode, since: number): Promise<UsageStats> {
  await countOwn(db, me);
  // Texte in der eigenen Muttersprache sagen nichts über das Lernen aus.
  if (lang === (await userLangs(db, me)).native) return { lang, messages: 0, words: 0, used: {}, top: [], slots: {}, unknown: [] };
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

const inChunks = async <T>(ids: number[], run: (marks: string, part: number[]) => Promise<T[]>): Promise<T[]> => {
  const out: T[] = [];
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    for (const row of await run(part.map(() => "?").join(", "), part)) out.push(row);
  }
  return out;
};

/** Stand jedes Worts nach den abgeglichenen Karten: dieselbe Zuordnung und Stufe wie in der App (`cardLookup`, `wordStage`). */
async function stageLookup(db: Db, me: string, lang: LangCode): Promise<(lexemeId: number, lemma: string) => WordStage> {
  const rows = await db.all<{ data: string; ref_key: string; ref_id: number | null }>(
    "SELECT data, ref_key, ref_id FROM sync_rows WHERE user_id = ? AND entity = 'cards' AND deleted = 0 AND ref_key LIKE ?",
    [me, `${lang}:%`],
  );
  type Card = { stage: WordStage; linked: boolean };
  const byId = new Map<number, Card[]>();
  const byKey = new Map<string, Card[]>();
  for (const r of rows) {
    const card = { stage: wordStage(JSON.parse(r.data) as StageCard), linked: r.ref_id !== null };
    if (r.ref_id !== null) byId.set(Number(r.ref_id), [...(byId.get(Number(r.ref_id)) ?? []), card]);
    const key = r.ref_key.slice(lang.length + 1);
    byKey.set(key, [...(byKey.get(key) ?? []), card]);
  }
  return (lexemeId, lemma) => {
    const spelled = byKey.get(lemmaKey(lemma)) ?? [];
    const same = [...(byId.get(lexemeId) ?? []), ...spelled.filter((c) => !c.linked)];
    const list = same.length ? same : spelled;
    return list.reduce<WordStage>((best, c) => (STAGE_ORDER[c.stage] > STAGE_ORDER[best] ? c.stage : best), "new");
  };
}

/**
 * Wörter aus allen Chats, an denen man teilnimmt (eigene und fremde Nachrichten), die man noch nicht lernt. Gelesen werden darf
 * wie beim Nachrichtenabruf: als Mitglied des Chats.
 */
export async function unknownWords(
  db: Db,
  me: string,
  opts: { lang: LangCode; native: LangCode; stage: UnknownStage; offset: number; limit: number },
): Promise<UnknownWords> {
  const { lang, native, stage, offset, limit } = opts;
  if (lang === native) return { lang, items: [], total: 0, counts: { new: 0, met: 0 }, pending: 0 };
  const pending = await countChats(db, me);
  const words = await db.all<{ id: number; n: number; last: number }>(
    `SELECT w.lexeme_id AS id, SUM(w.n) AS n, MAX(w.message_id) AS last FROM chat_words w
     JOIN chat_messages m ON m.id = w.message_id AND m.deleted = 0
     JOIN conversation_members c ON c.conversation_id = m.conversation_id AND c.user_id = ?
     WHERE w.lang = ? AND w.lexeme_id IS NOT NULL GROUP BY w.lexeme_id`,
    [me, lang],
  );
  const lemmas = new Map(
    (
      await inChunks(
        words.map((w) => Number(w.id)),
        (marks, part) => db.all<{ id: number; lemma: string }>(`SELECT id, lemma FROM lexemes WHERE hidden = 0 AND pos <> 'name' AND id IN (${marks})`, part),
      )
    ).map((l) => [Number(l.id), l.lemma]),
  );
  const stageOf = await stageLookup(db, me, lang);
  const counts = { new: 0, met: 0 };
  const open = words.flatMap((w) => {
    const lemma = lemmas.get(Number(w.id));
    if (lemma === undefined) return [];
    const s = stageOf(Number(w.id), lemma);
    if (s !== "new" && s !== "met") return [];
    counts[s]++;
    return stage === "all" || stage === s ? [{ id: Number(w.id), n: Number(w.n), last: Number(w.last), stage: s }] : [];
  });
  open.sort((a, b) => b.n - a.n || b.last - a.last || a.id - b.id);
  const page = open.slice(offset, offset + limit);
  const [summaries, examples] = await Promise.all([
    inChunks(page.map((w) => w.id), (_marks, part) => lexemesByIds(db, part, native)),
    inChunks([...new Set(page.map((w) => w.last))], (marks, part) =>
      db.all<{ id: number; conversation_id: string; body: string; created_at: number }>(`SELECT id, conversation_id, body, created_at FROM chat_messages WHERE id IN (${marks})`, part),
    ),
  ]);
  const summary = new Map(summaries.map((s) => [s.id, s]));
  const message = new Map(examples.map((e) => [Number(e.id), e]));
  return {
    lang,
    items: page.flatMap((w) => {
      const lexeme = summary.get(w.id);
      if (!lexeme) return [];
      const m = message.get(w.last);
      const example = m ? { conversationId: m.conversation_id, messageId: Number(m.id), text: m.body.slice(0, 200), at: Number(m.created_at) } : null;
      return [{ lexeme, n: w.n, stage: w.stage, example }];
    }),
    total: open.length,
    counts,
    pending,
  };
}
