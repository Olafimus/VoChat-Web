import { describe, expect, it } from "vitest";
import { introExamples, orderExamples } from "../src/index.js";

const ex = (text: string, translation: string | null, translationLang: string | null = "en", source = "kaikki:fa") => ({ text, translation, translationLang, source });

describe("Beispielsätze vom Einfachen zum Schwierigen", () => {
  it("einfacher Satz zuerst, dann länger, Wendungen, ohne Übersetzung, Dichtung zuletzt", () => {
    const verse = ex("پادشاهی دو غلام ارزان خرید با یکی ز آن دو سخن گفت و شنید", "A King bought two slaves cheap");
    const phrase = ex("خرید کردن", "einkaufen", "de", "legacy:fa-de");
    const bare = ex("نان خریدم.", null, null);
    const long = ex("دیروز از بازار برای مادرم گل خریدم.", "Gestern habe ich auf dem Markt Blumen für meine Mutter gekauft.", "de", "ai:course");
    const simple = ex("من نان می‌خرم.", "Ich kaufe Brot.", "de", "ai:course");
    const ordered = orderExamples([verse, phrase, bare, long, simple], "fa", "de");
    expect(ordered).toEqual([simple, long, phrase, bare, verse]);
    expect(introExamples(ordered, "fa", 5)).not.toContain(verse);
    expect(introExamples([verse], "fa", 3)).toEqual([verse]);
  });

  it("jeder Satz nur einmal, mit der Übersetzung in der Muttersprache", () => {
    const list = [ex("Er ist nicht hier.", "He is not here.", "en"), ex("Er ist nicht hier.", "او اینجا نیست.", "fa")];
    expect(orderExamples(list, "de", "fa").map((e) => e.translationLang)).toEqual(["fa"]);
    expect(orderExamples(list, "de", "ja").map((e) => e.translationLang)).toEqual(["en"]);
  });

  it("Lernpfad-Satz steht vor einem kürzeren aus dem Wörterbuch, der Rest nach Länge", () => {
    const list = [ex("猫だ。", "It's a cat."), ex("庭に猫がたくさんいますよ。", "There are many cats in the garden."), ex("猫が好きです。", "Ich mag Katzen.", "de", "ai:course")];
    expect(orderExamples(list, "ja", "de").map((e) => e.text)).toEqual(["猫が好きです。", "猫だ。", "庭に猫がたくさんいますよ。"]);
  });
});
