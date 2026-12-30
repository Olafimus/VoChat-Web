import { describe, expect, it } from "vitest";
import { baseGuesses, commonVerb, wordRuns } from "../src/index.js";

const words = (lang: string, text: string) => wordRuns(lang, text).flatMap((r) => r.word ?? []);
const plain = (lang: string, text: string) => wordRuns(lang, text).flatMap((r) => r.parts.map((p) => p.text)).join("");

describe("Wörter zum Antippen", () => {
  it("trennt Wörter und Zwischenräume", () => {
    expect(words("de", "„Ich gehe heute, mit 2 Freunden!“")).toEqual(["Ich", "gehe", "heute", "mit", "Freunden"]);
    expect(plain("de", "„Ich gehe heute, mit 2 Freunden!“")).toBe("„Ich gehe heute, mit 2 Freunden!“");
  });

  it("lässt persische Wörter mit Halbabstand ganz", () => {
    expect(words("fa", "من می‌روم.")).toEqual(["من", "می‌روم"]);
    expect(plain("fa", "من می‌روم.")).toBe("من می‌روم.");
  });

  it("behält Furigana beim Wort", () => {
    const runs = wordRuns("ja", "私[わたし]\u200bは\u200b寿司[すし]\u200bを\u200b食[た]べます。");
    expect(runs.flatMap((r) => r.word ?? [])).toEqual(["私", "は", "寿司", "を", "食べます"]);
    expect(runs.find((r) => r.word === "食べます")!.parts).toEqual([{ text: "食", ruby: "た" }, { text: "べます" }]);
    expect(runs.at(-1)).toEqual({ word: null, parts: [{ text: "。" }] });
  });

  it("trennt Japanisch ohne gesetzte Grenzen selbst und wirft keine Zeichen weg", () => {
    expect(words("ja", "猫がいる。")).toEqual(["猫", "が", "いる"]);
    expect(plain("ja", "「猫」、\u200b犬[いぬ]**と**鳥。")).toBe("「猫」、犬と鳥。");
  });

  it("teilt keine Lesung auf zwei Wörter auf", () => {
    const runs = wordRuns("ja", "東京大学病院[とうきょうだいがくびょういん]です");
    expect(runs[0]).toEqual({ word: "東京大学病院", parts: [{ text: "東京大学病院", ruby: "とうきょうだいがくびょういん" }] });
  });

  it("behält Fettung, auch mitten im Wort", () => {
    const runs = wordRuns("de", "du spiel**st** gern");
    expect(runs[2]).toEqual({ word: "spielst", parts: [{ text: "spiel" }, { text: "st", bold: true }] });
    expect(plain("de", "du spiel**st** gern")).toBe("du spielst gern");
  });

  it("kennt häufige Verben in Kana und rät Grundformen", () => {
    expect(["した", "います", "下"].map((w) => commonVerb("ja", w))).toEqual(["する", "居る", null]);
    expect(commonVerb("de", "した")).toBeNull();
    expect(baseGuesses("ja", "強く")).toEqual(["強い"]);
    expect(baseGuesses("ja", "書き")[0]).toBe("書く");
    expect(baseGuesses("de", "schnell")).toEqual([]);
  });

  it("kommt mit leerem Text und reinen Zeichen zurecht", () => {
    expect(wordRuns("de", "")).toEqual([]);
    expect(wordRuns("fa", "… ۱۲ !")).toEqual([{ word: null, parts: [{ text: "… ۱۲ !" }] }]);
  });
});
