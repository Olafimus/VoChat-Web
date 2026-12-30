import { addForm } from "../src/importers/common.js";
import { describe, expect, it, beforeEach } from "vitest";
import { createApp } from "../src/app.js";
import type { Db } from "../src/db/index.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";
import { importLegacyFaDe } from "../src/importers/legacy-fa-de.js";
import { importWordhoard } from "../src/importers/wordhoard.js";
import { searchLexemes } from "../src/dictionary.js";
import { LEVEL_PATHS, parseStarterWord, STARTER_PATHS } from "../src/starter-paths.js";

let now = 1_700_000_000_000;
let app: ReturnType<typeof createApp>;
let db: Db;

const json = (body: unknown, token?: string) => ({
  method: "POST",
  headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});
const get = (token?: string): RequestInit => ({ headers: token ? { authorization: `Bearer ${token}` } : {} });

async function register(email: string, nativeLang = "de") {
  const res = await app.request("/auth/register", json({ email, password: "geheimes-passwort", name: "Test", nativeLang }));
  expect(res.status).toBe(201);
  return (await res.json()) as { token: string; user: { id: string } };
}

const card = (overrides: Record<string, unknown> = {}) => ({
  id: "card-0000000001",
  lang: "fa",
  lemma: "آب",
  lexemeId: null,
  gloss: "Wasser",
  note: "",
  cefr: "A1",
  status: "new",
  ease: 2.5,
  intervalDays: 0,
  dueAt: 0,
  reps: 0,
  lapses: 0,
  createdAt: 1,
  updatedAt: 100,
  deleted: false,
  ...overrides,
});

beforeEach(async () => {
  now = 1_700_000_000_000;
  db = await testDb();
  app = createApp({ db, now: () => now });
});

describe("auth", () => {
  it("registers, logs in and returns the profile", async () => {
    const { token } = await register("olaf@example.com");
    const me = await app.request("/me", get(token));
    expect(me.status).toBe(200);
    expect((await me.json()).email).toBe("olaf@example.com");

    const login = await app.request("/auth/login", json({ email: "OLAF@example.com", password: "geheimes-passwort" }));
    expect(login.status).toBe(200);
  });

  it("rejects wrong passwords and unauthenticated access", async () => {
    await register("a@example.com");
    const bad = await app.request("/auth/login", json({ email: "a@example.com", password: "falsch-falsch" }));
    expect(bad.status).toBe(401);
    const anon = await app.request("/me");
    expect(anon.status).toBe(401);
  });

  it("expires sessions", async () => {
    const { token } = await register("b@example.com");
    now += 31 * 24 * 60 * 60 * 1000;
    const res = await app.request("/me", get(token));
    expect(res.status).toBe(401);
  });

  it("stores native and learning languages", async () => {
    const { token } = await register("c@example.com");
    const res = await app.request("/me", {
      method: "PATCH",
      headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
      body: JSON.stringify({ nativeLang: "en", learnLangs: [{ lang: "fa", targetCefr: "B1" }] }),
    });
    const body = await res.json();
    expect(body.nativeLang).toBe("en");
    expect(body.learnLangs).toEqual([{ lang: "fa", targetCefr: "B1", level: null }]);
  });
});

