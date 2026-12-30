import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { autoImportSnapshot, configureSeeds, getSeedJob, resetSeeds } from "../src/seeds/jobs.js";
import { createApp } from "../src/app.js";
import { SYSTEM_USER_ID } from "../src/catalog.js";
import { grantRole } from "../src/community.js";
import type { Db } from "../src/db/index.js";
import { ensureSystemUser, importSnapshot, snapshotLines } from "../src/snapshot.js";
import { createUser } from "../src/users.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

let src: Db;
let dst: Db;

beforeEach(async () => {
  src = await testDb();
  dst = await testDb();
});
afterEach(async () => {
  await src.close();
  await dst.close();
});

async function collect(db: Db): Promise<string[]> {
  const out: string[] = [];
  for await (const l of snapshotLines(db, 1_700_000_000_000)) out.push(l);
  return out;
}
async function* fromArray(lines: string[]) {
  for (const l of lines) yield l;
}

/** Wörterbuch + Kuratierung + Nutzerdaten, die NICHT im Snapshot landen dürfen. */
async function fill(db: Db) {
  const user = await createUser(db, { email: "u@example.com", name: "U", nativeLang: "de", passwordHash: "x" }, 1);
  const neko = await addLexeme(db, { id: 7, lang: "ja", lemma: "猫", pos: "noun" });
  const inu = await addLexeme(db, { id: 9, lang: "ja", lemma: "犬", pos: "noun" });
  await addGloss(db, neko, "de", "Katze");
  await addGloss(db, inu, "en", "dog");
  await db.run("INSERT INTO examples (lexeme_id, text, translation, translation_lang, source) VALUES (?, '猫がいる', 'Da ist eine Katze', 'de', 'test')", [neko]);
  await db.run("INSERT INTO lexeme_forms (lexeme_id, lang, form_key) VALUES (?, 'ja', 'ねこ')", [neko]);
  await db.run("INSERT INTO categories (name, kind) VALUES ('Tiere', 'topic')");
  await db.run("INSERT INTO lexeme_categories (lexeme_id, category_id) VALUES (?, (SELECT id FROM categories WHERE name = 'Tiere'))", [neko]);
  await db.run("INSERT INTO lexeme_relations (lexeme_id, kind, target_lemma, target_key, source) VALUES (?, 'synonym', 'ネコ', 'ネコ', 'test')", [neko]);
  await db.run("INSERT INTO lexeme_inflections (lexeme_id, form, tags, source) VALUES (?, '猫たち', 'plural', 'test')", [neko]);
  await db.run("INSERT INTO lexeme_audio (lexeme_id, url, source, created_at) VALUES (?, 'https://commons/neko.ogg', 'commons', 1)", [neko]);
  await db.run("INSERT INTO lexeme_audio (lexeme_id, url, source, created_at, user_id, media_key) VALUES (?, 'own', 'user', 1, ?, 'rec/1.webm')", [neko, user]);
  await db.run("INSERT INTO entry_reviews (lexeme_id, gloss_lang, status, reviewer_id, reviewed_at) VALUES (?, 'de', 'verified', ?, 5)", [neko, user]);
  await db.run("INSERT INTO import_runs (source, lang, file, rows, imported_at) VALUES ('jmdict', 'ja', 'jmdict-eng@2026-11-09', 2, 3)");
  await ensureSystemUser(db, 1);
  await db.run(
    "INSERT INTO public_collections (id, user_id, kind, lang, title, title_key, description, owner_name, item_count, items, updated_at) VALUES ('seed-tiere', ?, 'media', 'ja', 'Tiere', 'tiere', '', 'VoChat', 1, '[]', 1)",
    [SYSTEM_USER_ID],
  );
  await db.run("INSERT INTO sync_rows (user_id, entity, id, data, updated_at, deleted, seq) VALUES (?, 'collections', 'seed-tiere', '{}', 1, 0, 1)", [SYSTEM_USER_ID]);
  // Nutzerdaten
  await db.run("INSERT INTO sync_rows (user_id, entity, id, data, updated_at, deleted, seq) VALUES (?, 'cards', 'c1', '{}', 1, 0, 2)", [user]);
  await db.run("INSERT INTO app_settings (key, value) VALUES ('app_secret', 'geheim')");
  return { user, neko };
}

