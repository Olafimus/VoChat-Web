/** Wortarten, zu denen eine klein geschriebene deutsche Bedeutung passt, die kein Verb ist. */
export const OTHER_POS = new Set(["adj", "adv", "prep", "pron", "conj", "intj", "num", "det", "particle", "phrase"]);

/**
 * Wortart aus der deutschen Bedeutung geraten: groß geschrieben = Substantiv; persischer Infinitiv (-ن) mit
 * deutschem Infinitiv (-en/-ln/-rn) = Verb; sonst „klein geschrieben“ (Adjektiv, Adverb, Präposition …).
 */
export function guessLegacyPos(lemma: string, glosses: readonly string[]): "noun" | "verb" | "other" | null {
  const first = glosses[0]?.replace(/^\(.*?\)\s*/, "").trim();
  if (!first) return null;
  const word = first.split(/[\s,;(]/)[0];
  if (/^\p{Lu}/u.test(word)) return "noun";
  if (/ن$/u.test(lemma) && /(en|ln|rn)$/.test(first.split(/[,;(]/)[0].trim())) return "verb";
  return "other";
}
