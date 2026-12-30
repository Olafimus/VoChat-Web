import { describe, expect, it } from "vitest";
import { cleanReading, replaceWord, wordContext } from "../src/index.js";

describe("wordContext", () => {
  it("zeigt den Satz um das Wort, Zeilenumbrüche zählen als Leerzeichen", () => {
    expect(wordContext("Das ist eins. Der Hund\nläuft schnell! Ende.", "läuft")).toEqual({ before: "Der Hund ", word: "läuft", after: " schnell!", count: 1 });
  });
  it("trennt persische Sätze und zählt Vorkommen", () => {
    expect(wordContext("کجا بودی؟ من نان خریدم. نان خوب است.", "نان")).toEqual({ before: "من ", word: "نان", after: " خریدم.", count: 2 });
  });
  it("kürzt Text ohne Satzzeichen an Wortgrenzen", () => {
    const c = wordContext(`${"links ".repeat(30)}Mitte${" rechts".repeat(30)}`, "Mitte")!;
    expect(c.before).toMatch(/^… (links )+$/);
    expect(c.after).toMatch(/^( rechts)+ …$/);
    expect(c.before.length).toBeLessThanOrEqual(62);
  });
  it("Absatz beendet den Satz", () => {
    expect(wordContext("Titel\n\nerstes Wort\n\nnoch was", "Wort")).toMatchObject({ before: "erstes ", after: "" });
  });
  it("findet nur ganze Wörter, im Japanischen auch mitten im Text", () => {
    expect(wordContext("کتابخانه", "کتاب")).toBeNull();
    expect(wordContext("کتاب‌ها", "کتاب")).toBeNull();
    expect(wordContext("私は本を読む。", "本")).toMatchObject({ before: "私は", after: "を読む。" });
  });
});

describe("replaceWord", () => {
  it("ersetzt alle ganzen Vorkommen und nichts darin Enthaltenes", () => {
    expect(replaceWord("سرجایش و سرجایشان، سرجایش", "سرجایش", "سر جایش")).toBe("سر جایش و سرجایشان، سر جایش");
    expect(replaceWord("a a", "a", "$&")).toBe("$& $&");
    expect(replaceWord("私は本を読む", "本", "新聞")).toBe("私は新聞を読む");
  });
});

describe("cleanReading", () => {
  it("bereinigt Leerzeichen und lehnt Eingaben ohne Wort ab", () => {
    expect(cleanReading("  سر   جایش ")).toBe("سر جایش");
    expect(cleanReading(" 12 !")).toBeNull();
  });
});
