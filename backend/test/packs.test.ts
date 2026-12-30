import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PACK_PART_SIZE, type PackCatalog, type PackChanges, type PackInfo, type PackPart } from "@vochat/shared";
import { createApp } from "../src/app.js";
import { SYSTEM_USER_ID } from "../src/catalog.js";
import type { Db } from "../src/db/index.js";
import { browseLexemes, searchLexemes } from "../src/dictionary.js";
import { expertAction } from "../src/expert.js";
import { addInflection } from "../src/importers/common.js";
import { markDictionaryDirty, markPending, publishDictionary, publishPending } from "../src/packs.js";
import { ensureSystemUser } from "../src/snapshot.js";
import { LEVEL_PATHS } from "../src/starter-paths.js";
import { createUser } from "../src/users.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

let db: Db;
beforeEach(async () => {
  db = await testDb();
});
afterEach(async () => {
  await db.close();
});

const req = (app: ReturnType<typeof createApp>, path: string, gzip = true) => app.request(path, { headers: gzip ? { "accept-encoding": "gzip" } : {} });
async function body<T>(res: Response): Promise<T> {
  const raw = Buffer.from(await res.arrayBuffer());
  return JSON.parse((res.headers.get("content-encoding") === "gzip" ? gunzipSync(raw) : raw).toString("utf8")) as T;
}
const versionOf = async (lang = "fa") => Number((await db.get<{ version: number }>("SELECT version FROM dict_versions WHERE lang = ?", [lang]))?.version ?? 0);

/** کردن mit einer Form als eigenem Eintrag, dazu zwei weitere Wörter. */
async function fixture() {
  const kardan = await addLexeme(db, { lang: "fa", lemma: "کردن", pos: "verb", rank: 1 });
  await addGloss(db, kardan, "de", "machen");
  await addGloss(db, kardan, "en", "to do");
  await addInflection(db, kardan, "fa", "کن", ["imperative"], 0, "test");
  await db.run("INSERT INTO lexeme_forms (lexeme_id, lang, form_key) VALUES (?, 'fa', 'کرذن')", [kardan]);
  const kanam = await addLexeme(db, { lang: "fa", lemma: "کنم", pos: "verb" });
  await db.run("UPDATE lexemes SET base_id = ?, base_label = '1. Person Singular' WHERE id = ?", [kardan, kanam]);
  const ab = await addLexeme(db, { lang: "fa", lemma: "آب", pos: "noun", rank: 2 });
  await addGloss(db, ab, "en", "water");
  const nan = await addLexeme(db, { lang: "fa", lemma: "نان", pos: "noun" });
  return { kardan, kanam, ab, nan };
}

