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
