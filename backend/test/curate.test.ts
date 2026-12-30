import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/index.js";
import { cleanLemmaFa, curateDictionary } from "../src/importers/curate.js";
import { normalizeRomanizationFa } from "../src/importers/romanization-fa.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

let db: Db;
beforeEach(async () => {
  db = await testDb();
});
afterEach(() => db.close());

const glosses = async (id: number) => (await db.all<{ gloss: string }>("SELECT gloss FROM senses WHERE lexeme_id = ? AND gloss_lang = 'de' AND hidden = 0 ORDER BY position, id", [id])).map((r) => r.gloss);
const WORDS = ["متر|metr|Meter|metre", "کجا|kojā|wo, wohin|where", "کتاب|ketāb|Buch|book"];
const run = (corrections: object[] = []) => curateDictionary(db, { lang: "fa", corrections: corrections.map((c) => JSON.stringify(c)).join("\n"), file: "test", words: WORDS });

describe("normalizeRomanizationFa", () => {
  it.each([
    ["کتاب", "ketâb", "ketāb"],
    ["جوان", "ğavân", "javān"],
    ["خواننده", "(transliteration needed)", null],
    ["دوباره", "dobāre!", "dobāre"],
  ])("%s: %s → %s", (lemma, from, to) => expect(normalizeRomanizationFa(lemma, from)).toBe(to));
});

describe("cleanLemmaFa", () => {
  it.each([
    ["قرار, وقت ملاقات", "قرار"],
    ["گورخر افریقایی / گورخر", "گورخر افریقایی"],
    ["šekar", null],
    ["قرص X", "قرص X"],
    ["آب", "آب"],
  ])("%s → %s", (from, to) => expect(cleanLemmaFa(from)).toBe(to));
});

describe("curateDictionary", () => {
  it("applies corrections, puts the path meaning first and is idempotent", async () => {
    const metr = await addLexeme(db, { lang: "fa", lemma: "متر", pos: "noun", romanization: "metr" });
    await addGloss(db, metr, "de", "Erbse");
    const where = await addLexeme(db, { lang: "fa", lemma: "کجا", pos: "adv", romanization: "kojâ" });
    await addGloss(db, where, "de", "wo");
    const because = await addLexeme(db, { lang: "fa", lemma: "کجا", pos: "conj", romanization: "kojâ" });
    await addGloss(db, because, "de", "weil");
    const adj = await addLexeme(db, { lang: "fa", lemma: "برجسته", pos: "verb" });
    await addGloss(db, adj, "de", "herausragend");

    const first = await run([{ lemma: "متر", drop: ["Erbse"], main: "Meter" }, { lemma: "برجسته", pos: "verb", setPos: "adj" }, { lemma: "gibt es nicht", drop: ["x"] }]);
    expect(first.unmatched).toEqual(["gibt es nicht"]);
    expect(await glosses(metr)).toEqual(["Meter"]);
    expect((await glosses(where))[0]).toMatch(/^wo\b/);
    expect(await glosses(because)).toEqual(["weil"]);
    expect(await db.get("SELECT romanization FROM lexemes WHERE id = ?", [where])).toEqual({ romanization: "kojā" });
    expect(await db.get("SELECT pos FROM lexemes WHERE id = ?", [adj])).toEqual({ pos: "adj" });
    expect(first.created).toBe(1); // fehlendes Lernpfad-Wort: کتاب

    const all = () => db.all("SELECT lexeme_id, position, gloss FROM senses ORDER BY lexeme_id, gloss_lang, position, id");
    const before = await all();
    expect(await run()).toMatchObject({ created: 0, romanizations: 0, merged: 0 });
    expect(await all()).toEqual(before);
  });

  it("does not touch entries edited by people", async () => {
    const id = await addLexeme(db, { lang: "fa", lemma: "متر", pos: "noun", romanization: "mêtr" });
    await db.run("INSERT INTO senses (lexeme_id, position, gloss_lang, gloss, source) VALUES (?, 0, 'de', 'Metermaß', 'expert:1')", [id]);
    await run([{ lemma: "متر", drop: ["*"], main: "Meter" }]);
    expect(await glosses(id)).toEqual(["Metermaß"]);
    expect(await db.get("SELECT romanization FROM lexemes WHERE id = ?", [id])).toEqual({ romanization: "mêtr" });
  });
});
