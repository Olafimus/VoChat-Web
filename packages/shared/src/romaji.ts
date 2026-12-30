/**
 * Romaji (Hepburn) für die ersten Schritte im Japanischen.
 *
 * Schreibweise nah an den Kana, damit sie beim Umstieg auf Hiragana hilft: ありがとう → „arigatou“, くうき → „kuuki“. Nur das
 * Dehnungszeichen ー wird zum Strich (コーヒー → „kōhī“), weil es keinem Vokal entspricht.
 */

const BASE: Record<string, string> = {
  あ: "a", い: "i", う: "u", え: "e", お: "o", か: "ka", き: "ki", く: "ku", け: "ke", こ: "ko", さ: "sa", し: "shi", す: "su", せ: "se", そ: "so",
  た: "ta", ち: "chi", つ: "tsu", て: "te", と: "to", な: "na", に: "ni", ぬ: "nu", ね: "ne", の: "no", は: "ha", ひ: "hi", ふ: "fu", へ: "he", ほ: "ho",
  ま: "ma", み: "mi", む: "mu", め: "me", も: "mo", や: "ya", ゆ: "yu", よ: "yo", ら: "ra", り: "ri", る: "ru", れ: "re", ろ: "ro", わ: "wa", ゐ: "i", ゑ: "e", を: "o",
  が: "ga", ぎ: "gi", ぐ: "gu", げ: "ge", ご: "go", ざ: "za", じ: "ji", ず: "zu", ぜ: "ze", ぞ: "zo", だ: "da", ぢ: "ji", づ: "zu", で: "de", ど: "do",
  ば: "ba", び: "bi", ぶ: "bu", べ: "be", ぼ: "bo", ぱ: "pa", ぴ: "pi", ぷ: "pu", ぺ: "pe", ぽ: "po", ゔ: "vu",
  ぁ: "a", ぃ: "i", ぅ: "u", ぇ: "e", ぉ: "o", ゃ: "ya", ゅ: "yu", ょ: "yo", ゎ: "wa",
};
const PAIRS: Record<string, string> = {
  てぃ: "ti", でぃ: "di", とぅ: "tu", どぅ: "du", でゅ: "dyu", てゅ: "tyu", うぃ: "wi", うぇ: "we", うぉ: "wo", しぇ: "she", じぇ: "je", ちぇ: "che",
  つぁ: "tsa", つぃ: "tsi", つぇ: "tse", つぉ: "tso", ふぁ: "fa", ふぃ: "fi", ふぇ: "fe", ふぉ: "fo", ふゅ: "fyu", いぇ: "ye",
  ゔぁ: "va", ゔぃ: "vi", ゔぇ: "ve", ゔぉ: "vo", くぁ: "kwa", ぐぁ: "gwa",
};
const MACRON: Record<string, string> = { a: "ā", i: "ī", u: "ū", e: "ē", o: "ō" };
const PUNCTUATION: Record<string, string> = { "。": ".", "、": ",", "？": "?", "！": "!", "・": " ", "「": "“", "」": "”", "　": " " };

const toHiragana = (text: string) => text.replace(/[ァ-ヴ]/gu, (c) => String.fromCodePoint(c.codePointAt(0)! - 0x60));

/** Kana zeichenweise in Romaji; alles andere (Kanji, lateinische Schrift) bleibt stehen. */
export function kanaToRomaji(text: string): string {
  const chars = [...toHiragana(text)];
  let out = "";
  let double = false;
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i]!;
    const next = chars[i + 1] ?? "";
    if (c === "っ") {
      double = true;
      continue;
    }
    if (c === "ー") {
      out = out.replace(/[aiueo]$/, (v) => MACRON[v]!);
      continue;
    }
    let sound = PAIRS[c + next];
    if (sound) i++;
    else if (/[ゃゅょ]/.test(next) && /[きぎしじちぢにひびぴみり]/.test(c)) {
      const base = BASE[c]!.slice(0, -1);
      sound = base + BASE[next]!.slice(/^(sh|ch|j)$/.test(base) ? 1 : 0);
      i++;
    } else if (c === "ん") sound = /^[あいうえおやゆよ]$/.test(next) ? "n'" : "n";
    else sound = BASE[c] ?? PUNCTUATION[c] ?? c;
    if (double) {
      if (/^[a-z]/.test(sound) && !/^[aiueo]/.test(sound)) out += sound.startsWith("ch") ? "t" : sound[0];
      double = false;
    }
    out += sound;
  }
  return out;
}

