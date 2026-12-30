import { describe, expect, it } from "vitest";
import { lemmaKey } from "@vochat/shared";
import type { Db } from "../src/db/index.js";
import { importFrequency } from "../src/importers/frequency.js";
import { importJmdict } from "../src/importers/jmdict.js";
import { importKaikki, kaikkiIpa, kaikkiRomanization } from "../src/importers/kaikki.js";
import { guessLegacyPos, importLegacyFaDe } from "../src/importers/legacy-fa-de.js";
import { germanFormOf, importSupplement } from "../src/importers/supplement.js";
import { searchLexemes } from "../src/dictionary.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

const glossesOf = async (db: Db, id: number, lang = "de") =>
  (await db.all<{ gloss: string; source: string }>("SELECT gloss, source FROM senses WHERE lexeme_id = ? AND gloss_lang = ? ORDER BY position, id", [id, lang])).map((r) => `${r.gloss} [${r.source}]`);
const jsonl = (...entries: object[]) => entries.map((e) => JSON.stringify(e)).join("\n");

describe("supplement", () => {
  it("fills only gaps: adds a meaning where the language has none and leaves dictionary meanings alone", async () => {
    const db = await testDb();
    const gap = await addLexeme(db, { lang: "fa", lemma: "مجازات", pos: "noun" });
    await addGloss(db, gap, "en", "punishment");
    const covered = await addLexeme(db, { lang: "fa", lemma: "کتاب", pos: "noun" });
    await addGloss(db, covered, "de", "Buch");
    const text = jsonl({ lemma: "مجازات", pos: "noun", de: ["Strafe", "Bestrafung"] }, { lemma: "کتاب", pos: "noun", de: ["Band"] }, { lemma: "نیست‌درجهان", pos: "noun", de: ["x"] });

    const r = await importSupplement(db, { lang: "fa", file: "t", text });
    expect(r).toMatchObject({ entries: 3, senses: 2, created: 0, unmatched: 1 });
    expect(await glossesOf(db, gap)).toEqual(["Strafe [ai:fa]", "Bestrafung [ai:fa]"]);
    expect(await glossesOf(db, covered)).toEqual(["Buch [test]"]);

    // Erneuter Lauf: nichts doppelt. Kommt inzwischen eine echte Quelle dazu, fällt die Ergänzung weg.
    await addGloss(db, gap, "de", "Strafe (Wörterbuch)", 5);
    await importSupplement(db, { lang: "fa", file: "t", text });
    expect(await glossesOf(db, gap)).toEqual(["Strafe (Wörterbuch) [test]"]);
  });

  it("puts the main meaning first, which also joins the twin without part of speech", async () => {
    const db = await testDb();
    const noun = await addLexeme(db, { lang: "fa", lemma: "گزارش", pos: "noun" });
    await addGloss(db, noun, "de", "Gutachten");
    const bare = await addLexeme(db, { lang: "fa", lemma: "گزارش", pos: "" });
    await addGloss(db, bare, "de", "Bericht", 0);
    await addGloss(db, bare, "de", "Reportage", 1);
    const text = jsonl({ lemma: "گزارش", pos: "noun", main: "Bericht" });
    for (let run = 0; run < 2; run++) {
      await importSupplement(db, { lang: "fa", file: "t", text });
      expect((await glossesOf(db, noun)).map((g) => g.replace(/ \[.*/, ""))).toEqual(["Bericht", "Gutachten", "Reportage"]);
      expect(Number((await db.get<{ hidden: number }>("SELECT hidden FROM lexemes WHERE id = ?", [bare]))!.hidden)).toBe(1);
    }
  });

  it("creates missing words only when asked, with part of speech, romanization and searchable spellings", async () => {
    const db = await testDb();
    const text = jsonl(
      { lemma: "چیکار", pos: "pron", rom: "čikâr", de: ["was (tun)?"], en: ["what (to do)?"], forms: ["چی کار"], create: true },
      { lemma: "چیکار", pos: "pron", de: ["was denn tun?"] }, // zweiter Eintrag zum selben Wort: der erste zählt
    );
    const r = await importSupplement(db, { lang: "fa", file: "t", text });
    expect(r.created).toBe(1);
    const lex = (await db.get("SELECT id, pos, romanization FROM lexemes WHERE lemma = 'چیکار'")) as { id: number; pos: string; romanization: string };
    expect([lex.pos, lex.romanization]).toEqual(["pron", "čikâr"]);
    expect(await glossesOf(db, Number(lex.id), "en")).toEqual(["what (to do)? [ai:fa]"]);
    expect(await glossesOf(db, Number(lex.id))).toEqual(["was (tun)? [ai:fa]"]);
    expect(await db.get("SELECT 1 AS x FROM lexeme_forms WHERE lexeme_id = ? AND form_key = ?", [lex.id, lemmaKey("چی کار")])).toBeTruthy();
    await importSupplement(db, { lang: "fa", file: "t", text });
    expect(Number(((await db.get("SELECT COUNT(*) AS n FROM lexemes")) as { n: number }).n)).toBe(1);
  });

  it("picks the homograph with the right part of speech, for Japanese also by reading", async () => {
    const db = await testDb();
    const noun = await addLexeme(db, { lang: "fa", lemma: "پشت", pos: "noun" });
    const intj = await addLexeme(db, { lang: "fa", lemma: "پشت", pos: "intj" });
    await importSupplement(db, { lang: "fa", file: "t", text: jsonl({ lemma: "پشت", pos: "intj", de: ["husch!"] }, { lemma: "پشت", pos: "adv", de: ["hinten"] }) });
    expect(await glossesOf(db, intj)).toEqual(["husch! [ai:fa]"]);
    expect(await glossesOf(db, noun)).toEqual([]); // „adv“ passt zu keinem der beiden – lieber nichts als falsch zuordnen

    const gan = await addLexeme(db, { lang: "ja", lemma: "雁", pos: "noun", romanization: "がん" });
    await importSupplement(db, { lang: "ja", file: "t", text: jsonl({ lemma: "雁", pos: "noun", reading: "がん", de: ["Wildgans"] }) });
    expect(await glossesOf(db, gan)).toEqual(["Wildgans [ai:ja]"]);
  });

  it("translates pure cross-reference entries by rule and appends the meaning of the base word", async () => {
    expect(germanFormOf("plural of دانشجو")).toEqual({ text: "Plural von دانشجو", target: "دانشجو", label: "Plural" });
    expect(germanFormOf("broken plural of کلمه (kalima /kaleme)")?.text).toBe("Plural von کلمه");
    expect(germanFormOf("second-person singular imperative of زدن (zadan)")?.text).toBe("2. Person Singular Imperativ von زدن");
    expect(germanFormOf("present stem form of فشردن")?.text).toBe("Präsensstamm von فشردن");
    expect(germanFormOf("colloquial-un form of خیابان (xiyâbân)")?.text).toBe("umgangssprachliche Form von خیابان");
    expect(germanFormOf("first-person singular present subjunctive and present indicative form of کردن")?.text).toBe("1. Person Singular Präsens Konjunktiv und Präsens Indikativ von کردن");
    expect(germanFormOf("first-person singular present of بودن (budan, “to be”); am")?.text).toBe("1. Person Singular Präsens von بودن");
    expect(germanFormOf("contraction of ما (mā /mâ) + است (ast).")).toBeNull();
    expect(germanFormOf("a male given name, Kamyab")?.text).toBe("männlicher Vorname (Kamyab)");
    expect(germanFormOf("a surname")?.text).toBe("Familienname");
    expect(germanFormOf("opinion poll")).toBeNull();
    expect(germanFormOf("plural of حد (hadd) and more")).toBeNull();

    const db = await testDb();
    const base = await addLexeme(db, { lang: "fa", lemma: "دانشجو", pos: "noun" });
    await addGloss(db, base, "de", "Student");
    const plural = await addLexeme(db, { lang: "fa", lemma: "دانشجویان", pos: "noun" });
    await addGloss(db, plural, "en", "plural of دانشجو");
    const mixed = await addLexeme(db, { lang: "fa", lemma: "حدود", pos: "noun" });
    await addGloss(db, mixed, "en", "plural of حد (hadd)");
    await addGloss(db, mixed, "en", "neighborhood, vicinity", 1);

    const r = await importSupplement(db, { lang: "fa", file: "t", text: "" });
    expect(r.derived).toBe(1);
    expect(await glossesOf(db, plural)).toEqual(["Plural von دانشجو (Student) [derived:fa]"]);
    expect(await glossesOf(db, mixed)).toEqual([]); // hat auch eine eigene Bedeutung – das ist kein reiner Verweis
  });

  it("makes hamza-less spellings searchable and guesses noun or verb for legacy-only words", async () => {
    const db = await testDb();
    const id = await addLexeme(db, { lang: "fa", lemma: "تأثیر", pos: "noun" });
    const legacy = await addLexeme(db, { lang: "fa", lemma: "بخت‌آزمایی" });
    await db.run("INSERT INTO senses (lexeme_id, position, gloss_lang, gloss, source) VALUES (?, 0, 'de', 'Lotterie', 'legacy:fa-de')", [legacy]);
    const adj = await addLexeme(db, { lang: "fa", lemma: "کال" });
    await db.run("INSERT INTO senses (lexeme_id, position, gloss_lang, gloss, source) VALUES (?, 0, 'de', 'unreif', 'legacy:fa-de')", [adj]);

    const r = await importSupplement(db, { lang: "fa", file: "t", text: "" });
    expect([r.variants, r.pos]).toEqual([1, 1]);
    expect(await db.get("SELECT 1 AS x FROM lexeme_forms WHERE lexeme_id = ? AND form_key = ?", [id, lemmaKey("تاثیر")])).toBeTruthy();
    // Die Schnellsuche findet das Stichwort auch über die einfache Schreibung.
    expect((await searchLexemes(db, { lang: "fa", q: "تاثیر", nativeLang: "de", limit: 5 })).map((l) => l.lemma)).toEqual(["تأثیر"]);
    const pos = async (lemma: string) => ((await db.get("SELECT pos FROM lexemes WHERE lemma = ?", [lemma])) as { pos: string }).pos;
    expect([await pos("بخت‌آزمایی"), await pos("کال")]).toEqual(["noun", ""]);
  });
});

describe("search", () => {
  it("finds a word by another spelling or form; exact matches come first, then prefixes by frequency", async () => {
    const db = await testDb();
    const kaku = await addLexeme(db, { lang: "ja", lemma: "書く", pos: "verb", romanization: "かく" });
    const kakureru = await addLexeme(db, { lang: "ja", lemma: "隠れる", pos: "verb", romanization: "かくれる", rank: 50 });
    const kakurenbo = await addLexeme(db, { lang: "ja", lemma: "かくれんぼ", pos: "noun", rank: 900 });
    const kaku2 = await addLexeme(db, { lang: "ja", lemma: "かく", pos: "noun", rank: 5000 });
    const form = (id: number, f: string) => db.run("INSERT INTO lexeme_forms (lexeme_id, lang, form_key) VALUES (?, 'ja', ?)", [id, f]);
    await form(kaku, "かく");
    await form(kakureru, "かくれる");
    const lemmas = async (q: string, limit = 10) => (await searchLexemes(db, { lang: "ja", q, nativeLang: "de", limit })).map((l) => l.lemma);
    // genaues Stichwort, genaue Lesung, dann Präfixe (Stichwort vor Form)
    expect(await lemmas("かく")).toEqual(["かく", "書く", "かくれんぼ", "隠れる"]);
    expect(await lemmas("かくれ")).toEqual(["かくれんぼ", "隠れる"]);
    expect(await lemmas("かく", 2)).toEqual(["かく", "書く"]);
    expect(await lemmas("書")).toEqual(["書く"]);
    expect([kakurenbo, kaku2].every((n) => n > 0)).toBe(true);
  });
});

describe("importer fixes", () => {
  it("kaikki: takes the romanization from the forms (the Iranian one) and prefers the Iranian pronunciation", async () => {
    const entry = {
      word: "کتاب",
      lang_code: "fa",
      pos: "noun",
      senses: [{ glosses: ["book"] }],
      forms: [
        { form: "kitāb", tags: ["romanization"] },
        { form: "ketâb", tags: ["romanization"] },
        { form: "کتب", tags: ["plural"] },
      ],
      sounds: [{ tags: ["Classical-Persian"], ipa: "/ki.ˈtaːb/" }, { tags: ["Iran", "formal"], ipa: "[kʰʲe.t̪ʰɒ́ːb̥]" }],
    };
    expect(kaikkiRomanization(entry)).toBe("ketâb");
    expect(kaikkiIpa(entry, "fa")).toBe("[kʰʲe.t̪ʰɒ́ːb̥]");
    expect(kaikkiIpa(entry, "de")).toBe("/ki.ˈtaːb/");

    const db = await testDb();
    await importKaikki(db, { lang: "fa", glossLang: "en", file: "t", text: JSON.stringify(entry) });
    const lex = (await db.get("SELECT romanization, ipa FROM lexemes WHERE lemma = 'کتاب'")) as { romanization: string; ipa: string };
    expect(lex).toEqual({ romanization: "ketâb", ipa: "[kʰʲe.t̪ʰɒ́ːb̥]" });
    // Umschriften sind keine Wortformen
    const forms = await db.all<{ form: string }>("SELECT form FROM lexeme_inflections");
    expect(forms.map((f) => f.form)).toEqual(["کتب"]);
  });

  it("legacy fa-de: a second run adds to the existing dictionary entry instead of creating a twin without part of speech", async () => {
    expect(guessLegacyPos("پشت", ["Rücken", "Rückseite"])).toBe("noun");
    expect(guessLegacyPos("سریدن", ["rutschen"])).toBe("verb");
    expect(guessLegacyPos("یکسان", ["identisch"])).toBe("other");

    const db = await testDb();
    const noun = await addLexeme(db, { lang: "fa", lemma: "گل‌فروش", pos: "noun" }); // Wiktionary schreibt mit Halbabstand
    const prep = await addLexeme(db, { lang: "fa", lemma: "پشت", pos: "prep" });
    const back = await addLexeme(db, { lang: "fa", lemma: "پشت", pos: "noun" });
    const items = [
      { vocab: ["گلفروش"], vocLanguage: "Farsi", translation: ["Blumenhändlerin"], pronunciation: ["gol-foruš"] },
      { vocab: ["پشت"], vocLanguage: "Farsi", translation: ["Rücken"] },
      { vocab: ["نو"], vocLanguage: "Farsi", translation: ["neu"] },
      { vocab: ["آلمان"], vocLanguage: "Farsi", translation: ["Deutschland"] },
    ];
    const country = await addLexeme(db, { lang: "fa", lemma: "آلمان", pos: "adj" });
    const name = await addLexeme(db, { lang: "fa", lemma: "آلمان", pos: "name" });
    for (let run = 0; run < 2; run++) await importLegacyFaDe(db, "x.json", JSON.stringify(items));

    const all = await db.all<{ lemma: string; pos: string }>("SELECT lemma, pos FROM lexemes ORDER BY id");
    expect(all).toEqual([
      { lemma: "گل‌فروش", pos: "noun" },
      { lemma: "پشت", pos: "prep" },
      { lemma: "پشت", pos: "noun" },
      { lemma: "آلمان", pos: "adj" },
      { lemma: "آلمان", pos: "name" },
      { lemma: "نو", pos: "" },
    ]);
    expect([await glossesOf(db, name), await glossesOf(db, country)]).toEqual([["Deutschland [legacy:fa-de]"], []]); // Eigenname vor dem Adjektiv
    expect(await glossesOf(db, noun)).toEqual(["Blumenhändlerin [legacy:fa-de]"]);
    expect(await glossesOf(db, back)).toEqual(["Rücken [legacy:fa-de]"]); // groß geschrieben → das Substantiv, nicht die Präposition
    expect(await glossesOf(db, prep)).toEqual([]);
  });

  it("jmdict marks common words and the search lists them before rare ones when there is no frequency rank", async () => {
    const db = await testDb();
    const word = (id: string, kanji: string, common: boolean) => ({
      id,
      kanji: [{ common, text: kanji, tags: [] }],
      kana: [{ common, text: "かんしょう", tags: [], appliesToKanji: ["*"] }],
      sense: [{ partOfSpeech: ["n"], misc: [], gloss: [{ lang: "eng", text: kanji }] }],
    });
    const json = JSON.stringify({ version: "3", dictDate: "2026-01-01", tags: {}, words: [word("1", "奸商", false), word("2", "干渉", true), word("3", "勧奨", false)] });
    await importJmdict(db, { json, kind: "glosses" });
    // Nur selten oder zum Suchen gedachte Kanji: Stichwort ist das Kana, die Kanji bleiben suchbar.
    const no = { id: "9", kanji: [{ common: false, text: "乃", tags: ["sK"] }], kana: [{ common: true, text: "の", tags: [], appliesToKanji: ["*"] }], sense: [{ partOfSpeech: ["prt"], misc: [], gloss: [{ lang: "eng", text: "of" }] }] };
    await importJmdict(db, { json: JSON.stringify({ version: "3", dictDate: "2026-01-02", tags: {}, words: [no] }), kind: "glosses", force: true });
    expect((await searchLexemes(db, { lang: "ja", q: "乃", nativeLang: "de", limit: 5 })).map((l) => l.lemma)).toEqual(["の"]);
    const hits = await db.all<{ lemma: string }>("SELECT lemma FROM lexemes WHERE lang = 'ja' AND pos = 'noun' ORDER BY frequency_rank IS NULL, frequency_rank, common DESC, lemma");
    expect(hits[0].lemma).toBe("干渉");
    expect((await searchLexemes(db, { lang: "ja", q: "干", nativeLang: "de", limit: 5 })).map((l) => l.lemma)).toEqual(["干渉"]);
  });

  it("frequency ja: a single kana ranks particles only, not a homophonous noun or a fragment", async () => {
    const db = await testDb();
    const particle = await addLexeme(db, { lang: "ja", lemma: "の", pos: "particle" });
    const noun = await addLexeme(db, { lang: "ja", lemma: "い", pos: "noun" });
    const stomach = await addLexeme(db, { lang: "ja", lemma: "胃", pos: "noun" });
    await db.run("INSERT INTO lexeme_forms (lexeme_id, lang, form_key) VALUES (?, 'ja', 'い')", [stomach]);
    const watashi = await addLexeme(db, { lang: "ja", lemma: "私", pos: "pronoun" });
    const rank = async (id: number) => ((await db.get("SELECT frequency_rank FROM lexemes WHERE id = ?", [id])) as { frequency_rank: number | null }).frequency_rank;
    const frag = await addLexeme(db, { lang: "ja", lemma: "い", pos: "particle" });
    await importFrequency(db, "ja", ["い 900", "の 800", "私 700"].join("\n"), "t");
    expect(await rank(frag)).toBeNull(); // „い“ ist in der Liste ein Bruchstück (して-い-る), auch wenn es eine Partikel い gibt
    expect([await rank(particle), await rank(noun), await rank(stomach), await rank(watashi)].map((r) => (r === null ? null : Number(r)))).toEqual([2, null, null, 3]);
  });
});
