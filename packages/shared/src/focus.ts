import type { CoverageItem } from "./coverage.js";
import { lemmaKey } from "./keys.js";
import type { CardStatus } from "./memory.js";
import { isShaky, STAGE_ORDER, wordStage } from "./wordStage.js";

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
  status?: CardStatus;
  introducedAt?: number | null;
  stability?: number | null;
}

/** Auswahl aus einer Liste: nie vorgestellt, nur kennengelernt, beides zusammen (nie abgefragt) oder unsicher. */
export type FocusStage = "new" | "met" | "unlearned" | "shaky";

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
 * `stage`: nur diese Auswahl (siehe `FocusStage`).
 */
export function focusEntries<T extends CoverageItem, C extends FocusCard>(items: T[], cards: C[], now: number, done: ReadonlySet<string> = new Set(), stage?: FocusStage): FocusEntry<T, C>[] {
  const byId = new Map<number, C[]>();
  const byKey = new Map<string, C[]>();
  const put = <K>(map: Map<K, C[]>, key: K, card: C) => {
    const list = map.get(key);
    if (list) list.push(card);
    else map.set(key, [card]);
  };
  for (const c of cards) {
    if (c.deleted) continue;
    if (c.lexemeId) put(byId, c.lexemeId, c);
    put(byKey, `${c.lang}:${lemmaKey(c.lemma)}`, c);
  }
  const wanted = (c: C | null) => {
    if (!stage) return true;
    if (stage === "shaky") return isShaky(c && { ...c, status: c.status ?? "new" }, now);
    const s = stageOf(c);
    return stage === "unlearned" ? s === "new" || s === "met" : s === stage;
  };
  const stageOf = (c: C | null) => wordStage(c && { ...c, status: c.status ?? "new" });
  // Dieselbe Regel wie `cardLookup` im Web: Bei doppelten Karten zählt die am weitesten gelernte.
  const best = (list: C[]) => list.reduce<C | null>((a, c) => (!a || STAGE_ORDER[stageOf(c)] > STAGE_ORDER[stageOf(a)] ? c : a), null);
  const find = (item: T): C | null => {
    const spelled = byKey.get(`${item.lang}:${lemmaKey(item.lemma)}`) ?? [];
    // Gleich geschriebene andere Wörter (eigene Lexem-ID) zählen nur, wenn es zu diesem Eintrag keine Karte gibt.
    const same = item.lexemeId ? [...(byId.get(item.lexemeId) ?? []), ...spelled.filter((c) => !c.lexemeId)] : [];
    return best(same) ?? best(spelled);
  };
  const groups: Record<FocusEntry<T, C>["kind"], FocusEntry<T, C>[]> = { due: [], new: [], ahead: [] };
  const seen = new Set<string>();
  for (const item of items) {
    const card = find(item);
    const key = focusKey(item);
    const once = card ? `card:${card.id}` : key;
    if (seen.has(once) || card?.ignored) continue;
    seen.add(once);
    if (done.has(key) || !wanted(card)) continue;
    const kind = !card?.lastReviewAt ? "new" : card.dueAt <= now ? "due" : "ahead";
    groups[kind].push({ key, item, card, kind });
  }
  const byDue = (a: FocusEntry<T, C>, b: FocusEntry<T, C>) => a.card!.dueAt - b.card!.dueAt;
  return [...groups.due.sort(byDue), ...groups.new, ...groups.ahead.sort(byDue)];
}
