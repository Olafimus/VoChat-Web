import { describe, expect, it } from "vitest";
import {
  applyLessonResult,
  applyPractice,
  exerciseKey,
  judgeOrder,
  judgeTyped,
  lessonSchema,
  mixedExercises,
  pickByBox,
  practiceId,
  practiceSchema,
  promptTranslation,
  SYNC_ENTITIES,
  type Lesson,
  type PracticeRow,
} from "../src/index.js";

const text = { de: "Text", en: "Text", fa: "متن" };
const lesson = (id: string): Lesson =>
  lessonSchema.parse({
    id,
    topic: "article",
    title: text,
    summary: text,
    blocks: [{ type: "text", text }, { type: "tip", text }, { type: "examples", items: [{ text: "Das ist ein Tisch.", en: "This is a table." }] }],
    exercises: Array.from({ length: 8 }, (_, i) => ({ type: "choice", q: `Satz ${i} ___.`, options: ["ein", "eine"], answer: 0 })),
  });

const now = 100 * 86_400_000;

describe("Übungsstand", () => {
  it("steigt bei richtig ein Fach und fällt bei falsch auf 0", () => {
    const first = applyPractice(undefined, "de", "gender", "Tisch", true, now);
    expect(first).toMatchObject({ id: "de:gender:Tisch", box: 1, right: 1, wrong: 0 });
    const second = applyPractice(applyPractice(first, "de", "gender", "Tisch", true, now), "de", "gender", "Tisch", false, now);
    expect(second).toMatchObject({ box: 0, right: 2, wrong: 1 });
    expect(practiceSchema.parse(second)).toEqual(second);
    expect(SYNC_ENTITIES).toContain("practice");
  });

  it("behält den besten Anteil einer Lektion", () => {
    const good = applyLessonResult(undefined, "de", "artikel", 9, 10, now);
    expect(applyLessonResult(good, "de", "artikel", 5, 10, now).best).toBe(90);
  });

  it("wählt falsche zuerst, dann neue", () => {
    const rows = new Map<string, PracticeRow>([
      ["a", applyPractice(undefined, "de", "gender", "a", false, now)],
      ["b", applyPractice(undefined, "de", "gender", "b", true, now)],
    ]);
    expect(pickByBox(["a", "b", "c"], (x) => rows.get(x), 2, now).sort()).toEqual(["a", "c"]);
  });
});

describe("Bewertung", () => {
  it("verzeiht bei Artikeln und Endungen keinen Tippfehler", () => {
    expect(judgeTyped(["meinem"], "meinen", "case")).toBe(false);
    expect(judgeTyped(["meinem"], " Meinem. ", "case")).toBe(true);
    expect(judgeTyped(["Bahnhof"], "Banhof", "word")).toBe(true);
    expect(judgeTyped(["です。"], "です", "particle")).toBe(true);
  });

  it("gleicht Schreibweisen an", () => {
    expect(judgeTyped(["Tür"], "tuer", "noun")).toBe(true);
    expect(judgeTyped(["Straße"], "Strasse", "noun")).toBe(true);
    expect(judgeTyped(["Tür"], "Tur", "noun")).toBe(false);
    // Die Umschreibung gilt nur, wo die Lösung den Umlaut hat.
    expect(judgeTyped(["neue"], "neü", "adjective")).toBe(false);
    expect(judgeTyped(["ein"], "ｅｉｎ！", "article")).toBe(true);
    expect(judgeTyped(["می\u200cروم"], "میروم", "verb")).toBe(true);
    expect(judgeTyped(["می\u200cروم"], "می روم", "verb")).toBe(true);
    expect(judgeTyped(["یک"], "يك", "article")).toBe(true);
  });

  it("akzeptiert weitere Reihenfolgen, ohne auf Groß-/Kleinschreibung zu achten", () => {
    const order = { type: "order" as const, parts: ["Heute", "komme", "ich"], also: [[2, 1, 0]], tr: text };
    expect(judgeOrder(order, [0, 1, 2])).toBe(true);
    expect(judgeOrder(order, [2, 1, 0])).toBe(true);
    expect(judgeOrder(order, [1, 0, 2])).toBe(false);
    expect(judgeOrder({ ...order, parts: ["sie", "sagt", "Sie"], also: [] }, [2, 1, 0])).toBe(true);
  });
});

describe("Übersetzung vor der Antwort", () => {
  const tr = { de: "Bitte mach die Tür zu.", en: "Please close the door.", fa: "لطفاً در را ببند." };

  it("nimmt die Oberflächensprache", () => {
    expect(promptTranslation(tr, "de", "fa", "fa")?.text).toBe(tr.fa);
    expect(promptTranslation(tr, "de", "en", "fa")?.text).toBe(tr.en);
    expect(promptTranslation({ de: tr.de, en: tr.en }, "de", "fa", "fa")?.text).toBe(tr.en);
  });

  it("zeigt nie die Lernsprache", () => {
    expect(promptTranslation(tr, "de", "de", "fa")?.text).toBe(tr.fa);
    expect(promptTranslation(tr, "de", "de", "de")).toBeNull();
    expect(promptTranslation(tr, "de", "de", "es")).toBeNull();
    expect(promptTranslation({ de: tr.de }, "de", "en", "en")).toBeNull();
  });
});

describe("Gemischte Übungen", () => {
  const a = lesson("lektion-a");
  const b = lesson("lektion-b");

  it("nimmt ohne begonnene Lektion die erste Stufe", () => {
    const items = mixedExercises("de", [a, b], [a], new Map(), 20, now);
    expect(items).toHaveLength(8);
    expect(items.every((i) => i.lesson.id === a.id)).toBe(true);
  });

  it("nimmt begonnene Lektionen und bevorzugt falsche Aufgaben", () => {
    const key = exerciseKey(b.id, b.exercises[3]!);
    const rows = new Map([[practiceId("de", "lesson", key), applyPractice(undefined, "de", "lesson", key, false, now)]]);
    const items = mixedExercises("de", [a, b], [a], rows, 3, now);
    expect(items.every((i) => i.lesson.id === b.id)).toBe(true);
    expect(items.map((i) => i.key)).toContain(key);
  });
});
