import { describe, expect, it } from "vitest";
import { FILL_AREAS, fillTasks, makeFillTask, nounForm, type TrainerNoun } from "../src/index.js";

const tisch: TrainerNoun = { l: "Tisch", g: "m", gen: "Tisches", pl: "Tische" };
const lampe: TrainerNoun = { l: "Lampe", g: "f", gen: "Lampe", pl: "Lampen" };
const haus: TrainerNoun = { l: "Haus", g: "n", gen: "Hauses", pl: "Häuser" };
const student: TrainerNoun = { l: "Student", g: "m", akk: "Studenten", dat: "Studenten", gen: "Studenten" };

/** Zufall mit festem Anfang, damit Fehlschläge wiederholbar sind. */
const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe("Nomenformen", () => {
  it("kennt Sonderformen und lässt Unsicheres weg", () => {
    expect(nounForm(student, "akk")).toBe("Studenten");
    expect(nounForm(tisch, "dat")).toBe("Tisch");
    expect(nounForm({ l: "Bote", g: "m", x: 1 }, "akk")).toBeNull();
    expect(nounForm({ l: "Kram", g: "m" }, "gen")).toBeNull();
  });
});

describe("Lückenaufgaben", () => {
  it("haben genau eine Lücke, die Lösung unter verschiedenen Optionen", () => {
    const rng = seeded(1);
    for (const area of FILL_AREAS) {
      for (const noun of [tisch, lampe, haus, student]) {
        for (let i = 0; i < 40; i++) {
          const task = makeFillTask(noun, area, rng)!;
          expect(task.q.split("___")).toHaveLength(2);
          expect(task.options).toContain(task.answer);
          expect(new Set(task.options).size).toBe(task.options.length);
          expect(task.options.length).toBeGreaterThanOrEqual(3);
          expect(task.options.length).toBeLessThanOrEqual(4);
          expect(task.q).not.toContain("{n}");
        }
      }
    }
  });

  it("dekliniert richtig", () => {
    const rng = seeded(7);
    for (let i = 0; i < 200; i++) {
      const t = makeFillTask(student, "indef", rng)!;
      expect(t.answer).toBe({ nom: "ein", akk: "einen", dat: "einem", gen: "eines" }[t.kase]);
      if (t.kase !== "nom") expect(t.q).toContain("Studenten");
    }
    for (let i = 0; i < 100; i++) {
      const t = makeFillTask(lampe, "preposition", rng)!;
      if (t.hint === "zu") expect(t.answer).toBe("zur");
      if (t.hint === "in") expect(t.answer).toBe("in der");
    }
    for (let i = 0; i < 100; i++) {
      const t = makeFillTask(haus, "pronoun", rng)!;
      expect(["eins", "eines"]).toContain(t.answer);
    }
  });

  it("verteilt auf die gewählten Bereiche", () => {
    const tasks = fillTasks([tisch, lampe, haus], { areas: ["kein", "definite"], count: 10, rng: seeded(3) });
    expect(tasks).toHaveLength(10);
    expect(new Set(tasks.map((t) => t.area))).toEqual(new Set(["kein", "definite"]));
    expect(fillTasks([], { areas: ["kein"], count: 5 })).toEqual([]);
  });
});
