import type { CoverageItem } from "./coverage.js";
import { lemmaKey } from "./keys.js";

/**
 * Eine bestimmte Wortliste lernen (Sammlung, Lernpfad-Schritt, Niveau) – ausdrücklich gewählt und deshalb
 * unabhängig vom automatischen Lernplan: ohne Tageslimit, und auch noch nicht fällige Wörter kommen dran.
 */

export interface FocusCard {
  id: string;
  lemma: string;
  lang: string;
  lexemeId?: number | null;
  dueAt: number;
  lastReviewAt?: number | null;
  ignored?: boolean;
  deleted: boolean;
}

export interface FocusEntry<T, C> {
  key: string;
  item: T;
  /** `null`: Das Wort ist noch nicht in der Lernliste. */
  card: C | null;
  kind: "due" | "new" | "ahead";
}

/** Kennung eines Listenworts; gleiche Wörter zählen einmal. */
export const focusKey = (item: CoverageItem): string => (item.lexemeId ? `id:${item.lexemeId}` : `${item.lang}:${lemmaKey(item.lemma)}`);

/**
 * Wörter der Liste in Lernreihenfolge: erst fällige, dann neue (in Listenreihenfolge), zuletzt bereits gelernte,
 * die noch nicht fällig sind. Ignorierte Wörter bleiben draußen, ebenso die in dieser Sitzung schon geübten (`done`).
 */
export function focusEntries<T extends CoverageItem, C extends FocusCard>(items: T[], cards: C[], now: number, done: ReadonlySet<string> = new Set()): FocusEntry<T, C>[] {
  const byId = new Map<number, C>();
  const byKey = new Map<string, C>();
  const put = <K>(map: Map<K, C>, key: K, card: C) => {
    const old = map.get(key);
    // Bei doppelten Karten zählt die, mit der schon gelernt wurde.
    if (!old || (!old.lastReviewAt && card.lastReviewAt)) map.set(key, card);
  };
  for (const c of cards) {
    if (c.deleted) continue;
    if (c.lexemeId) put(byId, c.lexemeId, c);
    put(byKey, `${c.lang}:${lemmaKey(c.lemma)}`, c);
  }
  const groups: Record<FocusEntry<T, C>["kind"], FocusEntry<T, C>[]> = { due: [], new: [], ahead: [] };
  const seen = new Set<string>();
  for (const item of items) {
    const card = (item.lexemeId ? byId.get(item.lexemeId) : undefined) ?? byKey.get(`${item.lang}:${lemmaKey(item.lemma)}`) ?? null;
    const key = focusKey(item);
    const once = card ? `card:${card.id}` : key;
    if (seen.has(once) || card?.ignored) continue;
    seen.add(once);
    if (done.has(key)) continue;
    const kind = !card?.lastReviewAt ? "new" : card.dueAt <= now ? "due" : "ahead";
    groups[kind].push({ key, item, card, kind });
  }
  const byDue = (a: FocusEntry<T, C>, b: FocusEntry<T, C>) => a.card!.dueAt - b.card!.dueAt;
  return [...groups.due.sort(byDue), ...groups.new, ...groups.ahead.sort(byDue)];
}
