import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SYSTEM_USER_ID } from "../src/catalog.js";
import type { Db } from "../src/db/index.js";
import { ensureSystemUser, importSnapshot, installedSnapshot, snapshotLines } from "../src/snapshot.js";
import { updateFromSnapshot } from "../src/snapshot-update.js";
import { createUser } from "../src/users.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

/** `src`: hier werden die Daten gepflegt. `live`: Installation, auf der gelernt wird. */
let src: Db;
let live: Db;
let user: string;
const ids: Record<string, number> = {};

async function* snapshot(db: Db, at: number) {
  yield* snapshotLines(db, at);
}
const one = async (db: Db, sql: string, params: (string | number)[] = []) => (await db.get<Record<string, unknown>>(sql, params))!;
const glosses = async (db: Db, id: number) => (await db.all<{ gloss: string }>("SELECT gloss FROM senses WHERE lexeme_id = ? ORDER BY position, id", [id])).map((r) => r.gloss);
const idOf = async (db: Db, lemma: string, pos: string) => Number((await one(db, "SELECT id FROM lexemes WHERE lemma = ? AND pos = ?", [lemma, pos])).id);
const collection = (db: Db, items: unknown) =>
  db.run(
    `INSERT INTO public_collections (id, user_id, kind, lang, title, title_key, description, owner_name, item_count, items, updated_at) VALUES ('seed-a', ?, 'media', 'fa', 'A', 'a', '', 'VoChat', 1, ?, 1)
     ON CONFLICT (id) DO UPDATE SET items = excluded.items`,
    [SYSTEM_USER_ID, JSON.stringify(items)],
  );

beforeEach(async () => {
  src = await testDb();
  live = await testDb();
  ids.metr = await addLexeme(src, { lang: "fa", lemma: "متر", pos: "noun", romanization: "metr" });
  ids.gol = await addLexeme(src, { lang: "fa", lemma: "گل", pos: "noun" });
  ids.ab = await addLexeme(src, { lang: "fa", lemma: "آب", pos: "verb" });
  ids.bare = await addLexeme(src, { lang: "fa", lemma: "نان", pos: "" });
  await addGloss(src, ids.metr, "de", "Erbse");
  await addGloss(src, ids.gol, "de", "Blume");
  await addGloss(src, ids.ab, "de", "Wasser");
  await addGloss(src, ids.bare, "de", "Brot");
  await src.run("INSERT INTO lexeme_audio (lexeme_id, url, source, created_at) VALUES (?, 'https://commons/metr.ogg', 'commons', 1)", [ids.metr]);
  await ensureSystemUser(src, 1);
  await collection(src, [{ lemma: "متر", lexemeId: ids.metr }]);
  await importSnapshot(live, snapshot(src, 1000));

  user = await createUser(live, { email: "u@example.com", name: "U", nativeLang: "de", passwordHash: "x" }, 1);
  const card = (id: string, lexemeId: number) =>
    live.run("INSERT INTO sync_rows (user_id, entity, id, data, updated_at, deleted, seq, ref_id) VALUES (?, 'cards', ?, ?, 5, 0, 1, ?)", [user, id, JSON.stringify({ id, lexemeId, reps: 7, updatedAt: 5 }), lexemeId]);
  await card("c-metr", ids.metr);
  await card("c-bare", ids.bare);
  await live.run("INSERT INTO lexeme_audio (lexeme_id, url, source, created_at, user_id, media_key) VALUES (?, 'own', 'user', 1, ?, 'rec/1.webm')", [ids.metr, user]);
});
afterEach(async () => {
  await src.close();
  await live.close();
});

