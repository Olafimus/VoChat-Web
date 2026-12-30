import { useMemo } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { collectionTree, type LangCode, type MEDIA_TYPES } from "@vochat/shared";
import type { Collections, MediaCollectionRow } from "../local/collections";
import { useSession } from "../session";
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
  parentId?: string | null;
  items: ItemDraft[];
}): MediaCollectionRow {
  const now = Date.now();
  return { id: newId(), ...input, parentId: input.parentId ?? null, createdAt: now, updatedAt: now, deleted: false };
}

/** Eigene Sammlungen als Baum (Buch → Seite). */
export function useCollectionTree() {
  const { collections } = useSession();
  const rows = (useLiveQuery(() => collections.collections).data ?? []) as MediaCollectionRow[];
  return useMemo(() => collectionTree(rows), [rows]);
}

/**
 * Übergeordnete Sammlung aus der Auswahl; eine neue wird als leere Sammlung angelegt. Heißt schon eine
 * eigenständige Sammlung so, wird diese benutzt, damit kein zweites „Buch“ entsteht.
 */
export function resolveParent(
  collections: Collections,
  tree: ReturnType<typeof useCollectionTree>,
  choice: { id: string | null; newTitle: string | null },
  base: { lang: LangCode; mediaType: (typeof MEDIA_TYPES)[number] | null; ownerName: string; glossLang: string | null },
): string | null {
  const title = choice.newTitle?.trim();
  if (!title) return choice.id;
  const same = tree.roots.find((r) => r.lang === base.lang && r.title.trim().toLocaleLowerCase("de") === title.toLocaleLowerCase("de"));
  if (same) return same.id;
  const row = newMediaCollection({ ...base, kind: "media", mediaType: base.mediaType ?? "other", title, description: "", level: null, visibility: "private", items: [] });
  void collections.collections.insert(row);
  return row.id;
}
