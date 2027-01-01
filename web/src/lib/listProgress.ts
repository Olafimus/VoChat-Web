import { isShaky, wordStage } from "@vochat/shared";
import type { CardLookup } from "./cards";

/** Ab diesem Anteil schon abgefragter Wörter gilt eine Liste als gelernt: kein neuer Vorschlag mehr, nur noch zum Wiederholen. */
const LEARNED = 0.5;

export interface ListProgress {
  total: number;
  known: number;
  learning: number;
  shaky: number;
  learned: boolean;
}

/** Eigener Stand zu einer Liste aus dem Katalog (`words`: Lexem-ID, ohne Verknüpfung die Schreibung). */
export function listProgress(words: readonly (number | string)[] | undefined, lookup: CardLookup, now = Date.now()): ListProgress {
  const out: ListProgress = { total: words?.length ?? 0, known: 0, learning: 0, shaky: 0, learned: false };
  for (const w of words ?? []) {
    const card = typeof w === "number" ? lookup("", w) : lookup(w);
    const stage = wordStage(card);
    if (stage === "known") out.known++;
    else if (stage === "learning") out.learning++;
    if (isShaky(card, now)) out.shaky++;
  }
  out.learned = out.total > 0 && (out.known + out.learning) / out.total >= LEARNED;
  return out;
}
