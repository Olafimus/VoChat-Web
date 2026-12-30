import { furiganaParts, WORD_BREAK } from "./furigana.js";
import { textSpans, type TextSpan } from "./morph/tokens.js";

export interface RunPart {
  text: string;
  ruby?: string;
  bold?: boolean;
}

/** Abschnitt eines Texts: ein Wort (`word` gesetzt) oder was dazwischen steht. */
export interface WordRun {
  word: string | null;
  parts: RunPart[];
}

const JA_SURU = /^(し|した|して|しない|します|しました|しません|しよう|しましょう|したら|しなかった)$/;
const JA_IRU = /^(いた|いて|いない|います|いました|いません|いたら|いなかった)$/;

/** In Kana geschriebene Allerweltsverben, die sonst mit einem gleich geschriebenen Wort verwechselt werden (した → 下). */
export const commonVerb = (lang: string, word: string): string | null => (lang !== "ja" ? null : JA_SURU.test(word) ? "する" : JA_IRU.test(word) ? "居る" : null);

/** Mögliche Grundformen, wenn ein japanisches Wort so nicht im Wörterbuch steht: 強く → 強い, 書き → 書く, 会い → 会う. */
export function baseGuesses(lang: string, word: string): string[] {
  if (lang !== "ja" || word.length < 2) return [];
  const [stem, last] = [word.slice(0, -1), word.slice(-1)];
  if (last === "く") return [`${stem}い`];
  const row = "いきぎしちにびみり".indexOf(last);
  return row >= 0 ? [`${stem}${"うくぐすつぬぶむる"[row]}`, `${word}る`] : [];
}

/** Wörter zwischen gesetzten Wortgrenzen; Satzzeichen gehören nicht dazu. */
function spansAt(plain: string, breaks: number[]): TextSpan[] {
  return [0, ...breaks].flatMap((from, i) =>
    [...plain.slice(from, breaks[i] ?? plain.length).matchAll(/[\p{L}\p{M}\p{N}]+/gu)].filter((m) => /\p{L}/u.test(m[0])).map((m) => ({ text: m[0], at: from + m.index })),
  );
}

/**
 * Text in einzeln antippbare Wörter und ihre Zwischenräume zerlegen. Furigana (`食[た]べる`) und `**fett**` bleiben als
 * Eigenschaft der Teile erhalten; zusammengesetzt ergeben die Teile genau den Text ohne diese Zeichen.
 */
export function wordRuns(lang: string, marked: string): WordRun[] {
  const atoms: (RunPart & { at: number })[] = [];
  const breaks: number[] = [];
  let plain = "";
  marked
    .normalize("NFC")
    .split(/\*\*(.+?)\*\*/)
    .forEach((piece, i) => {
      piece.split(WORD_BREAK).forEach((chunk, k) => {
        if (k > 0) breaks.push(plain.length);
        for (const p of furiganaParts(chunk)) {
          atoms.push({ text: p.text, at: plain.length, ...(p.ruby ? { ruby: p.ruby } : {}), ...(i % 2 ? { bold: true } : {}) });
          plain += p.text;
        }
      });
    });

  // Eine Lesung lässt sich nicht teilen: Wörter, die sich eine teilen, gehören hier zusammen.
  const words: { from: number; to: number }[] = [];
  for (const s of breaks.length ? spansAt(plain, breaks) : textSpans(lang, plain)) {
    let [from, to] = [s.at, s.at + s.text.length];
    for (const a of atoms) {
      const end = a.at + a.text.length;
      if (a.ruby && a.at < to && end > from) [from, to] = [Math.min(from, a.at), Math.max(to, end)];
    }
    const last = words.at(-1);
    if (last && from < last.to) last.to = Math.max(last.to, to);
    else words.push({ from, to });
  }

  const cut = (from: number, to: number): RunPart[] =>
    atoms.flatMap(({ at, ...a }) => {
      const text = a.text.slice(Math.max(0, from - at), Math.max(0, to - at));
      return text ? [{ ...a, text }] : [];
    });
  const out: WordRun[] = [];
  let pos = 0;
  for (const w of words) {
    if (w.from > pos) out.push({ word: null, parts: cut(pos, w.from) });
    out.push({ word: plain.slice(w.from, w.to), parts: cut(w.from, w.to) });
    pos = w.to;
  }
  if (pos < plain.length) out.push({ word: null, parts: cut(pos, plain.length) });
  return out;
}
