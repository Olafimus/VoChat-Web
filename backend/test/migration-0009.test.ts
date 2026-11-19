import { describe, expect, it } from "vitest";
import { migrate } from "../src/db/index.js";
import { MIGRATIONS_DIR } from "../src/db/migrate.js";
import { openSqlite } from "../src/db/sqlite.js";
import type { Db } from "../src/db/index.js";

const rawDb = async (): Promise<Db> =>
  process.env.TEST_DB === "postgres" ? (await import("../src/db/pglite.js")).openPglite() : openSqlite(":memory:");

describe("migration 0009: one meaning table, review status per language pair", () => {
  it("moves translations into senses only for pairs without senses, drops the table and re-keys reviews", async () => {
    const db = await rawDb();
    await migrate(db, MIGRATIONS_DIR, "0008_forms_relations");
    const now = Date.now();
    for (const [id, name, native] of [["u-fa", "Anna", "en"], ["u-de", "Ben", "de"]]) {
      await db.run("INSERT INTO users (id, email, name, password_hash, native_lang, created_at) VALUES (?, ?, ?, 'x', ?, ?)", [id, `${id}@example.com`, name, native, now]);
    }
    for (const [id, lemma] of [[1, "casa"], [2, "perro"], [3, "gato"]] as const) {
      await db.run("INSERT INTO lexemes (id, lang, lemma, lemma_key, pos) VALUES (?, 'es', ?, ?, '')", [id, lemma, lemma]);
    }
    // Lexem 1: englische Bedeutung existiert schon (die gleichlautende Übersetzung ist ein Duplikat), deutsche nicht
    await db.run("INSERT INTO senses (lexeme_id, position, gloss_lang, gloss, source) VALUES (1, 0, 'en', 'house', 'freedict')");
    const tr = (lexeme: number, lang: string, lemma: string, hidden = 0) =>
      db.run("INSERT INTO translations (lexeme_id, target_lang, target_lemma, source, hidden) VALUES (?, ?, ?, 'freedict', ?)", [lexeme, lang, lemma, hidden]);
    await tr(1, "en", "house");
    await tr(1, "en", "home");
    await tr(1, "de", "Haus");
    await tr(1, "de", "Heim");
    await tr(2, "de", "Hund", 1); // ausgeblendet: bleibt ausgeblendet
    await tr(2, "en", "dog");
    await db.run("INSERT INTO entry_reviews (lexeme_id, status, reviewer_id, reviewed_at, note) VALUES (1, 'approved', 'u-fa', ?, 'ok')", [now]);
    await db.run("INSERT INTO entry_reviews (lexeme_id, status, reviewer_id, reviewed_at, note) VALUES (2, 'needs_fix', 'u-de', ?, NULL)", [now]);
    await db.run("INSERT INTO entry_reviews (lexeme_id, status, reviewer_id, reviewed_at, note) VALUES (3, 'approved', NULL, ?, NULL)", [now]);
    await db.run("INSERT INTO audit_log (id, action, created_at) VALUES (1, 'x', ?)", [now]);
    await db.run("INSERT INTO suspicions (lexeme_id, reason, score, trigger_audit_id, created_at) VALUES (3, 'r', 1, 1, ?)", [now]);

    expect(await migrate(db, MIGRATIONS_DIR, "0009_unified_senses")).toEqual(["0009_unified_senses"]);

    const senses = await db.all<{ lexeme_id: number; position: number; gloss_lang: string; gloss: string; source: string; hidden: number }>(
      "SELECT lexeme_id, position, gloss_lang, gloss, source, hidden FROM senses ORDER BY lexeme_id, gloss_lang, position",
    );
    expect(senses.map((s) => [Number(s.lexeme_id), s.gloss_lang, Number(s.position), s.gloss, s.source, Number(s.hidden)])).toEqual([
      [1, "de", 0, "Haus", "freedict", 0],
      [1, "de", 1, "Heim", "freedict", 0],
      [1, "en", 0, "house", "freedict", 0], // englisch: nur die vorhandene Bedeutung, die Übersetzungen nicht
      [2, "de", 0, "Hund", "freedict", 1],
      [2, "en", 0, "dog", "freedict", 0],
    ]);
    await expect(db.all("SELECT * FROM translations")).rejects.toThrow();

    const reviews = await db.all<{ lexeme_id: number; gloss_lang: string; status: string; note: string | null }>(
      "SELECT lexeme_id, gloss_lang, status, note FROM entry_reviews ORDER BY lexeme_id",
    );
    expect(reviews.map((r) => [Number(r.lexeme_id), r.gloss_lang, r.status, r.note])).toEqual([
      [1, "en", "approved", "ok"], // Muttersprache des Prüfers
      [2, "de", "needs_fix", null],
      [3, "de", "approved", null], // Prüfer nicht mehr vorhanden: Rückfall de
    ]);
    // Primärschlüssel (Lexem, Sprache): zweite Sprache zulässig, Doppelung nicht
    await db.run("INSERT INTO entry_reviews (lexeme_id, gloss_lang, status, reviewed_at) VALUES (1, 'de', 'approved', ?)", [now]);
    await expect(db.run("INSERT INTO entry_reviews (lexeme_id, gloss_lang, status, reviewed_at) VALUES (1, 'de', 'approved', ?)", [now])).rejects.toThrow();
    const susp = await db.get<{ gloss_lang: string | null }>("SELECT gloss_lang FROM suspicions");
    expect(susp?.gloss_lang).toBeNull();
    // Das Lexem löschen nimmt die Prüfungen mit (ON DELETE CASCADE bleibt erhalten)
    await db.run("DELETE FROM lexemes WHERE id = 1");
    expect(Number((await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM entry_reviews WHERE lexeme_id = 1"))!.n)).toBe(0);
  });
});