describe("offline packs", () => {
  it("raises the version only when something in a pack changes", async () => {
    const { kardan, ab } = await fixture();
    expect(await publishDictionary(db)).toEqual([{ lang: "fa", version: 1, words: 3, changed: 3, removed: 0 }]);
    expect((await publishDictionary(db))[0]).toMatchObject({ version: 1, changed: 0, removed: 0 });
    // Nichts, was im Paket steht.
    await db.run("UPDATE lexemes SET frequency_count = 99 WHERE id = ?", [ab]);
    expect((await publishDictionary(db))[0]).toMatchObject({ version: 1 });
    await addGloss(db, kardan, "es", "hacer");
    expect((await publishDictionary(db))[0]).toMatchObject({ version: 2, changed: 1, removed: 0 });
    expect(await versionOf()).toBe(2);
  });

  it("delivers exactly the changed and removed words since a version", async () => {
    const { kardan, kanam, ab, nan } = await fixture();
    // Genug unveränderte Wörter, damit drei Änderungen unter der 20-%-Grenze bleiben.
    for (let i = 0; i < 20; i++) await addLexeme(db, { lang: "fa", lemma: `کلمه${i}`, rank: 100 + i });
    await publishDictionary(db);
    await db.run("UPDATE lexemes SET base_label = '1. Person' WHERE id = ?", [kanam]); // ändert das Grundwort
    await db.run("UPDATE lexemes SET hidden = 1 WHERE id = ?", [ab]);
    const neu = await addLexeme(db, { lang: "fa", lemma: "شب" });
    await publishDictionary(db);

    const app = createApp({ db });
    const delta = await body<PackChanges>(await req(app, "/packs/fa/changes?since=1&native=de"));
    expect(delta).toMatchObject({ from: 1, version: 2, full: false, removed: [ab] });
    expect(delta.words.map((w) => w[0]).sort((a, b) => a - b)).toEqual([kardan, neu].sort((a, b) => a - b));
    expect(delta.words.map((w) => w[0])).not.toContain(nan);

    expect(await body<PackChanges>(await req(app, "/packs/fa/changes?since=2"))).toMatchObject({ full: false, words: [], removed: [] });
    for (const since of [0, 3]) expect(await body<PackChanges>(await req(app, `/packs/fa/changes?since=${since}`))).toMatchObject({ full: true, words: [], removed: [] });
    expect((await req(app, "/packs/ja/changes?since=1")).status).toBe(404);

    // Wieder sichtbar: kommt als geändert zurück. Mehr als 20 % geändert: neu laden.
    await db.run("UPDATE lexemes SET hidden = 0 WHERE id = ?", [ab]);
    await publishDictionary(db);
    expect((await body<PackChanges>(await req(app, "/packs/fa/changes?since=2"))).words.map((w) => w[0])).toEqual([ab]);
    await db.run("UPDATE lexemes SET cefr = 'A1' WHERE lang = 'fa'");
    await publishDictionary(db);
    expect((await body<PackChanges>(await req(app, "/packs/fa/changes?since=3"))).full).toBe(true);
  });

  it("puts forms of form lexemes under the base word, with glosses in the native language or English", async () => {
    const { kardan, ab, nan } = await fixture();
    await publishDictionary(db);
    const app = createApp({ db });
    const part = await body<PackPart>(await req(app, "/packs/fa/parts/0?native=de&v=1"));
    expect(part).toMatchObject({ format: 1, lang: "fa", version: 1, part: 0 });
    expect(part.words.map((w) => w[0])).toEqual([kardan, ab, nan]);
    const [word, water, bread] = part.words;
    expect(word).toEqual([
      kardan,
      "کردن",
      "verb",
      null,
      null,
      1,
      null,
      ["machen"],
      "de",
      0,
      ["کرذن"],
      [
        ["کن", "imperative", null],
        ["کنم", "", "1. Person Singular"],
      ],
    ]);
    expect(water.slice(7, 9)).toEqual([["water"], "en"]);
    expect(bread.slice(7, 9)).toEqual([[], null]);
  });

  it("splits into complete, non-overlapping parts and caches them on disk, one version at a time", async () => {
    const total = PACK_PART_SIZE + 3;
    for (let from = 0; from < total; from += 1000) {
      const n = Math.min(1000, total - from);
      const params: (string | number)[] = [];
      for (let i = from; i < from + n; i++) params.push(`w${i}`, `w${i}`, total - i);
      await db.run(`INSERT INTO lexemes (lang, lemma, lemma_key, frequency_rank) VALUES ${Array.from({ length: n }, () => "('de', ?, ?, ?)").join(", ")}`, params);
    }
    await publishDictionary(db);
    const dir = mkdtempSync(join(tmpdir(), "vochat-packs-"));
    try {
      const app = createApp({ db, packCacheDir: dir });
      const [info] = await body<PackInfo[]>(await req(app, "/packs?native=de"));
      expect(info).toMatchObject({ lang: "de", version: 1, words: total, parts: 2 });
      expect(info.bytes).toBeGreaterThan(0);

      const [a, b, a2] = await Promise.all([0, 1, 0].map((n) => req(app, `/packs/de/parts/${n}?v=1`)));
      expect(a.headers.get("cache-control")).toContain("immutable");
      expect(a.headers.get("content-encoding")).toBe("gzip");
      const parts = [await body<PackPart>(a), await body<PackPart>(b)];
      expect(await body<PackPart>(a2)).toEqual(parts[0]);
      const ids = parts.flatMap((p) => p.words.map((w) => w[0]));
      expect(ids.length).toBe(total);
      expect(new Set(ids).size).toBe(total);
      expect(parts[0].words.length).toBe(PACK_PART_SIZE);
      expect(parts[0].words[0][5]).toBe(1); // häufigstes zuerst
      expect((await req(app, "/packs/de/parts/2?v=1")).status).toBe(404);
      expect((await body<PackInfo[]>(await req(app, "/packs")))[0].bytes).toBeLessThan(info.bytes);
      expect(readdirSync(dir).length).toBe(2);

      await db.run("UPDATE lexemes SET cefr = 'A1' WHERE lemma = 'w1'");
      await publishDictionary(db);
      const stale = await req(app, "/packs/de/parts/0?v=1");
      expect(stale.status).toBe(409);
      expect(await stale.json()).toMatchObject({ version: 2 });
      // Ohne gzip-Unterstützung entpackt; alte Teile verschwinden.
      const plain = await req(app, "/packs/de/parts/0?v=2", false);
      expect(plain.headers.get("content-encoding")).toBeNull();
      expect(((await plain.json()) as PackPart).words.length).toBe(PACK_PART_SIZE);
      expect(readdirSync(dir).length).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("serves a catalog with items, and empty lists for languages without content", async () => {
    await ensureSystemUser(db, 1);
    const house = await addLexeme(db, { lang: "de", lemma: "Haus", pos: "noun", cefr: "A1", rank: 3 });
    await addGloss(db, house, "en", "house");
    await db.run(
      "INSERT INTO public_collections (id, user_id, kind, lang, title, title_key, description, owner_name, item_count, items, updated_at) VALUES ('seed-x', ?, 'media', 'de', 'X', 'x', '', 'VoChat', 1, ?, 1)",
      [SYSTEM_USER_ID, JSON.stringify([{ lemma: "Haus", lang: "de", lexemeId: house, gloss: "Haus" }])],
    );
    await publishDictionary(db);
    const app = createApp({ db });
    const catalog = await body<PackCatalog>(await req(app, "/packs/de/catalog?native=en"));
    expect(catalog).toMatchObject({ format: 1, lang: "de", version: 1 });
    expect(catalog.collections.map((c) => c.id)).toEqual(["seed-x"]);
    expect(catalog.details["seed-x"].items?.[0]).toMatchObject({ gloss: "house", glossLang: "en" });
    expect(catalog.paths.length).toBeGreaterThan(0);
    for (const p of catalog.paths) expect(catalog.details[p.id].items).toBeDefined();
    // Mit Stufen-Dateien ersetzen die Einheiten die aus dem Wörterbuch berechneten Niveau-Pfade.
    if (LEVEL_PATHS.has("de")) {
      expect(catalog.details["builtin:de:A1"]).toBeUndefined();
      expect(catalog.details["builtin:de:start1"].items!.length).toBeGreaterThan(0);
    } else expect(catalog.details["builtin:de:A1"].items?.map((i) => i.lexemeId)).toEqual([house]);
    expect(await body<PackCatalog>(await req(app, "/packs/ja/catalog"))).toMatchObject({ version: 0, paths: [], roadmap: [], levels: [], collections: [], details: {} });
  });

  it("names the catalog content, so devices learn about new collections without a new version", async () => {
    await ensureSystemUser(db, 1);
    await addLexeme(db, { lang: "de", lemma: "Haus", pos: "noun", rank: 3 });
    await publishDictionary(db);
    const app = createApp({ db });
    const info = async () => (await body<PackInfo[]>(await req(app, "/packs?native=en")))[0];
    const catalog = async () => body<PackCatalog>(await req(app, "/packs/de/catalog?native=en"));
    const first = (await info()).catalogVersion;
    expect(first).toMatch(/^[0-9a-f]{12}$/);
    expect((await catalog()).catalogVersion).toBe(first);

    const insert = (title: string, updatedAt: number) =>
      db.run(
        `INSERT INTO public_collections (id, user_id, kind, lang, title, title_key, description, owner_name, item_count, items, updated_at)
         VALUES ('seed-x', ?, 'media', 'de', ?, 'x', '', 'VoChat', 0, '[]', ?) ON CONFLICT (id) DO UPDATE SET title = excluded.title, updated_at = excluded.updated_at`,
        [SYSTEM_USER_ID, title, updatedAt],
      );
    await insert("X", 1);
    const added = (await info()).catalogVersion;
    expect(added).not.toBe(first);
    expect((await catalog()).collections.map((c) => c.title)).toEqual(["X"]);
    expect((await info()).version).toBe(1);

    await insert("X", 2); // erneutes Seeden ohne Änderung
    expect((await info()).catalogVersion).toBe(added);
    await insert("Y", 3);
    expect((await info()).catalogVersion).not.toBe(added);
    expect((await catalog()).collections.map((c) => c.title)).toEqual(["Y"]);
  });

  it("publishes missing languages once, and debounced after expert changes", async () => {
    const { ab } = await fixture();
    const log: string[] = [];
    await publishPending(db, (l) => log.push(l));
    await publishPending(db, (l) => log.push(l));
    expect(log.length).toBe(1);

    const user = await createUser(db, { email: "e@example.com", name: "E", nativeLang: "de", passwordHash: "x" }, 1);
    await expertAction(db, user, ab, { action: "addSense", glossLang: "de", gloss: "Wasser" }, 2);
    expect(await versionOf()).toBe(1); // erst nach der Entprellzeit
    markDictionaryDirty(db, "fa", 5); // ersetzt den wartenden 30-s-Lauf
    for (let i = 0; i < 200 && (await versionOf()) === 1; i++) await new Promise((r) => setTimeout(r, 10));
    expect(await versionOf()).toBe(2);
  });

  it("catches up at start after an interrupted run", async () => {
    const { kardan, ab } = await fixture();
    await publishDictionary(db);
    const quiet = () => {};
    // Änderung entprellt vorgemerkt, Server startet vor Ablauf neu.
    await addGloss(db, ab, "de", "Wasser");
    markDictionaryDirty(db, "fa");
    expect(await versionOf()).toBe(1);
    await publishPending(db, quiet);
    expect(await versionOf()).toBe(2);
    // Abgebrochener Seed-Job: alle Sprachen vorgemerkt.
    await addGloss(db, kardan, "de", "tun", 1);
    await markPending(db, "*");
    await publishPending(db, quiet);
    expect(await versionOf()).toBe(3);
    expect(await db.all("SELECT key FROM app_settings WHERE key LIKE 'pack_pending:%'")).toEqual([]);
  });

  it("keeps browse and search correct without ever publishing", async () => {
    const { kardan, kanam, ab, nan } = await fixture();
    const ids = async (opts: { q?: string; glossed?: boolean } = {}) =>
      (await browseLexemes(db, { lang: "fa", nativeLang: "de", limit: 50, offset: 0, ...opts })).items.map((i) => i.id);
    expect(await ids()).toEqual([kardan, ab, nan]);
    expect(await ids({ glossed: true })).toEqual([kardan, ab]);
    expect(await ids({ q: "کنم" })).toEqual([kardan]);
    // Grundwort ausgeblendet: Die Form steht für sich; wieder sichtbar: verschwindet sie.
    await db.run("UPDATE lexemes SET hidden = 1 WHERE id = ?", [kardan]);
    expect(await ids()).toEqual([ab, nan, kanam]);
    await db.run("UPDATE lexemes SET hidden = 0 WHERE id = ?", [kardan]);
    expect(await ids()).toEqual([kardan, ab, nan]);
    await db.run("UPDATE senses SET hidden = 1 WHERE lexeme_id = ?", [ab]);
    expect(await ids({ glossed: true })).toEqual([kardan]);
    expect((await searchLexemes(db, { lang: "fa", q: "کن", nativeLang: "de", limit: 10 })).map((l) => l.id)).toEqual([kardan]);
  });
});
