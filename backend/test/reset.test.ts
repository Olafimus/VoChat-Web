import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { grantRole } from "../src/community.js";
import type { Db } from "../src/db/index.js";
import { LocalMediaStore } from "../src/media.js";
import { publishDictionary } from "../src/packs.js";
import { resetDatabase } from "../src/reset.js";
import { configureSeeds, listSeedJobs, registerSeedTask, resetSeeds } from "../src/seeds/jobs.js";
import { snapshotLines } from "../src/snapshot.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

let db: Db;
let app: ReturnType<typeof createApp>;
let tmp: string;
const PASSWORD = "geheimes-passwort";

const req = (path: string, init: { body?: unknown; token?: string } = {}) =>
  app.request(path, {
    method: init.body !== undefined ? "POST" : "GET",
    headers: { ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...(init.token ? { authorization: `Bearer ${init.token}` } : {}) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
const register = async (email: string) =>
  (await (await req("/auth/register", { body: { email, password: PASSWORD, name: email.split("@")[0], nativeLang: "de" } })).json()) as { token: string; user: { id: string } };
const count = async (table: string) => Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`))!.n);
const adminConfig = { email: "boss@example.com", password: "start-passwort", name: "Chefin", nativeLang: "de" as const, resetPassword: false };

beforeEach(async () => {
  tmp = mkdtempSync(join(tmpdir(), "vochat-reset-"));
  configureSeeds({ snapshot: join(tmp, "fehlt.jsonl.gz") });
  db = await testDb();
  app = createApp({ db, media: new LocalMediaStore(join(tmp, "media")) });
});
afterEach(async () => {
  resetSeeds();
  await db.close();
  rmSync(tmp, { recursive: true, force: true });
});

async function fill() {
  const a = await register("admin@example.com");
  await grantRole(db, a.user.id, "admin", "", 1);
  const u = await register("u@example.com");
  const id = await addLexeme(db, { lang: "de", lemma: "Haus" });
  await addGloss(db, id, "en", "house");
  await db.run("INSERT INTO app_settings (key, value) VALUES ('app_secret', 'geheim')");
  return { a, u };
}

describe("resetDatabase", () => {
  it("empties everything, creates the configured admin and keeps the secret", async () => {
    const { u } = await fill();
    await resetDatabase(db, { initialAdmin: adminConfig, log: () => {} });
    expect(await count("lexemes")).toBe(0);
    expect(await count("sessions")).toBe(0);
    expect(await db.all("SELECT email FROM users")).toEqual([{ email: "boss@example.com" }]);
    expect((await db.get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'app_secret'"))!.value).toBe("geheim");
    expect((await req("/me", { token: u.token })).status).toBe(401);
    // Die Datenbank ist danach voll benutzbar
    expect((await req("/auth/login", { body: { email: "boss@example.com", password: "start-passwort" } })).status).toBe(200);
    await register("neu@example.com");
  });

  it("changes nothing when no admin account could be created", async () => {
    await fill();
    for (const initialAdmin of [null, { ...adminConfig, password: "kurz" }]) {
      await expect(resetDatabase(db, { initialAdmin, log: () => {} })).rejects.toThrow(/nichts gelöscht/);
    }
    expect(await count("users")).toBe(2);
    expect(await count("lexemes")).toBe(1);
  });

  it("continues the pack versions so that devices notice the new dictionary", async () => {
    await fill();
    await publishDictionary(db);
    await db.run("UPDATE dict_versions SET version = 7 WHERE lang = 'de'");
    await resetDatabase(db, { initialAdmin: adminConfig, log: () => {} });
    await resetDatabase(db, { initialAdmin: { ...adminConfig, email: "zwei@example.com" }, log: () => {} });
    await addGloss(db, await addLexeme(db, { lang: "de", lemma: "Baum" }), "en", "tree");
    expect(await publishDictionary(db)).toEqual([expect.objectContaining({ lang: "de", version: 8 })]);
  });

  it("removes uploads but not other files in the media folder", async () => {
    const dir = join(tmp, "media");
    for (const sub of ["avatars", "tts-cache"]) {
      mkdirSync(join(dir, sub), { recursive: true });
      writeFileSync(join(dir, sub, "x"), "x");
    }
    await resetDatabase(db, { initialAdmin: adminConfig, media: new LocalMediaStore(dir), log: () => {} });
    expect(existsSync(join(dir, "avatars"))).toBe(false);
    expect(existsSync(join(dir, "tts-cache", "x"))).toBe(true);
  });
});

describe("POST /admin/reset", () => {
  it("needs an admin and the right password", async () => {
    const { a, u } = await fill();
    expect((await req("/admin/reset", { body: { password: PASSWORD } })).status).toBe(401);
    expect((await req("/admin/reset", { body: { password: PASSWORD }, token: u.token })).status).toBe(403);
    expect((await req("/admin/reset", { body: { password: "falsch" }, token: a.token })).status).toBe(403);
    expect((await req("/admin/reset", { body: {}, token: a.token })).status).toBe(400);
    expect(await count("users")).toBe(2);
  });

  it("refuses while an import is running", async () => {
    const { a } = await fill();
    let finish!: () => void;
    const gate = new Promise<void>((r) => (finish = r));
    registerSeedTask({ id: "slow", title: "", description: "", group: "content", sources: [], available: () => ({ ok: true, missing: [] }), run: () => gate });
    await req("/admin/seeds/slow/run", { body: {}, token: a.token });
    expect((await req("/admin/reset", { body: { password: PASSWORD }, token: a.token })).status).toBe(409);
    finish();
    await expect.poll(() => listSeedJobs()[0].status).toBe("done");
    expect(await count("users")).toBe(2);
  });

  it("keeps the acting admin under a new id and refills from the snapshot", async () => {
    const { a } = await fill();
    let lines = "";
    for await (const line of snapshotLines(db)) lines += line;
    const file = join(tmp, "s.jsonl.gz");
    writeFileSync(file, gzipSync(lines));
    configureSeeds({ snapshot: file });

    const res = await req("/admin/reset", { body: { password: PASSWORD }, token: a.token });
    expect(await res.json()).toEqual({ ok: true, refilling: true });
    await expect.poll(() => listSeedJobs()[0]?.status, { timeout: 10_000 }).toBe("done");
    expect(await count("lexemes")).toBe(1);

    expect((await req("/admin/seeds", { token: a.token })).status).toBe(401); // alte Sitzung beendet
    const login = await (await req("/auth/login", { body: { email: "admin@example.com", password: PASSWORD } })).json();
    expect(login.user.id).not.toBe(a.user.id);
    expect(login.user.roles).toEqual([{ role: "admin", lang: "" }]);
    expect((await req("/auth/login", { body: { email: "u@example.com", password: PASSWORD } })).status).toBe(401);
  });
});
