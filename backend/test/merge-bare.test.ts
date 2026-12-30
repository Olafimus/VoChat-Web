import { describe, expect, it } from "vitest";
import type { Db } from "../src/db/index.js";
import { importLegacyFaDe } from "../src/importers/legacy-fa-de.js";
import { mergeBareEntries } from "../src/importers/merge-bare.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

const word = async (db: Db, lemma: string, pos: string, rom: string | null, de: string[]) => {
  const id = await addLexeme(db, { lang: "fa", lemma, pos });
  if (rom) await db.run("UPDATE lexemes SET romanization = ? WHERE id = ?", [rom, id]);
  for (const [i, g] of de.entries()) await addGloss(db, id, "de", g, i);
  return id;
};
const glosses = async (db: Db, id: number) =>
  (await db.all<{ gloss: string }>("SELECT gloss FROM senses WHERE lexeme_id = ? AND hidden = 0 ORDER BY position, id", [id])).map((r) => r.gloss);
const lex = async (db: Db, id: number) => (await db.get("SELECT hidden, base_id, frequency_rank FROM lexemes WHERE id = ?", [id])) as { hidden: number; base_id: number | null; frequency_rank: number | null };
const merge = (db: Db) => db.tx((t) => mergeBareEntries(t, "fa"));

describe("merge bare entries", () => {
  it("moves meanings, examples and references to the entry with a part of speech and hides the empty one", async () => {
    const db = await testDb();
    const verb = await word(db, "رفتن", "verb", "raftan", ["weggehen", "fortgehen"]);
    const bare = await word(db, "رفتن", "", "raftan", ["gehen", "weggehen"]);
    await db.run("UPDATE lexemes SET frequency_rank = 90 WHERE id = ?", [bare]);
    await db.run("INSERT INTO examples (lexeme_id, text, source) VALUES (?, 'x', 'test')", [bare]);
    await db.run("INSERT INTO lexeme_forms (lexeme_id, lang, form_key) VALUES (?, 'fa', 'رفتم')", [bare]);
    const form = await word(db, "رفتم", "verb", null, []);
    await db.run("UPDATE lexemes SET base_id = ? WHERE id = ?", [bare, form]);
    await db.run("INSERT INTO users (id, email, name, password_hash, native_lang, created_at) VALUES ('u', 'u@example.org', 'U', 'x', 'de', 1)");
    const card = { id: "c1", lang: "fa", lemma: "رفتن", lexemeId: bare, updatedAt: 5, deleted: false };
    await db.run("INSERT INTO sync_rows (user_id, entity, id, data, ref_id, updated_at, deleted, seq) VALUES ('u', 'cards', 'c1', ?, ?, 5, 0, 1)", [JSON.stringify(card), bare]);
    await db.run(
      `INSERT INTO public_collections (id, user_id, kind, lang, title, title_key, description, owner_name, item_count, items, updated_at)
       VALUES ('p', 'u', 'theme', 'fa', 'T', 't', '', 'U', 1, ?, 1)`,
      [JSON.stringify([{ lemma: "رفتن", lexemeId: bare }])],
    );

    expect((await merge(db)).merged).toEqual([{ from: bare, to: verb, lemma: "رفتن" }]);
    expect(await glosses(db, verb)).toEqual(["weggehen", "fortgehen", "gehen"]);
    expect((await lex(db, bare)).hidden).toBe(1);
    expect((await lex(db, verb)).frequency_rank).toBe(90);
    expect((await lex(db, form)).base_id).toBe(verb);
    expect(await db.get("SELECT lexeme_id FROM examples")).toEqual({ lexeme_id: verb });
    expect(await db.get("SELECT lexeme_id FROM lexeme_forms")).toEqual({ lexeme_id: verb });
    const synced = (await db.get("SELECT data, ref_id, updated_at, seq FROM sync_rows WHERE id = 'c1'")) as { data: string; ref_id: number; updated_at: number; seq: number };
    expect(JSON.parse(synced.data)).toMatchObject({ lexemeId: verb, updatedAt: 6 });
    expect([Number(synced.ref_id), Number(synced.updated_at)]).toEqual([verb, 6]);
    expect(((await db.get("SELECT items FROM public_collections WHERE id = 'p'")) as { items: string }).items).toContain(`"lexemeId":${verb}`);

    expect((await merge(db)).merged).toEqual([]); // erneuter Lauf ändert nichts
    expect(await glosses(db, verb)).toHaveLength(3);
  });

  it("keeps homographs with a different meaning apart", async () => {
    const db = await testDb();
    await word(db, "گل", "noun", "gol", ["Blume", "Schlamm"]);
    await word(db, "گل", "", "gel", ["Lehm", "Schlamm"]); // andere Aussprache
    await word(db, "شیر", "noun", "šir", ["Löwe", "Milch"]);
    await word(db, "شیر", "name", "šir", []);
    await word(db, "شیر", "", "šir", ["Milch"]);
    await word(db, "سر", "noun", "sar", ["Kopf"]);
    await word(db, "سر", "", "serr", ["Geheimnis"]);
    await word(db, "بو", "noun", "bu", ["Geruch"]);
    await word(db, "بو", "", "bu", ["Fliege"]);
    expect((await merge(db)).merged).toEqual([]);
  });

  it("merges without German meanings only when there is exactly one fitting partner", async () => {
    const db = await testDb();
    const noun = await word(db, "مجازات", "noun", "mojâzât", []);
    const bare = await word(db, "مجازات", "", "mojāzāt", ["Strafe"]);
    await word(db, "تند", "adj", "tond", []);
    await word(db, "تند", "adv", "tond", []);
    await word(db, "تند", "", "tond", ["schnell"]);
    expect((await merge(db)).merged).toEqual([{ from: bare, to: noun, lemma: "مجازات" }]);
  });

  it("the legacy import uses the entry with a part of speech and leaves hidden ones alone", async () => {
    const db = await testDb();
    const verb = await word(db, "رفتن", "verb", "raftan", ["weggehen"]);
    const bare = await word(db, "رفتن", "", "raftan", []);
    const item = JSON.stringify([{ vocab: ["رفتن"], vocLanguage: "Farsi", translation: ["gehen"], pronunciation: ["raftan"] }]);
    await importLegacyFaDe(db, "t", item);
    expect(await glosses(db, verb)).toEqual(["weggehen", "gehen"]);
    expect(await glosses(db, bare)).toEqual([]);
  });
});
