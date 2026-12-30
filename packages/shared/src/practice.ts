import type { Exercise, Lesson, PracticeRow } from "./lessons.js";
import { isUiLang, type LocalText, type UiLang } from "./i18n.js";
import { judgeAnswer, normalizeAnswer } from "./typing.js";

/**
 * Übungsstand (Grammatik): Leitner-Fächer je Lektion, Aufgabe, Nomen (Artikel) oder Formenmuster.
 * Unabhängig von den Lernpunkten der Wörter.
 */

/** Ab diesem Anteil richtiger Antworten gilt eine Lektion als geschafft. */
export const PASS_PERCENT = 80;
/** Tage bis zur Wiedervorlage je Fach (Fach 0 = sofort wieder). */
export const LEITNER_DAYS = [0, 1, 3, 7, 16, 35] as const;

export const practiceId = (lang: string, kind: PracticeRow["kind"], key: string): string => `${lang}:${kind}:${key}`;

const emptyRow = (lang: string, kind: PracticeRow["kind"], key: string, now: number): PracticeRow => ({
  id: practiceId(lang, kind, key),
  lang,
  kind,
  best: null,
  right: 0,
  wrong: 0,
  box: 0,
  lastAt: null,
  updatedAt: now,
  deleted: false,
});

/**
 * Antwort verbuchen: richtig = ein Fach höher, falsch = zurück auf 0. Vor der Wiedervorlage bringt eine richtige
 * Antwort kein Fach und verschiebt sie auch nicht (noch im Kurzzeitgedächtnis).
 */
export function applyPractice(row: PracticeRow | undefined, lang: string, kind: PracticeRow["kind"], key: string, right: boolean, now: number): PracticeRow {
  const base = row && !row.deleted ? row : emptyRow(lang, kind, key, now);
  const early = right && base.lastAt !== null && !practiceDue(base, now);
  return {
    ...base,
    right: base.right + (right ? 1 : 0),
    wrong: base.wrong + (right ? 0 : 1),
    box: early ? base.box : right ? Math.min(5, base.box + 1) : 0,
    lastAt: early ? base.lastAt : now,
    updatedAt: now,
  };
}

/** Ergebnis eines Lektionsdurchgangs: der beste Anteil bleibt stehen. */
export function applyLessonResult(row: PracticeRow | undefined, lang: string, lessonId: string, right: number, total: number, now: number): PracticeRow {
  const base = row && !row.deleted ? row : emptyRow(lang, "lesson", lessonId, now);
  const percent = total ? Math.round((right / total) * 100) : 0;
  return {
    ...base,
    best: Math.max(base.best ?? 0, percent),
    right: base.right + right,
    wrong: base.wrong + (total - right),
    lastAt: now,
    updatedAt: now,
  };
}

export const practiceDue = (row: PracticeRow, now: number): boolean => now - (row.lastAt ?? 0) >= LEITNER_DAYS[row.box]! * 86_400_000;

export function shuffled<T>(items: readonly T[], rng: () => number = Math.random): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/**
 * Auswahl für eine Runde: zuerst falsch beantwortete und fällige, dann neue, dann der Rest –
 * das Ergebnis selbst ist gemischt.
 */
export function pickByBox<T>(items: readonly T[], rowOf: (item: T) => PracticeRow | undefined, count: number, now: number, rng: () => number = Math.random): T[] {
  const ranked = shuffled(items, rng).map((item) => {
    const row = rowOf(item);
    const rank = !row || row.deleted ? 2 : row.box === 0 && row.wrong > 0 ? 0 : practiceDue(row, now) ? 1 : 3;
    return { item, rank, box: row?.box ?? 0 };
  });
  ranked.sort((a, b) => a.rank - b.rank || a.box - b.box);
  return shuffled(ranked.slice(0, count).map((r) => r.item), rng);
}

/** Stabiler Schlüssel einer Aufgabe (unabhängig von ihrer Position in der Lektion). */
export function exerciseKey(lessonId: string, exercise: Exercise): string {
  // Übersetzte Fragen zählen nach der deutschen Fassung, unabhängig von der Oberflächensprache.
  const text = exercise.type === "order" ? exercise.parts.join(" ") : typeof exercise.q === "string" ? exercise.q : exercise.q.de;
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return `${lessonId}:${(hash >>> 0).toString(36)}`;
}

