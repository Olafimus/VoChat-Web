import { judgeAnswer, matchesRomaji, wordRomaji, type Judgement } from "@vochat/shared";

const KANA_ONLY = /^[\p{Script=Hiragana}\p{Script=Katakana}ー・\s]+$/u;

/** Nur Hiragana/Katakana (z. B. die Lesung eines japanischen Wortes, nicht Romaji). */
export function isKana(text: string): boolean {
  return KANA_ONLY.test(text);
}

/** Kana-Lesung eines japanischen Wortes, falls gespeichert und vom Wort selbst verschieden. */
export function kanaReading(card: { lang: string; lemma: string; pronunciation?: string | null }): string | null {
  const p = card.pronunciation?.trim();
  return card.lang === "ja" && p && isKana(p) && p !== card.lemma ? p : null;
}

/**
 * Getipptes Wort prüfen. Japanisch zählt auch als Kana-Lesung und in Romaji: Kanji per Tastatur sind mühsam, und am Anfang
 * hat man oft noch keine japanische Tastatur.
 */
export function judgeWord(card: { lang: string; lemma: string; pronunciation?: string | null }, typed: string): Judgement {
  const reading = kanaReading(card);
  const result = judgeAnswer(reading ? [card.lemma, reading] : [card.lemma], typed);
  if (card.lang !== "ja" || result.verdict === "correct") return result;
  if (matchesRomaji(typed, card.lemma, reading)) return { verdict: "correct", expected: card.lemma, distance: 0 };
  const romaji = wordRomaji(card.lemma, reading);
  const latin = romaji ? judgeAnswer([romaji], typed) : result;
  return latin.verdict === "wrong" ? result : latin;
}