describe("sync", () => {
  it("pushes rows and pulls them back incrementally", async () => {
    const { token } = await register("d@example.com");
    const push = await app.request("/sync/push", json({ ops: [{ entity: "cards", row: card() }] }, token));
    expect((await push.json()).accepted).toBe(1);

    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes).toHaveLength(1);
    expect(pull.changes[0].row.lemma).toBe("آب");
    expect(pull.cursor).toBeGreaterThan(0);

    const again = await (await app.request(`/sync/changes?since=${pull.cursor}`, get(token))).json();
    expect(again.changes).toHaveLength(0);
  });

  it("applies last-write-wins by updatedAt", async () => {
    const { token } = await register("e@example.com");
    const send = (row: unknown) => app.request("/sync/push", json({ ops: [{ entity: "cards", row }] }, token));
    await send(card({ gloss: "neu", updatedAt: 200 }));
    const older = await (await send(card({ gloss: "alt", updatedAt: 100 }))).json();
    expect(older.accepted).toBe(0);

    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes[0].row.gloss).toBe("neu");
  });

  it("rejects invalid rows without failing the batch", async () => {
    const { token } = await register("f@example.com");
    const res = await (
      await app.request("/sync/push", json({ ops: [{ entity: "cards", row: { id: "x" } }, { entity: "cards", row: card() }] }, token))
    ).json();
    expect(res.accepted).toBe(1);
    expect(res.rejected).toHaveLength(1);
  });

  it("syncs extra translations, examples and personal notes of a card, and old cards without them", async () => {
    const { token } = await register("extras@example.com");
    const send = (entity: string, row: unknown) => app.request("/sync/push", json({ ops: [{ entity, row }] }, token));
    const first = await (
      await send("cards", card({ id: "card-extras-01", glosses: ["Wasser", " Flüssigkeit "], examples: [{ text: "آب میخورم", translation: "Ich trinke Wasser" }, { text: "کم‌آبی" }], note: "wie „Aqua“" }))
    ).json();
    expect(first.rejected).toEqual([]);
    await send("cards", card({ id: "card-old-000001" }));
    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    const extras = pull.changes.find((c: { row: { id: string } }) => c.row.id === "card-extras-01").row;
    expect(extras.glosses).toEqual(["Wasser", "Flüssigkeit"]);
    expect(extras.examples).toEqual([
      { text: "آب میخورم", translation: "Ich trinke Wasser" },
      { text: "کم‌آبی", translation: null },
    ]);
    expect(extras.note).toBe("wie „Aqua“");
    const old = pull.changes.find((c: { row: { id: string } }) => c.row.id === "card-old-000001").row;
    expect(old.glosses).toEqual([]);
    expect(old.examples).toEqual([]);
  });

  it("syncs notes with cross-links and rejects invalid ones", async () => {
    const { token } = await register("notes@example.com");
    const note = (patch: Record<string, unknown> = {}) => ({
      id: "note-0000000001",
      title: "Höflichkeit",
      body: "Siezen im Persischen …",
      lang: "fa",
      links: [
        { type: "card", id: "card-extras-01", label: "آب" },
        { type: "chat", id: "conv-1", label: "Anna" },
        { type: "note", id: "note-0000000002", label: "Grammatik" },
      ],
      pinned: true,
      createdAt: 1,
      updatedAt: 1,
      deleted: false,
      ...patch,
    });
    const send = (rows: unknown[]) => app.request("/sync/push", json({ ops: rows.map((row) => ({ entity: "notes", row })) }, token));
    const res = await (await send([note(), note({ id: "note-0000000003", links: [{ type: "website", id: "x", label: "x" }] })])).json();
    expect(res.accepted).toBe(1);
    expect(res.rejected).toHaveLength(1);
    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes[0]).toMatchObject({ entity: "notes", row: { title: "Höflichkeit", pinned: true } });
    expect(pull.changes[0].row.links).toHaveLength(3);

    // andere Nutzer sehen die Notiz nicht
    const other = await register("notes2@example.com");
    expect((await (await app.request("/sync/changes?since=0", get(other.token))).json()).changes).toHaveLength(0);
  });

  it("syncs goals and rejects invalid ones", async () => {
    const { token } = await register("goals@example.com");
    const goal = (patch: Record<string, unknown> = {}) => ({
      id: "goal-0000000001", title: "50 neue Wörter", kind: "words_new", target: 50, lang: "fa", baseline: 12,
      startAt: 1, deadline: 1000, createdAt: 1, updatedAt: 1, deleted: false, ...patch,
    });
    const res = await (
      await app.request("/sync/push", json({ ops: [
        { entity: "goals", row: goal() },
        { entity: "goals", row: goal({ id: "goal-0000000002", kind: "checklist", items: [{ id: "a", text: "Begrüßung", done: true, doneAt: 5 }] }) },
        { entity: "goals", row: goal({ id: "goal-0000000003", kind: "jump" }) },
        { entity: "goals", row: goal({ id: "goal-0000000004", target: 0 }) },
      ] }, token))
    ).json();
    expect(res.accepted).toBe(2);
    expect(res.rejected).toHaveLength(2);
    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes[0]).toMatchObject({ entity: "goals", row: { kind: "words_new", baseline: 12, archived: false, completedAt: null, items: [] } });
    expect(pull.changes[1].row.items).toEqual([{ id: "a", text: "Begrüßung", done: true, doneAt: 5 }]);
  });

  it("syncs glyph progress and rejects invalid rows", async () => {
    const { token } = await register("glyphs@example.com");
    const track = { stability: 3.2, difficulty: 5, lastReviewAt: 10, lastGrade: "good", dueAt: 99, reps: 1, lapses: 0 };
    const glyph = (patch: Record<string, unknown> = {}) => ({
      id: "g-ja-065e5", lang: "ja", char: "日", script: "kanji", write: track, createdAt: 1, updatedAt: 1, deleted: false, ...patch,
    });
    const res = await (
      await app.request("/sync/push", json({ ops: [
        { entity: "glyphs", row: glyph() },
        { entity: "glyphs", row: glyph({ id: "g-ja-03042", char: "あ", script: "runes" }) },
        { entity: "glyphs", row: glyph({ id: "g-ja-03044", char: "い", write: { ...track, lastGrade: "perfect" } }) },
      ] }, token))
    ).json();
    expect(res.accepted).toBe(1);
    expect(res.rejected).toHaveLength(2);
    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes[0]).toMatchObject({ entity: "glyphs", row: { char: "日", read: null, traces: 0, write: { reps: 1, lastMistakes: 0 } } });
  });

  it("syncs word forms and rejects invalid rows", async () => {
    const { token } = await register("forms@example.com");
    const form = (patch: Record<string, unknown> = {}) => ({
      id: "f-card-0000000001-past.1s", cardId: "card-0000000001", lang: "fa", slot: "past.1s", lemma: "رفتن", form: "رفتم", createdAt: 1, updatedAt: 1, deleted: false, ...patch,
    });
    const res = await (
      await app.request("/sync/push", json({ ops: [
        { entity: "forms", row: form() },
        { entity: "forms", row: form({ id: "f-card-0000000001-past.3s", slot: "past.3s", form: "" }) },
      ] }, token))
    ).json();
    expect(res.accepted).toBe(1);
    expect(res.rejected).toHaveLength(1);
    const track = { stability: 3.2, difficulty: 5, lastReviewAt: 10, lastGrade: "good", dueAt: 99, reps: 1, lapses: 0 };
    await app.request("/sync/push", json({ ops: [{ entity: "forms", row: form({ track, updatedAt: 2 }) }] }, token));
    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes).toHaveLength(1);
    expect(pull.changes[0]).toMatchObject({ entity: "forms", row: { form: "رفتم", reading: null, track: { reps: 1, lastMistakes: 0 } } });
  });

  it("keeps users' data separate", async () => {
    const a = await register("g@example.com");
    const b = await register("h@example.com");
    await app.request("/sync/push", json({ ops: [{ entity: "messages", row: { id: "msg-0000000001", role: "user", kind: "text", body: "hi", payload: null, createdAt: 1, updatedAt: 1, deleted: false } }] }, a.token));
    const pull = await (await app.request("/sync/changes?since=0", get(b.token))).json();
    expect(pull.changes).toHaveLength(0);
  });
});

