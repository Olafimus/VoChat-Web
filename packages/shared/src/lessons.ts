import { z } from "zod";
import { CEFR_LEVELS, LANG_CODES } from "./languages.js";

// Eigene Bausteine wie in glyphs.ts: schemas.ts importiert diese Datei, umgekehrt gäbe es einen Kreis.
const langSchema = z.enum(LANG_CODES as [string, ...string[]]);
const cefrSchema = z.enum(CEFR_LEVELS);
const timestamp = z.number().int().nonnegative();

/**
 * Grammatik-Lektionen und Übungen. Die Lektionen liegen als statische Dateien je Sprache und Stufe unter
 * `web/public/grammar/<sprache>/<stufe>.json` (Stufe CEFR, auch für Japanisch) und sind nach dem ersten Laden offline da.
 */

/** Erklärtext je Oberflächensprache; Deutsch und Englisch immer, Persisch für alle Deutsch-Lektionen. */
export const localTextSchema = z.object({ de: z.string().min(1), en: z.string().min(1), fa: z.string().min(1).optional() });

/** Zelle einer Tabelle: Zielsprache als Text, Beschriftung als übersetzter Text. */
const cellSchema = z.union([z.string(), localTextSchema]);

/** Beispielsatz: `text` in der Zielsprache (`**Hervorhebung**` erlaubt), dazu Übersetzungen; `reading` nur Japanisch/Persisch. */
export const lessonExampleSchema = z.object({
  text: z.string().min(1),
  reading: z.string().optional(),
  de: z.string().optional(),
  en: z.string().optional(),
  fa: z.string().optional(),
});

export const lessonBlockSchema = z.discriminatedUnion("type", [
  /** Absatz; `**fett**` erlaubt, Leerzeile trennt Absätze. */
  z.object({ type: z.literal("text"), text: localTextSchema }),
  z.object({ type: z.literal("table"), caption: localTextSchema.optional(), head: z.array(cellSchema).min(2).max(6), rows: z.array(z.array(cellSchema).min(2).max(6)).min(1).max(16) }),
  z.object({ type: z.literal("examples"), items: z.array(lessonExampleSchema).min(1).max(10) }),
  /** Merksatz oder typischer Fehler (für persische Muttersprachler z. B. fehlender Artikel). */
  z.object({ type: z.literal("tip"), text: localTextSchema }),
]);

/** Frage oder Option: Text in der Zielsprache, oder übersetzt, sobald Oberflächensprache darin vorkommt („Der Stamm von … ist ___“). */
const promptSchema = z.union([z.string().min(1), localTextSchema]);
export type Prompt = z.infer<typeof promptSchema>;

export const exerciseSchema = z.discriminatedUnion("type", [
  /** Lücke `___` im Satz, Auswahl aus Knöpfen. `answer` = Index der richtigen Option. */
  z.object({ type: z.literal("choice"), q: promptSchema, options: z.array(promptSchema).min(2).max(5), answer: z.number().int().min(0), tr: localTextSchema.optional(), why: localTextSchema.optional() }),
  /** Lücke `___` selbst eintippen; alle Schreibungen in `answers` gelten. */
  z.object({ type: z.literal("type"), q: promptSchema, answers: z.array(z.string().min(1)).min(1), tr: localTextSchema.optional(), why: localTextSchema.optional() }),
  /** Satz aus Bausteinen legen; `parts` in richtiger Reihenfolge (die App mischt), `also` = weitere richtige Reihenfolgen als Indizes. */
  z.object({ type: z.literal("order"), parts: z.array(z.string().min(1)).min(3).max(9), also: z.array(z.array(z.number().int().min(0))).optional(), tr: localTextSchema, why: localTextSchema.optional() }),
]);
export type Exercise = z.infer<typeof exerciseSchema>;

export const LESSON_TOPICS = ["article", "noun", "case", "verb", "tense", "adjective", "pronoun", "preposition", "syntax", "particle", "form", "mood", "politeness", "word"] as const;

export const lessonSchema = z.object({
  /** Eindeutig je Sprache, bleibt stabil (Fortschritt hängt daran), z. B. „artikel-nominativ“. */
  id: z.string().regex(/^[a-z0-9-]{3,50}$/),
  topic: z.enum(LESSON_TOPICS),
  title: localTextSchema,
  /** Ein Satz: was man danach kann. */
  summary: localTextSchema,
  blocks: z.array(lessonBlockSchema).min(3).max(12),
  exercises: z.array(exerciseSchema).min(8).max(16),
});
export type Lesson = z.infer<typeof lessonSchema>;
export type LessonBlock = z.infer<typeof lessonBlockSchema>;
export type LessonExample = z.infer<typeof lessonExampleSchema>;

export const lessonFileSchema = z.object({ lang: langSchema, level: cefrSchema, lessons: z.array(lessonSchema).min(1) });
export type LessonFile = z.infer<typeof lessonFileSchema>;

/** Stand einer Lektion oder Übungsaufgabe, synchronisiert. Zählt nicht zu den Lernpunkten der Wörter. */
export const practiceSchema = z.object({
  /** `<sprache>:<art>:<schlüssel>`, z. B. „de:lesson:artikel-nominativ“, „de:gender:Tisch“. */
  id: z.string().min(4).max(200),
  lang: langSchema,
  kind: z.enum(["lesson", "gender", "fill"]),
  /** Lektion: bester Anteil richtiger Antworten (0–100). */
  best: z.number().int().min(0).max(100).nullable().default(null),
  right: z.number().int().min(0).default(0),
  wrong: z.number().int().min(0).default(0),
  /** Leitner-Fach 0–5: richtig = eins höher, falsch = zurück auf 0. */
  box: z.number().int().min(0).max(5).default(0),
  lastAt: timestamp.nullable().default(null),
  updatedAt: timestamp,
  deleted: z.boolean(),
});
export type PracticeRow = z.infer<typeof practiceSchema>;
