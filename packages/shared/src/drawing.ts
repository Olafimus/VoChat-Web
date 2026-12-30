import { gradeAttempt, type GlyphAttemptSummary } from "./strokes.js";
import type { LangCode } from "./languages.js";

/** Ein Teil eines Worts beim Malen: `glyph` ist der Schlüssel in den Strichdaten, `null` = wird vorgegeben. */
export interface DrawUnit {
  /** Zeichen, wie sie im Wort stehen (mit Vokalzeichen, Leerzeichen gehören zum vorigen Teil). */
  text: string;
  glyph: string | null;
  /** Persisch: Stellung im Wort (`single` = unverbunden). */
  position?: "start" | "middle" | "end" | "single";
}

const FA_LETTER = /[ء-يٱ-ۓک]/u;
/** Verbinden sich nur nach rechts, der folgende Buchstabe beginnt also neu. */
const FA_RIGHT_ONLY = new Set("آاأإؤةدذرزژو");
const FA_NORMAL: Record<string, string> = { "ي": "ی", "ى": "ی", "ك": "ک" };
/** Vokalzeichen, Hamze-Aufsatz und Dehnungsstrich: gehören zum vorigen Buchstaben, ohne die Verbindung zu lösen. */
const FA_MARK = /[\u064B-\u065F\u0670\u0640]/u;

function persianUnits(word: string): DrawUnit[] {
  const chars = [...word.normalize("NFC")];
  const joinsNext = (c: string | undefined) => !!c && FA_LETTER.test(c) && c !== "ء" && !FA_RIGHT_ONLY.has(c);
  const joinsPrevious = (c: string | undefined) => !!c && FA_LETTER.test(c) && c !== "ء";
  const neighbour = (i: number, step: number) => {
    let j = i + step;
    while (chars[j] && FA_MARK.test(chars[j]!)) j += step;
    return chars[j];
  };
  const units: DrawUnit[] = [];
  chars.forEach((raw, i) => {
    const last = units[units.length - 1];
    if (!FA_LETTER.test(raw)) {
      if (last) last.text += raw;
      else units.push({ text: raw, glyph: null });
      return;
    }
    const c = FA_NORMAL[raw] ?? raw;
    const before = joinsPrevious(c) && joinsNext(neighbour(i, -1));
    const after = joinsNext(c) && joinsPrevious(neighbour(i, 1));
    const position = before ? (after ? "middle" : "end") : after ? "start" : "single";
    // آ hat keine eigene verbundene Form in den Strichdaten.
    const glyph = c === "آ" ? c : `${before ? "ـ" : ""}${c}${after ? "ـ" : ""}`;
    units.push({ text: raw, glyph, position });
  });
  return units;
}

const SMALL_KANA: Record<string, string> = Object.fromEntries(
  [..."ぁぃぅぇぉっゃゅょゎァィゥェォッャュョヮ"].map((c, i) => [c, [..."あいうえおつやゆよわアイウエオツヤユヨワ"][i]!]),
);

/** Zerlegt ein Wort in die Zeichen, die nacheinander gemalt werden: Persisch in der verbundenen Form, Japanisch je Kana und Kanji. */
export function drawUnits(word: string, lang: LangCode): DrawUnit[] {
  if (lang === "fa") return persianUnits(word);
  return [...word.normalize("NFC")].map((c) => ({ text: c, glyph: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u.test(c) ? (SMALL_KANA[c] ?? c) : null }));
}

/** Schon geschriebener Teil eines Worts; persische Buchstaben behalten ihre verbundene Form. */
export function drawnText(units: DrawUnit[], count: number): string {
  const text = units.slice(0, count).map((u) => u.text).join("");
  const last = units[count - 1];
  return last && count < units.length && (last.position === "start" || last.position === "middle") ? `${text}\u200D` : text;
}

/**
 * Bewertung eines ganz gemalten Worts: Fehler zählen je Strichzahl wie beim einzelnen Zeichen, Hilfen je Wortlänge.
 * „Leicht“ gibt es nicht, wie beim Tippen.
 */
export function gradeDrawnWord(parts: GlyphAttemptSummary[]): "again" | "hard" | "good" {
  if (parts.length === 0) return "again";
  const sum = (key: "strokes" | "mistakes" | "hints") => parts.reduce((n, p) => n + p[key], 0);
  const hints = sum("hints");
  if (hints > Math.max(1, Math.floor(parts.length / 3))) return "again";
  const grade = gradeAttempt({
    strokes: sum("strokes"),
    mistakes: sum("mistakes"),
    hints: Math.min(hints, 1),
    accuracy: parts.reduce((n, p) => n + p.accuracy, 0) / parts.length,
    responseMs: null,
  });
  return grade === "easy" ? "good" : grade;
}