describe("content snapshot", () => {
  it("round-trips dictionary and curation without user data", async () => {
    const { neko } = await fill(src);
    const lines = await collect(src);
    const text = lines.join("");
    expect(text).not.toContain("u@example.com");
    expect(text).not.toContain("geheim");
    expect(text).not.toContain("rec/1.webm");
    expect(JSON.parse(lines.at(-1)!)).toMatchObject({ done: true, tables: { lexemes: 2, senses: 2, lexeme_audio: 1, sync_rows: 1 } });

    const r = await importSnapshot(dst, fromArray(lines));
    expect(r.tables.lexemes).toBe(2);
    expect(await dst.all("SELECT id, lemma FROM lexemes ORDER BY id")).toEqual([{ id: 7, lemma: "猫" }, { id: 9, lemma: "犬" }]);
    expect(await dst.get("SELECT gloss FROM senses WHERE lexeme_id = ? AND gloss_lang = 'de'", [neko])).toEqual({ gloss: "Katze" });
    expect(await dst.get("SELECT status, reviewer_id FROM entry_reviews WHERE lexeme_id = ?", [neko])).toEqual({ status: "verified", reviewer_id: null });
    expect(Number((await dst.get<{ n: number }>("SELECT COUNT(*) AS n FROM lexeme_audio"))!.n)).toBe(1);
    expect(Number((await dst.get<{ n: number }>("SELECT COUNT(*) AS n FROM lexeme_categories"))!.n)).toBe(1);
    // nur das Systemkonto, kein Nutzer; die Sammlung bekommt eine neue Sync-Sequenz
    expect(await dst.all("SELECT id FROM users")).toEqual([{ id: SYSTEM_USER_ID }]);
    expect(await dst.get("SELECT user_id, entity FROM sync_rows WHERE id = 'seed-tiere'")).toEqual({ user_id: SYSTEM_USER_ID, entity: "collections" });
    expect(await dst.get("SELECT 1 AS ok FROM app_settings WHERE key = 'app_secret'")).toBeUndefined();
    // IDs laufen nach dem Einspielen weiter (Postgres: Sequenz nachgezogen)
    const next = await dst.get<{ id: number }>("INSERT INTO lexemes (lang, lemma, lemma_key, pos) VALUES ('ja', '鳥', '鳥', 'noun') RETURNING id");
    expect(next!.id).toBeGreaterThan(9);
  });

  it("derives listed and glossed and keeps their triggers working afterwards", async () => {
    // Grundwort nach seiner Form (höhere ID), ein ausgeblendetes Grundwort und eine ausgeblendete Bedeutung
    const forms = [await addLexeme(src, { lang: "fa", lemma: "کردم" }), await addLexeme(src, { lang: "fa", lemma: "رفتم" })];
    const bases = [await addLexeme(src, { lang: "fa", lemma: "کردن" }), await addLexeme(src, { lang: "fa", lemma: "رفتن" })];
    for (let i = 0; i < 2; i++) await src.run("UPDATE lexemes SET base_id = ? WHERE id = ?", [bases[i], forms[i]]);
    await addGloss(src, bases[0], "de", "machen");
    await addGloss(src, bases[1], "de", "gehen");
    await src.run("UPDATE lexemes SET hidden = 1 WHERE id = ?", [bases[1]]);
    await src.run("UPDATE senses SET hidden = 1 WHERE lexeme_id = ?", [bases[1]]);
    const flags = (db: Db) => db.all("SELECT id, listed, glossed FROM lexemes ORDER BY id");
    await importSnapshot(dst, fromArray(await collect(src)));
    expect(await flags(dst)).toEqual(await flags(src));
    for (const db of [src, dst]) {
      await db.run("UPDATE lexemes SET hidden = 0 WHERE id = ?", [bases[1]]);
      await db.run("DELETE FROM senses WHERE lexeme_id = ?", [bases[0]]);
    }
    expect(await flags(dst)).toEqual(await flags(src));
    expect((await flags(dst)).map((r) => [Number(r.listed), Number(r.glossed)])).toEqual([[0, 0], [0, 0], [1, 0], [1, 0]]);
  });

  it("refuses a non-empty dictionary and incomplete files, without partial writes", async () => {
    await fill(src);
    const lines = await collect(src);

    await addLexeme(dst, { lang: "de", lemma: "Haus" });
    await expect(importSnapshot(dst, fromArray(lines))).rejects.toThrow(/nicht leer/);

    const fresh = await testDb();
    try {
      await expect(importSnapshot(fresh, fromArray(lines.slice(0, -1)))).rejects.toThrow(/unvollständig/);
      expect(await fresh.get("SELECT 1 AS ok FROM lexemes")).toBeUndefined();
      await expect(importSnapshot(fresh, fromArray(['{"hello":1}\n']))).rejects.toThrow(/Keine VoChat-Inhaltsdatei/);
    } finally {
      await fresh.close();
    }
  });

  it("carries collection groups and texts, and still imports snapshots without these columns", async () => {
    await fill(src);
    const texts = JSON.stringify({ title: { de: "Tiere", en: "Animals" } });
    await src.run("UPDATE public_collections SET group_key = 'natur', texts = ? WHERE id = 'seed-tiere'", [texts]);
    const lines = await collect(src);
    const stored = "SELECT title, group_key, texts FROM public_collections WHERE id = 'seed-tiere'";
    await importSnapshot(dst, fromArray(lines));
    expect(await dst.get(stored)).toEqual({ title: "Tiere", group_key: "natur", texts });

    // Älterer Stand: die Spalten fehlen in Kopf- und Datenzeile.
    const old = [...lines];
    const start = old.findIndex((l) => l.includes('"table":"public_collections"'));
    const head = JSON.parse(old[start]) as { table: string; columns: string[] };
    const keep = (_: unknown, i: number) => !["group_key", "texts"].includes(head.columns[i]);
    old[start] = JSON.stringify({ ...head, columns: head.columns.filter(keep) }) + "\n";
    old[start + 1] = JSON.stringify((JSON.parse(old[start + 1]) as unknown[]).filter(keep)) + "\n";
    const fresh = await testDb();
    try {
      await importSnapshot(fresh, fromArray(old));
      expect(await fresh.get(stored)).toEqual({ title: "Tiere", group_key: null, texts: null });
    } finally {
      await fresh.close();
    }
  });

  it("skips columns the current schema no longer has", async () => {
    await fill(src);
    const lines = (await collect(src)).map((l) => {
      const ctl = l.startsWith("{") ? JSON.parse(l) : null;
      return ctl?.table === "categories" ? JSON.stringify({ table: "categories", columns: [...ctl.columns, "veraltet"] }) + "\n" : l;
    });
    // Datenzeilen der Kategorien um einen Wert ergänzen
    const start = lines.findIndex((l) => l.includes('"table":"categories"'));
    lines[start + 1] = JSON.stringify([...JSON.parse(lines[start + 1]), "x"]) + "\n";
    const log: string[] = [];
    await importSnapshot(dst, fromArray(lines), (l) => log.push(l));
    expect(log.some((l) => l.includes("categories: Spalten nicht mehr im Schema, übergangen: veraltet"))).toBe(true);
    expect(await dst.get("SELECT name FROM categories")).toEqual({ name: "Tiere" });
  });
});

