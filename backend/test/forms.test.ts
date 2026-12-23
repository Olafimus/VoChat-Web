import { describe, expect, it } from "vitest";
import type { Db } from "../src/db/index.js";
import { browseLexemes, lexemeDetail, searchLexemes } from "../src/dictionary.js";
import { addInflection, formMatchesScript } from "../src/importers/common.js";
import { linkBaseForms } from "../src/importers/forms.js";
import { importSupplement } from "../src/importers/supplement.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

const baseOf = async (db: Db, id: number) => (await db.get<{ base_id: number | null; base_label: string | null }>("SELECT base_id, base_label FROM lexemes WHERE id = ?", [id]))!;

async function persianFixture() {
  const db = await testDb();
  const kardan = await addLexeme(db, { lang: "fa", lemma: "کردن", pos: "verb", rank: 20 });
  await addGloss(db, kardan, "de", "machen");
  await addGloss(db, kardan, "en", "to do, to make");
  const kanam = await addLexeme(db, { lang: "fa", lemma: "کنم", pos: "verb" });
  await addGloss(db, kanam, "en", "first-person singular present subjunctive of کردن");
  const kard = await addLexeme(db, { lang: "fa", lemma: "کرد", pos: "verb" });
  await addGloss(db, kard, "en", "past stem of کردن");
  return { db, kardan, kanam, kard };
}

