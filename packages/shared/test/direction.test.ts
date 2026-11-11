import { describe, expect, it } from "vitest";
import { directionStats, pickDirection, replay, type DirectionReview } from "../src/index.js";

const DAY = 86_400_000;
const r = (day: number, mode: string, grade: "again" | "good" = "good"): DirectionReview => ({ at: day * DAY, grade, mode });

describe("Abfragerichtung", () => {
  it("fragt neue Wörter erst vom Fremdwort zur Bedeutung ab", () => {
    expect(pickDirection([], "auto").direction).toBe("recognize");
  });

  it("wechselt zum Abrufen, sobald das Erkennen sitzt", () => {
    expect(pickDirection([r(0, "flip")], "auto").direction).toBe("produce");
  });

  it("geht nach einem Erkennen-Fehler zurück zum Erkennen", () => {
    expect(pickDirection([r(0, "flip"), r(1, "reverse"), r(3, "flip", "again")], "auto").direction).toBe("recognize");
  });

  it("übt die schwächere Richtung", () => {
    const h = [r(0, "flip"), r(1, "type", "again"), r(2, "flip"), r(4, "type"), r(8, "flip"), r(9, "type", "again"), r(10, "flip")];
    expect(pickDirection(h, "auto").direction).toBe("produce");
  });

  it("hält sich an eine feste Einstellung", () => {
    expect(pickDirection([], "produce").direction).toBe("produce");
  });

  it("zählt richtig und falsch je Richtung", () => {
    const s = directionStats([r(0, "flip"), r(1, "type_meaning", "again"), r(2, "reverse"), r(3, "manual")]);
    expect(s.recognize).toMatchObject({ n: 2, right: 1, lastRight: false });
    expect(s.produce).toMatchObject({ n: 1, right: 1, lastRight: true });
  });

  it("lässt die Stabilität beim Erkennen weniger wachsen als beim Abrufen", () => {
    const base = [{ at: 0, grade: "good" as const }];
    const recognize = replay([...base, { at: 3 * DAY, grade: "good", direction: "recognize" }]).state!.stability;
    const produce = replay([...base, { at: 3 * DAY, grade: "good", direction: "produce" }]).state!.stability;
    expect(recognize).toBeLessThan(produce);
    expect(recognize).toBeGreaterThan(replay(base).state!.stability);
  });
});
