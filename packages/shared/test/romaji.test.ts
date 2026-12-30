import { describe, expect, it } from "vitest";
import { formReading, kanaToRomaji, matchesRomaji, wordRomaji } from "../src/index.js";

describe("Romaji", () => {
  it.each([
    ["ありがとう", "arigatou"], ["きって", "kitte"], ["マッチ", "matchi"], ["しゃしん", "shashin"], ["じゅぎょう", "jugyou"], ["ちょっと", "chotto"],
    ["きんえん", "kin'en"], ["コーヒー", "kōhī"], ["パーティー", "pātī"], ["チェック", "chekku"], ["ファイル", "fairu"], ["ヴァイオリン", "vaiorin"],
    ["これは、なに？", "koreha,nani?"], ["りょこう", "ryokou"], ["ひゃく", "hyaku"],
  ])("%s → %s", (kana, romaji) => expect(kanaToRomaji(kana)).toBe(romaji));

  it("nimmt die Lesung, kennt gesprochene Partikeln und lässt Unlesbares weg", () => {
    expect(wordRomaji("私", "わたし")).toBe("watashi");
    expect(wordRomaji("こんにちは")).toBe("konnichiwa");
    expect(wordRomaji("こんばんは", "こんばんは")).toBe("konbanwa");
    expect(wordRomaji("は")).toBe("wa");
    expect(wordRomaji("歯", "は")).toBe("ha");
    expect(wordRomaji("猫")).toBeNull();
  });

  it("nimmt übliche Schreibweisen als Antwort an", () => {
    for (const typed of ["arigatou", "Arigatō", "arigato"]) expect(matchesRomaji(typed, "ありがとう")).toBe(true);
    for (const typed of ["kōhī", "koohii", "kohi"]) expect(matchesRomaji(typed, "コーヒー")).toBe(true);
    for (const typed of ["sushi", "susi"]) expect(matchesRomaji(typed, "寿司", "すし")).toBe(true);
    expect(matchesRomaji("konnichiha", "こんにちは")).toBe(true);
    expect(matchesRomaji("shimbun", "新聞", "しんぶん")).toBe(true);
    // Doppeltes i ist im Japanischen ein anderes Wort.
    expect(matchesRomaji("ie", "いいえ")).toBe(false);
    expect(matchesRomaji("わたし", "私", "わたし")).toBe(false);
  });
});

describe("formReading", () => {
  it.each([
    ["食べました", "食べる", "たべる", "たべました"],
    ["行った", "行く", "いく", "いった"],
    ["高くない", "高い", "たかい", "たかくない"],
    ["勉強します", "勉強する", "べんきょうする", "べんきょうします"],
    ["来ます", "来る", "くる", "きます"],
    ["来ない", "来る", "くる", "こない"],
    ["来れば", "来る", "くる", "くれば"],
    ["来られる", "来る", "くる", "こられる"],
    ["持って来た", "持って来る", "もってくる", "もってきた"],
    ["良くない", "良い", "いい", "よくない"],
    ["たべた", "食べる", null, "たべた"],
    ["お召し上がり", "食べる", "たべる", null],
  ])("%s von %s", (form, lemma, reading, want) => expect(formReading(form, lemma, reading)).toBe(want));
});
