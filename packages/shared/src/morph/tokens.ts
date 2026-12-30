import { lemmaKey, tokenize } from "../keys.js";

/** Japanische Beugungsendungen, die der Segmenter vom Verb/Adjektiv abtrennt und die hier wieder angehängt werden. */
const JA_ENDING = /^(ます|まし|ませ|ん|た|だ|て|な|ない|なかっ|なく|かっ|く|たい|たく|たかっ|れ|れる|られ|られる|させ|させる|せる|ば|れば|けれ|ければ|う|よう|ましょう|しょう|でし|ました|ません|いる|い|る|ら|っ|ちゃ|でき|できる)+$/;

function jaTokens(text: string): string[] {
  const segmenter = typeof Intl !== "undefined" && "Segmenter" in Intl ? new Intl.Segmenter("ja", { granularity: "word" }) : null;
  if (!segmenter) return tokenize(text, Number.MAX_SAFE_INTEGER);
  const out: string[] = [];
  let open = false; // Darf an das letzte Wort angehängt werden?
  for (const s of segmenter.segment(text.normalize("NFC"))) {
    if (!s.isWordLike || !/[\p{L}]/u.test(s.segment)) {
      open = false;
      continue;
    }
    const last = out[out.length - 1];
    // „で“ gehört nur nach ん/い zum Verb (飲んで), sonst ist es die Partikel.
    if (open && last !== undefined && (JA_ENDING.test(s.segment) || (s.segment === "で" && /[んい]$/.test(last) && /\p{Script=Han}/u.test(last)))) {
      out[out.length - 1] = last + s.segment;
      continue;
    }
    out.push(s.segment);
    // Nach Partikeln wird nichts angehängt.
    open = !/^(は|が|を|に|で|と|も|の|へ|や|か|ね|よ|から|まで)$/.test(s.segment);
  }
  return out;
}

/** Wörter eines Texts in Reihenfolge, mit Wiederholungen. Halbabstand (ZWNJ) trennt nicht. */
export function textTokens(lang: string, text: string): string[] {
  if (lang === "ja") return jaTokens(text);
  const raw = text.normalize("NFC").match(/\p{L}[\p{L}\p{M}'’‌-]*/gu) ?? [];
  return raw.map((t) => t.replace(/[-'’‌]+$/u, "")).filter((t) => lemmaKey(t) !== "");
}
