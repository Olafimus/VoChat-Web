import { describe, expect, it } from "vitest";
import { cardSchema, collectionSchema, registerSchema } from "../src/index.js";

describe("schemas", () => {
  it("rejects unknown languages on registration", () => {
    const result = registerSchema.safeParse({
      email: "a@b.de",
      password: "longenough",
      name: "Olaf",
      nativeLang: "xx",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a well-formed card", () => {
    const card = {
      id: "0123456789abcdef",
      lang: "fa",
      lemma: "آب",
      lexemeId: null,
      gloss: "Wasser",
      note: "",
      cefr: "A1",
      status: "new",
      ease: 2.5,
      intervalDays: 0,
      dueAt: 0,
      reps: 0,
      lapses: 0,
      createdAt: 1,
      updatedAt: 1,
      deleted: false,
    };
    expect(cardSchema.safeParse(card).success).toBe(true);
  });
  const baseCard = {
    id: "0123456789abcdef",
    lang: "fa",
    lemma: "آب",
    lexemeId: null,
    gloss: "Wasser",
    note: "",
    cefr: "A1",
    status: "new",
    ease: 2.5,
    intervalDays: 0,
    dueAt: 0,
    reps: 0,
    lapses: 0,
    createdAt: 1,
    updatedAt: 1,
    deleted: false,
  };

  it("defaults introducedAt of old cards to null", () => {
    expect(cardSchema.parse(baseCard).introducedAt).toBeNull();
    expect(cardSchema.parse({ ...baseCard, introducedAt: 5 }).introducedAt).toBe(5);
  });

  it("defaults the gloss language of old cards to null and keeps a given one", () => {
    expect(cardSchema.parse(baseCard).glossLang).toBeNull();
    expect(cardSchema.parse({ ...baseCard, glossLang: "en" }).glossLang).toBe("en");
    expect(cardSchema.safeParse({ ...baseCard, glossLang: "xx" }).success).toBe(false);
  });

  it("accepts pending updates with and without a gloss language", () => {
    const fields = { gloss: { from: "water", to: "Wasser" } };
    expect(cardSchema.parse({ ...baseCard, pendingUpdate: { fields, at: 1 } }).pendingUpdate?.glossLang).toBeUndefined();
    expect(cardSchema.parse({ ...baseCard, pendingUpdate: { fields, at: 1, glossLang: "de" } }).pendingUpdate?.glossLang).toBe("de");
  });

  it("defaults the gloss language of old collections and items to null", () => {
    const coll = {
      id: "0123456789abcdef",
      kind: "media",
      mediaType: "song",
      title: "Lied",
      description: "",
      lang: "ja",
      level: null,
      visibility: "private",
      ownerName: "x",
      items: [{ lemma: "水", lang: "ja", lexemeId: null, gloss: "Wasser", cefr: null }],
      createdAt: 1,
      updatedAt: 1,
      deleted: false,
    };
    const parsed = collectionSchema.parse(coll);
    expect(parsed.glossLang).toBeNull();
    expect(parsed.items[0].glossLang).toBeNull();
    expect(collectionSchema.parse({ ...coll, glossLang: "de" }).glossLang).toBe("de");
  });
});
