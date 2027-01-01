import { describe, expect, it } from "vitest";
import { focusEntries, isShaky, learnSessions, listHistory, reviewSchema, SESSION_GAP_MS, type Activity, type HistoryReview } from "../src/index.js";

const MIN = 60_000;
const DAY = 86_400_000;
const T = 1_800_000_000_000;
const list = { title: "Reisen", to: "/collections?open=abc" };
const review = (cardId: string, at: number, extra: Partial<HistoryReview> = {}): HistoryReview => ({ cardId, lang: "fa", lemma: cardId, outcome: "right", mode: "flip", at, deleted: false, ...extra });

describe("learnSessions", () => {
  it("fasst Antworten zu Runden zusammen, neueste zuerst, nach Pause und Liste getrennt", () => {
    const s = learnSessions(
      [review("a", T), review("b", T + MIN, { outcome: "wrong" }), review("b", T + 2 * MIN), review("c", T + 3 * MIN, { list }), review("a", T + 3 * MIN + SESSION_GAP_MS + 1, { list })],
      [],
    );
    expect(s.map((x) => [x.list?.title ?? null, x.right, x.wrong, x.words.length])).toEqual([["Reisen", 1, 0, 1], ["Reisen", 1, 0, 1], [null, 2, 1, 2]]);
    expect(s[2]!.words[0]).toMatchObject({ cardId: "b", right: 1, wrong: 1 });
  });

  it("ordnet Kennengelerntes der passenden Runde zu, sonst einer eigenen", () => {
    const cards = [
      { id: "a", lang: "fa", lemma: "a", introducedAt: T - MIN, deleted: false },
      { id: "z", lang: "fa", lemma: "z", introducedAt: T + DAY, deleted: false },
    ];
    const s = learnSessions([review("a", T, { list })], cards);
    expect(s).toHaveLength(2);
    expect(s[0]).toMatchObject({ list: null, right: 0, words: [{ cardId: "z", met: true }] });
    expect(s[1]).toMatchObject({ list, start: T - MIN, words: [{ cardId: "a", met: true, right: 1 }] });
  });

  it("zählt „Schon bekannt“ nicht als Antwort und nimmt andere Übungen auf", () => {
    const activity: Activity = { id: "activity1", kind: "grammar", lang: "de", startedAt: T + DAY, endedAt: T + DAY + MIN, right: 7, wrong: 1, updatedAt: T, deleted: false };
    const s = learnSessions([review("a", T, { mode: "manual" })], [], [activity, { ...activity, id: "activity2", right: 0, wrong: 0 }]);
    expect(s.map((x) => x.kind)).toEqual(["grammar", "words"]);
    expect(s[1]).toMatchObject({ right: 0, words: [{ known: true }] });
  });
});

describe("listHistory", () => {
  it("zählt Antworten zu den Wörtern der Liste", () => {
    const h = listHistory(new Set(["a", "b"]), [review("a", T), review("b", T + 2 * DAY, { outcome: "wrong" }), review("x", T + 9 * DAY), review("a", T + DAY, { mode: "manual" })]);
    expect(h).toEqual({ lastAt: T + 2 * DAY, answers: 2, right: 1, days: 2 });
  });
});

describe("Auswahl beim Lernen", () => {
  const card = (id: string, extra: object) => ({ id, lemma: id, lang: "fa", dueAt: 0, deleted: false, status: "new" as const, ...extra });
  const cards = [
    card("neu", {}),
    card("kennengelernt", { introducedAt: 1 }),
    card("lernend", { status: "learning", lastReviewAt: T, stability: 1 }),
    card("sicher", { status: "review", lastReviewAt: T - DAY, stability: 30 }),
    card("wackelt", { status: "review", lastReviewAt: T - 60 * DAY, stability: 20 }),
  ];
  const pick = (stage?: Parameters<typeof focusEntries>[4]) => focusEntries(cards.map((c) => ({ lemma: c.lemma, lang: "fa" })), cards, T, new Set(), stage).map((e) => e.item.lemma).sort();
  it("nur neue, nur unsichere, alles", () => {
    expect(pick("unlearned")).toEqual(["kennengelernt", "neu"]);
    expect(pick("shaky")).toEqual(["lernend", "wackelt"]);
    expect(pick()).toHaveLength(5);
    expect(isShaky(null, T)).toBe(false);
  });
});

it("Antworten nehmen nur Seiten der App als Herkunft an", () => {
  const row = { id: "review-1", cardId: "card-0001", lang: "fa", lemma: "a", outcome: "right", mode: "flip", typed: null, at: 1, updatedAt: 1, deleted: false };
  expect(reviewSchema.safeParse({ ...row, list }).success).toBe(true);
  expect(reviewSchema.safeParse(row).success).toBe(true);
  expect(reviewSchema.safeParse({ ...row, list: { title: "x", to: "//boese.example" } }).success).toBe(false);
});
