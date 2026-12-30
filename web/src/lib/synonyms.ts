import { lemmaKey, matchesRomaji, normalizeAnswer, sharedMeaning, type LangCode } from "@vochat/shared";
import type { CardRow } from "../local/collections";
import { allGlosses, learnGlosses } from "./cards";
import { dict } from "./dict";
import { kanaReading } from "./kana";

/** Länger wartet die Prüfung nicht auf das Wörterbuch (nur ohne Sprachpaket und bei schlechter Verbindung spürbar). */
const TIMEOUT_MS = 2000;

/**
 * Getippt wurde nicht das gesuchte Wort. Passt es trotzdem zur gezeigten Bedeutung?
 *  - "same": dasselbe Wort in anderer Schreibung,
 *  - Wort: ein anderes Wort mit derselben Bedeutung (aus den eigenen Karten oder dem Wörterbuch),
 *  - null: nein (oder nicht feststellbar).
 */
export async function otherRightWord(card: CardRow, typed: string, cards: CardRow[], native: LangCode): Promise<string | null> {
  const shown = learnGlosses(card);
  const input = normalizeAnswer(typed);
  if (!input || shown.length === 0) return null;
  const own = cards.find(
    (c) =>
      c.id !== card.id && !c.deleted && c.lang === card.lang &&
      (normalizeAnswer(c.lemma) === input || normalizeAnswer(kanaReading(c) ?? "") === input || (c.lang === "ja" && matchesRomaji(typed, c.lemma, kanaReading(c)))) &&
      sharedMeaning(shown, allGlosses(c)) !== null,
  );
  if (own) return own.lemma;
  const timeout = new Promise<null>((resolve) => setTimeout(resolve, TIMEOUT_MS, null));
  const hits = await Promise.race([dict.meanings(card.lang as LangCode, typed, native).catch(() => null), timeout]);
  if (!hits) return null;
  if (hits.some((h) => h.id === card.lexemeId || lemmaKey(h.lemma) === lemmaKey(card.lemma))) return "same";
  return hits.find((h) => sharedMeaning(shown, h.glosses) !== null)?.lemma ?? null;
}