describe("auto import on start", () => {
  it("imports a configured snapshot into an empty dictionary, but never over existing data", async () => {
    await fill(src);
    const dir = mkdtempSync(join(tmpdir(), "vochat-snap-"));
    try {
      const file = join(dir, "vochat-content.jsonl.gz");
      writeFileSync(file, gzipSync((await collect(src)).join("")));
      configureSeeds({ snapshot: file });
      const job = await autoImportSnapshot(dst, () => {});
      expect(job?.taskId).toBe("snapshot");
      for (let i = 0; i < 500 && getSeedJob(job!.id)?.status === "running"; i++) await new Promise((r) => setTimeout(r, 10));
      expect(getSeedJob(job!.id)).toMatchObject({ status: "done", error: null });
      expect(Number((await dst.get<{ n: number }>("SELECT COUNT(*) AS n FROM lexemes"))!.n)).toBe(2);
      expect(await dst.get("SELECT source FROM import_runs WHERE source = 'snapshot'")).toEqual({ source: "snapshot" });
      // zweiter Start: Wörterbuch nicht mehr leer → nichts passiert
      expect(await autoImportSnapshot(dst, () => {})).toBeNull();
      // Neues Image mit neuerem Stand: das Wörterbuch wird aktualisiert, danach ist wieder Ruhe.
      await addLexeme(src, { lang: "ja", lemma: "鳥", pos: "noun" });
      const newer: string[] = [];
      for await (const l of snapshotLines(src, 1_800_000_000_000)) newer.push(l);
      writeFileSync(file, gzipSync(newer.join("")));
      const update = await autoImportSnapshot(dst, () => {});
      for (let i = 0; i < 500 && getSeedJob(update!.id)?.status === "running"; i++) await new Promise((r) => setTimeout(r, 10));
      expect(getSeedJob(update!.id)).toMatchObject({ status: "done", error: null });
      expect(Number((await dst.get<{ n: number }>("SELECT COUNT(*) AS n FROM lexemes"))!.n)).toBe(3);
      expect(await autoImportSnapshot(dst, () => {})).toBeNull();
      // Anders entstandenes Wörterbuch (Entwicklung): nie automatisch überschreiben.
      expect(await autoImportSnapshot(src, () => {})).toBeNull();
    } finally {
      resetSeeds();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("does nothing without a snapshot file", async () => {
    configureSeeds({ snapshot: join(tmpdir(), "gibt-es-nicht.jsonl.gz") });
    try {
      expect(await autoImportSnapshot(dst, () => {})).toBeNull();
    } finally {
      resetSeeds();
    }
  });
});

describe("content snapshot download", () => {
  it("is admin only and served through a short-lived signed link", async () => {
    await fill(src);
    let t = 1_700_000_000_000;
    const app = createApp({ db: src, now: () => t, appSecret: "test-secret" });
    const req = (path: string, init: { method?: string; token?: string; body?: unknown } = {}) =>
      app.request(path, {
        method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
        headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
    const register = async (email: string) =>
      (await (await req("/auth/register", { body: { email, password: "geheimes-passwort", name: "X", nativeLang: "de" } })).json()) as { token: string; user: { id: string } };

    const plain = await register("plain@example.com");
    expect((await req("/admin/content-snapshot/link", { token: plain.token, body: {} })).status).toBe(403);
    const adm = await register("admin@example.com");
    await grantRole(src, adm.user.id, "admin", "", t);

    const { url } = (await (await req("/admin/content-snapshot/link", { token: adm.token, body: {} })).json()) as { url: string };
    expect(url).toMatch(/^\/content-snapshot\?exp=\d+&s=/);
    expect((await req(url.replace(/s=[^&]+/, "s=falsch"))).status).toBe(403);

    const res = await req(url);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("vochat-content-");
    const lines = gunzipSync(Buffer.from(await res.arrayBuffer())).toString("utf8").trim().split("\n");
    expect(JSON.parse(lines[0])).toMatchObject({ format: "vochat-content", version: 1 });
    expect(JSON.parse(lines.at(-1)!)).toMatchObject({ done: true });
    expect(lines.join("\n")).not.toContain("admin@example.com");

    t += 6 * 60_000; // abgelaufen
    expect((await req(url)).status).toBe(403);
  });
});
