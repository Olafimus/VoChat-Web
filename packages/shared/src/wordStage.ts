import { DAY_MS, retrievability, type CardStatus } from "./memory.js";

/**
 * Lernstufe eines Worts, überall dieselbe:
 * - `new`: komplett neu, nie vorgestellt und nie abgefragt (auch wenn es schon auf der Lernliste steht, oder ohne Karte)
 * - `met`: nur kennengelernt, aber noch nie abgefragt
 * - `learning`: wird gelernt, sitzt noch nicht
 * - `known`: sitzt
 * - `ignored`: vom Nutzer ausgeblendet
 */
export type WordStage = "new" | "met" | "learning" | "known" | "ignored";

/** Alle Stufen in der Reihenfolge, in der Filter und Gruppen sie zeigen. */
export const WORD_STAGES: WordStage[] = ["new", "met", "learning", "known", "ignored"];

export const STAGE_ORDER: Record<WordStage, number> = { new: 0, met: 1, ignored: 2, learning: 3, known: 4 };

export interface StageCard {
  status: CardStatus;
  lastReviewAt?: number | null;
  introducedAt?: number | null;
  ignored?: boolean;
}

export function wordStage(card: StageCard | null | undefined): WordStage {
  if (!card) return "new";
  if (card.ignored) return "ignored";
  if (!card.lastReviewAt) return card.introducedAt ? "met" : "new";
  return card.status === "review" || card.status === "mastered" ? "known" : "learning";
}

/** Unter dieser Erinnerungswahrscheinlichkeit gilt ein schon gelerntes Wort als unsicher. */
export const SHAKY_RECALL = 0.85;

/** Unsicher: schon abgefragt, aber es sitzt noch nicht oder ist wahrscheinlich gerade dabei, vergessen zu werden. */
export function isShaky(card: (StageCard & { stability?: number | null }) | null | undefined, now: number): boolean {
  const stage = wordStage(card);
  if (stage === "learning") return true;
  if (stage !== "known") return false;
  return retrievability((now - card!.lastReviewAt!) / DAY_MS, card!.stability ?? 0) < SHAKY_RECALL;
}
