import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { untarFile } from "../src/seeds/dictionary.js";
import { createApp } from "../src/app.js";
import { grantRole } from "../src/community.js";
import type { Db } from "../src/db/index.js";
import { configureSeeds, registerSeedTask, resetSeeds } from "../src/seeds/jobs.js";
import { mergeGloss } from "../src/seeds/publicCollections.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

let db: Db;
let app: ReturnType<typeof createApp>;
let tmp: string;

const req = (path: string, init: { method?: string; body?: unknown; token?: string } = {}) =>
  app.request(path, {
    method: init.method ?? (init.body !== undefined ? "POST" : "GET"),
    headers: {
      ...(init.body !== undefined ? { "content-type": "application/json" } : {}),
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });

async function user(email: string) {
  const res = await req("/auth/register", { body: { email, password: "geheimes-passwort", name: email.split("@")[0], nativeLang: "de" } });
  return (await res.json()) as { token: string; user: { id: string } };
}

async function admin() {
  const u = await user("admin@example.com");
  await grantRole(db, u.user.id, "admin", "", Date.now());
  return u;
}

type Job = { id: string; status: string; log: string[]; error: string | null };
async function waitFor(token: string, id: string): Promise<Job> {
  for (let i = 0; i < 200; i++) {
    const job = (await (await req(`/admin/seeds/jobs/${id}`, { token })).json()) as Job;
    if (job.status !== "running") return job;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error("Job ist nicht fertig geworden");
}

beforeEach(async () => {
  db = await testDb();
  app = createApp({ db });
  tmp = mkdtempSync(join(tmpdir(), "vochat-seeds-"));
});

afterEach(() => {
  resetSeeds();
  rmSync(tmp, { recursive: true, force: true });
});

describe("mergeGloss", () => {
  it("keeps the curated gloss first and appends short new terms up to four alternatives", () => {
    expect(mergeGloss("Haus, Heim", ["heim", "Gebäude", "Wohnung", "Bleibe"])).toEqual({ gloss: "Haus, Heim; Gebäude; Wohnung", added: 2 });
    expect(mergeGloss("a; b; c; d", ["e"])).toEqual({ gloss: "a; b; c; d", added: 0 });
    expect(mergeGloss("Haus", ["ein sehr langer Begriff mit vielen Wörtern"])).toEqual({ gloss: "Haus", added: 0 });
  });
});

describe("admin seeds", () => {
  it("is admin only", async () => {
    const u = await user("u@example.com");
    expect((await req("/admin/seeds")).status).toBe(401);
    expect((await req("/admin/seeds", { token: u.token })).status).toBe(403);
    expect((await req("/admin/seeds/starter/run", { token: u.token, body: {} })).status).toBe(403);
    expect((await req("/admin/seeds/jobs/x", { token: u.token })).status).toBe(403);
  });

  it("lists the tasks with availability, runs and language counts", async () => {
    const a = await admin();
    const lexeme = await addLexeme(db, { lang: "de", lemma: "Haus" });
    await db.run("INSERT INTO import_runs (source, lang, file, rows, imported_at) VALUES ('wordhoard', 'de', 'x.csv', 5, 1)");
    const overview = await (await req("/admin/seeds", { token: a.token })).json();
    // Nur der Gesamt-Job ist sichtbar; die Bausteine laufen in fester Reihenfolge darin.
    expect(overview.tasks.map((t: { id: string }) => t.id)).toEqual(["initial", "snapshot", "link-forms"]);
    expect(overview.runs).toEqual([{ source: "wordhoard", lang: "de", file: "x.csv", rows: 5, importedAt: 1 }]);
    expect(overview.languages).toEqual([expect.objectContaining({ lang: "de", lexemes: 1 })]);
    expect(overview.jobs).toEqual([]);
    expect(lexeme).toBeGreaterThan(0);
  });

  it("answers 404 for unknown tasks and jobs", async () => {
    const a = await admin();
    expect((await req("/admin/seeds/nope/run", { token: a.token, body: {} })).status).toBe(404);
    expect((await req("/admin/seeds/jobs/nope", { token: a.token })).status).toBe(404);
  });

  it("refuses unavailable tasks and names the missing files", async () => {
    const a = await admin();
    configureSeeds({ seedDir: join(tmp, "leer") });
    const res = await req("/admin/seeds/public-collections/run", { token: a.token, body: {} });
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.missing).toHaveLength(1);
  });

  it("downloads missing JMdict files from the latest jmdict-simplified release", async () => {
    const a = await admin();
    const cache = join(tmp, "cache");
    configureSeeds({ cacheDir: cache });
    const words = (lang: string) => [{ id: "1", kanji: [{ text: "猫", common: true, tags: [] }], kana: [{ text: "ねこ", common: true, tags: [], appliesToKanji: ["*"] }], sense: [{ partOfSpeech: ["n"], gloss: [{ lang, text: lang === "eng" ? "cat" : "Katze" }], examples: [] }] }];
    const dict = (lang: string) => JSON.stringify({ version: "3.6.2", languages: [lang], dictDate: "2026-11-09", words: words(lang) });
    const tag = "3.6.2+20261109214828";
    const files: Record<string, string> = {
      [`jmdict-eng-${tag}.json.tgz`]: dict("eng"),
      [`jmdict-ger-${tag}.json.tgz`]: dict("ger"),
      [`jmdict-examples-eng-${tag}.json.tgz`]: dict("eng"),
    };
    const fetched: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      fetched.push(url);
      if (url.includes("api.github.com")) {
        const assets = [`jmdict-eng-common-${tag}.json.tgz`, ...Object.keys(files)].map((name) => ({ name, browser_download_url: `https://dl/${name}` }));
        return new Response(JSON.stringify({ tag_name: tag, assets }));
      }
      const name = url.replace("https://dl/", "");
      return new Response(gzipSync(tarOf(name.replace(/\+\d+\.json\.tgz$/, ".json"), files[name])));
    });
    try {
      const res = await req("/admin/seeds/jmdict/run", { token: a.token, body: {} });
      expect(res.status).toBe(202);
      const job = await waitFor(a.token, ((await res.json()) as Job).id);
      expect(job.error).toBeNull();
      expect(job.status).toBe("done");
    } finally {
      vi.unstubAllGlobals();
    }
    // Release nur einmal abgefragt, die "common"-Variante nicht genommen
    expect(fetched.filter((u) => u.includes("api.github.com"))).toHaveLength(1);
    expect(fetched.some((u) => u.includes("common"))).toBe(false);
    expect(readdirSync(cache).sort()).toEqual(["jmdict-eng-3.6.2.json", "jmdict-examples-eng-3.6.2.json", "jmdict-ger-3.6.2.json"]);
    expect(await db.get("SELECT 1 AS ok FROM lexemes WHERE lang = 'ja' AND lemma = '猫'")).toBeTruthy();
  });
});

