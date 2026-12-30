import { describe, expect, it } from "vitest";
import { formLabel, GRAMMAR, LANG_CODES, lemmaKey, persianReadings, slotFor, textTokens, type FormTag, type LangCode } from "../src/index.js";

/** Kommt das Grundwort mit (mindestens) diesen Tags unter den Zerlegungen vor? */
const finds = (lang: LangCode, word: string, lemma: string, tags: FormTag[] = []) =>
  GRAMMAR[lang].analyze(word).some((a) => a.key === lemmaKey(lemma) && tags.every((t) => a.tags.includes(t)));

describe("Grammatik-Kataloge", () => {
  it("haben je Sprache eindeutige Slots mit Bezeichnung, Stufe und Tags", () => {
    for (const lang of LANG_CODES as LangCode[]) {
      const { slots } = GRAMMAR[lang];
      expect(slots.length, lang).toBeGreaterThan(5);
      expect(new Set(slots.map((s) => s.id)).size, lang).toBe(slots.length);
      for (const s of slots) {
        expect(s.label && s.hint && s.tags.length > 0 && s.stage >= 1, `${lang} ${s.id}`).toBeTruthy();
        // Die Tags eines Slots führen wieder zu einem Slot mit genau diesen Tags.
        expect(slotFor(lang, s.tags)?.tags.slice().sort(), `${lang} ${s.id}`).toEqual(s.tags.slice().sort());
      }
    }
  });

  it("führt jedes Wort unverändert als billigste Zerlegung", () => {
    for (const lang of LANG_CODES as LangCode[]) expect(GRAMMAR[lang].analyze("abc")[0]).toMatchObject({ key: "abc", cost: 0, tags: [] });
  });

  it("beschreibt Formen auf Deutsch", () => {
    expect(formLabel("fa", ["past", "third-person", "singular"])).toBe("3. Person Singular Präteritum");
    expect(formLabel("fa", ["plural", "ezafe"])).toBe("Plural + Ezafe");
    expect(formLabel("fa", ["plural", "possessive"], ["sein/ihr"])).toBe("Plural + sein/ihr");
    expect(formLabel("fa", [])).toBeNull();
  });
});

describe("Persisch", () => {
  it("führt Verbformen auf den Infinitiv", () => {
    expect(finds("fa", "می‌رفتم", "رفتن", ["imperfect", "first-person"])).toBe(true);
    expect(finds("fa", "نداشتند", "داشتن", ["past", "third-person", "plural", "negative"])).toBe(true);
    expect(finds("fa", "می‌خوام", "خواستن", ["present", "first-person"])).toBe(true);
    expect(finds("fa", "داده‌اند", "دادن", ["perfect", "plural"])).toBe(true);
    expect(finds("fa", "برو", "رفتن", ["imperative"])).toBe(true);
  });

  it("verwechselt Schrift- und Sprechendungen nicht", () => {
    // می‌شد ist Vergangenheit, nicht die gesprochene Gegenwart von می‌شود.
    expect(finds("fa", "می‌شد", "شدن", ["present"])).toBe(false);
    expect(finds("fa", "می‌شه", "شدن", ["present", "informal"])).toBe(true);
    // Nach Vokalstamm heißt die Mehrzahl یید: نگوید ist kein Imperativ.
    expect(finds("fa", "نگوید", "گفتن", ["imperative", "plural"])).toBe(false);
    expect(finds("fa", "نگوید", "گفتن", ["subjunctive", "third-person", "negative"])).toBe(true);
    expect(finds("fa", "بروید", "رفتن", ["imperative", "plural"])).toBe(true);
  });

  it("trennt angehängte Teile vom Nomen", () => {
    expect(finds("fa", "کتاب‌ها", "کتاب", ["plural"])).toBe(true);
    expect(finds("fa", "خط‌های", "خط", ["plural", "ezafe"])).toBe(true);
    expect(finds("fa", "خانه‌ی", "خانه", ["ezafe"])).toBe(true);
    expect(finds("fa", "چشمش", "چشم", ["possessive"])).toBe(true);
    expect(finds("fa", "کمتر", "کم", ["comparative"])).toBe(true);
    expect(finds("fa", "پاتر", "پا", ["comparative"])).toBe(false);
  });

  it("erkennt Ezafe über dem ه und angehängtes „ist“ nach د", () => {
    expect(finds("fa", "خانۀ", "خانه", ["ezafe"])).toBe(true);
    expect(finds("fa", "خانهء", "خانه", ["ezafe"])).toBe(true);
    expect(finds("fa", "سفیده", "سفید", ["informal"])).toBe(true);
    // Halbabstand nach dem ه: „eine Tüte“, nicht die Mehrzahl von کیس.
    expect(finds("fa", "کیسه‌ای", "کیسه", ["indefinite"])).toBe(true);
    expect(finds("fa", "کیسه‌ای", "کیس", ["plural"])).toBe(false);
  });

  it("nennt Lesarten für typische Lesefehler", () => {
    const readings = (w: string) => persianReadings(w).map((r) => r.parts.join(" "));
    expect(readings("ستگ")).toContain("سنگ");
    expect(readings("اسمان")).toContain("آسمان");
    expect(readings("درباغ")).toContain("در باغ");
    // Nach verbundenen Buchstaben wäre die Lücke im Bild sichtbar: dort wird nicht getrennt.
    expect(readings("سیبخوب")).not.toContain("سیب خوب");
    expect(readings("سیب‌خوب")).toContain("سیب خوب");
    expect(readings("سیب")).not.toContain("سیب");
    expect(readings("سی")).toEqual([]);
  });

  it("zählt den Halbabstand nicht als Worttrennung", () => {
    expect(textTokens("fa", "آن‌ها می‌روند.")).toEqual(["آن‌ها", "می‌روند"]);
  });
});

describe("Spanisch, Deutsch, Englisch, Japanisch", () => {
  it("findet häufige Formen", () => {
    expect(finds("es", "hablamos", "hablar", ["first-person", "plural"])).toBe(true);
    expect(finds("es", "tengo", "tener", ["present"])).toBe(true);
    expect(finds("es", "dámelo", "dar", ["imperative"])).toBe(true);
    expect(finds("es", "canciones", "canción", ["plural"])).toBe(true);
    expect(finds("de", "gegessen", "essen", ["participle"])).toBe(true);
    expect(finds("de", "Häuser", "Haus", ["plural"])).toBe(true);
    expect(finds("de", "abgefahren", "abfahren", ["participle"])).toBe(true);
    expect(finds("en", "went", "go", ["past"])).toBe(true);
    expect(finds("en", "stopped", "stop", ["past"])).toBe(true);
    expect(finds("en", "cities", "city", ["plural"])).toBe(true);
    expect(finds("ja", "食べました", "食べる", ["past", "polite"])).toBe(true);
    expect(finds("ja", "高くない", "高い", ["negative"])).toBe(true);
  });

  it("bildet japanische Formen nur mit bekannter Beugungsklasse", () => {
    const made = GRAMMAR.ja.generate!("書く", { pos: "verb", reading: "かく", inflection: "v5k" });
    expect(made.map((f) => f.form)).toContain("書いて");
    expect(GRAMMAR.ja.generate!("書く", { pos: "verb", reading: "かく", inflection: null })).toEqual([]);
  });
});