describe("dictionary", () => {
  beforeEach(async () => {
    await addLexeme(db, { id: 1, lang: "de", lemma: "Haus", pos: "noun", rank: 226 });
    await addLexeme(db, { id: 2, lang: "de", lemma: "Hausa", rank: null });
    await addLexeme(db, { id: 3, lang: "de", lemma: "Hund", pos: "noun", rank: 900 });
    await addGloss(db, 1, "en", "house", 0);
    await addGloss(db, 1, "fa", "خانه", 1);
  });

  it("finds exact matches first, case-insensitively, with a gloss in the native language", async () => {
    const { token } = await register("i@example.com", "en");
    const res = await (await app.request("/dictionary/search?lang=de&q=haus&native=en", get(token))).json();
    expect(res[0].lemma).toBe("Haus");
    expect(res[0].gloss).toBe("house");
    expect(res.map((r: { lemma: string }) => r.lemma)).toContain("Hausa");
  });

  it("returns lexeme details with senses of all languages, the native one first", async () => {
    const { token } = await register("j@example.com", "en");
    const detail = await (await app.request("/dictionary/lexemes/1?native=en", get(token))).json();
    expect(detail.senses[0]).toMatchObject({ glossLang: "en", gloss: "house" });
    expect(detail.senses.map((s: { glossLang: string }) => s.glossLang)).toEqual(["en", "fa"]);
    expect(detail.glossLang).toBe("en");
    expect(detail).not.toHaveProperty("translations");
  });

  it("falls back to the English gloss with an explicit glossLang and without a text prefix", async () => {
    const { token } = await register("k2@example.com", "de");
    const res = await (await app.request("/dictionary/search?lang=de&q=haus&native=de", get(token))).json();
    expect(res[0]).toMatchObject({ lemma: "Haus", gloss: "house", glossLang: "en" });
    const detail = await (await app.request("/dictionary/lexemes/1?native=de", get(token))).json();
    expect(detail).toMatchObject({ gloss: "house", glossLang: "en" });
    await addGloss(db, 1, "de", "Gebäude", 0);
    const own = await (await app.request("/dictionary/lexemes/1?native=de", get(token))).json();
    expect(own).toMatchObject({ gloss: "Gebäude", glossLang: "de" });
    // ohne jede Bedeutung: keine Sprache
    const none = await (await app.request("/dictionary/lexemes/3?native=de", get(token))).json();
    expect(none).toMatchObject({ gloss: null, glossLang: null });
  });

  it("filters by CEFR level", async () => {
    const { token } = await register("k@example.com");
    await db.run("UPDATE lexemes SET cefr = 'A1' WHERE id = 1");
    const res = await (await app.request("/dictionary/browse?lang=de&cefr=A1", get(token))).json();
    expect(res.total).toBe(1);
    expect(res.items.map((r: { id: number }) => r.id)).toEqual([1]);
  });

  it("browses with search, sorting and a total for paging", async () => {
    const { token } = await register("k3@example.com", "en");
    const page = async (qs: string) => (await (await app.request(`/dictionary/browse?lang=de&native=en&${qs}`, get(token))).json()) as { total: number; items: { lemma: string }[] };
    const byRank = await page("limit=2");
    expect(byRank.total).toBe(3);
    expect(byRank.items.map((r) => r.lemma)).toEqual(["Haus", "Hund"]);
    expect((await page("sort=alpha")).items.map((r) => r.lemma)).toEqual(["Haus", "Hausa", "Hund"]);
    expect((await page("sort=alpha_desc&limit=1&offset=1")).items.map((r) => r.lemma)).toEqual(["Hausa"]);
    // Suche über Lemma-Präfix und Bedeutung
    expect((await page("q=haus")).total).toBe(2);
    expect((await page("q=ouse")).items.map((r) => r.lemma)).toEqual(["Haus"]);
    expect((await app.request("/dictionary/browse?lang=de&sort=bogus", get(token))).status).toBe(400);
    // nur Einträge mit Bedeutung
    expect((await page("glossed=1")).items.map((r) => r.lemma)).toEqual(["Haus"]);
  });

  it("imports legacy Farsi data and wordhoard CSV", async () => {
    await importLegacyFaDe(db, "test", JSON.stringify([{ vocLanguage: "Farsi", vocab: ["آب"], pronunciation: ["āb"], translation: ["Wasser"], hints: [{ voc: "آب آشامیدنی [āb-e āšāmidani]", trans: ["Trinkwasserخنثی | Neutrum n"] }] }]));
    const row = (await db.get("SELECT id, romanization FROM lexemes WHERE lang = 'fa' AND lemma = 'آب'")) as { id: number; romanization: string };
    expect(row.romanization).toBe("āb");
    const ex = (await db.get("SELECT text, translation FROM examples WHERE lexeme_id = ?", [row.id])) as { text: string; translation: string };
    expect(ex).toEqual({ text: "آب آشامیدنی", translation: "Trinkwasser" });

    await importWordhoard(db, "de", 'lemma,pos,gender,frequency_rank,frequency_count,cefr_estimate,notes,forms\nHaus,NOUN,das,226,1000,A1,x,\n', "test");
    const haus = await db.get("SELECT gender, cefr, frequency_rank FROM lexemes WHERE lang = 'de' AND lemma = 'Haus' AND pos = 'noun'");
    expect(haus).toEqual({ gender: "n", cefr: "A1", frequency_rank: 226 });
  });
});

