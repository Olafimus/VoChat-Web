import { describe, expect, it } from "vitest";
import { DAY_MS, initialState, intervalDays, nextState, replay, retrievability, RELEARN_MS, type Grade } from "../src/memory.js";
import { favoriteRetention, isDue, isSafe, newSchedule, scheduleFromHistory, targetRetention } from "../src/srs.js";

const S = 1000; // Sekunde
const at = (days: number) => days * DAY_MS;

describe("memory model", () => {
  it("defines stability as the 90 % point", () => {
    expect(retrievability(10, 10)).toBeCloseTo(0.9, 5);
    expect(intervalDays(10, 0.9)).toBeCloseTo(10, 5);
    expect(intervalDays(10, 0.95)).toBeLessThan(10);
    expect(intervalDays(10, 0.8)).toBeGreaterThan(10);
    expect(retrievability(0, 3)).toBe(1);
  });

  it("orders initial stability by grade", () => {
    const s = (["again", "hard", "good", "easy"] as Grade[]).map((g) => initialState(g).stability);
    expect(s).toEqual([...s].sort((a, b) => a - b));
    expect(initialState("again").difficulty).toBeGreaterThan(initialState("easy").difficulty);
  });

  it("barely rewards a correct answer seconds after a mistake, but strongly after a week", () => {
    // Wort sitzt halbwegs (zweimal gut gelernt), dann ein Fehler …
    const base = [
      { at: at(0), grade: "good" as Grade },
      { at: at(3), grade: "good" as Grade },
      { at: at(12), grade: "again" as Grade },
    ];
    const quick = replay([...base, { at: at(12) + 5 * S, grade: "good" }]).steps.at(-1)!;
    expect(quick.gain!).toBeLessThan(1.05);
    expect(quick.quality).toBe("weak");

    // … gegenüber: dieselbe richtige Antwort nach einer Woche Pause (ohne Fehler)
    const later = replay([{ at: at(0), grade: "good" }, { at: at(3), grade: "good" }, { at: at(10), grade: "good" }]).steps.at(-1)!;
    expect(later.gain!).toBeGreaterThan(2);
    expect(later.quality).toBe("strong");
  });

  it("gives almost nothing for answering again two minutes later", () => {
    const once = replay([{ at: 0, grade: "good" }]).state!.stability;
    const twice = replay([{ at: 0, grade: "good" }, { at: 120 * S, grade: "good" }]).state!.stability;
    expect(twice / once).toBeLessThan(1.01);
  });

  it("gives more credit the more time has passed (lower recall)", () => {
    const st = initialState("good");
    const gains = [5 * S, 1 * 3600 * S, 8 * 3600 * S, at(2), at(7), at(30)].map(
      (ms) => nextState(st, "good", ms / DAY_MS).stability,
    );
    for (let i = 1; i < gains.length; i++) expect(gains[i]).toBeGreaterThanOrEqual(gains[i - 1]);
  });

  it("shrinks stability on a lapse and ranks hard < good < easy", () => {
    const st = { stability: 20, difficulty: 5 };
    expect(nextState(st, "again", 20).stability).toBeLessThan(20);
    const [h, g, e] = (["hard", "good", "easy"] as Grade[]).map((gr) => nextState(st, gr, 20).stability);
    expect(h).toBeLessThan(g);
    expect(g).toBeLessThan(e);
  });

  it("makes difficult words harder after mistakes and easier after successes", () => {
    const st = { stability: 5, difficulty: 5 };
    expect(nextState(st, "again", 5).difficulty).toBeGreaterThan(5);
    expect(nextState(st, "easy", 5).difficulty).toBeLessThan(5);
  });

  it("replays history independent of input order and counts lapses", () => {
    const h = [
      { at: at(5), grade: "again" as Grade },
      { at: at(0), grade: "good" as Grade },
      { at: at(2), grade: "good" as Grade },
    ];
    const a = replay(h);
    const b = replay([...h].reverse());
    expect(a.state).toEqual(b.state);
    expect(a.lapses).toBe(1);
    expect(a.reps).toBe(3);
  });
});