const KANA_TEXT = /^[\p{Script=Hiragana}\p{Script=Katakana}ー・\s。、？！「」…~〜]+$/u;

/** Romaji eines Worts aus seiner Kana-Lesung (oder dem Wort selbst, wenn es nur aus Kana besteht); sonst null. */
export function wordRomaji(lemma: string, reading?: string | null): string | null {
  const kana = [reading, lemma].find((x): x is string => !!x && KANA_TEXT.test(x))?.trim();
  if (!kana) return null;
  // Als Partikel anders gesprochen als geschrieben; 歯 (は) und 絵 (え) sind davon nicht betroffen.
  if (lemma === "は") return "wa";
  if (lemma === "へ") return "e";
  if (/^(こんにち|こんばん|それで|では|とは|には)は?$/u.test(kana) && kana.endsWith("は")) return kanaToRomaji(kana.slice(0, -1)) + "wa";
  return kanaToRomaji(kana);
}

/**
 * Vergleichsform getippter Umschrift: Groß/Klein, Striche, Apostroph und Leerzeichen egal, lange o und u wie kurze
 * („arigatou“, „arigatō“, „arigato“), Kunrei-Schreibung wie Hepburn (si = shi, tu = tsu).
 */
export function foldRomaji(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "")
    .replace(/([sz])y([auo])/g, (_, c: string, v: string) => (c === "s" ? "sh" : "j") + v)
    .replace(/ty([auo])/g, "ch$1")
    .replace(/jy([auo])/g, "j$1")
    .replace(/si/g, "shi")
    .replace(/zi/g, "ji")
    .replace(/ti/g, "chi")
    .replace(/tu/g, "tsu")
    .replace(/hu/g, "fu")
    .replace(/cch/g, "tch")
    .replace(/m(?=[bp])/g, "n")
    .replace(/ou|oo/g, "o")
    .replace(/uu/g, "u");
}

/** Ob die Eingabe die Umschrift des Worts ist. Nur für lateinische Eingaben; bei ー zählt der Vokal einfach und doppelt. */
export function matchesRomaji(typed: string, lemma: string, reading?: string | null): boolean {
  if (!/^[\p{Script=Latin}\p{M}\s'’-]+$/u.test(typed.trim())) return false;
  const kana = [reading, lemma].find((x): x is string => !!x && KANA_TEXT.test(x));
  const romaji = wordRomaji(lemma, reading);
  if (!kana || !romaji) return false;
  const input = foldRomaji(typed);
  const doubled = romaji.replace(/[āīūēō]/g, (v) => v.normalize("NFD")[0]!.repeat(2));
  return [romaji, doubled, kanaToRomaji(kana)].some((r) => foldRomaji(r) === input);
}

/** Formen von 来る: der Stamm wechselt die Lesung (きます, こない, くれば). */
const kuruStem = (rest: string) => (/^(ます|まし|ませ|た|て|ちゃ|たい|たく|たり|たら|なさい|そう)/u.test(rest) ? "き" : /^(る|れば)/u.test(rest) ? "く" : "こ");

/**
 * Kana-Lesung einer gebeugten Form aus Grundform und deren Lesung (食べる/たべる → 食べました/たべました).
 * null, wenn sie sich nicht sicher ableiten lässt.
 */
export function formReading(form: string, lemma: string, reading?: string | null): string | null {
  if (KANA_TEXT.test(form)) return form;
  if (form === lemma) return reading && KANA_TEXT.test(reading) ? reading : null;
  if (!reading || !KANA_TEXT.test(reading)) return null;
  let stem = lemma;
  let sound = reading;
  while (stem && sound && stem.at(-1) === sound.at(-1) && KANA_TEXT.test(stem.at(-1)!)) {
    stem = stem.slice(0, -1);
    sound = sound.slice(0, -1);
  }
  if (!stem || !form.startsWith(stem)) return null;
  const rest = form.slice(stem.length);
  if (rest && !KANA_TEXT.test(rest)) return null;
  if (lemma.endsWith("来る") && reading.endsWith("くる")) return sound.replace(/く$/u, "") + kuruStem(rest) + rest;
  // 良い (いい) beugt wie よい.
  if (stem.endsWith("良") && sound.endsWith("い")) sound = sound.slice(0, -1) + "よ";
  return sound + rest;
}
