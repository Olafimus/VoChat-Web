import { detectLang, langSegments, type LangCode, type LangSegment } from "@vochat/shared";
import type { ChatMessage } from "../api/client";

/** Sprache einer Nachricht: vom Server, bei noch nicht gesendeten und älteren hier erkannt. */
export const messageLang = (m: Pick<ChatMessage, "body" | "lang">, prefer: readonly string[]): LangCode | null => m.lang ?? detectLang(m.body, prefer);

/** Teile einer Nachricht je Sprache; in einem deutschen Satz bekommt ein persisches Wort seinen eigenen. */
export const messageSegments = (m: Pick<ChatMessage, "body" | "lang">, prefer: readonly string[]): LangSegment[] => langSegments(m.body, messageLang(m, prefer), prefer);

/** Sprachen der Nachrichten ohne die Muttersprache, die häufigste zuerst. */
export function foreignLangs(list: Pick<ChatMessage, "body" | "lang">[], prefer: readonly string[], native: string): LangCode[] {
  const size = new Map<LangCode, number>();
  for (const m of list) for (const s of messageSegments(m, prefer)) if (s.lang && s.lang !== native) size.set(s.lang, (size.get(s.lang) ?? 0) + s.text.length);
  return [...size].sort((a, b) => b[1] - a[1]).map(([l]) => l);
}
