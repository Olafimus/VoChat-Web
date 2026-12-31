/**
 * Zeitplan einer Karte – abgeleitet aus dem Gedächtnismodell (`memory.ts`) und der Lernhistorie.
 * Die Karte speichert das Ergebnis (Stabilität, Schwierigkeit, Fälligkeit), damit Listen und Planer
 * nicht ständig neu rechnen müssen; Quelle der Wahrheit ist aber immer die Historie.
 */
import { DAY_MS, dueAfter, replay, statusFor, type CardStatus, type Grade, type MemoryState, type ReviewInput } from "./memory.js";

export interface Schedule {
  status: CardStatus;
  /** Stabilität in Tagen (0 = noch nie gelernt). */
  stability: number;
  /** Schwierigkeit 1–10 (5 = noch unbekannt). */
  difficulty: number;
  /** Aktuelles Intervall in Tagen (bis zur nächsten Fälligkeit). */
  intervalDays: number;
  /** Für ältere Clients: aus der Schwierigkeit abgeleitet (1,3–3,0). */
  ease: number;
  reps: number;
  lapses: number;
  dueAt: number;
  lastReviewAt: number | null;
}

export const DEFAULT_RETENTION = 0.9;

export const newSchedule = (now: number): Schedule => ({
  status: "new",
  stability: 0,
  difficulty: 5,
  intervalDays: 0,
  ease: 2.5,
  reps: 0,
  lapses: 0,
  dueAt: now,
  lastReviewAt: null,
});

const easeFor = (difficulty: number) => Math.round((3 - ((difficulty - 1) / 9) * 1.7) * 100) / 100;

/** Zwei richtige Antworten zählen nur dann als zwei Nachweise, wenn mindestens so viel Zeit dazwischen liegt. */
const EVIDENCE_GAP_MS = DAY_MS / 2;
/** Wer ein Wort nur erkennt (nie selbst abruft), braucht dafür deutlich mehr: so viele Nachweise … */
const RECOGNIZE_ONLY_REPS = 4;
/** … und so viele Tage Stabilität, bis es als gekonnt gilt. */
const RECOGNIZE_ONLY_STABILITY = 21;

export interface Evidence {
  /** Richtige Antworten mit Abstand (mindestens ein halber Tag). */
  spaced: number;
  /** Davon selbst abgerufen (Bedeutung → Wort). */
  produced: number;
  /** Zuletzt selbst als bekannt markiert, seitdem kein Fehler. */
  manual: boolean;
}

/** Favoriten (wichtige oder schwierige Wörter) kommen öfter dran: Die Lücke zu 100 % halbiert sich, z. B. 90 % → 95 %. */
export const favoriteRetention = (retention: number): number => Math.min(0.98, 1 - (1 - retention) / 2);

/** Zielquote einer Karte: die eigens gewählte, bei Favoriten die erhöhte, sonst die allgemeine. */
export const targetRetention = (card: { retention?: number | null; starred?: boolean }, retention: number): number =>
  card.retention ?? (card.starred ? favoriteRetention(retention) : retention);

/** Favoriten gelten erst als gekonnt nach so vielen richtigen Antworten mit Abstand, davon so viele selbst abgerufen … */
const STARRED_REPS = 3;
const STARRED_PRODUCED = 2;
/** … und als „sitzt“ erst mit so vielen Abrufen und so vielen Tagen Stabilität. */
const STARRED_MASTERED_PRODUCED = 4;
const STARRED_MASTERED_STABILITY = 90;

/** Was in der Historie belegt, dass ein Wort sitzt. Nach einem Fehler zählt höchstens ein früherer Nachweis weiter. */
export function evidenceOf(reviews: ReviewInput[]): Evidence {
  let spaced = 0;
  let produced = 0;
  let manual = false;
  let last = Number.NEGATIVE_INFINITY;
  for (const r of [...reviews].sort((a, b) => a.at - b.at)) {
    if (r.grade === "again") {
      spaced = Math.min(spaced, 1);
      produced = Math.min(produced, 1);
      manual = false;
      last = r.at;
      continue;
    }
    if (r.manual) manual = true;
    // Kurz nach der letzten Antwort steckt das Wort noch im Kurzzeitgedächtnis: kein Nachweis, egal in welcher Richtung.
    if (r.at - last < EVIDENCE_GAP_MS) continue;
    last = r.at;
    spaced++;
    if (r.direction !== "recognize") produced++;
  }
  return { spaced, produced, manual };
}

