import { lemmaKey } from "../keys.js";

/** Japanische Beugungsendungen, die der Segmenter vom Verb/Adjektiv abtrennt und die hier wieder angehängt werden. */
const JA_ENDING = /^(ます|まし|ませ|ん|た|だ|て|な|ない|なかっ|なく|かっ|く|たい|たく|たかっ|れ|れる|られ|られる|させ|させる|せる|ば|れば|けれ|ければ|う|よう|ましょう|しょう|でし|ました|ません|いる|い|る|ら|っ|ちゃ|でき|できる)+$/;

export interface TextSpan {
  text: string;
  /** Stelle im (NFC-)Text. */
  at: number;
}

const WORD = /\p{L}[\p{L}\p{M}'’\u200c-]*/gu;
let segmenter: Intl.Segmenter | null | undefined;

function jaSpans(text: string): TextSpan[] | null {
  segmenter ??= typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("ja", { granularity: "word" }) : null;
  if (!segmenter) return null;
  const out: TextSpan[] = [];
  let open = false; // Darf an das letzte Wort angehängt werden?
  for (const s of segmenter.segment(text)) {
    if (!s.isWordLike || !/[\p{L}]/u.test(s.segment)) {
      open = false;
      continue;
    }
    const last = out[out.length - 1];
    // „で“ gehört nur nach ん/い zum Verb (飲んで), sonst ist es die Partikel.
    if (open && last && (JA_ENDING.test(s.segment) || (s.segment === "で" && /[んい]$/.test(last.text) && /\p{Script=Han}/u.test(last.text)))) {
      last.text += s.segment;
      continue;
    }
    out.push({ text: s.segment, at: s.index });
    // Nach Partikeln wird nichts angehängt.
    open = !/^(は|が|を|に|で|と|も|の|へ|や|か|ね|よ|から|まで)$/.test(s.segment);
  }
  return out;
}

/** Wörter eines Texts mit ihrer Stelle, in Reihenfolge und mit Wiederholungen. Halbabstand (ZWNJ) trennt nicht. */
export function textSpans(lang: string, raw: string): TextSpan[] {
  const text = raw.normalize("NFC");
  const ja = lang === "ja" ? jaSpans(text) : null;
  if (ja) return ja;
  return [...text.matchAll(WORD)].map((m) => ({ text: m[0].replace(/[-'’\u200c]+$/u, ""), at: m.index })).filter((t) => lemmaKey(t.text) !== "");
}

/** Wörter eines Texts in Reihenfolge, mit Wiederholungen. */
export function textTokens(lang: string, text: string): string[] {
  return textSpans(lang, text).map((s) => s.text);
}
