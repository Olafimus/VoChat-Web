import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { grantRole } from "../src/community.js";
import type { Db } from "../src/db/index.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

let db: Db;
let app: ReturnType<typeof createApp>;
let expert: string;
let outsider: string;
let otherLang: string;

const register = async (email: string, nativeLang = "de") => {
  const r = await app.request("/auth/register", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: "geheimes-passwort", name: email.split("@")[0], nativeLang }),
  });
  return (await r.json()) as { token: string; user: { id: string } };
};
const get = async (path: string, token: string) => {
  const res = await app.request(path, { headers: { authorization: `Bearer ${token}` } });
  return { status: res.status, body: (await res.json()) as any };
};
const act = (id: number, body: object, token = expert) =>
  app.request(`/review/lexemes/${id}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });

beforeEach(async () => {
  db = await testDb();
  app = createApp({ db });
  // fa: 1 Wasser (de), 2 Buch (nur en), 3 Haus (de, A2), 4 ohne Rang (ohne Bedeutung)
  await addLexeme(db, { id: 1, lang: "fa", lemma: "آب", rank: 1, cefr: "A1", romanization: "āb" });
  await addLexeme(db, { id: 2, lang: "fa", lemma: "کتاب", rank: 2, cefr: "A1", romanization: "ketāb" });
  await addLexeme(db, { id: 3, lang: "fa", lemma: "خانه", rank: 3, cefr: "A2", romanization: "xāne" });
  await addLexeme(db, { id: 4, lang: "fa", lemma: "دوست" });
  await addLexeme(db, { id: 5, lang: "de", lemma: "Haus", rank: 1 });
  await addGloss(db, 1, "de", "Wasser");
  await addGloss(db, 2, "en", "book");
  await addGloss(db, 3, "de", "Haus");
  await addGloss(db, 3, "de", "Heim", 1);
  const e = await register("rv-expert@example.com");
  expert = e.token;
  await grantRole(db, e.user.id, "expert", "fa", Date.now());
  outsider = (await register("rv-out@example.com")).token;
  const o = await register("rv-de@example.com");
  otherLang = o.token;
  await grantRole(db, o.user.id, "expert", "de", Date.now());
});

describe("review: alle Vokabeln", () => {
  it("is only for experts of the language", async () => {
    expect((await get("/review/lexemes?lang=fa", outsider)).status).toBe(403);
    expect((await get("/review/lexemes?lang=fa", otherLang)).status).toBe(403);
    expect((await get("/review/summary?lang=fa", outsider)).status).toBe(403);
    expect((await get("/review/summary?lang=fa", otherLang)).status).toBe(403);
    expect((await app.request("/review/lexemes?lang=fa")).status).toBe(401);
    expect((await get("/review/lexemes?lang=fa&status=bogus", expert)).status).toBe(400);
  });

  it("lists all lexemes of the language with paging and total, ranked first", async () => {
    const all = (await get("/review/lexemes?lang=fa", expert)).body;
    expect(all.total).toBe(4);
    expect(all.items.map((i: any) => i.id)).toEqual([1, 2, 3, 4]);
    expect(all.items[0]).toMatchObject({ lemma: "آب", romanization: "āb", cefr: "A1", frequencyRank: 1, status: "unreviewed", note: null });
    // Standard-Prüfsprache = Muttersprache (de); ohne deutsche Bedeutung kommt Englisch als Vorlage
    expect(all.items[0].senses).toEqual([expect.objectContaining({ glossLang: "de", gloss: "Wasser" })]);
    expect(all.items[1].senses).toEqual([expect.objectContaining({ glossLang: "en", gloss: "book" })]);
    expect(all.items[3].senses).toEqual([]);
    const page = (await get("/review/lexemes?lang=fa&limit=2&offset=2", expert)).body;
    expect(page.total).toBe(4);
    expect(page.items.map((i: any) => i.id)).toEqual([3, 4]);
    expect(page.items[0].senses.map((s: any) => s.gloss)).toEqual(["Haus", "Heim"]);
  });

  it("filters by gloss, level and sorts alphabetically", async () => {
    const ids = async (q: string) => (await get(`/review/lexemes?lang=fa&${q}`, expert)).body.items.map((i: any) => i.id);
    expect(await ids("gloss=missing")).toEqual([2, 4]);
    expect(await ids("gloss=present")).toEqual([1, 3]);
    expect(await ids("gloss=present&glossLang=en")).toEqual([2]);
    expect(await ids("level=A2")).toEqual([3]);
    const alpha = await ids("sort=alpha");
    expect([...alpha].sort()).toEqual([1, 2, 3, 4]);
    expect(alpha[0]).toBe(1); // „آب“ sortiert zuerst
  });

  it("searches lemma, romanization and gloss", async () => {
    const ids = async (q: string) => (await get(`/review/lexemes?lang=fa&q=${encodeURIComponent(q)}`, expert)).body.items.map((i: any) => i.id);
    expect(await ids("کتا")).toEqual([2]);
    expect(await ids("ketā")).toEqual([2]);
    expect(await ids("wass")).toEqual([1]);
    expect(await ids("heim")).toEqual([3]);
    expect(await ids("book")).toEqual([]); // englisch ist nicht die Prüfsprache
    expect(await ids("nichts")).toEqual([]);
  });

  it("filters machine-written entries and shows example sentences", async () => {
    await db.run("UPDATE senses SET source = 'ai:course' WHERE lexeme_id = 3 AND gloss = 'Haus'");
    await db.run("INSERT INTO examples (lexeme_id, text, translation, translation_lang, source) VALUES (2, 'کتاب خوب', 'good book', 'en', 'ai:course'), (2, 'کتاب خوب', 'gutes Buch', 'de', 'ai:course')");
    const { body } = await get("/review/lexemes?lang=fa&origin=ai", expert);
    expect(body.total).toBe(2);
    expect(body.items.map((i: any) => i.id)).toEqual([2, 3]);
    expect(body.items[0].examples.map((e: any) => e.translation)).toEqual(["gutes Buch"]);
  });

  it("stores verdicts on lessons and letters per language pair", async () => {
    const post = (body: object, token = expert) =>
      app.request("/review/content", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(body) });
    const lesson = { kind: "lesson", lang: "fa", itemId: "ezafe", glossLang: "de", status: "needs_fix", note: "Aufgabe 3", hash: "a1" };
    expect((await post(lesson, outsider)).status).toBe(403);
    expect((await post(lesson, otherLang)).status).toBe(403);
    expect((await post({ ...lesson, note: null })).status).toBe(400); // Fehler ohne Beschreibung
    expect((await post(lesson)).status).toBe(200);
    expect((await post({ ...lesson, kind: "glyph", itemId: "ب", status: "approved", note: null })).status).toBe(200);
    const list = (await get("/review/content?lang=fa", expert)).body;
    expect(list).toMatchObject([
      { kind: "glyph", itemId: "ب", status: "approved", note: null },
      { kind: "lesson", itemId: "ezafe", status: "needs_fix", note: "Aufgabe 3", hash: "a1", reviewedBy: "rv-expert" },
    ]);
    await post({ ...lesson, status: "approved", note: null, hash: "b2" });
    expect((await get("/review/content?lang=fa", expert)).body[1]).toMatchObject({ status: "approved", note: null, hash: "b2" });
    expect((await get("/review/content?lang=fa&glossLang=en", expert)).body).toEqual([]);
    expect((await get("/review/content?lang=fa", outsider)).status).toBe(403);
  });

  it("reflects approve, flag and editSense in listing and summary", async () => {
    expect((await get("/review/summary?lang=fa", expert)).body).toEqual({ total: 4, approved: 0, needsFix: 0, unreviewed: 4, missingGloss: 2 });
    expect((await act(1, { action: "approve", glossLang: "de" })).status).toBe(200);
    expect((await act(3, { action: "flag", glossLang: "de", note: "falsch" })).status).toBe(200);
    expect((await get("/review/summary?lang=fa", expert)).body).toEqual({ total: 4, approved: 1, needsFix: 1, unreviewed: 2, missingGloss: 2 });
    const ids = async (s: string) => (await get(`/review/lexemes?lang=fa&status=${s}`, expert)).body.items.map((i: any) => i.id);
    expect(await ids("approved")).toEqual([1]);
    expect(await ids("needs_fix")).toEqual([3]);
    expect(await ids("unreviewed")).toEqual([2, 4]);
    const flagged = (await get("/review/lexemes?lang=fa&status=needs_fix", expert)).body.items[0];
    expect(flagged.note).toBe("falsch");
    expect(flagged.reviewedAt).toEqual(expect.any(Number));

    const sense = (await get("/review/lexemes?lang=fa", expert)).body.items[0].senses[0];
    expect((await act(1, { action: "editSense", senseId: sense.id, gloss: "Wasser (Trinkwasser)" })).status).toBe(200);
    expect((await get("/review/lexemes?lang=fa", expert)).body.items[0].senses.map((s: any) => s.gloss)).toEqual(["Wasser (Trinkwasser)"]);

    // Bedeutung für den Eintrag ohne deutsche Bedeutung ergänzen → verschwindet aus „fehlt“
    expect((await act(2, { action: "addSense", glossLang: "de", gloss: "Buch" })).status).toBe(200);
    expect((await get("/review/summary?lang=fa", expert)).body.missingGloss).toBe(1);
  });
});
