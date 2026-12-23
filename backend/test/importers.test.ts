import { describe, expect, it } from "vitest";
import { lemmaKey } from "@vochat/shared";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { jsonlLines } from "../src/seeds/dictionary.js";
import { importWiktionaryTranslations } from "../src/importers/wiktionary-translations.js";
import type { Db } from "../src/db/index.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";
import { addSense, parseCsv } from "../src/importers/common.js";
import { importFreedict } from "../src/importers/freedict.js";
import { importFrequency } from "../src/importers/frequency.js";
import { importJmdict, jmdictHeadword, jmdictPos } from "../src/importers/jmdict.js";
import { importKaikki } from "../src/importers/kaikki.js";
import { commonsMp3, parseCommonsFile } from "../src/importers/commons.js";
import { importWordhoard } from "../src/importers/wordhoard.js";
import { importLegacyFaDe } from "../src/importers/legacy-fa-de.js";
import { extractWords, lexemeDetail } from "../src/dictionary.js";

describe("parseCsv", () => {
  it("handles quoted fields with commas and escaped quotes", async () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\n')).toEqual([
      ["a", "b"],
      ["x, y", 'say "hi"'],
    ]);
  });
});

describe("jmdict", () => {
  const word = (over: object = {}) => ({
    id: "1",
    kanji: [{ common: true, text: "食べる", tags: [] }],
    kana: [{ common: true, text: "たべる", tags: [], appliesToKanji: ["*"] }],
    sense: [{ partOfSpeech: ["v1", "vt"], misc: [], gloss: [{ lang: "eng", text: "to eat" }] }],
    ...over,
  });
  const file = (dictDate: string) => JSON.stringify({ version: "3", dictDate, tags: {}, words: [word()] });

  it("maps part of speech and picks lemma and reading", () => {
    expect(jmdictPos(["v5r", "vt"])).toBe("verb");
    expect(jmdictPos(["adj-i"])).toBe("adjective");
    expect(jmdictHeadword(word() as never)).toEqual({ lemma: "食べる", alt: "たべる", reading: "たべる", variants: ["たべる"] });
    const uk = word({ sense: [{ partOfSpeech: ["n"], misc: ["uk"], gloss: [] }] });
    expect(jmdictHeadword(uk as never)?.lemma).toBe("たべる");
  });

  it("puts a second file with fewer senses on the same lexeme, even if only the first file marks it usually-kana", async () => {
    const db = await testDb();
    const sense = (misc: string[], pos: string, text: string, lang: string) => ({ partOfSpeech: [pos], misc, gloss: [{ lang, text }] });
    const eng = word({ sense: [sense(["uk"], "n", "dog", "eng"), sense([], "n-suf", "x", "eng")] });
    const ger = word({ sense: [sense([], "n-suf", "x", "ger"), sense([], "n", "Hund", "ger")] });
    const pack = (w: object) => JSON.stringify({ version: "3", dictDate: "2026-10-26", tags: {}, words: [w] });
    await importJmdict(db, { json: pack(eng), kind: "glosses" });
    await importJmdict(db, { json: pack(ger), kind: "glosses" });
    const n = (await db.get("SELECT COUNT(*) AS n FROM lexemes WHERE lang = 'ja'")) as { n: number };
    expect(n.n).toBe(1);
  });

  it("imports glosses, skips the same or an older version, replaces with a newer one", async () => {
    const db = await testDb();
    expect((await importJmdict(db, { json: file("2026-10-26"), kind: "glosses" })).rows).toBe(1);
    expect((await importJmdict(db, { json: file("2026-10-26"), kind: "glosses" })).skipped).toBe(true);
    expect((await importJmdict(db, { json: file("2016-02-26"), kind: "glosses" })).skipped).toBe(true);
    expect((await importJmdict(db, { json: file("2027-01-01"), kind: "glosses" })).skipped).toBe(false);
    const row = (await db.get("SELECT l.romanization, COUNT(s.id) AS n FROM lexemes l JOIN senses s ON s.lexeme_id = l.id WHERE l.lemma = '食べる' GROUP BY l.romanization")) as {
      romanization: string;
      n: number;
    };
    expect(row).toMatchObject({ romanization: "たべる", n: 1 });
  });
});

