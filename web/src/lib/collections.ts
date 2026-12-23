import type { LangCode, MEDIA_TYPES } from "@vochat/shared";
import type { MediaCollectionRow } from "../local/collections";
import { newId } from "./ids";

export interface ItemDraft {
  lemma: string;
  lang: LangCode;
  lexemeId: number | null;
  gloss: string | null;
  /** Sprache von `gloss`; null = unbekannt. */
  glossLang?: string | null;
  pronunciation: string | null;
  cefr: string | null;
}

/** Gemeinsame Bedeutungssprache der Wörter einer Liste (nur Wörter mit Bedeutung); null, wenn gemischt oder unbekannt. */
export function commonGlossLang(items: { gloss: string | null; glossLang?: string | null }[], fallback: string | null = null): string | null {
  const langs = new Set(items.filter((i) => i.gloss).map((i) => i.glossLang ?? fallback));
  return langs.size === 1 ? [...langs][0] : null;
}

/**
 * Eingabe pro Zeile: "wort", "wort = bedeutung" oder "wort [aussprache] = bedeutung".
 * Leere Zeilen und Duplikate fallen weg.
 */
export function parseItemLines(text: string, lang: LangCode): ItemDraft[] {
  const seen = new Set<string>();
  const items: ItemDraft[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const [lemmaPart, ...glossParts] = line.split("=");
    const pronMatch = /\[([^\]]*)\]/.exec(lemmaPart);
    const pronunciation = pronMatch?.[1].trim() || null;
    const lemma = lemmaPart.replace(/\[[^\]]*\]/, "").trim();
    if (!lemma) continue;
    const k = lemma.toLocaleLowerCase("de");
    if (seen.has(k)) continue;
    seen.add(k);
    const gloss = glossParts.join("=").trim();
    items.push({ lemma, lang, lexemeId: null, gloss: gloss || null, pronunciation, cefr: null });
  }
  return items;
}

export function newMediaCollection(input: {
  kind: "path" | "media";
  mediaType: (typeof MEDIA_TYPES)[number] | null;
  title: string;
  description: string;
  lang: LangCode;
  level: string | null;
  visibility: "private" | "public";
  ownerName: string;
  /** Sprache der Bedeutungen (bei neuen Sammlungen die Muttersprache des Erstellers). */
  glossLang: string | null;
  items: ItemDraft[];
}): MediaCollectionRow {
  const now = Date.now();
  return { id: newId(), ...input, createdAt: now, updatedAt: now, deleted: false };
}
