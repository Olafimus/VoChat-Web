import type { LangCode } from "../languages.js";
import type { FormTag } from "../grammar.js";
import { de } from "./de.js";
import { en } from "./en.js";
import { es } from "./es.js";
import { fa } from "./fa.js";
import { ja } from "./ja.js";
import type { GrammarCatalog, GrammarSlot } from "./types.js";

export * from "./types.js";
export { formLabel } from "./label.js";
export { slotLabel } from "./util.js";
export { textSpans, textTokens, type TextSpan } from "./tokens.js";
export { NOUN_FIRST as PERSIAN_NOUN_FIRST } from "./fa.js";
export { persianReadings, type OcrReading } from "./faOcr.js";

export const GRAMMAR: Record<LangCode, GrammarCatalog> = { de, en, es, fa, ja };

/** Tags, die für die Zuordnung zu einem Slot nicht zählen. */
const IGNORED = new Set<string>(["indicative", "informal", "formal"]);
const slotKey = (tags: readonly string[]) => [...new Set(tags)].filter((t) => !IGNORED.has(t)).sort().join(" ");

/** Katalog-Slot mit genau diesen Tags; null, wenn keiner passt. */
export function slotFor(lang: string, tags: readonly FormTag[]): GrammarSlot | null {
  const key = slotKey(tags);
  if (!key) return null;
  return GRAMMAR[lang as LangCode]?.slots.find((s) => slotKey(s.tags) === key) ?? null;
}
