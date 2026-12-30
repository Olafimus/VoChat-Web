/**
 * Furigana: die Lesung klein über den Kanji. Als Text steht sie in eckigen Klammern hinter den Zeichen: `食[た]べる`.
 * Erzeugte Sätze tragen zusätzlich unsichtbare Wortgrenzen (`WORD_BREAK`), die nur `wordRuns` auswertet.
 */
export const WORD_BREAK = "\u200b";

const KANJI = "\\u3400-\\u4dbf\\u4e00-\\u9fff々ヶヵ〆";
const MARK = new RegExp(`([${KANJI}]+)\\[([ぁ-ゖー]+)\\]`, "gu");
const KANA_READING = /^[ぁ-ゖァ-ヺー]+$/u;

const hiragana = (text: string) => text.replace(/[ァ-ヶ]/gu, (c) => String.fromCodePoint(c.codePointAt(0)! - 0x60));

/** Lesung eines Worts auf seine Kanji verteilen (食べ物 + たべもの → `食[た]べ物[もの]`); ohne Kanji oder Kana-Lesung unverändert. */
export function withFurigana(word: string, reading: string | null | undefined): string {
  const kana = reading?.replace(/\s/g, "");
  if (!kana || !KANA_READING.test(kana)) return word;
  const parts = word.match(new RegExp(`[${KANJI}]+|[^${KANJI}]+`, "gu")) ?? [];
  const isKanji = (p: string) => new RegExp(`^[${KANJI}]`, "u").test(p);
  if (!parts.some(isKanji)) return word;
  const pattern = parts.map((p) => (isKanji(p) ? "(.+?)" : hiragana(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("");
  const found = new RegExp(`^${pattern}$`, "u").exec(hiragana(kana));
  if (!found) return word;
  let n = 1;
  return parts.map((p) => (isKanji(p) ? `${p}[${found[n++]}]` : p)).join("");
}

/** Text mit Furigana in Abschnitte zerlegen (ohne Wortgrenzen). */
export function furiganaParts(marked: string): { text: string; ruby?: string }[] {
  const text = marked.replaceAll(WORD_BREAK, "");
  const out: { text: string; ruby?: string }[] = [];
  let at = 0;
  for (const m of text.matchAll(MARK)) {
    if (m.index > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: m[1]!, ruby: m[2]! });
    at = m.index + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