describe("Wortformen unter dem Grundwort", () => {
  it("links reference entries to their base with a German label (via the supplement run, which derives German first)", async () => {
    const { db, kardan, kanam, kard } = await persianFixture();
    const r = await importSupplement(db, { lang: "fa", file: "t", text: "" });
    expect(r.linked).toBe(2);
    expect(await baseOf(db, kanam)).toEqual({ base_id: kardan, base_label: "1. Person Singular Präsens Konjunktiv" });
    expect(await baseOf(db, kard)).toEqual({ base_id: kardan, base_label: "Präteritumstamm" });
    expect((await baseOf(db, kardan)).base_id).toBeNull();
  });

  it("links sense-less forms through the inflection table of the base word and labels them from the tags", async () => {
    const db = await testDb();
    const raftan = await addLexeme(db, { lang: "fa", lemma: "رفتن", pos: "verb", rank: 50 });
    await addGloss(db, raftan, "de", "gehen");
    await addInflection(db, raftan, "fa", "رفتم", ["first-person", "singular", "past"], 0, "test");
    const raftam = await addLexeme(db, { lang: "fa", lemma: "رفتم" });
    const other = await addLexeme(db, { lang: "fa", lemma: "نارفته" }); // keine Form von irgendwas
    expect(await linkBaseForms(db, "fa")).toBe(1);
    const link = await baseOf(db, raftam);
    expect(link.base_id).toBe(raftan);
    expect(link.base_label).toContain("Präteritum");
    expect((await baseOf(db, other)).base_id).toBeNull();
  });

  it("is idempotent, never links to itself and never builds chains", async () => {
    const db = await testDb();
    const a = await addLexeme(db, { lang: "fa", lemma: "کتاب", pos: "noun" });
    await addGloss(db, a, "de", "Buch");
    const b = await addLexeme(db, { lang: "fa", lemma: "کتابها", pos: "noun" });
    await addGloss(db, b, "en", "plural of کتاب");
    const c = await addLexeme(db, { lang: "fa", lemma: "کتابهای", pos: "noun" });
    await addGloss(db, c, "en", "ezafe form of کتابها");
    const self = await addLexeme(db, { lang: "fa", lemma: "خود", pos: "pron" });
    await addGloss(db, self, "en", "plural of خود");

    const first = await linkBaseForms(db, "fa");
    expect(first).toBe(2);
    expect(await linkBaseForms(db, "fa")).toBe(first);
    expect((await baseOf(db, b)).base_id).toBe(a);
    expect(await baseOf(db, c)).toEqual({ base_id: a, base_label: "Ezāfe-Form" }); // Kette aufgelöst
    expect((await baseOf(db, self)).base_id).toBeNull();

    // Bekommt das Wort später eine eigene Bedeutung, bleibt es verlinkt, gilt aber als Homograph (sichtbar).
    await addGloss(db, b, "de", "Bücher", 5);
    await linkBaseForms(db, "fa");
    const mixed = (await db.get<{ base_id: number; base_own: number }>("SELECT base_id, base_own FROM lexemes WHERE id = ?", [b]))!;
    expect([Number(mixed.base_id), Number(mixed.base_own)]).toEqual([a, 1]);
  });

  it("collapses forms in browse and search: the base is found by its meaning and by any form, the forms are not listed", async () => {
    const { db, kardan, kanam } = await persianFixture();
    await importSupplement(db, { lang: "fa", file: "t", text: "" });
    const list = async (q: string) => (await browseLexemes(db, { lang: "fa", nativeLang: "de", q, limit: 50, offset: 0 })).items.map((i) => i.lemma);

    expect(await list("machen")).toEqual(["کردن"]);
    expect(await list("کنم")).toEqual(["کردن"]);
    expect(await list("")).toEqual(["کردن"]);
    expect((await browseLexemes(db, { lang: "fa", nativeLang: "de", limit: 50, offset: 0 })).total).toBe(1);

    const found = await searchLexemes(db, { lang: "fa", q: "کنم", nativeLang: "de", limit: 10 });
    expect(found.map((f) => f.id)).toEqual([kardan]);
    expect((await searchLexemes(db, { lang: "fa", q: "machen", nativeLang: "de", limit: 10 })).map((f) => f.id)).toEqual([]); // Suche läuft über Wortschlüssel, nicht Bedeutung
    expect(kanam).toBeGreaterThan(0);
  });

  it("shows the base and its forms in the detail views", async () => {
    const { db, kardan, kanam, kard } = await persianFixture();
    await importSupplement(db, { lang: "fa", file: "t", text: "" });
    const base = await lexemeDetail(db, kardan, "de");
    expect(base?.formOf ?? null).toBeNull();
    expect(base?.formLexemes?.map((f) => [f.lexemeId, f.form, f.label]).sort()).toEqual(
      [
        [kanam, "کنم", "1. Person Singular Präsens Konjunktiv"],
        [kard, "کرد", "Präteritumstamm"],
      ].sort(),
    );
    const form = await lexemeDetail(db, kanam, "de");
    expect(form?.formOf).toEqual({ lexemeId: kardan, lemma: "کردن", romanization: null, gloss: "machen", label: "1. Person Singular Präsens Konjunktiv" });
    // Die Detailansicht einer Form zeigt die Formen des Roots (inkl. sich selbst).
    expect(form?.formLexemes?.map((f) => f.lexemeId).sort()).toEqual([kanam, kard].sort());
  });

  it("collapses a form that also has its own meaning when the root has that meaning too; keeps real homographs visible", async () => {
    const { db, kardan } = await persianFixture();
    await addGloss(db, kardan, "de", "tun", 1);
    const kon = await addLexeme(db, { lang: "fa", lemma: "کن", pos: "verb" });
    await addGloss(db, kon, "de", "machen (Imperativ)"); // Klammerzusatz zählt nicht
    await addGloss(db, kon, "en", "present stem form of کردن (kardan)");
    const homo = await addLexeme(db, { lang: "fa", lemma: "کنه", pos: "verb" });
    await addGloss(db, homo, "de", "Zecke");
    await addGloss(db, homo, "en", "third-person singular aorist indicative of کردن");
    await importSupplement(db, { lang: "fa", file: "t", text: "" });
    const own = async (id: number) => Number((await db.get<{ base_own: number }>("SELECT base_own FROM lexemes WHERE id = ?", [id]))!.base_own);
    expect((await baseOf(db, kon)).base_id).toBe(kardan);
    expect(await own(kon)).toBe(0);
    expect((await baseOf(db, homo)).base_id).toBe(kardan);
    expect(await own(homo)).toBe(1);
    const list = (await browseLexemes(db, { lang: "fa", nativeLang: "de", limit: 50, offset: 0 })).items.map((i) => i.lemma).sort();
    expect(list).toEqual(["کردن", "کنه"].sort());
    expect((await lexemeDetail(db, homo, "de"))?.formOf?.lexemeId).toBe(kardan);
  });

  it("distinguishes inflections, variants and non-forms when linking", async () => {
    const db = await testDb();
    const root = await addLexeme(db, { lang: "fa", lemma: "خیار", pos: "noun" });
    await addGloss(db, root, "de", "Gurke");
    const mk = async (lemma: string, en: string, de?: string) => {
      const id = await addLexeme(db, { lang: "fa", lemma, pos: "noun" });
      await addGloss(db, id, "en", en);
      if (de) await addGloss(db, id, "de", de, 1);
      return id;
    };
    const synonym = await mk("بطن", "synonym of خیار");
    const dialectOwn = await mk("خیر", "dialectal form of خیار", "das Gute");
    const variant = await mk("خیارر", "alternative form of خیار");
    const pluralOwn = await mk("خیارها", "plural of خیار", "Gurkenfelder");
    await linkBaseForms(db, "fa");
    const row = async (id: number) => (await db.get<{ base_id: number | null; base_own: number }>("SELECT base_id, base_own FROM lexemes WHERE id = ?", [id]))!;
    expect((await row(synonym)).base_id).toBeNull();
    expect((await row(dialectOwn)).base_id).toBeNull();
    expect(Number((await row(variant)).base_id)).toBe(root);
    expect(Number((await row(variant)).base_own)).toBe(0);
    expect([Number((await row(pluralOwn)).base_id), Number((await row(pluralOwn)).base_own)]).toEqual([root, 1]);
    const d = await lexemeDetail(db, pluralOwn, "de");
    expect(d?.formOf?.lexemeId).toBe(root);
    expect((d as { formOwn?: boolean }).formOwn).toBe(true);
  });

  it("drops forms in a foreign script", async () => {
    const db = await testDb();
    const kardan = await addLexeme(db, { lang: "fa", lemma: "کردن", pos: "verb" });
    await addGloss(db, kardan, "de", "machen");
    await addInflection(db, kardan, "fa", "کن", ["second-person", "singular", "imperative"], 0, "test");
    await addInflection(db, kardan, "fa", "кун", ["second-person", "singular", "imperative"], 1, "test");
    expect((await lexemeDetail(db, kardan, "de"))?.forms?.map((f) => f.form)).toEqual(["کن"]);
    expect(formMatchesScript("fa", "кун")).toBe(false);
    expect(formMatchesScript("ja", "食べる")).toBe(true);
    expect(formMatchesScript("de", "gehen")).toBe(true);
    expect(formMatchesScript("de", "кун")).toBe(false);
  });
});