describe("importers", () => {
  it("legacy fa-de: drops example sentences as glosses and keeps the sentence as example", async () => {
    const db = await testDb();
    const hint = (voc: string, trans: string) => ({ voc, trans: [trans] });
    const items = [
      { vocab: ["را"], vocLanguage: "Farsi", translation: ["er hat das Auto verkauft"], hints: [hint("اتومبیل را فروخت [otomobil rā foruxt]", "er hat das Auto verkauft")] },
      { vocab: ["خانه"], vocLanguage: "Farsi", translation: ["Haus", "sie ist zu Hause"], hints: [hint("او در خانه است", "sie ist zu Hause")] },
      { vocab: ["جناب"], vocLanguage: "Farsi", translation: ["sehr geehrter Herr ..."], hints: [hint("جناب آقای...", "sehr geehrter Herr ...")] },
    ];
    await importLegacyFaDe(db, "x.json", JSON.stringify(items));
    const glosses = async (lemma: string) =>
      (await db.all<{ gloss: string }>("SELECT s.gloss FROM senses s JOIN lexemes l ON l.id = s.lexeme_id WHERE l.lemma = ? ORDER BY s.position", [lemma])).map((r) => r.gloss);
    expect(await glosses("را")).toEqual(["Objektmarker (bestimmtes direktes Objekt)"]);
    expect(await glosses("خانه")).toEqual(["Haus"]);
    // Bliebe sonst nichts übrig, bleibt die Bedeutung aus der Quelle.
    expect(await glosses("جناب")).toEqual(["sehr geehrter Herr ..."]);
  });

  it("imports FreeDict TEI entries with translations", async () => {
    const db = await testDb();
    const xml = `<TEI><body><entry><form><orth>Alemania</orth></form><sense><cit type="trans"><quote>Germany</quote></cit></sense></entry></body></TEI>`;
    expect(await importFreedict(db, { from: "es", to: "en", file: "t", xml })).toBe(1);
    const row = (await db.get("SELECT s.gloss, s.gloss_lang FROM lexemes l JOIN senses s ON s.lexeme_id = l.id WHERE l.lemma = 'Alemania'")) as {
      gloss: string;
      gloss_lang: string;
    };
    expect(row).toEqual({ gloss: "Germany", gloss_lang: "en" });
  });

  it("is idempotent for re-imported FreeDict data", async () => {
    const db = await testDb();
    const xml = `<TEI><entry><form><orth>casa</orth></form><sense><cit type="trans"><quote>house</quote></cit></sense></entry></TEI>`;
    await importFreedict(db, { from: "es", to: "en", file: "t", xml });
    await importFreedict(db, { from: "es", to: "en", file: "t", xml });
    const count = (await db.get("SELECT COUNT(*) AS n FROM senses")) as { n: number };
    expect(count.n).toBe(1);
  });

  it("imports kaikki JSONL with glosses, examples, gender and topics", async () => {
    const db = await testDb();
    const line = JSON.stringify({
      word: "Haus",
      lang_code: "de",
      pos: "noun",
      senses: [
        {
          glosses: ["house"],
          tags: ["neuter"],
          topics: ["architecture"],
          examples: [{ text: "Das Haus ist groß.", english: "The house is big." }],
        },
      ],
      translations: [{ lang_code: "es", word: "casa" }],
      sounds: [
        { ipa: "/haʊ̯s/" },
        { audio: "LL-Q188 (deu)-Jane-Haus.wav", ogg_url: "https://upload.wikimedia.org/a.ogg", mp3_url: "https://upload.wikimedia.org/a.mp3" },
        { audio: "x.ogg", ogg_url: "http://insecure.example/x.ogg" },
      ],
    });
    expect(await importKaikki(db, { lang: "de", glossLang: "en", file: "t", text: line })).toBe(1);
    const lex = (await db.get("SELECT id, gender FROM lexemes WHERE lemma = 'Haus'")) as { id: number; gender: string };
    expect(lex.gender).toBe("n");
    const ex = (await db.get("SELECT translation FROM examples WHERE lexeme_id = ?", [lex.id])) as { translation: string };
    expect(ex.translation).toBe("The house is big.");
    // Übersetzungen in andere Sprachen werden zu Bedeutungen in der jeweiligen Sprache
    const es = await db.all<{ gloss: string }>("SELECT gloss FROM senses WHERE lexeme_id = ? AND gloss_lang = 'es'", [lex.id]);
    expect(es.map((s) => s.gloss)).toEqual(["casa"]);
    const topic = (await db.get("SELECT c.name FROM lexeme_categories lc JOIN categories c ON c.id = lc.category_id WHERE lc.lexeme_id = ?", [lex.id])) as { name: string };
    expect(topic.name).toBe("architecture");
    expect(((await db.get("SELECT ipa FROM lexemes WHERE id = ?", [lex.id])) as { ipa: string }).ipa).toBe("/haʊ̯s/");
    const audio = await db.all<{ url: string; speaker: string }>("SELECT url, speaker FROM lexeme_audio WHERE lexeme_id = ?", [lex.id]);
    expect(audio).toEqual([{ url: "https://upload.wikimedia.org/a.mp3", speaker: "Jane" }]);
  });

  it("keeps inflected forms with grammar tags from wordhoard and still finds the lemma from a form", async () => {
    const db = await testDb();
    const csv = "lemma,pos,gender,frequency_rank,frequency_count,cefr_estimate,notes,forms\nsehen,VERB,,90,1,A1,,sieht:pres.3sg;sah:past.1sg;gesehen:part.perf;Seher:surface\n";
    expect(await importWordhoard(db, "de", csv, "t")).toBe(1);
    const lex = (await db.get("SELECT id FROM lexemes WHERE lemma = 'sehen'")) as { id: number };
    const detail = (await lexemeDetail(db, Number(lex.id), "de"))!;
    expect(detail.forms).toEqual([
      { form: "sieht", tags: ["present", "third-person", "singular"] },
      { form: "sah", tags: ["past", "first-person", "singular"] },
      { form: "gesehen", tags: ["perfect", "participle"] },
      { form: "Seher", tags: [] },
    ]);
    // Suche über gebeugte Formen (Wortschlüssel) funktioniert weiter
    const found = await extractWords(db, "de", "Er SAH es.", "de");
    expect(JSON.stringify(found)).toContain("sehen");
    // erneuter Import: keine Duplikate
    await importWordhoard(db, "de", csv, "t");
    expect(((await db.get("SELECT COUNT(*) AS n FROM lexeme_inflections")) as { n: number }).n).toBe(4);
  });

  it("imports kaikki forms and relations, linking targets that exist in the dictionary", async () => {
    const db = await testDb();
    const lines = [
      { word: "schnell", lang_code: "de", pos: "adj", senses: [{ glosses: ["fast"], synonyms: [{ word: "rasch" }] }], antonyms: [{ word: "langsam" }], forms: [{ form: "schneller", tags: ["comparative"] }, { form: "am schnellsten", tags: ["superlative"] }, { form: "x", tags: ["table-tags"] }], synonyms: [{ word: "Schnell" }, { word: "rasch" }] },
      { word: "langsam", lang_code: "de", pos: "adj", senses: [{ glosses: ["slow"] }] },
    ].map((l) => JSON.stringify(l)).join("\n");
    await importKaikki(db, { lang: "de", glossLang: "en", file: "t", text: lines });
    const id = Number(((await db.get("SELECT id FROM lexemes WHERE lemma = 'schnell'")) as { id: number }).id);
    const slow = Number(((await db.get("SELECT id FROM lexemes WHERE lemma = 'langsam'")) as { id: number }).id);
    const detail = (await lexemeDetail(db, id, "de"))!;
    expect(detail.forms).toEqual([
      { form: "schneller", tags: ["comparative"] },
      { form: "am schnellsten", tags: ["superlative"] },
    ]);
    // Synonym „Schnell“ hat denselben Wortschlüssel wie das Wort selbst und wird übersprungen; „rasch“ nur einmal
    expect(detail.relations).toEqual([
      { kind: "antonym", lemma: "langsam", lexemeId: slow },
      { kind: "synonym", lemma: "rasch", lexemeId: null },
    ]);
    // erneuter Import ersetzt statt zu verdoppeln
    await importKaikki(db, { lang: "de", glossLang: "en", file: "t", text: lines });
    expect(((await db.get("SELECT COUNT(*) AS n FROM lexeme_relations")) as { n: number }).n).toBe(2);
  });

  it("does not duplicate kaikki translations that match an existing sense, case-insensitively", async () => {
    const db = await testDb();
    const text = JSON.stringify({
      word: "Haus",
      lang_code: "de",
      pos: "noun",
      senses: [{ glosses: ["House"] }],
      translations: [{ lang_code: "en", word: "house" }, { lang_code: "es", word: "casa" }, { lang_code: "de", word: "Haus" }],
    });
    await importKaikki(db, { lang: "de", glossLang: "en", file: "t", text });
    const rows = await db.all<{ gloss_lang: string; gloss: string }>("SELECT gloss_lang, gloss FROM senses ORDER BY gloss_lang");
    expect(rows).toEqual([{ gloss_lang: "en", gloss: "House" }, { gloss_lang: "es", gloss: "casa" }]);
    // erneuter Import bleibt idempotent
    await importKaikki(db, { lang: "de", glossLang: "en", file: "t", text });
    expect(((await db.get("SELECT COUNT(*) AS n FROM senses")) as { n: number }).n).toBe(2);
  });

  it("addSense never creates an exact duplicate but may add other languages and hidden ones again", async () => {
    const db = await testDb();
    const id = await addLexeme(db, { lang: "es", lemma: "casa" });
    const first = await addSense(db, id, "en", "  house ", "a");
    expect(await addSense(db, id, "en", "House", "b")).toBe(first);
    expect(await addSense(db, id, "en", "", "b")).toBeNull();
    const de = await addSense(db, id, "de", "House", "b");
    expect(de).not.toBe(first);
    await db.run("UPDATE senses SET hidden = 1 WHERE id = ?", [first]);
    const again = await addSense(db, id, "en", "house", "c");
    expect(again).not.toBe(first);
    const rows = await db.all<{ gloss_lang: string; position: number; hidden: number }>("SELECT gloss_lang, position, hidden FROM senses WHERE gloss_lang = 'en' ORDER BY id");
    expect(rows.map((r) => [Number(r.position), Number(r.hidden)])).toEqual([[0, 1], [1, 0]]);
  });

  it("parses Lingua Libre file names and builds MP3 links", () => {
    expect(parseCommonsFile("File:LL-Q188 (deu)-Jane-essen.wav")).toEqual({ word: "essen", speaker: "Jane" });
    expect(parseCommonsFile("File:LL-Q9168 (fas)-Reza-آب.wav")).toEqual({ word: "آب", speaker: "Reza" });
    expect(parseCommonsFile("File:De-essen.ogg")).toBeNull();
    expect(commonsMp3("https://upload.wikimedia.org/wikipedia/commons/a/ab/LL-Q188_(deu)-Jane-essen.wav")).toBe(
      "https://upload.wikimedia.org/wikipedia/commons/transcoded/a/ab/LL-Q188_(deu)-Jane-essen.wav/LL-Q188_(deu)-Jane-essen.wav.mp3",
    );
  });

  it("attaches frequency ranks to existing lexemes regardless of case", async () => {
    const db = await testDb();
    await addLexeme(db, { lang: "de", lemma: "Haus", pos: "noun" });
    await importFrequency(db, "de", "der 100\nhaus 50\n", "t");
    const row = (await db.get("SELECT frequency_rank FROM lexemes WHERE lemma = 'Haus'")) as { frequency_rank: number };
    expect(row.frequency_rank).toBe(2);
    const total = (await db.get("SELECT COUNT(*) AS n FROM lexemes")) as { n: number };
    expect(Number(total.n)).toBe(1); // kein Duplikat "haus", und "der" wird nicht neu angelegt
  });

  it("gives the rank of a homograph to the dictionary entry, not to one only known from translation tables", async () => {
    const db = await testDb();
    const we = await addLexeme(db, { lang: "fa", lemma: "ما", pos: "pron" });
    const moo = await addLexeme(db, { lang: "fa", lemma: "ما", pos: "intj" });
    await db.run("INSERT INTO senses (lexeme_id, position, gloss_lang, gloss, source) VALUES (?, 0, 'en', 'we', 'kaikki:fa'), (?, 0, 'de', 'muh', 'wiktionary-de:fa-de')", [we, moo]);
    await importFrequency(db, "fa", "ما 100", "t");
    const ranks = await db.all<{ id: number; frequency_rank: number | null }>("SELECT id, frequency_rank FROM lexemes ORDER BY id");
    expect(ranks.map((r) => [Number(r.id), r.frequency_rank === null ? null : Number(r.frequency_rank)])).toEqual([[we, 1], [moo, null]]);
  });

  it("ranks lexemes through known forms, keeps the best rank and skips punctuation", async () => {
    const db = await testDb();
    const id = await addLexeme(db, { lang: "fa", lemma: "داشتن" });
    await db.run("INSERT INTO lexeme_forms (lexeme_id, lang, form_key) VALUES (?, 'fa', ?)", [id, lemmaKey("داره")]);
    await importFrequency(db, "fa", ["، 900", "داره 500", "داشتن 10"].join("\n"), "t");
    const row = (await db.get("SELECT frequency_rank FROM lexemes WHERE id = ?", [id])) as { frequency_rank: number };
    expect(Number(row.frequency_rank)).toBe(2);
    const total = (await db.get("SELECT COUNT(*) AS n FROM lexemes")) as { n: number };
    expect(Number(total.n)).toBe(1);
  });
});