/** Minimales ustar-Archiv mit einer Datei (für die Download-Tests). */
function tarOf(name: string, content: string): Buffer {
  const data = Buffer.from(content);
  const h = Buffer.alloc(512);
  h.write(name, 0);
  h.write("0000644\0", 100);
  h.write(`${data.length.toString(8).padStart(11, "0")}\0`, 124);
  h.write("0", 156);
  h.write("ustar\0", 257);
  return Buffer.concat([h, data, Buffer.alloc((512 - (data.length % 512)) % 512), Buffer.alloc(1024)]);
}

describe("untarFile", () => {
  it("finds the file by extension, also with GNU long names", () => {
    expect(untarFile(tarOf("x.json", "{}"), ".json")).toEqual({ name: "x.json", data: Buffer.from("{}") });
    const long = `${"a".repeat(120)}.json`;
    const longHeader = tarOf("././@LongLink", long);
    longHeader[156] = 0x4c;
    const archive = Buffer.concat([longHeader.subarray(0, 1024), tarOf("kurz", "[1]")]);
    expect(untarFile(archive, ".json")).toEqual({ name: long, data: Buffer.from("[1]") });
    expect(untarFile(tarOf("x.txt", "a"), ".json")).toBeNull();
  });
});

describe("admin seeds (continued)", () => {

  it("runs public-collections: curated gloss first, short dictionary terms appended", async () => {
    const a = await admin();
    const seedDir = join(tmp, "seeds");
    mkdirSync(seedDir);
    writeFileSync(
      join(seedDir, "public-songs-de.json"),
      JSON.stringify({
        collections: [
          {
            id: "seed-test-lied",
            title: "Testlied",
            mediaType: "song",
            description: "Nur zum Testen",
            level: "A1",
            items: [
              { lemma: "Haus", gloss: "Haus, Heim" },
              { lemma: "Unbekannt", gloss: "fremd" },
            ],
          },
        ],
      }),
    );
    configureSeeds({ seedDir });
    const lexeme = await addLexeme(db, { lang: "de", lemma: "Haus", pos: "noun" });
    await addGloss(db, lexeme, "de", "Heim; Gebäude; Wohnung; Bleibe");

    const res = await req("/admin/seeds/public-collections/run", { token: a.token, body: {} });
    expect(res.status).toBe(202);
    const started = (await res.json()) as Job & { taskId: string };
    expect(started.taskId).toBe("public-collections");

    const job = await waitFor(a.token, started.id);
    expect(job.status).toBe("done");
    expect(job.error).toBeNull();
    expect(job.log.some((l) => l.includes("1 Sammlungen angelegt"))).toBe(true);

    const row = await db.get<{ data: string }>("SELECT data FROM sync_rows WHERE entity = 'collections' AND id = 'seed-test-lied'");
    const items = (JSON.parse(row!.data) as { items: { lemma: string; gloss: string; lexemeId: number | null }[] }).items;
    expect(items[0]).toMatchObject({ lemma: "Haus", lexemeId: lexeme, gloss: "Haus, Heim; Gebäude; Wohnung" });
    expect(items[1]).toMatchObject({ lemma: "Unbekannt", lexemeId: null, gloss: "fremd" });

    const log = await db.all<{ action: string; item_id: string }>("SELECT action, item_id FROM audit_log WHERE action = 'admin.seed_run'");
    expect(log).toEqual([{ action: "admin.seed_run", item_id: "public-collections" }]);
    const overview = await (await req("/admin/seeds", { token: a.token })).json();
    expect(overview.jobs.map((j: Job) => j.id)).toEqual([started.id]);
  });

  it("allows only one running job and reports failures", async () => {
    const a = await admin();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    registerSeedTask({
      id: "slow",
      title: "Langsam",
      description: "Test",
      group: "content",
      sources: [],
      available: () => ({ ok: true, missing: [] }),
      run: async (_db, log) => {
        log("start");
        await gate;
        throw new Error("kaputt");
      },
    });
    const first = await req("/admin/seeds/slow/run", { token: a.token, body: {} });
    expect(first.status).toBe(202);
    const { id } = (await first.json()) as Job;
    expect((await req("/admin/seeds/slow/run", { token: a.token, body: {} })).status).toBe(409);
    expect((await req("/admin/seeds/public-collections/run", { token: a.token, body: {} })).status).toBe(409);
    expect(((await (await req(`/admin/seeds/jobs/${id}`, { token: a.token })).json()) as Job).status).toBe("running");

    release();
    const job = await waitFor(a.token, id);
    expect(job).toMatchObject({ status: "failed", error: "kaputt" });
    expect(job.log).toContain("start");
    // danach ist wieder ein Start möglich
    expect((await req("/admin/seeds/nope/run", { token: a.token, body: {} })).status).toBe(404);
  });
});