describe("persian search", () => {
  it("finds lemmas written with Arabic yeh/kaf when searching with Persian letters", async () => {
    await addLexeme(db, { id: 50, lang: "fa", lemma: "ميپريد", rank: 12 });
    await addLexeme(db, { id: 51, lang: "fa", lemma: "کتاب", rank: 3 });
    const persian = await searchLexemes(db, { lang: "fa", q: "می", nativeLang: "de", limit: 10 });
    expect(persian.map((r) => r.id)).toContain(50);
    const kaf = await searchLexemes(db, { lang: "fa", q: "كتا", nativeLang: "de", limit: 10 });
    expect(kaf.map((r) => r.id)).toEqual([51]);
  });
});

describe("optional login and catalog", () => {
  const collection = (overrides: Record<string, unknown> = {}) => ({
    id: "coll-0000000001", kind: "media", mediaType: "song", title: "Mein Lied", description: "Test", lang: "de", level: "B1",
    visibility: "public", ownerName: "Olaf",
    items: [{ lemma: "Haus", lang: "de", lexemeId: 1, gloss: "house", cefr: "A1" }, { lemma: "Liebe", lang: "de", lexemeId: null, gloss: null, cefr: null }],
    createdAt: 1, updatedAt: 1, deleted: false, ...overrides,
  });

  it("serves dictionary and catalog without any login", async () => {
    await addLexeme(db, { id: 1, lang: "de", lemma: "Haus", pos: "noun", rank: 1 });
    expect((await app.request("/dictionary/search?lang=de&q=Ha")).status).toBe(200);
    expect((await app.request("/catalog/paths?lang=de")).status).toBe(200);
    expect((await app.request("/sync/changes?since=0")).status).toBe(401);
  });

  it("publishes a public collection via sync and lists it in the catalog", async () => {
    const { token } = await register("cat1@example.com");
    await app.request("/sync/push", json({ ops: [{ entity: "collections", row: collection() }] }, token));
    const list = await (await app.request("/catalog/collections?kind=media&mediaType=song")).json();
    expect(list.map((c: { title: string }) => c.title)).toEqual(["Mein Lied"]);
    const detail = await (await app.request("/catalog/collections/coll-0000000001")).json();
    expect(detail.items).toHaveLength(2);
  });

  it("keeps private collections out of the catalog", async () => {
    const { token } = await register("cat2@example.com");
    await app.request("/sync/push", json({ ops: [{ entity: "collections", row: collection({ id: "coll-0000000002", visibility: "private" }) }] }, token));
    expect(await (await app.request("/catalog/collections")).json()).toEqual([]);
    expect((await app.request("/catalog/collections/coll-0000000002")).status).toBe(404);
  });

  it("requires login to rate and aggregates ratings", async () => {
    const owner = await register("cat3@example.com");
    await app.request("/sync/push", json({ ops: [{ entity: "collections", row: collection({ id: "coll-0000000003" }) }] }, owner.token));
    const anon = await app.request("/catalog/collections/coll-0000000003/rating", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ difficulty: 4 }) });
    expect(anon.status).toBe(401);

    const a = await register("rater1@example.com");
    const b = await register("rater2@example.com");
    const rate = (token: string, d: number) => app.request("/catalog/collections/coll-0000000003/rating", { method: "PUT", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ difficulty: d }) });
    expect((await rate(a.token, 2)).status).toBe(200);
    expect((await rate(b.token, 4)).status).toBe(200);
    const detail = await (await app.request("/catalog/collections/coll-0000000003", get(a.token))).json();
    expect(detail.rating).toEqual({ average: 3, count: 2 });
    expect(detail.myRating).toBe(2);
  });

  it("syncs learning reviews as an append-only log", async () => {
    const { token } = await register("rev@example.com");
    const review = { id: "rev-0000000001", cardId: "card-0000000001", lang: "fa", lemma: "آب", outcome: "wrong", mode: "type", typed: "ab", at: 5, updatedAt: 5, deleted: false };
    const res = await (await app.request("/sync/push", json({ ops: [{ entity: "reviews", row: review }] }, token))).json();
    expect(res.accepted).toBe(1);
    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes[0].entity).toBe("reviews");
  });
});