describe("jsonlLines", () => {
  it("loses no lines when reading starts only after other awaited work", async () => {
    const dir = mkdtempSync(join(tmpdir(), "jsonl-"));
    const file = join(dir, "x.jsonl");
    writeFileSync(file, Array.from({ length: 5000 }, (_, i) => JSON.stringify({ i })).join("\n"));
    const lines = jsonlLines(file);
    await new Promise((r) => setTimeout(r, 50)); // wie clearSource vor der Schleife
    let n = 0;
    for await (const _ of lines) n++;
    expect(n).toBe(5000);
  });
});

describe("importWiktionaryTranslations", () => {
  const tr = (code: string, word: string, sense?: string) => ({ lang_code: code, word, ...(sense ? { sense } : {}) });
  const glossesOf = async (db: Db, lemma: string) =>
    (await db.all<{ gloss: string }>("SELECT s.gloss FROM senses s JOIN lexemes l ON l.id = s.lexeme_id WHERE l.lang = 'fa' AND l.lemma = ? AND s.gloss_lang = 'de' ORDER BY s.position", [lemma])).map((r) => r.gloss);

  it("pairs Persian and German only within the same sense of an English entry", async () => {
    const db = await testDb();
    await addLexeme(db, { lang: "fa", lemma: "آب" });
    const lines = [
      { word: "water", lang_code: "en", translations: [tr("fa", "آب", "liquid"), tr("de", "Wasser (n)", "liquid")] },
      { word: "aqua", lang_code: "en", translations: [tr("fa", "آب", "water"), tr("de", "Wasser", "water"), tr("de", "Aqua", "water"), { ...tr("de", "Wassa", "water"), tags: ["Alemannic-German"] }] },
      { word: "bank", lang_code: "en", translations: [tr("fa", "بانک", "institution"), tr("de", "Bank", "institution"), tr("fa", "ساحل", "edge of a river"), tr("de", "Ufer", "edge of a river")] },
      // ohne Bedeutungsangabe: nicht paaren
      { word: "light", lang_code: "en", translations: [tr("fa", "نور"), tr("de", "Licht")] },
      { word: "cat", lang_code: "en", translations: [tr("de", "Katze", "animal")] },
    ].map((e) => JSON.stringify(e));
    const r = await importWiktionaryTranslations(db, { target: "fa", glossLang: "de", source: "wiktionary-en:fa-de", file: "t", lines });
    expect(await glossesOf(db, "آب")).toEqual(["Wasser", "Aqua"]); // häufiger belegt zuerst, Klammerzusatz entfernt
    // Wörter, die es noch nicht gibt, nur bei Bestätigung in zwei Tabellen anlegen.
    expect(await glossesOf(db, "بانک")).toEqual([]);
    expect(await glossesOf(db, "نور")).toEqual([]);
    expect(r.created).toBe(0);
  });

  it("respects the part of speech and skips names and affixes", async () => {
    const db = await testDb();
    await addLexeme(db, { lang: "fa", lemma: "که", pos: "conj" });
    const lines = [
      { word: "that", lang_code: "en", pos: "conj", translations: [tr("fa", "که", "introducing a clause"), tr("de", "dass", "introducing a clause")] },
      { word: "small", lang_code: "en", pos: "adj", translations: [tr("fa", "که", "not large"), tr("de", "klein", "not large")] },
      { word: "Man", lang_code: "de", pos: "name", translations: [tr("fa", "من", "Insel")] },
      { word: "-gänger", lang_code: "de", pos: "noun", translations: [tr("fa", "رو", "jemand, der geht")] },
    ].map((e) => JSON.stringify(e));
    await importWiktionaryTranslations(db, { target: "fa", glossLang: "de", source: "wiktionary-en:fa-de", file: "t", lines });
    const rows = await db.all<{ pos: string; gloss: string }>(
      "SELECT l.pos, s.gloss FROM senses s JOIN lexemes l ON l.id = s.lexeme_id WHERE l.lemma = 'که' ORDER BY l.pos",
    );
    // „klein“ hätte ein neues Adjektiv-Lexem gebraucht, ist aber nur in einer Tabelle belegt.
    expect(rows).toEqual([{ pos: "conj", gloss: "dass" }]);
    expect(await glossesOf(db, "من")).toEqual([]);
    expect(await glossesOf(db, "رو")).toEqual([]);
  });

  it("takes direct pairs and short Persian entries from the German Wiktionary", async () => {
    const db = await testDb();
    const lines = [
      { word: "Haus", lang_code: "de", translations: [tr("fa", "خانه", "Gebäude"), tr("en", "house", "Gebäude")] },
      { word: "کتاب", lang_code: "fa", senses: [{ glosses: ["Buch"] }, { glosses: ["eine sehr lange Erklärung, die keine Übersetzung ist"] }] },
    ].map((e) => JSON.stringify(e));
    await importWiktionaryTranslations(db, { target: "fa", glossLang: "de", source: "wiktionary-de:fa-de", file: "t", lines, glossesInGlossLang: true });
    expect(await glossesOf(db, "خانه")).toEqual(["Haus"]);
    expect(await glossesOf(db, "کتاب")).toEqual(["Buch"]);
  });
});
