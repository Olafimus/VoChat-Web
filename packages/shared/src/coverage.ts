import { lemmaKey } from "./keys.js";
import { STAGE_ORDER, wordStage, type WordStage } from "./wordStage.js";

/**
 * Abgleich einer Wortliste (Lied, Buch, Film, Lernpfad) mit dem eigenen Wortschatz:
 * Welche Wörter sind schon bekannt, welche werden gerade gelernt, welche fehlen?
 * Zuordnung über die Lexem-ID, sonst über Sprache + Wortschlüssel (gleiche Schreibung).
 */

export interface CoverageItem {
  lemma: string;
  lang: string;
  lexemeId?: number | null;
}

export interface CoverageCard {
  lemma: string;
  lang: string;
  lexemeId?: number | null;
  status: "new" | "learning" | "review" | "mastered";
  deleted: boolean;
  lastReviewAt?: number | null;
  introducedAt?: number | null;
  ignored?: boolean;
}

export interface Coverage<T extends CoverageItem> {
  total: number;
  known: number;
  /** Auf der Lernliste, aber noch nicht bekannt (auch nur kennengelernte oder noch neue Karten). */
  learning: number;
  /** Wörter ohne Karte. */
  missing: T[];
  /** Jedes Wort in genau einer Lernstufe, die Summe ist `total`. `new` zählt auch Wörter ohne Karte. */
  stages: Record<WordStage, number>;
  /** Anteil bekannter Wörter (0–1). */
  ratio: number;
}

const wordKey = (lang: string, lemma: string) => `${lang}\u0001${lemmaKey(lemma)}`;

/** "Bekannt" richtet sich nach dem Status; ohne Angaben zum Lernverlauf gilt alles Begonnene als "in Arbeit". */
function cardStage(c: CoverageCard): WordStage {
  if (c.status === "review" || c.status === "mastered") return "known";
  if (c.lastReviewAt === undefined && !c.ignored) return c.status === "learning" ? "learning" : c.introducedAt ? "met" : "new";
  return wordStage(c);
}

/**
 * Lernstufe je Lexem-ID und je Wortschlüssel; bei doppelten Karten gilt die am weitesten gelernte. Wie `cardLookup` im Web:
 * Unverknüpfte Karten gleicher Schreibung gehören zum Eintrag, anders verknüpfte nur, wenn es sonst keine Karte gibt.
 */
export function cardIndex(cards: CoverageCard[]) {
  const byId = new Map<number, WordStage>();
  const byKey = new Map<string, WordStage>();
  const unlinked = new Map<string, WordStage>();
  const best = (a: WordStage | undefined, b: WordStage | undefined) => (a && (!b || STAGE_ORDER[a] >= STAGE_ORDER[b]) ? a : b);
  const put = <K>(map: Map<K, WordStage>, k: K, s: WordStage) => void map.set(k, best(map.get(k), s)!);
  for (const c of cards) {
    if (c.deleted) continue;
    const s = cardStage(c);
    if (c.lexemeId) put(byId, c.lexemeId, s);
    else put(unlinked, wordKey(c.lang, c.lemma), s);
    put(byKey, wordKey(c.lang, c.lemma), s);
  }
  return {
    /** `undefined`: keine Karte zu diesem Wort. */
    stageOf(item: CoverageItem): WordStage | undefined {
      const key = wordKey(item.lang, item.lemma);
      return (item.lexemeId ? best(byId.get(item.lexemeId), unlinked.get(key)) : undefined) ?? byKey.get(key);
    },
  };
}

export function coverage<T extends CoverageItem>(items: T[], cards: CoverageCard[]): Coverage<T> {
  const index = cardIndex(cards);
  const seen = new Set<string>();
  let known = 0;
  let learning = 0;
  const missing: T[] = [];
  const stages: Record<WordStage, number> = { new: 0, met: 0, learning: 0, known: 0, ignored: 0 };
  for (const item of items) {
    const k = item.lexemeId ? `id:${item.lexemeId}` : wordKey(item.lang, item.lemma);
    if (seen.has(k)) continue;
    seen.add(k);
    const s = index.stageOf(item);
    stages[s ?? "new"]++;
    if (s === "known") known++;
    else if (s) learning++;
    else missing.push(item);
  }
  const total = seen.size;
  return { total, known, learning, missing, stages, ratio: total === 0 ? 0 : known / total };
}