describe("built-in paths", () => {
  it("lists each word only once even with several parts of speech", async () => {
    await addLexeme(db, { id: 801, lang: "es", lemma: "acuerdo", pos: "noun", rank: 5 });
    await addLexeme(db, { id: 802, lang: "es", lemma: "acuerdo", pos: "verb", rank: 6 });
    await addLexeme(db, { id: 803, lang: "es", lemma: "casa", pos: "noun", rank: 7 });
    const res = await (await app.request("/catalog/paths/builtin:es:top500?native=de")).json();
    expect(res.items.map((i: { lemma: string }) => i.lemma)).toEqual(["acuerdo", "casa"]);
  });

  it("starts Japanese with small curated steps and links only matching words", async () => {
    // Stufen-Dateien oder Rückfall im Code: die Erwartungen kommen aus der ersten Einheit.
    const first = STARTER_PATHS.ja![0];
    const word = parseStarterWord(first.words[0]);
    await addLexeme(db, { id: 811, lang: "ja", lemma: word.lemma, pos: word.pos ?? "noun", rank: 10, romanization: word.reading });
    const list = await (await app.request("/catalog/paths?lang=ja")).json();
    expect(list[0]).toMatchObject({ id: "builtin:ja:start1", step: 1 });
    expect(list.some((p: { id: string }) => p.id === "builtin:ja:top500")).toBe(false); // ohne Häufigkeitsdaten
    const step = await (await app.request("/catalog/paths/builtin:ja:start1?native=de")).json();
    expect(step.items).toHaveLength(first.words.length);
    const sentence = first.sentences[0];
    // Muttersprache zuerst; andere bekommen die englische Übersetzung, Englisch selbst auch.
    for (const native of ["de", "en", "es"] as const) {
      const lang = native !== "es" && sentence[native] ? native : sentence.en ? "en" : "de";
      const res = await (await app.request(`/catalog/paths/builtin:ja:start1?native=${native}`)).json();
      expect(res.sentences[0]).toEqual({ text: sentence.text, romanization: expect.stringMatching(/^[A-Z].* desu\.$/), furigana: expect.stringContaining("学生[がくせい]"), translation: sentence[lang], translationLang: lang });
    }
    const item = step.items.find((i: { lemma: string }) => i.lemma === word.lemma);
    expect(item).toMatchObject({ lexemeId: 811, gloss: word.de || word.glosses.en, pronunciation: word.reading });
  });

  it("recommends a Japanese roadmap starting with Hiragana and skips missing collections", async () => {
    const stations = await (await app.request("/catalog/roadmap?lang=ja")).json();
    expect(stations[0]).toEqual({ kind: "glyphs", script: "hiragana" });
    expect(stations[1]).toMatchObject({ kind: "words", path: { id: "builtin:ja:start1" } });
    expect(stations.some((s: { kind: string }) => s.kind === "collection")).toBe(false); // in der Test-DB nicht angelegt
  });

  it.runIf(LEVEL_PATHS.has("ja"))("checks Japanese levels against the path words and keeps the lists above them", async () => {
    const checks = await (await app.request("/catalog/levels?lang=ja&native=de")).json();
    const n5 = checks.find((c: { id: string }) => c.id === "file:0:cefr-a1");
    expect(n5.label).toBe("JLPT N5 (geschätzt)");
    expect(n5.items).toHaveLength(STARTER_PATHS.ja!.filter((s) => s.level === "A1").flatMap((s) => s.words).length);
    const ids = checks.map((c: { id: string }) => c.id);
    expect(ids).not.toContain("file:1:jlpt-n5");
    if (!STARTER_PATHS.ja!.some((s) => s.level === "C1")) expect(ids).toContain("file:1:jlpt-n1");
  });

  it.skipIf(LEVEL_PATHS.has("ja"))("checks the level against JLPT lists mapped to internal levels", async () => {
    await addLexeme(db, { id: 821, lang: "ja", lemma: "あさって", pos: "noun", rank: 900 });
    const checks = await (await app.request("/catalog/levels?lang=ja&native=de")).json();
    const n5 = checks.find((c: { id: string }) => c.id === "file:0:jlpt-n5");
    expect(n5.label).toBe("JLPT N5");
    expect(n5.items.length).toBeGreaterThan(500);
    expect(n5.items.find((i: { lemma: string }) => i.lemma === "あさって")).toMatchObject({ lexemeId: 821, cefr: "A1" });
  });

  it.skipIf(LEVEL_PATHS.has("ja"))("serves level-list glosses in the native language, else the list's own gloss tagged with its language", async () => {
    await addLexeme(db, { id: 822, lang: "ja", lemma: "あそこ", pos: "pronoun", rank: 901 });
    await addGloss(db, 822, "de", "dort drüben");
    const find = async (native: string, lemma: string) => {
      const checks = await (await app.request(`/catalog/levels?lang=ja&native=${native}`)).json();
      return checks.find((c: { id: string }) => c.id === "file:0:jlpt-n5").items.find((i: { lemma: string }) => i.lemma === lemma);
    };
    // Wörterbuch hat Deutsch: gewinnt gegen die englische Bedeutung der Liste.
    expect(await find("de", "あそこ")).toMatchObject({ gloss: "dort drüben", glossLang: "de" });
    // Kein Deutsch im Wörterbuch: Bedeutung der Liste, als Englisch gekennzeichnet.
    expect(await find("de", "あさって")).toMatchObject({ gloss: "day after tomorrow", glossLang: "en" });
    // Muttersprache Englisch: die Liste selbst ist schon passend.
    expect(await find("en", "あそこ")).toMatchObject({ gloss: "over there", glossLang: "en" });
    // Varianten wie „いい/よい“ sind auf eine Schreibung reduziert.
    const n5 = (await (await app.request("/catalog/levels?lang=ja&native=de")).json()).find((c: { id: string }) => c.id === "file:0:jlpt-n5");
    expect(n5.items.some((i: { lemma: string }) => /[\/、(]/.test(i.lemma))).toBe(false);
  });
});

describe("extraction and Japanese", () => {
  it("extracts known words from a text and lists unknown ones", async () => {
    const { token } = await (async () => {
      const r = await app.request("/auth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "ex@example.com", password: "geheimes-passwort", name: "Ex", nativeLang: "de" }) });
      return (await r.json()) as { token: string };
    })();
    await addLexeme(db, { id: 901, lang: "de", lemma: "Haus", pos: "noun", rank: 1 });
    await addLexeme(db, { id: 902, lang: "de", lemma: "Hund", pos: "noun", rank: 2 });
    await addGloss(db, 901, "de", "Gebäude");
    const res = await app.request("/dictionary/extract?native=de", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ lang: "de", text: "Der Hund sieht das Haus. Haus! Zebra." }) });
    const body = await res.json();
    expect(body.matches.map((m: { lemma: string }) => m.lemma).sort()).toEqual(["Haus", "Hund"]);
    expect(body.unknown).toEqual(expect.arrayContaining(["Der", "sieht", "das", "Zebra"]));
    expect(body.matches.find((m: { lemma: string }) => m.lemma === "Haus").gloss).toBe("Gebäude");
  });

  it("maps inflected forms to their lemma (ich esse / ich aß -> essen)", async () => {
    const r = await app.request("/auth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "f@example.com", password: "geheimes-passwort", name: "F", nativeLang: "en" }) });
    const { token } = (await r.json()) as { token: string };
    await addLexeme(db, { id: 903, lang: "de", lemma: "essen", pos: "verb", rank: 3 });
    for (const f of ["esse", "isst", "aß", "gegessen"]) await addForm(db, 903, "de", f);
    const res = await app.request("/dictionary/extract?native=en", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ lang: "de", text: "Ich esse. Gestern aß ich, heute habe ich gegessen." }) });
    const body = await res.json();
    expect(body.matches.filter((m: { id: number }) => m.id === 903)).toHaveLength(1);
    expect(body.forms["903"].map((f: { form: string }) => f.form).sort()).toEqual(["aß", "esse", "gegessen"]);
    expect(body.unknown).not.toContain("aß");
  });

  it("accepts Japanese as a learning language", async () => {
    const r = await app.request("/auth/register", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: "ja@example.com", password: "geheimes-passwort", name: "Ja", nativeLang: "de" }) });
    const { token } = (await r.json()) as { token: string };
    const res = await app.request("/me", { method: "PATCH", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ learnLangs: [{ lang: "ja", targetCefr: null }] }) });
    expect(res.status).toBe(200);
  });
});
