import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { drawUnits, drawnText, gradeDrawnWord } from "../src/index.js";

const keys = (word: string, lang: "fa" | "ja" = "fa") => drawUnits(word, lang).map((u) => u.glyph);
const known = new Set(
  (JSON.parse(readFileSync(new URL("../../../web/public/glyphs/fa/index.json", import.meta.url), "utf8")) as { glyphs: { c: string }[] }).glyphs.map((g) => g.c),
);

describe("Wort in malbare Zeichen zerlegen", () => {
  it("wählt persische Formen nach der Stellung im Wort", () => {
    expect(keys("سلام")).toEqual(["سـ", "ـلـ", "ـا", "م"]);
    expect(keys("کتاب")).toEqual(["کـ", "ـتـ", "ـا", "ب"]);
    expect(keys("آب")).toEqual(["آ", "ب"]);
    expect(keys("در")).toEqual(["د", "ر"]);
    expect(keys("خانه")).toEqual(["خـ", "ـا", "نـ", "ـه"]);
  });
  it("trennt an Leerzeichen und ZWNJ und beachtet arabische Schreibweisen", () => {
    expect(keys("می‌روم")).toEqual(["مـ", "ـی", "ر", "و", "م"]);
    expect(keys("دست شما")).toEqual(["د", "سـ", "ـت", "شـ", "ـمـ", "ـا"]);
    expect(keys("كي")).toEqual(["کـ", "ـی"]);
    expect(keys("بچّه")).toEqual(["بـ", "ـچـ", "ـه"]);
  });
  it("ergibt zusammengesetzt wieder das Wort und kennt alle Formen", () => {
    for (const w of ["سلام", "می‌خواهم", "دست شما درد نکند", "ژاپن", "ظهر", "غذا", "عجله", "گفتگو"]) {
      const units = drawUnits(w, "fa");
      expect(drawnText(units, units.length)).toBe(w);
      for (const u of units) expect(known.has(u.glyph!), `${w}: ${u.glyph}`).toBe(true);
    }
    expect(drawnText(drawUnits("سلام", "fa"), 1)).toBe("س\u200D");
    expect(drawnText(drawUnits("سلام", "fa"), 3)).toBe("سلا");
  });
  it("Japanisch: je Zeichen, kleine Kana wie große, Satzzeichen vorgegeben", () => {
    expect(keys("食べる", "ja")).toEqual(["食", "べ", "る"]);
    expect(keys("ちょっと", "ja")).toEqual(["ち", "よ", "つ", "と"]);
    expect(keys("コーヒー", "ja")).toEqual(["コ", null, "ヒ", null]);
  });
  it("bewertet das ganze Wort", () => {
    const part = (mistakes = 0, hints = 0) => ({ strokes: 2, mistakes, hints, accuracy: 0.9, responseMs: 500 });
    expect(gradeDrawnWord([part(), part(), part()])).toBe("good");
    expect(gradeDrawnWord([part(1), part(), part()])).toBe("hard");
    expect(gradeDrawnWord([part(0, 1), part(0, 1), part()])).toBe("again");
    expect(gradeDrawnWord([part(4), part(), part()])).toBe("again");
    expect(gradeDrawnWord([])).toBe("again");
  });
});
