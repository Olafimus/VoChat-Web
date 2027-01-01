import { useEffect, useState } from "react";
import {
  DEFAULT_PLANNER,
  directionOf,
  gradeOf,
  scheduleFromHistory,
  targetRetention,
  type Direction,
  type DirectionPref,
  type Grade,
  type Mode,
  type ReviewInput,
  type PlannerCard,
  type PlannerSettings,
  type StatsCard,
  type StatsReview,
  hasGlyphLearning,
} from "@vochat/shared";
import type { CardRow, ReviewRow } from "../local/collections";
import { t, tn, uiLocale } from "./i18n";
import { prefs } from "./prefs";

/** Lern-Einstellungen (gerätebezogen, im Profil/Statistik einstellbar). */
export interface LearningSettings {
  retention: number;
  newPerDay: number;
  maxReviewsPerDay: number;
  blockSize: number;
  /** Abfragerichtung: Auto (je Karte) oder fest Fremdwort → Bedeutung bzw. Bedeutung → Fremdwort. */
  direction: DirectionPref;
  /** Antwort eintippen statt aufdecken und selbst bewerten. */
  typing: boolean;
  /** Schwerster Modus: das Wort Zeichen für Zeichen malen (nur mit `typing` und in Sprachen mit Strichdaten, siehe `answerMode`). */
  drawing: boolean;
  /** Gesetzt, seit Tippen der Standard ist; danach gilt allein die Wahl des Nutzers. */
  typingDefault: true;
  /** Umfang einer Runde: ein Lernblock oder alles, was heute dran ist. */
  scope: "block" | "all";
  /** Tippen: nach richtiger Antwort automatisch weiter nach so vielen ms; 0 = erst auf „Weiter“. */
  autoAdvanceMs: number;
  /** Wortformen sitzender Wörter mitlernen. */
  forms: boolean;
  /** Höchstzahl neu eingeführter Formen pro Tag (0 = keine neuen). */
  newFormsPerDay: number;
  /** Neue Wörter vor der ersten Abfrage vorstellen (Kennenlernen). */
  intro: boolean;
}

/** Wählbare Wartezeiten für „automatisch weiter“ (0 = aus). */
export const AUTO_ADVANCE_OPTIONS = [0, 700, 1100, 1800, 3000] as const;

export const DEFAULT_LEARNING: LearningSettings = {
  retention: DEFAULT_PLANNER.retention,
  newPerDay: DEFAULT_PLANNER.newPerDay,
  maxReviewsPerDay: DEFAULT_PLANNER.maxReviewsPerDay,
  blockSize: 20,
  direction: "auto",
  typing: true,
  drawing: false,
  typingDefault: true,
  scope: "block",
  autoAdvanceMs: 1100,
  forms: true,
  newFormsPerDay: 5,
  intro: true,
};

/** Antwortart als eine Auswahl: Karteikarte, Tippen oder Malen. */
export type AnswerMode = "card" | "type" | "draw";
export const answerMode = (s: Pick<LearningSettings, "typing" | "drawing">, lang: string): AnswerMode =>
  !s.typing ? "card" : s.drawing && hasGlyphLearning(lang) ? "draw" : "type";
export const answerPatch = (mode: AnswerMode): Pick<LearningSettings, "typing" | "drawing"> => ({ typing: mode !== "card", drawing: mode === "draw" });

const KEY = "vochat.learning";
const listeners = new Set<() => void>();

export function readLearning(): LearningSettings {
  try {
    const raw = prefs.get(KEY);
    if (!raw) return DEFAULT_LEARNING;
    const stored = JSON.parse(raw) as Partial<LearningSettings>;
    // Früher war „Karteikarte“ Standard und wurde mit jeder anderen Einstellung mitgespeichert: einmal auf Tippen umstellen.
    return { ...DEFAULT_LEARNING, ...stored, ...(stored.typingDefault ? {} : { typing: true, typingDefault: true }) };
  } catch {
    return DEFAULT_LEARNING;
  }
}

export function writeLearning(next: LearningSettings): void {
  prefs.set(KEY, JSON.stringify(next));
  listeners.forEach((fn) => fn());
}

export function useLearningSettings(): LearningSettings {
  const [value, setValue] = useState(readLearning);
  useEffect(() => {
    const fn = () => setValue(readLearning());
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return value;
}

export const startOfToday = (now = Date.now()): number => {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};

/** Antworten einer Karte, die für das Modell zählen (nach einem Zurücksetzen nur die neueren). */
export function historyOf(
  card: Pick<CardRow, "id" | "resetAt">,
  reviews: ReviewRow[],
): { at: number; grade: Grade; mode: Mode; direction: Direction | null; manual: boolean }[] {
  return reviews
    .filter((r) => !r.deleted && r.cardId === card.id && (!card.resetAt || r.at >= card.resetAt))
    .map((r) => ({ at: r.at, grade: gradeOf(r), mode: r.mode as Mode, direction: directionOf(r.mode), manual: r.mode === "manual" }));
}

/** Zeitplan einer Karte aus ihrer Historie (optional mit einer hypothetischen weiteren Antwort). */
export function scheduleFor(card: CardRow, reviews: ReviewRow[], settings: LearningSettings, extra?: { at: number; grade: Grade; mode?: Mode }) {
  const history: ReviewInput[] = historyOf(card, reviews);
  if (extra) history.push({ at: extra.at, grade: extra.grade, direction: directionOf(extra.mode) });
  return scheduleFromHistory(history, { retention: targetRetention(card, settings.retention), seed: card.id, createdAt: card.createdAt, starred: card.starred });
}

export const toPlannerCard = (c: CardRow): PlannerCard => ({
  id: c.id,
  status: c.status,
  stability: c.stability ?? 0,
  dueAt: c.dueAt,
  lastReviewAt: c.lastReviewAt ?? null,
  createdAt: c.createdAt,
  lapses: c.lapses,
  ignored: c.ignored,
  pinned: c.pinned,
  starred: c.starred,
  retention: c.retention,
  rank: c.rank,
  cefr: c.cefr,
  origin: c.origin,
  introducedAt: c.introducedAt ?? null,
});

export const toStatsCard = (c: CardRow): StatsCard => ({
  id: c.id,
  status: c.status,
  stability: c.stability ?? 0,
  lastReviewAt: c.lastReviewAt ?? null,
  introducedAt: c.introducedAt,
  ignored: c.ignored,
  starred: c.starred,
  resetAt: c.resetAt,
});

export const toStatsReview = (r: ReviewRow): StatsReview => ({
  cardId: r.cardId,
  at: r.at,
  grade: gradeOf(r),
  manual: r.mode === "manual",
  responseMs: r.responseMs ?? null,
  direction: directionOf(r.mode),
});

export function plannerSettings(s: LearningSettings, extra: Partial<PlannerSettings> = {}): PlannerSettings {
  return { retention: s.retention, newPerDay: s.newPerDay, maxReviewsPerDay: s.maxReviewsPerDay, ...extra };
}

/** Lesbare Dauer: „10 Min.“, „5 Std.“, „3 Tage“, „4 Monate“. */
export function formatDays(days: number): string {
  if (days < 1 / 24) return t("{n} Min.", { n: Math.max(1, Math.round(days * 24 * 60)) });
  if (days < 1) return t("{n} Std.", { n: Math.round(days * 24) });
  if (days < 45) return tn(Math.round(days), "{n} Tag", "{n} Tage");
  if (days < 365) return t("{n} Monate", { n: Math.round(days / 30) });
  return t("{years} Jahre", { years: (days / 365).toLocaleString(uiLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }) });
}