/** Nur in diesen Themen geht es nicht um Endungen; dort wird ein Tippfehler verziehen. */
const TYPO_TOPICS = new Set<Lesson["topic"]>(["word", "syntax", "politeness"]);
const stripCjk = (s: string) => s.replace(/[。、！？・「」]/g, " ");

/** NFKC, ohne Satzzeichen; Groß-/Kleinschreibung, ي/ی, ك/ک und ZWNJ gleicht `normalizeAnswer` an. */
const fold = (s: string) => normalizeAnswer(stripCjk(s.normalize("NFKC")));
const UMLAUT: Record<string, string> = { ä: "ae", ö: "oe", ü: "ue", ß: "ss" };

/** Wo die Lösung einen Umlaut oder ß hat, gilt auch die Umschreibung (ae, oe, ue, ss) – nicht umgekehrt. */
function matchesTranscribed(answer: string, typed: string): boolean {
  if (!/[äöüß]/.test(answer)) return false;
  const pattern = answer.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/[äöüß]/g, (c) => `(?:${c}|${UMLAUT[c]})`);
  return new RegExp(`^${pattern}$`).test(typed);
}

/** Getippte Antwort einer `type`-Aufgabe. */
export function judgeTyped(answers: string[], typed: string, topic: Lesson["topic"]): boolean {
  // Statt ZWNJ wird oft ein Leerzeichen getippt.
  const accepted = answers.flatMap((a) => (a.includes("\u200c") ? [a, a.replace(/\u200c/g, " ")] : [a])).map(fold);
  const input = fold(typed);
  const { verdict } = judgeAnswer(accepted, input);
  if (verdict === "correct" || (verdict === "typo" && TYPO_TOPICS.has(topic))) return true;
  return accepted.some((a) => matchesTranscribed(a, input));
}

/** Gelegte Reihenfolge (Indizes in `parts`) einer `order`-Aufgabe; gleiche Bausteine sind austauschbar. */
export function judgeOrder(exercise: Extract<Exercise, { type: "order" }>, order: number[]): boolean {
  if (order.length !== exercise.parts.length) return false;
  const text = (o: number[]) => fold(o.map((i) => exercise.parts[i]).join(" "));
  const given = text(order);
  return given === fold(exercise.parts.join(" ")) || (exercise.also ?? []).some((o) => text(o) === given);
}

/**
 * Übersetzung (`tr`) einer Aufgabe VOR der Antwort: in der Oberflächensprache. Sie darf nicht in der Lernsprache
 * stehen (dort wäre sie oft die Lösung) – ist die Oberfläche die Lernsprache, gilt die Muttersprache.
 * null = erst nach der Antwort zeigen.
 */
export function promptTranslation(tr: LocalText, lang: string, ui: UiLang, native: string): { text: string; lang: UiLang } | null {
  const order: string[] = ui === lang ? [native] : [ui, "en", "de"];
  for (const to of order) {
    if (to === lang || !isUiLang(to)) continue;
    const text = tr[to];
    if (text) return { text, lang: to };
  }
  return null;
}

export interface ExerciseItem {
  lesson: Lesson;
  exercise: Exercise;
  key: string;
}

export const exerciseItems = (lesson: Lesson): ExerciseItem[] => lesson.exercises.map((exercise) => ({ lesson, exercise, key: exerciseKey(lesson.id, exercise) }));

/**
 * Gemischte Übungen: Aufgaben aus begonnenen Lektionen, falsch beantwortete bevorzugt.
 * Ohne begonnene Lektion aus `fallback` (die erste Stufe).
 */
export function mixedExercises(
  lang: string,
  lessons: readonly Lesson[],
  fallback: readonly Lesson[],
  rows: ReadonlyMap<string, PracticeRow>,
  count: number,
  now: number,
  rng: () => number = Math.random,
): ExerciseItem[] {
  const ids = [...rows.values()].filter((r) => !r.deleted && r.lang === lang && r.kind === "lesson").map((r) => r.id.split(":")[2]);
  const started = new Set(ids);
  const own = lessons.filter((l) => started.has(l.id));
  const pool = (own.length ? own : fallback).flatMap(exerciseItems);
  return pickByBox(pool, (item) => rows.get(practiceId(lang, "lesson", item.key)), count, now, rng);
}
