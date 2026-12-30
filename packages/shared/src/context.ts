import { tokenize } from "./keys.js";

/** Eine Fundstelle: der Text davor, das Wort selbst, der Text danach. */
export interface WordContext {
  before: string;
  word: string;
  after: string;
  /** Wie oft das Wort im ganzen Text steht. */
  count: number;
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const PART = "[\\p{L}\\p{M}\\u200c]";

/** Findet ganze Wörter. Japanisch schreibt ohne Abstände, dort gibt es keine Wortgrenze im Text. */
function wordPattern(word: string): RegExp {
  const escaped = word.normalize("NFC").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(CJK.test(word) ? escaped : `(?<!${PART})${escaped}(?!\\u200c?[\\p{L}\\p{M}])`, "gu");
}

/** Ganze Vorkommen eines Worts im Text ersetzen (nicht als Teil eines anderen Worts). */
export const replaceWord = (text: string, word: string, by: string): string => text.normalize("NFC").replace(wordPattern(word), () => by);

/**
 * Der Satz um das erste Vorkommen eines Worts. Zeilenumbrüche der Vorlage zählen als Leerzeichen, Absätze als Satzende.
 * Lange Sätze (oder Text ohne Satzzeichen) werden an einer Wortgrenze gekürzt und mit „…“ markiert.
 */
export function wordContext(text: string, word: string, maxSide = 60): WordContext | null {
  const source = text.normalize("NFC");
  const hits = [...source.matchAll(wordPattern(word))];
  const hit = hits[0];
  if (!hit) return null;
  const end = hit.index + hit[0].length;
  const flat = (s: string) => s.replace(/\s+/g, " ");
  let before = flat(source.slice(0, hit.index).split(/[.!?؟。！？…]+(?=\s|$|[^\d\s])|\n\s*\n/u).at(-1)!).trimStart();
  const rest = source.slice(end);
  const stop = /[.!?؟。！？…]+(?=\s|$|[^\d\s])|\n\s*\n/u.exec(rest);
  let after = flat(stop ? rest.slice(0, stop.index) + stop[0].trim() : rest).trimEnd();
  if (before.length > maxSide) {
    const cut = before.slice(-maxSide);
    before = `… ${cut.includes(" ") ? cut.slice(cut.indexOf(" ") + 1) : cut}`;
  }
  if (after.length > maxSide) {
    const cut = after.slice(0, maxSide);
    after = `${cut.includes(" ") ? cut.slice(0, cut.lastIndexOf(" ")) : cut} …`;
  }
  return { before, word: hit[0], after, count: hits.length };
}

/** Selbst eingetippte Lesart: Leerzeichen bereinigt; `null`, wenn kein Wort darin steht. */
export function cleanReading(input: string): string | null {
  const text = input.normalize("NFC").replace(/\s+/g, " ").trim();
  return tokenize(text).length > 0 ? text : null;
}
