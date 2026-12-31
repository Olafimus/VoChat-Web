import { describe, expect, it } from "vitest";
import { mergeRows, type SyncRow } from "../src/index.js";

const card = (over: Record<string, unknown> = {}): SyncRow => ({
  id: "card-0001", updatedAt: 100, deleted: false, lemma: "کتاب", gloss: "Buch", note: "", starred: false,
  status: "learning", reps: 2, lapses: 0, stability: 3, dueAt: 500, lastReviewAt: 90, ...over,
});

describe("mergeRows", () => {
  it("keeps an answer from one device and a star or note from the other, whoever was later", () => {
    const answered = card({ updatedAt: 200, reps: 3, stability: 8, dueAt: 900, lastReviewAt: 200 });
    for (const at of [150, 300]) {
      const starred = card({ updatedAt: at, starred: true, note: "wichtig" });
      for (const [l, r] of [[answered, starred], [starred, answered]]) {
        const m = mergeRows("cards", card(), l!, r!);
        expect(m).toMatchObject({ reps: 3, stability: 8, dueAt: 900, lastReviewAt: 200, starred: true, note: "wichtig" });
        expect(m.updatedAt).toBeGreaterThan(Math.max(200, at));
      }
    }
  });
  it("takes the learning state as a whole from the later answer, not from the later edit", () => {
    const a = card({ updatedAt: 400, reps: 3, lapses: 1, stability: 1, lastReviewAt: 200, gloss: "das Buch" });
    const b = card({ updatedAt: 300, reps: 3, stability: 9, lastReviewAt: 300 });
    expect(mergeRows("cards", card(), a, b)).toMatchObject({ lapses: 0, stability: 9, lastReviewAt: 300, gloss: "das Buch" });
  });
  it("same field on both sides: later change wins; a deletion survives unrelated changes", () => {
    expect(mergeRows("cards", card(), card({ updatedAt: 200, note: "a" }), card({ updatedAt: 300, note: "b" })).note).toBe("b");
    expect(mergeRows("cards", card(), card({ updatedAt: 200, deleted: true }), card({ updatedAt: 300, note: "b" })).deleted).toBe(true);
  });
  it("needs no second transfer when nothing of the own state is left", () => {
    const remote = card({ updatedAt: 300, note: "b" });
    expect(mergeRows("cards", card(), card({ updatedAt: 200, note: "a" }), remote)).toEqual(remote);
  });
  it("without a common state the later row wins", () => {
    expect(mergeRows("cards", undefined, card({ updatedAt: 200, note: "a" }), card({ updatedAt: 300 })).note).toBe("");
  });
  it("adds up practice counters, also for rows created on both devices", () => {
    const row = (o: Record<string, unknown>): SyncRow => ({ id: "fa:noun:x", updatedAt: 1, deleted: false, best: null, right: 0, wrong: 0, box: 0, lastAt: null, ...o });
    const a = row({ updatedAt: 10, right: 3, box: 2, lastAt: 10, best: 80 });
    const b = row({ updatedAt: 20, right: 1, wrong: 2, box: 0, lastAt: 20, best: 60 });
    expect(mergeRows("practice", undefined, a, b)).toMatchObject({ right: 4, wrong: 2, box: 0, lastAt: 20, best: 80 });
    expect(mergeRows("practice", row({ right: 1 }), a, b)).toMatchObject({ right: 3, wrong: 2 });
  });
  it("keeps reading from one device and writing from the other for the same letter", () => {
    const g = (o: Record<string, unknown>): SyncRow => ({ id: "g-fa-00628", updatedAt: 1, deleted: false, read: null, write: null, traces: 0, ...o });
    expect(mergeRows("glyphs", undefined, g({ updatedAt: 5, read: { reps: 1 }, traces: 2 }), g({ updatedAt: 9, write: { reps: 4 }, traces: 1 }))).toMatchObject({ read: { reps: 1 }, write: { reps: 4 }, traces: 3 });
  });
});
