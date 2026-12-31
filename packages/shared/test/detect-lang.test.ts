import { describe, expect, it } from "vitest";
import { detectLang, diffWords, findTodo, langSegments, orderExamples } from "../src/index.js";

describe("Sprache einer Nachricht", () => {
  it("erkennt kurze Nachrichten", () => {
    const cases: [string, string | null][] = [
      ["Hallo, wie geht's dir?", "de"], ["bis morgen", "de"], ["see you tomorrow", "en"], ["thanks", "en"], ["¿Cómo estás?", "es"], ["ayer comí con mi hermana", "es"],
      ["سلام، خوبی؟", "fa"], ["今日は寒いですね", "ja"], ["日本", "ja"],
      ["was machst du", "de"], ["was that good", "en"],
    ];
    for (const [text, lang] of cases) expect([text, detectLang(text)]).toEqual([text, lang]);
  });

  it("rät nicht, wenn es unklar oder eine andere Sprache ist", () => {
    for (const text of ["ok", "haha", "👍", "123", "https://example.com/der-die-das", "Je suis allé au marché ce matin avec ma soeur", "مرحبا، كيف حالك؟ أنا بخير"]) expect([text, detectLang(text)]).toEqual([text, null]);
  });

  it("zerlegt gemischte Nachrichten, ohne ein Zeichen zu verlieren", () => {
    const text = "Das heißt کتاب auf Persisch.\nSee you tomorrow at the station!";
    const parts = langSegments(text, detectLang(text));
    expect(parts.map((p) => p.text).join("")).toBe(text);
    expect(parts.map((p) => [p.lang, p.text.trim()])).toEqual([["de", "Das heißt"], ["fa", "کتاب"], ["de", "auf Persisch."], ["en", "See you tomorrow at the station!"]]);
    expect(langSegments("مرحبا، كيف حالك؟ أنا بخير", null).every((p) => p.lang === null)).toBe(true);
    // Von Hand gesetzt gilt für die ganze lateinische Schrift.
    expect(langSegments("ok super", "es")).toEqual([{ lang: "es", text: "ok super" }]);
  });
});

it("Korrektur auf Japanisch und mit Halbabstand zeigt nur, was sich ändert", () => {
  expect(diffWords("私は学校に行きます", "私は学校へ行きます").filter((p) => p.type !== "same")).toEqual([{ type: "del", text: "に" }, { type: "add", text: "へ" }]);
  expect(diffWords("من می‌روم", "من می‌رفتم").filter((p) => p.type === "add")).toEqual([{ type: "add", text: "می‌رفتم" }]);
});

it("Merkliste: gleiches Wort nur einmal, Gelöschtes zählt nicht", () => {
  const todo = { lang: "fa", lemma: "کتاب", lexemeId: 7, wanted: null, deleted: false };
  expect(findTodo([todo], "fa", { lexemeId: 7 })).toBe(todo);
  expect(findTodo([todo], "fa", { lemma: "كتاب" })).toBe(todo);
  expect(findTodo([todo], "fa", { lemma: "کتاب", lexemeId: 8 })).toBeUndefined();
  expect(findTodo([{ ...todo, deleted: true }], "fa", { lexemeId: 7 })).toBeUndefined();
});

it("Sätze mit Übersetzung in der Muttersprache stehen vor kürzeren mit englischer", () => {
  const list = [
    { text: "نان خوب است.", translation: "Bread is good.", translationLang: "en" },
    { text: "دیروز از بازار برای مادرم گل خریدم.", translation: "Gestern …", translationLang: "de" },
    { text: "خرید کردن", translation: "einkaufen", translationLang: "de" },
  ];
  expect(orderExamples(list, "fa", "de").map((e) => e.translationLang)).toEqual(["de", "de", "en"]);
});
