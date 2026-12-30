import { describe, expect, it } from "vitest";
import { slotFor, type FormTag } from "@vochat/shared";
import type { Db } from "../src/db/index.js";
import { DEWIKT_SOURCE, germanForms, germanGlosses, importWiktionaryDe } from "../src/importers/wiktionary-de.js";
import { addLexeme, testDb } from "./helpers.js";

const tr = (lang_code: string, word: string, sense_index = "1") => ({ lang_code, word, sense_index });
const form = (f: string, tags: string[], extra: object = {}) => ({ form: f, tags, ...extra });
const entry = (word: string, pos: string, over: object = {}) => ({ word, lang_code: "de", pos, senses: [{ glosses: ["Definition"] }], ...over });
const jsonl = (...entries: object[]) => entries.map((e) => JSON.stringify(e));

const run = (db: Db, lines: string[], required = new Set<string>()) =>
  importWiktionaryDe(db, { file: "t", lines, frequency: "haus 9\nessen 8\nanrufen 7\nsein 6\nging 5\nqualle 4\n", required });
const rows = async (db: Db, sql: string, id: number) => db.all<Record<string, string>>(sql, [id]);
const idOf = async (db: Db, lemma: string, pos: string) =>
  Number((await db.get<{ id: number }>("SELECT id FROM lexemes WHERE lang = 'de' AND lemma = ? AND pos = ?", [lemma, pos]))?.id);

describe("germanForms", () => {
  const slots = (pos: string, forms: object[]) =>
    Object.fromEntries(germanForms(pos, forms as never).flatMap((f) => {
      const slot = slotFor("de", f.tags as FormTag[]);
      return slot ? [[slot.id, f.form]] : [];
    }));

  it("maps noun cases onto the grammar slots", () => {
    expect(
      slots("noun", [
        form("Häuschen", ["diminutive"]),
        form("Haus", ["nominative", "singular"]),
        form("Häuser", ["nominative", "plural"]),
        form("Hauses", ["genitive", "singular"]),
        form("Haus", ["dative", "singular"]),
        form("Haus", ["accusative", "singular"]),
      ]),
    ).toEqual({ plural: "Häuser", genitive: "Hauses", dative: "Haus", accusative: "Haus" });
  });

  it("maps verb forms, keeps separable ones and drops compound tenses", () => {
    const verb = germanForms("verb", [
      form("rufe an", ["present"], { pronouns: ["ich"] }),
      form("rief an", ["past"], { pronouns: ["ich"] }),
      form("ruf an!", ["imperative", "singular"]),
      form("angerufen", ["participle-2", "perfect"]),
      form("haben", ["auxiliary", "perfect"]),
      form("anzurufen", ["active", "extended", "infinitive"]),
      form("angerufen worden sein", ["processual-passive", "infinitive", "perfect"]),
      form("du rufst an", ["second-person", "singular", "present", "active", "main-clause", "indicative"], { source: "Flexion" }),
      form("du anrufst", ["second-person", "singular", "present", "active", "subordinate-clause"], { source: "Flexion" }),
      form("er/sie/es rufe an", ["third-person", "singular", "present", "active", "subjunctive-i"], { source: "Flexion" }),
      form("ich würde anrufen", ["first-person", "singular", "subjunctive-ii", "active"], { source: "Flexion" }),
    ] as never);
    expect(verb.map((f) => f.form)).toEqual(["rufe an", "rief an", "ruf an", "angerufen", "anzurufen", "rufst an", "rufe an"]);
    expect(slots("verb", [form("rufe an", ["present"], { pronouns: ["ich"] }), form("angerufen", ["participle-2", "perfect"]), form("ruf an!", ["imperative", "singular"])])).toEqual({
      "present.1s": "rufe an",
      participle: "angerufen",
      "imperative.2s": "ruf an",
    });
  });
});

describe("germanGlosses", () => {
  it("takes one translation per meaning first and normalizes Persian letters", () => {
    const e = entry("Haus", "noun", { translations: [tr("en", "house"), tr("en", "building"), tr("en", "home", "2"), tr("fa", "خانهٔ", "1"), tr("fa", "كاشانة", "2")] });
    expect(germanGlosses([e], "en")).toEqual(["house", "home", "building"]);
    expect(germanGlosses([e], "fa")[1]).toBe("کاشانة");
  });
});

describe("importWiktionaryDe", () => {
  it("adds gender, meanings and forms to existing words and keeps noun and verb apart", async () => {
    const db = await testDb();
    const haus = await addLexeme(db, { lang: "de", lemma: "Haus", pos: "noun" });
    const aux = await addLexeme(db, { lang: "de", lemma: "sein", pos: "auxiliary" });
    const lines = jsonl(
      entry("Haus", "noun", {
        tags: ["neuter"],
        translations: [tr("en", "house"), tr("fa", "خانه")],
        forms: [form("Häuser", ["nominative", "plural"])],
        senses: [{ glosses: ["Gebäude"], examples: [{ text: "Das Haus steht seit 1898." }, { text: "„Zitat“" }] }],
      }),
      entry("Essen", "noun", { tags: ["neuter"], translations: [tr("en", "meal")] }),
      entry("essen", "verb", { translations: [tr("en", "eat")] }),
      entry("sein", "verb", { translations: [tr("en", "be")] }),
      entry("ging", "verb", { senses: [{ form_of: [{ word: "gehen" }] }] }),
      entry("Qualle", "noun"), // ohne Übersetzung: nicht anlegen
      entry("Zebra", "noun", { translations: [tr("en", "zebra")] }), // nicht in der Liste
      { word: "Haus", lang_code: "nl", pos: "noun", senses: [{}] },
    );
    for (let i = 0; i < 2; i++) await run(db, lines);

    expect(await db.get("SELECT gender FROM lexemes WHERE id = ?", [haus])).toMatchObject({ gender: "n" });
    expect((await rows(db, "SELECT gloss_lang, gloss, source FROM senses WHERE lexeme_id = ? ORDER BY gloss_lang", haus)).map((r) => `${r.gloss_lang} ${r.gloss} ${r.source}`)).toEqual([
      `en house ${DEWIKT_SOURCE}`,
      `fa خانه ${DEWIKT_SOURCE}`,
    ]);
    expect((await rows(db, "SELECT text FROM examples WHERE lexeme_id = ?", haus)).map((r) => r.text)).toEqual(["Das Haus steht seit 1898."]);
    expect((await rows(db, "SELECT form, tags FROM lexeme_inflections WHERE lexeme_id = ?", haus)).map((r) => `${r.form} ${r.tags}`)).toEqual(["Häuser plural"]);
    expect(await idOf(db, "Essen", "noun")).not.toBe(await idOf(db, "essen", "verb"));
    expect((await rows(db, "SELECT gloss FROM senses WHERE lexeme_id = ?", aux)).map((r) => r.gloss)).toEqual(["be"]);
    const lemmas = (await db.all<{ lemma: string }>("SELECT lemma FROM lexemes WHERE lang = 'de' ORDER BY lemma")).map((r) => r.lemma);
    expect(lemmas.sort()).toEqual(["Essen", "Haus", "essen", "sein"]);
  });

  it("creates course words even without a translation", async () => {
    const db = await testDb();
    await run(db, jsonl(entry("Qualle", "noun", { tags: ["feminine"] })), new Set(["Qualle"]));
    expect(await db.get("SELECT gender FROM lexemes WHERE lemma = 'Qualle'")).toMatchObject({ gender: "f" });
  });
});