/**
 * Status einer Wortkarte. Eine einzelne richtige Antwort reicht nicht, und Erkennen allein auch nicht:
 *  - „review“ (gekonnt): zweimal mit Abstand richtig, davon mindestens einmal selbst abgerufen,
 *  - „mastered“ (sitzt): zusätzlich 60 Tage Stabilität und mindestens zweimal mit Abstand abgerufen.
 * Favoriten (`starred`) brauchen mehr davon; nur Erkennen oder „kenne ich schon“ genügt bei ihnen nicht.
 */
export function cardStatus(state: MemoryState | null, lastGrade: Grade | null, evidence: Evidence, starred = false): CardStatus {
  const base = statusFor(state, lastGrade);
  if (!state || base === "new" || base === "learning") return base;
  const { spaced, produced, manual } = evidence;
  if (starred) {
    if (spaced < STARRED_REPS || produced < STARRED_PRODUCED) return "learning";
    return produced >= STARRED_MASTERED_PRODUCED && state.stability >= STARRED_MASTERED_STABILITY ? "mastered" : "review";
  }
  const recognized = spaced >= RECOGNIZE_ONLY_REPS && state.stability >= RECOGNIZE_ONLY_STABILITY;
  if (!manual && !(spaced >= 2 && produced >= 1) && !recognized) return "learning";
  return base === "mastered" && produced < 2 ? "review" : base;
}

/** Ab dieser Stabilität (Tage) zählt ein gekonntes Wort als „sitzt sicher“. */
export const SAFE_STABILITY = 21;
/** Favoriten müssen doppelt so lange halten. */
export const STARRED_SAFE_STABILITY = 42;

/** „Sitzt sicher“: gekonnt, über Wochen stabil und im Moment noch gut in Erinnerung (`recall`). */
export const isSafe = (card: Pick<Schedule, "status" | "stability"> & { starred?: boolean }, recall: number): boolean =>
  (card.status === "review" || card.status === "mastered") && card.stability >= (card.starred ? STARRED_SAFE_STABILITY : SAFE_STABILITY) && recall >= 0.9;

/** Zeitplan aus der vollständigen Historie einer Karte; `starred`: strengere Maßstäbe für Favoriten. */
export function scheduleFromHistory(reviews: ReviewInput[], opts: { retention?: number; seed?: string; createdAt: number; starred?: boolean }): Schedule {
  const r = replay(reviews);
  if (!r.state || r.lastReviewAt === null) return newSchedule(opts.createdAt);
  const lastGrade = r.steps[r.steps.length - 1].grade;
  const dueAt = dueAfter(r.state, r.lastReviewAt, lastGrade, opts.retention ?? DEFAULT_RETENTION, opts.seed);
  return {
    status: cardStatus(r.state, lastGrade, evidenceOf(reviews), opts.starred),
    stability: r.state.stability,
    difficulty: r.state.difficulty,
    intervalDays: (dueAt - r.lastReviewAt) / (24 * 60 * 60 * 1000),
    ease: easeFor(r.state.difficulty),
    reps: r.reps,
    lapses: r.lapses,
    dueAt,
    lastReviewAt: r.lastReviewAt,
  };
}

/** Alte Lernereignisse haben nur richtig/falsch: als „gut“ bzw. „nochmal“ werten. */
export const gradeOf = (review: { grade?: Grade | null; outcome: "right" | "wrong" }): Grade =>
  review.grade ?? (review.outcome === "right" ? "good" : "again");

export const isDue = (schedule: Pick<Schedule, "dueAt" | "status">, now: number): boolean =>
  schedule.status !== "new" && schedule.dueAt <= now;