describe("schedule", () => {
  it("keeps new cards new and due immediately", () => {
    const s = scheduleFromHistory([], { createdAt: 100 });
    expect(s).toEqual(newSchedule(100));
    expect(isDue(s, 200)).toBe(false); // neue Karten plant der Planer, nicht die Fälligkeit
  });

  it("relearns shortly after a mistake and spaces successes by stability", () => {
    const wrong = scheduleFromHistory([{ at: at(1), grade: "again" }], { createdAt: 0 });
    expect(wrong.dueAt).toBe(at(1) + RELEARN_MS);
    expect(wrong.status).toBe("learning");
    const good = scheduleFromHistory([{ at: 0, grade: "good" }], { createdAt: 0 });
    const s0 = initialState("good").stability;
    expect(good.intervalDays).toBeGreaterThanOrEqual(s0 * 0.95);
    expect(good.intervalDays).toBeLessThanOrEqual(s0 * 1.05);
    // Einmal gewusst ist noch nicht gekonnt.
    expect(good.status).toBe("learning");
  });

  it("schedules higher target retention sooner", () => {
    const h = [{ at: 0, grade: "good" as Grade }, { at: at(3), grade: "good" as Grade }];
    const normal = scheduleFromHistory(h, { createdAt: 0, retention: 0.9 });
    const often = scheduleFromHistory(h, { createdAt: 0, retention: 0.95 });
    expect(often.dueAt).toBeLessThan(normal.dueAt);
  });

  it("marks well-established words as mastered", () => {
    const h = [0, 3, 12, 40, 120].map((d) => ({ at: at(d), grade: "good" as Grade }));
    expect(scheduleFromHistory(h, { createdAt: 0 }).status).toBe("mastered");
  });

  const h = (...list: [day: number, direction: "recognize" | "produce", grade?: Grade][]) =>
    list.map(([d, direction, grade = "good"]) => ({ at: at(d), direction, grade }));
  const status = (reviews: Parameters<typeof scheduleFromHistory>[0]) => scheduleFromHistory(reviews, { createdAt: 0 }).status;

  it("needs spaced answers and active recall before a word counts as known", () => {
    expect(status(h([0, "recognize"]))).toBe("learning");
    expect(status(h([0, "recognize"], [3, "recognize"]))).toBe("learning");
    // Zweimal kurz nacheinander ist nur ein Nachweis.
    expect(status(h([0, "recognize"], [0.01, "produce"]))).toBe("learning");
    expect(status(h([0, "recognize"], [0.01, "produce"], [3, "recognize"]))).toBe("learning");
    expect(status(h([0, "recognize"], [3, "produce"]))).toBe("review");
    // Nur Erkennen: erst nach vielen Wiederholungen über Wochen.
    expect(status(h([0, "recognize"], [2, "recognize"], [8, "recognize"], [30, "recognize"], [70, "recognize"]))).toBe("review");
  });

  it("asks for a fresh proof after a mistake", () => {
    const lapse = h([0, "produce"], [3, "produce"], [12, "produce"], [40, "produce", "again"]);
    expect(status([...lapse, ...h([40.01, "produce"])])).toBe("learning");
    expect(status([...lapse, ...h([40.01, "produce"], [42, "produce"])])).toBe("review");
  });

  it("trusts „kenne ich schon“ but does not call it safe yet", () => {
    const s = scheduleFromHistory([{ at: 0, grade: "easy", manual: true, direction: null }], { createdAt: 0 });
    expect(s.status).toBe("review");
    expect(isSafe(s, 1)).toBe(false);
  });

  it("calls only long-standing words safe", () => {
    expect(isSafe(scheduleFromHistory(h([0, "recognize"]), { createdAt: 0 }), 1)).toBe(false);
    const solid = scheduleFromHistory(h([0, "recognize"], [2, "produce"], [10, "produce"], [35, "produce"]), { createdAt: 0 });
    expect(isSafe(solid, 1)).toBe(true);
    expect(isSafe(solid, 0.8)).toBe(false);
  });
});

describe("favourites", () => {
  const good = (day: number, direction: "recognize" | "produce" = "produce") => ({ at: at(day), grade: "good" as Grade, direction });
  const run = (h: Parameters<typeof scheduleFromHistory>[0], starred: boolean) => scheduleFromHistory(h, { createdAt: 0, starred, retention: targetRetention({ starred }, 0.9) });

  it("come back about twice as often, unless the card has its own target", () => {
    expect(favoriteRetention(0.9)).toBeCloseTo(0.95, 5);
    expect(favoriteRetention(0.97)).toBeLessThanOrEqual(0.98);
    expect(targetRetention({ starred: true, retention: 0.8 }, 0.9)).toBe(0.8);
    const h = [good(0), good(3), good(12)];
    const ratio = run(h, true).intervalDays / run(h, false).intervalDays;
    expect(ratio).toBeGreaterThan(0.4);
    expect(ratio).toBeLessThan(0.6);
  });

  it("need three spaced answers, two of them recalled", () => {
    const two = [good(0), good(3)];
    expect([run(two, false).status, run(two, true).status]).toEqual(["review", "learning"]);
    expect(run([...two, good(12)], true).status).toBe("review");
    expect(run([good(0, "recognize"), good(3, "recognize"), good(12)], true).status).toBe("learning");
    expect(run([{ at: 0, grade: "easy", manual: true }], false).status).toBe("review");
    expect(run([{ at: 0, grade: "easy", manual: true }], true).status).toBe("learning");
  });

  it("are safe and mastered later", () => {
    const card = { status: "review" as const, stability: 30 };
    expect([isSafe(card, 0.95), isSafe({ ...card, starred: true }, 0.95), isSafe({ ...card, stability: 45, starred: true }, 0.95)]).toEqual([true, false, true]);
    const three = [good(0), good(4), good(40)];
    expect(run(three, false).stability).toBeGreaterThan(60);
    expect([run(three, false).status, run(three, true).status]).toEqual(["mastered", "review"]);
  });
});
