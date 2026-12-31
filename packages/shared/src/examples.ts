import type { LangCode } from "./languages.js";

/** Beispielsatz mit dem, was für die Reihenfolge zählt. */
export interface RankableExample {
  text: string;
  translation?: string | null;
  translationLang?: string | null;
  source?: string;
}

/** Selbst geschriebene Sätze der Lernpfade: einfach und passend zur Hauptbedeutung. */
const COURSE = "ai:course";
const SENTENCE_END = /[.!?؟。！？…]["”“»«」』)]*$/u;
/** Dichtung und ältere Sprache: Verse mit Zeilenumbruch, „/“ zwischen Halbversen, altertümliche Übersetzung oder Vermerk. */
const LITERARY = /\n|\s\/\s|\b(?:thou|thee|thy|hath|doth|nay|lo)\b|^(?:veraltet|veraltend|gehoben|dichterisch|historisch)\b/iu;

/** Länge in Wörtern; Japanisch ohne Leerzeichen über die Zeichen geschätzt. */
export function exampleLength(text: string, lang: LangCode): number {
  return lang === "ja" ? [...text.replace(/[\s。、！？「」]/gu, "")].length / 2 : text.trim().split(/\s+/).length;
}

/** Verse und veraltete Sprache helfen beim Lernen nicht und stehen deshalb ganz hinten. */
export function isLiteraryExample(e: RankableExample, lang: LangCode): boolean {
  if (LITERARY.test(e.text) || LITERARY.test(e.translation ?? "")) return true;
  // Persische Verse aus dem Wiktionary stehen dort ohne Satzzeichen.
  return lang === "fa" && !SENTENCE_END.test(e.text.trim()) && exampleLength(e.text, lang) > 7;
}

/**
 * Beispielsätze vom einfachen zum schwierigen: jeder Satz einmal (mit der Übersetzung in der Muttersprache, sonst Englisch).
 * Zuerst alles mit Übersetzung in der Muttersprache (ganze Sätze nach Länge, dann Wendungen), danach dasselbe mit fremder
 * Übersetzung, dann Sätze ohne Übersetzung, zuletzt Dichtung.
 */
export function orderExamples<T extends RankableExample>(list: T[], lang: LangCode, nativeLang?: string | null): T[] {
  const quality = (e: T) => (!e.translation ? 0 : e.translationLang === nativeLang ? 3 : e.translationLang === "en" ? 2 : 1);
  const best = new Map<string, T>();
  for (const e of list) {
    const key = e.text.trim();
    const known = best.get(key);
    if (!known || quality(e) > quality(known)) best.set(key, e);
  }
  const group = (e: T) => {
    if (isLiteraryExample(e, lang)) return 5;
    if (!e.translation) return 4;
    // Ohne Angabe der Muttersprache zählt jede Übersetzung gleich.
    return (!nativeLang || e.translationLang === nativeLang ? 0 : 2) + (SENTENCE_END.test(e.text.trim()) ? 0 : 1);
  };
  const items = [...best.values()].map((e, i) => ({ e, i, group: group(e), length: exampleLength(e.text, lang) }));
  items.sort((a, b) => a.group - b.group || a.length - b.length || a.i - b.i);
  // Vorn steht der einfachste Satz aus dem Lernpfad, wenn es einen gibt.
  const first = items.findIndex((x) => x.e.source === COURSE && x.group === items[0]!.group);
  if (first > 0) items.unshift(...items.splice(first, 1));
  return items.map((x) => x.e);
}

/** Auswahl zum Kennenlernen: höchstens `max` Sätze, Dichtung nur, wenn es sonst nichts gibt. */
export function introExamples<T extends RankableExample>(ordered: T[], lang: LangCode, max: number): T[] {
  const plain = ordered.filter((e) => !isLiteraryExample(e, lang));
  return (plain.length ? plain : ordered).slice(0, max);
}