describe("update a dictionary in use from a newer snapshot", () => {
  it("corrects and adds words but keeps ids, cards and own recordings", async () => {
    // Hier ist inzwischen ein Wort aus der Community entstanden, dessen ID in der Quelle ein anderes Wort bekommt.
    const local = await addLexeme(live, { lang: "fa", lemma: "بربری", pos: "noun" });
    await live.run("INSERT INTO senses (lexeme_id, position, gloss_lang, gloss, source) VALUES (?, 0, 'de', 'Fladenbrot', 'community:1')", [local]);
    await src.run("UPDATE senses SET gloss = 'Meter' WHERE lexeme_id = ?", [ids.metr]);
    await src.run("UPDATE lexemes SET pos = 'noun', romanization = 'āb' WHERE id = ?", [ids.ab]);
    const book = await addLexeme(src, { lang: "fa", lemma: "کتاب", pos: "noun" });
    await addGloss(src, book, "de", "Buch");
    const books = await addLexeme(src, { lang: "fa", lemma: "کتاب‌ها", pos: "noun" });
    await src.run("UPDATE lexemes SET base_id = ? WHERE id = ?", [book, books]);
    await src.run("INSERT INTO categories (name, kind) VALUES ('Lesen', 'topic')");
    await src.run("INSERT INTO lexeme_categories (lexeme_id, category_id) VALUES (?, (SELECT id FROM categories WHERE name = 'Lesen'))", [book]);
    await collection(src, [{ lemma: "کتاب", lexemeId: book }]);

    const r = await updateFromSnapshot(live, snapshot(src, 2000));
    expect(r).toMatchObject({ createdAt: 2000, added: 2, collections: 1 });
    expect(await installedSnapshot(live)).toBe(2000);

    expect(await glosses(live, ids.metr)).toEqual(["Meter"]);
    expect(await one(live, "SELECT pos, romanization FROM lexemes WHERE id = ?", [ids.ab])).toEqual({ pos: "noun", romanization: "āb" });
    expect(await glosses(live, local)).toEqual(["Fladenbrot"]);
    const added = await idOf(live, "کتاب", "noun");
    expect(added).not.toBe(local);
    expect(await glosses(live, added)).toEqual(["Buch"]);
    expect(Number((await one(live, "SELECT base_id FROM lexemes WHERE lemma = ?", ["کتاب‌ها"])).base_id)).toBe(added);
    expect(await one(live, "SELECT c.name FROM lexeme_categories lc JOIN categories c ON c.id = lc.category_id WHERE lc.lexeme_id = ?", [added])).toEqual({ name: "Lesen" });
    expect(JSON.parse(String((await one(live, "SELECT items FROM public_collections WHERE id = 'seed-a'")).items))).toEqual([{ lemma: "کتاب", lexemeId: added }]);

    expect(JSON.parse(String((await one(live, "SELECT data FROM sync_rows WHERE id = 'c-metr'")).data))).toMatchObject({ lexemeId: ids.metr, reps: 7, updatedAt: 5 });
    expect((await live.all("SELECT url FROM lexeme_audio WHERE lexeme_id = ? ORDER BY url", [ids.metr])).length).toBe(2);
    expect(await one(live, "SELECT listed, glossed FROM lexemes WHERE id = ?", [added])).toEqual({ listed: 1, glossed: 1 });

    // Derselbe Stand noch einmal: nichts zu tun.
    expect(await updateFromSnapshot(live, snapshot(src, 3000))).toMatchObject({ added: 0, changed: 0, collections: 0 });
  });

  it("leaves words alone that people reviewed here", async () => {
    await live.run("INSERT INTO entry_reviews (lexeme_id, gloss_lang, status, reviewer_id, reviewed_at) VALUES (?, 'de', 'approved', ?, 5)", [ids.gol, user]);
    await live.run("UPDATE senses SET gloss = 'Blume, Rose' WHERE lexeme_id = ?", [ids.gol]);
    await src.run("UPDATE senses SET gloss = 'Lehm' WHERE lexeme_id = ?", [ids.gol]);
    await src.run("UPDATE lexemes SET romanization = 'gel' WHERE id = ?", [ids.gol]);
    expect((await updateFromSnapshot(live, snapshot(src, 2000))).kept).toBe(1);
    expect(await glosses(live, ids.gol)).toEqual(["Blume, Rose"]);
    expect((await one(live, "SELECT romanization FROM lexemes WHERE id = ?", [ids.gol])).romanization).toBeNull();
  });

  it("moves cards when a duplicate entry was merged away", async () => {
    const bread = await addLexeme(src, { lang: "fa", lemma: "نان", pos: "noun" });
    await addGloss(src, bread, "de", "Brot");
    await src.run("UPDATE lexemes SET hidden = 1 WHERE id = ?", [ids.bare]);
    await updateFromSnapshot(live, snapshot(src, 2000));
    const target = await idOf(live, "نان", "noun");
    expect(JSON.parse(String((await one(live, "SELECT data FROM sync_rows WHERE id = 'c-bare'")).data))).toMatchObject({ lexemeId: target, reps: 7 });
  });

  it("changes nothing when the file is cut off", async () => {
    await src.run("UPDATE senses SET gloss = 'Meter' WHERE lexeme_id = ?", [ids.metr]);
    const lines: string[] = [];
    for await (const l of snapshot(src, 2000)) lines.push(l);
    async function* cut() {
      yield* lines.slice(0, -1);
    }
    await expect(updateFromSnapshot(live, cut())).rejects.toThrow(/unvollständig/);
    expect(await glosses(live, ids.metr)).toEqual(["Erbse"]);
    await updateFromSnapshot(live, snapshot(src, 2000));
    expect(await glosses(live, ids.metr)).toEqual(["Meter"]);
  });
});
