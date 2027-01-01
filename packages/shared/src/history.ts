import { z } from "zod";
import { LANG_CODES } from "./languages.js";

/**
 * Verlauf: was zuletzt gelernt wurde, in Runden zusammengefasst. Wörter kommen aus den gespeicherten Antworten (also auch
 * rückwirkend), Formen, Zeichen und Grammatik aus eigenen Einträgen, weil dort nur der letzte Stand gespeichert ist.
 */

const langSchema = z.enum(LANG_CODES as [string, ...string[]]);

/** Nach so langer Pause beginnt eine neue Runde. */
export const SESSION_GAP_MS = 30 * 60_000;

export const ACTIVITY_KINDS = ["forms", "glyphs", "grammar"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

/** Eine Übungsrunde außerhalb der Wörter; jedes Gerät schreibt eigene Zeilen. */
export const activitySchema = z.object({
  id: z.string().min(8).max(64),
  kind: z.enum(ACTIVITY_KINDS),
  lang: langSchema,
  startedAt: z.number().int().nonnegative(),
  endedAt: z.number().int().nonnegative(),
  right: z.number().int().min(0),
  wrong: z.number().int().min(0),
  updatedAt: z.number().int().nonnegative(),
  deleted: z.boolean(),
});
export type Activity = z.infer<typeof activitySchema>;

/** Liste, aus der gelernt wurde: Name und Seite in der App. */
export interface LearnSource {
  title: string;
  to: string;
}

export interface HistoryReview {
  cardId: string;
  lang: string;
  lemma: string;
  outcome: "right" | "wrong";
  mode: string;
  at: number;
  list?: LearnSource | null;
  deleted: boolean;
}
export interface HistoryCard {
  id: string;
  lang: string;
  lemma: string;
  introducedAt?: number | null;
  deleted: boolean;
}

export interface SessionWord {
  cardId: string;
  lemma: string;
  right: number;
  wrong: number;
  /** In dieser Runde kennengelernt. */
  met: boolean;
  /** Als bekannt markiert. */
  known: boolean;
}
export interface LearnSession {
  id: string;
  kind: "words" | ActivityKind;
  lang: string;
  list: LearnSource | null;
  start: number;
  end: number;
  right: number;
  wrong: number;
  /** Nur bei Wörtern; schwierige zuerst. */
  words: SessionWord[];
}

/** Runden, neueste zuerst. */
export function learnSessions(reviews: readonly HistoryReview[], cards: readonly HistoryCard[], activities: readonly Activity[] = [], gap = SESSION_GAP_MS): LearnSession[] {
  const all: LearnSession[] = [];
  /** Zuletzt begonnene Runde je Sprache und Liste. */
  const open = new Map<string, LearnSession>();
  const words = new Map<LearnSession, Map<string, SessionWord>>();
  const begin = (id: string, lang: string, list: LearnSource | null, at: number): LearnSession => {
    const s: LearnSession = { id, kind: "words", lang, list, start: at, end: at, right: 0, wrong: 0, words: [] };
    all.push(s);
    words.set(s, new Map());
    return s;
  };
  const word = (s: LearnSession, cardId: string, lemma: string): SessionWord => {
    const map = words.get(s)!;
    let w = map.get(cardId);
    if (!w) map.set(cardId, (w = { cardId, lemma, right: 0, wrong: 0, met: false, known: false }));
    return w;
  };

  for (const r of [...reviews].filter((x) => !x.deleted).sort((a, b) => a.at - b.at)) {
    const key = `${r.lang}|${r.list ? `${r.list.to}|${r.list.title}` : ""}`;
    let s = open.get(key);
    if (!s || r.at - s.end > gap) open.set(key, (s = begin(`w${r.at}-${r.cardId}`, r.lang, r.list ?? null, r.at)));
    s.end = r.at;
    const w = word(s, r.cardId, r.lemma);
    if (r.mode === "manual") w.known = true;
    else if (r.outcome === "right") (w.right++, s.right++);
    else (w.wrong++, s.wrong++);
  }

  // Kennengelerntes gehört zur Runde, in deren Zeit es fällt; sonst ist es eine eigene.
  const sessions = [...all];
  let own: LearnSession | null = null;
  for (const c of [...cards].filter((x) => !x.deleted && x.introducedAt).sort((a, b) => a.introducedAt! - b.introducedAt!)) {
    const at = c.introducedAt!;
    const near = sessions.filter((s) => s.lang === c.lang && at >= s.start - gap && at <= s.end + gap);
    // Am liebsten die Runde, in der dasselbe Wort auch abgefragt wurde.
    let s: LearnSession | null = near.find((x) => words.get(x)!.has(c.id)) ?? near[0] ?? null;
    if (!s) {
      if (!own || own.lang !== c.lang || at - own.end > gap) own = begin(`m${at}-${c.id}`, c.lang, null, at);
      s = own;
    }
    s.start = Math.min(s.start, at);
    s.end = Math.max(s.end, at);
    word(s, c.id, c.lemma).met = true;
  }
  for (const s of all) s.words = [...words.get(s)!.values()].sort((a, b) => b.wrong - a.wrong);

  for (const a of activities) {
    if (a.deleted || a.right + a.wrong === 0) continue;
    all.push({ id: a.id, kind: a.kind, lang: a.lang, list: null, start: a.startedAt, end: a.endedAt, right: a.right, wrong: a.wrong, words: [] });
  }
  return all.sort((a, b) => b.end - a.end);
}

export interface ListHistory {
  /** Letzte Antwort zu einem Wort der Liste; null = noch nie abgefragt. */
  lastAt: number | null;
  answers: number;
  right: number;
  /** Tage, an denen Wörter der Liste abgefragt wurden. */
  days: number;
}

/** Was man mit den Wörtern einer Liste schon gemacht hat (egal, von wo aus gelernt wurde). */
export function listHistory(cardIds: ReadonlySet<string>, reviews: readonly HistoryReview[]): ListHistory {
  const days = new Set<string>();
  const out: ListHistory = { lastAt: null, answers: 0, right: 0, days: 0 };
  for (const r of reviews) {
    if (r.deleted || r.mode === "manual" || !cardIds.has(r.cardId)) continue;
    out.answers++;
    if (r.outcome === "right") out.right++;
    if (out.lastAt === null || r.at > out.lastAt) out.lastAt = r.at;
    days.add(new Date(r.at).toDateString());
  }
  out.days = days.size;
  return out;
}
