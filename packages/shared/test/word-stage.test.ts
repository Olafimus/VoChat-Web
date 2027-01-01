import { describe, expect, it } from "vitest";
import { coverage, type CoverageCard } from "../src/coverage.js";
import { computeStats, type StatsCard } from "../src/stats.js";
import { wordStage } from "../src/wordStage.js";

const DAY = 86_400_000;
const now = 100 * DAY;

const card = (lemma: string, status: CoverageCard["status"], more: Partial<CoverageCard> = {}): CoverageCard =>
  ({ lemma, lang: "de", status, deleted: false, lastReviewAt: status === "new" ? null : now, introducedAt: null, ...more });

describe("word stages", () => {
  it("tells new words from merely introduced ones", () => {
    expect(wordStage(undefined)).toBe("new");
    expect(wordStage({ status: "new" })).toBe("new");
    expect(wordStage({ status: "new", introducedAt: now })).toBe("met");
    expect(wordStage({ status: "learning", lastReviewAt: now })).toBe("learning");
    expect(wordStage({ status: "review", lastReviewAt: now })).toBe("known");
    expect(wordStage({ status: "review", lastReviewAt: now, ignored: true })).toBe("ignored");
  });

  it("splits coverage into stages that add up to the total", () => {
    const items = ["Haus", "Hund", "Katze", "Maus", "Baum", "Ei", "Haus"].map((lemma) => ({ lemma, lang: "de" }));
    const c = coverage(items, [
      card("Haus", "review"),
      card("Hund", "learning"),
      card("Katze", "new", { introducedAt: now }),
      card("Maus", "new"),
      card("Ei", "new", { ignored: true }),
    ]);
    expect(c.stages).toEqual({ known: 1, learning: 1, met: 1, new: 2, ignored: 1 });
    expect(Object.values(c.stages).reduce((a, b) => a + b, 0)).toBe(c.total);
    expect([c.total, c.known, c.learning, c.missing.map((i) => i.lemma)]).toEqual([6, 1, 4, ["Baum"]]);
  });

  it("counts the furthest card when a word exists twice", () => {
    const item = [{ lemma: "Haus", lang: "de", lexemeId: 1 }];
    const linked = card("Haus", "new", { lexemeId: 1 });
    expect(coverage(item, [linked, card("haus", "review")]).stages.known).toBe(1);
    // Ein anders verknüpftes Wort gleicher Schreibung zählt nur, wenn es keine eigene Karte gibt.
    expect(coverage(item, [linked, card("Haus", "review", { lexemeId: 2 })]).stages.new).toBe(1);
    expect(coverage(item, [card("Haus", "review", { lexemeId: 2 })]).stages.known).toBe(1);
  });

  it("puts every card into exactly one statistics group", () => {
    const s = (id: string, status: StatsCard["status"], more: Partial<StatsCard> = {}): StatsCard =>
      ({ id, status, stability: 30, lastReviewAt: status === "new" ? null : now - DAY, ...more });
    const stats = computeStats(
      [s("a", "new"), s("b", "new", { introducedAt: now }), s("c", "review"), s("d", "learning", { stability: 2 }), s("e", "review", { stability: 1, lastReviewAt: now - 60 * DAY }), s("f", "new", { ignored: true })],
      [], now, now,
    );
    expect([stats.fresh, stats.met]).toEqual([1, 1]);
    expect(stats.fresh + stats.met + stats.building + stats.safeNow + stats.atRisk + stats.cards.ignored).toBe(stats.cards.total);
  });
});
