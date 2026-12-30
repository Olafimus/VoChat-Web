import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { applyPractice, judgeStroke, prepareGlyph, updateDrift, type GlyphScript, type Point } from "../src/index.js";

const root = new URL("../../../web/public/glyphs/fa/", import.meta.url);
const json = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, root), "utf8")) as T;
interface Entry { c: string; script: GlyphScript; romaji: string; name: string; block?: string; strokes?: number; forms?: (string | null)[] | null }
const { glyphs } = json<{ glyphs: Entry[] }>("index.json");
const paths = { ...json<Record<string, string[]>>("strokes/letters.json"), ...json<Record<string, string[]>>("strokes/forms.json"), ...json<Record<string, string[]>>("strokes/digits.json") };

/** Zeichnet alle Striche in der gegebenen Folge und liefert die Urteile. */
const draw = (c: string, inputs: Point[][], strictness: "relaxed" | "normal") => {
  const ref = prepareGlyph(paths[c]!);
  let remaining = ref.map((_, i) => i);
  let drift: Point = { x: 0, y: 0 };
  return inputs.map((input, n) => {
    const r = judgeStroke(input, ref, remaining, { strictness, looseDots: true, drift });
    if (r.verdict === "ok") {
      remaining = remaining.filter((i) => i !== r.matched);
      drift = updateDrift(drift, input, ref[r.matched!]!, n);
    }
    return r.verdict;
  });
};

describe("Persisches Alphabet", () => {
  it("umfasst 33 Buchstaben (mit آ), 10 Ziffern und verbundene Formen, alle mit Laut und Name", () => {
    const count = (s: GlyphScript) => glyphs.filter((g) => g.script === s).length;
    expect([count("farsi"), count("farsi_digits")]).toEqual([33, 10]);
    expect(count("farsi_forms")).toBeGreaterThan(60);
    expect(glyphs.filter((g) => !g.romaji || !g.name)).toEqual([]);
    expect(new Set(glyphs.map((g) => g.c)).size).toBe(glyphs.length);
    expect(glyphs.some((g) => /[يك]/.test(g.c))).toBe(false);
  });

  it("jedes Zeichen hat Striche und wird leicht verwackelt erkannt", () => {
    const failed = glyphs.flatMap((g) => {
      const ref = prepareGlyph(paths[g.c] ?? []);
      const shaky = ref.map((s) => s.points.map((p, i) => ({ x: p.x + 2 + (i % 2), y: p.y - 2 + (i % 2) })));
      const verdicts = draw(g.c, shaky, "normal");
      return ref.length > 0 && verdicts.every((v) => v === "ok") ? [] : [`${g.c}: ${verdicts.join(",")}`];
    });
    expect(failed).toEqual([]);
  });

  it("Punkte dürfen getippt und in beliebiger Folge gesetzt werden, die Grundform kommt zuerst", () => {
    const ref = prepareGlyph(paths["پ"]!).map((s) => s.points);
    const tap = (i: number) => [ref[i]![0]!];
    expect(draw("پ", [ref[0]!, tap(3), tap(2), tap(1)], "relaxed")).toEqual(["ok", "ok", "ok", "ok"]);
    expect(draw("پ", [tap(1)], "relaxed")).not.toEqual(["ok"]);
  });
});

describe("Alef madde", () => {
  const [alef, madde] = prepareGlyph(paths["آ"]!).map((s) => s.points);

  it("trägt oben ein „~“: links ein Bogen nach oben, rechts eine Mulde, die Spitze rechts zeigt hinauf", () => {
    const line = [...madde!].sort((p, q) => p.x - q.x);
    const half = line.length / 2;
    const top = line.reduce((a, b) => (b.y < a.y && line.indexOf(b) < half ? b : a), line[Math.floor(half)]!);
    const low = line.slice(half).reduce((a, b) => (b.y > a.y ? b : a));
    expect(top.y).toBeLessThan(line[0]!.y - 3);
    expect(low.y).toBeGreaterThan(top.y + 3);
    expect(line.at(-1)!.y).toBeLessThan(low.y - 3);
    expect(Math.max(...line.map((p) => p.y))).toBeLessThan(Math.min(...alef!.map((p) => p.y)));
  });

  it("darf von rechts oder von links gezogen werden, der Strich darunter nur von oben", () => {
    expect(draw("آ", [alef!, madde!], "normal")).toEqual(["ok", "ok"]);
    expect(draw("آ", [alef!, [...madde!].reverse()], "normal")).toEqual(["ok", "ok"]);
    expect(draw("آ", [[...alef!].reverse()], "normal")).toEqual(["reversed"]);
  });
});

describe("Übungsstand und Zeitabstand", () => {
  it("richtig kurz danach bringt kein Fach, nach der Wartezeit schon", () => {
    const now = 100 * 86_400_000;
    const first = applyPractice(undefined, "de", "gender", "Tisch", true, now);
    const soon = applyPractice(first, "de", "gender", "Tisch", true, now + 2 * 60_000);
    expect(soon).toMatchObject({ box: 1, right: 2, lastAt: now });
    expect(applyPractice(soon, "de", "gender", "Tisch", true, now + 30 * 86_400_000).box).toBe(2);
  });
});
