import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "../src/db/index.js";
import { COURSE_SOURCE, courseLemmas, importCourse, readCourseFiles } from "../src/importers/course.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

let tmp: string;
beforeEach(() => (tmp = mkdtempSync(join(tmpdir(), "vochat-course-"))));
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const write = (path: string, data: unknown) => {
  mkdirSync(join(tmp, path, ".."), { recursive: true });
  writeFileSync(join(tmp, path), JSON.stringify(data));
};
const files = () => {
  write("paths/de/a1.json", {
    level: "A1",
    units: [{ words: [{ lemma: "Tisch", pos: "noun", gender: "m", gloss: { en: "table", fa: "میز" }, example: { text: "Der Tisch ist klein.", en: "The table is small.", fa: "میز کوچک است." } }] }],
  });
  write("paths/ja/n5.json", { level: "A1", units: [{ words: [{ lemma: "猫", reading: "ねこ", pos: "noun", gloss: { de: "Katze", en: "cat" } }] }] });
  write("paths/fa/a1.json", { level: "A1", units: [{ words: ["شیر|šir|Milch"] }] });
  write("examples/fa.json", { "شیر": [{ text: "شیر سرد است.", de: "Die Milch ist kalt.", en: "The milk is cold." }] });
  write("levels/ja.json", { levels: [{ id: "jlpt-n3", words: ["犬|いぬ|dog", "これ||this"] }] });
  write("themes.json", [
    { words: [{ pos: "verb", de: { lemma: "bügeln", cefr: "B1" }, en: { lemma: "to iron", cefr: "B1" }, fa: { lemma: "اتو کردن", reading: "otu kardan", cefr: "B1" } }] },
  ]);
  return readCourseFiles(tmp, join(tmp, "themes.json"));
};

const senses = async (db: Db, id: number) =>
  (await db.all<{ gloss_lang: string; gloss: string; source: string }>("SELECT gloss_lang, gloss, source FROM senses WHERE lexeme_id = ? ORDER BY gloss_lang, position, id", [id])).map(
    (r) => `${r.gloss_lang}:${r.gloss} [${r.source}]`,
  );
const lexeme = (db: Db, lang: string, lemma: string) =>
  db.get<{ id: number; cefr: string | null; gender: string | null; romanization: string | null; pos: string }>(
    "SELECT id, cefr, gender, romanization, pos FROM lexemes WHERE lang = ? AND lemma = ?",
    [lang, lemma],
  );

describe("course", () => {
  it("reads the content files and collects the lemmas", () => {
    expect([...courseLemmas(files(), "de")]).toEqual(["Tisch", "bügeln"]);
  });

  it("puts course meanings first, adds examples and level, idempotently", async () => {
    const db = await testDb();
    const tisch = await addLexeme(db, { lang: "de", lemma: "Tisch", pos: "noun", cefr: "B2" });
    await addGloss(db, tisch, "en", "desk", 0);
    await addGloss(db, tisch, "en", "table", 1);
    const data = files();
    for (let i = 0; i < 2; i++) await importCourse(db, { files: data, file: "t" });

    expect(await senses(db, tisch)).toEqual([`en:table [${COURSE_SOURCE}]`, "en:desk [test]", `fa:میز [${COURSE_SOURCE}]`]);
    expect(await lexeme(db, "de", "Tisch")).toMatchObject({ id: tisch, cefr: "A1", gender: "m" });
    const examples = await db.all<{ translation_lang: string }>("SELECT translation_lang FROM examples WHERE lexeme_id = ? ORDER BY translation_lang", [tisch]);
    expect(examples.map((e) => e.translation_lang)).toEqual(["en", "fa"]);
    expect(await lexeme(db, "ja", "猫")).toMatchObject({ romanization: "ねこ", cefr: "A1" });
  });

  it("hängt persische Sätze an das Wort mit der passenden Lesung, nicht an ein gleich geschriebenes", async () => {
    const db = await testDb();
    const milk = await addLexeme(db, { lang: "fa", lemma: "شیر", pos: "noun", romanization: "šir" });
    const other = await addLexeme(db, { lang: "fa", lemma: "شیر", pos: "verb", romanization: "šer" });
    for (let i = 0; i < 2; i++) await importCourse(db, { files: files(), file: "t" });
    const rows = await db.all<{ lexeme_id: number; translation: string }>("SELECT lexeme_id, translation FROM examples WHERE lexeme_id IN (?, ?) ORDER BY id", [milk, other]);
    expect(rows.map((r) => [Number(r.lexeme_id), r.translation])).toEqual([[milk, "Die Milch ist kalt."], [milk, "The milk is cold."]]);
  });

  it("creates theme words per language and links their meanings", async () => {
    const db = await testDb();
    const iron = await addLexeme(db, { lang: "en", lemma: "iron", pos: "verb" });
    await addGloss(db, iron, "de", "plätten", 0);
    await importCourse(db, { files: files(), file: "t" });

    expect(await senses(db, iron)).toEqual(["de:plätten [test]", `de:bügeln [${COURSE_SOURCE}]`, `fa:اتو کردن [${COURSE_SOURCE}]`]);
    const de = (await lexeme(db, "de", "bügeln"))!;
    expect(de).toMatchObject({ pos: "verb", cefr: "B1" });
    expect(await senses(db, Number(de.id))).toEqual([`en:to iron [${COURSE_SOURCE}]`, `fa:اتو کردن [${COURSE_SOURCE}]`]);
    expect(await lexeme(db, "fa", "اتو کردن")).toMatchObject({ romanization: "otu kardan" });
  });

  it("sets JLPT levels only for unambiguous matches and never touches words people reviewed", async () => {
    const db = await testDb();
    const dog = await addLexeme(db, { lang: "ja", lemma: "犬", pos: "noun", romanization: "いぬ" });
    const tisch = await addLexeme(db, { lang: "de", lemma: "Tisch", pos: "noun" });
    await addGloss(db, tisch, "en", "desk");
    await db.run("INSERT INTO entry_reviews (lexeme_id, gloss_lang, status, reviewed_at) VALUES (?, 'en', 'approved', 1)", [tisch]);
    await importCourse(db, { files: files(), file: "t" });
    expect((await db.get<{ cefr: string }>("SELECT cefr FROM lexemes WHERE id = ?", [dog]))!.cefr).toBe("B1");
    expect((await senses(db, tisch)).filter((s) => s.startsWith("en:"))).toEqual(["en:desk [test]"]);
    expect((await lexeme(db, "de", "Tisch"))!.cefr).toBeNull();
  });
});

describe("echte Kursdateien", () => {
  it("lassen sich vollständig lesen", () => {
    const real = readCourseFiles("reference", "data/seeds/themes.json");
    expect(real.paths.de.length).toBeGreaterThan(5000);
    expect(real.paths.ja.length).toBeGreaterThan(6000);
    expect(real.faLevels.length).toBeGreaterThan(500);
  });
});
