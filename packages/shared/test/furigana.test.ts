import { describe, expect, it } from "vitest";
import { furiganaParts, withFurigana } from "../src/index.js";

describe("Furigana", () => {
  it.each([
    ["食べる", "たべる", "食[た]べる"],
    ["食べ物", "たべもの", "食[た]べ物[もの]"],
    ["お父さん", "おとうさん", "お父[とう]さん"],
    ["今日", "きょう", "今日[きょう]"],
    ["消しゴム", "けしゴム", "消[け]しゴム"],
    ["人々", "ひとびと", "人々[ひとびと]"],
    ["学校", "ガッコウ", "学校[がっこう]"],
    ["ねこ", "ねこ", "ねこ"],
    ["食べる", null, "食べる"],
    ["食べる", "taberu", "食べる"],
    ["食べる", "のむ", "食べる"],
  ])("%s (%s)", (word, reading, want) => expect(withFurigana(word, reading)).toBe(want));

  it("zerlegt Text in Abschnitte und lässt andere Klammern stehen", () => {
    expect(furiganaParts("毎日[まいにち]、水[みず]を飲む[a]。")).toEqual([
      { text: "毎日", ruby: "まいにち" }, { text: "、" }, { text: "水", ruby: "みず" }, { text: "を飲む[a]。" },
    ]);
  });
});
