import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cardSchema } from "@vochat/shared";
import { createApp } from "../src/app.js";
import type { Db } from "../src/db/index.js";
import { parseStarterWord, STARTER_PATHS } from "../src/starter-paths.js";
import { seedPublicCollections } from "../src/seeds/publicCollections.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

let db: Db;
let app: ReturnType<typeof createApp>;
let tmp: string;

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
  id: "card-0000000001", lang: "fa", lemma: "آب", lexemeId: null, gloss: "Wasser", note: "", cefr: "A1", status: "new",
  ease: 2.5, intervalDays: 0, dueAt: 0, reps: 0, lapses: 0, createdAt: 1, updatedAt: 100, deleted: false, ...overrides,
});

type Item = { lemma: string; gloss: string | null; glossLang: string | null; lexemeId: number | null };

beforeEach(async () => {
  db = await testDb();
  app = createApp({ db });
  tmp = mkdtempSync(join(tmpdir(), "vochat-glosslang-"));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

describe("cards sync with their gloss language", () => {
  it("round-trips glossLang via /sync/changes", async () => {
    const { token } = await register("gl1@example.com");
    const res = await (await app.request("/sync/push", json({ ops: [{ entity: "cards", row: card({ glossLang: "en", gloss: "water" }) }] }, token))).json();
    expect(res.accepted).toBe(1);
    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes[0].row).toMatchObject({ id: "card-0000000001", gloss: "water", glossLang: "en" });
  });

  it("still accepts an old card without the field and stores null", async () => {
    const { token } = await register("gl2@example.com");
    expect(cardSchema.safeParse(card()).success).toBe(true);
    const res = await (await app.request("/sync/push", json({ ops: [{ entity: "cards", row: card() }] }, token))).json();
    expect(res).toMatchObject({ accepted: 1, rejected: [] });
    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes[0].row.glossLang).toBeNull();
  });

  it("accepts a card with a pending gloss-only update that names the new gloss language", async () => {
    const { token } = await register("gl3@example.com");
    const pendingUpdate = { fields: { gloss: { from: "water", to: "Wasser" } }, at: 5, glossLang: "de" };
    const res = await (await app.request("/sync/push", json({ ops: [{ entity: "cards", row: card({ glossLang: "en", gloss: "water", pendingUpdate }) }] }, token))).json();
    expect(res.accepted).toBe(1);
    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes[0].row.pendingUpdate).toEqual(pendingUpdate);
  });
});

describe("collection glosses per native language", () => {
  async function seed() {
    await addLexeme(db, { id: 1, lang: "ja", lemma: "私", pos: "pronoun", romanization: "わたし" });
    await addGloss(db, 1, "de", "ich");
    await addGloss(db, 1, "en", "I");
    await addLexeme(db, { id: 2, lang: "ja", lemma: "水", pos: "noun", romanization: "みず" });
    await addGloss(db, 2, "en", "water"); // keine deutsche Bedeutung
    await addLexeme(db, { id: 3, lang: "ja", lemma: "犬", pos: "noun" }); // keine Bedeutung
    writeFileSync(
      join(tmp, "public-themes-ja.json"),
      JSON.stringify({
        collections: [
          {
            id: "theme-ja-test", title: "Test", mediaType: "topic", description: "", level: "A1",
            items: [{ lemma: "私", gloss: "ich" }, { lemma: "水", gloss: "Wasser" }, { lemma: "犬", gloss: "Hund" }, { lemma: "猫", gloss: "Katze" }],
          },
        ],
      }),
    );
    await seedPublicCollections(db, { seedDir: tmp });
  }
  const items = async (native?: string) => {
    const res = await (await app.request(`/catalog/collections/theme-ja-test${native ? `?native=${native}` : ""}`)).json();
    return { res, byLemma: Object.fromEntries((res.items as Item[]).map((i) => [i.lemma, i])) as Record<string, Item> };
  };

  it("returns the curated German glosses for native=de (and without the parameter)", async () => {
    await seed();
    for (const native of ["de", undefined]) {
      const { res, byLemma } = await items(native);
      expect(res.glossLang).toBe("de");
      expect(byLemma["私"]).toMatchObject({ gloss: expect.stringMatching(/^ich/), glossLang: "de" });
      expect(byLemma["水"]).toMatchObject({ gloss: expect.stringMatching(/^Wasser/), glossLang: "de" });
      expect(byLemma["猫"]).toMatchObject({ gloss: "Katze", glossLang: "de", lexemeId: null });
    }
  });

  it("returns dictionary English glosses for native=en where senses exist, else the German gloss tagged de", async () => {
    await seed();
    const { byLemma } = await items("en");
    expect(byLemma["私"]).toMatchObject({ gloss: "I", glossLang: "en" });
    expect(byLemma["水"]).toMatchObject({ gloss: "water", glossLang: "en" });
    expect(byLemma["犬"]).toMatchObject({ gloss: expect.stringMatching(/^Hund/), glossLang: "de" }); // Lexem ohne englische Bedeutung
    expect(byLemma["猫"]).toMatchObject({ gloss: "Katze", glossLang: "de" }); // nicht im Wörterbuch
  });

  it("does not fall back to an English dictionary gloss for a third native language", async () => {
    await seed();
    const { byLemma } = await items("es");
    expect(byLemma["私"]).toMatchObject({ gloss: expect.stringMatching(/^ich/), glossLang: "de" });
    expect(byLemma["水"]).toMatchObject({ glossLang: "de" });
  });

  it("serves starter steps likewise", async () => {
    // Stufen-Dateien oder Rückfall im Code: die Erwartungen kommen aus dem ersten Wort der ersten Einheit.
    const word = parseStarterWord(STARTER_PATHS.ja![0].words[0]);
    await addLexeme(db, { id: 811, lang: "ja", lemma: word.lemma, pos: word.pos ?? "noun", rank: 10, romanization: word.reading });
    await addGloss(db, 811, "en", "dictionary meaning");
    const find = async (native: string) => {
      const step = await (await app.request(`/catalog/paths/builtin:ja:start1?native=${native}`)).json();
      return { step, byLemma: Object.fromEntries((step.items as Item[]).map((i) => [i.lemma, i])) as Record<string, Item> };
    };
    const de = await find("de");
    expect(de.step.glossLang).toBe("de");
    expect(de.byLemma[word.lemma]).toMatchObject(word.de ? { gloss: word.de, glossLang: "de" } : { gloss: word.glosses.en, glossLang: "en" });
    const en = await find("en");
    expect(en.byLemma[word.lemma]).toMatchObject({ gloss: word.glosses.en ?? "dictionary meaning", glossLang: "en" });
    const other = en.step.items.find((i: Item) => i.lexemeId === null && i.gloss);
    // Ohne Wörterbuch-Eintrag bleibt die kuratierte Bedeutung, gekennzeichnet (Englisch, wenn kuratiert).
    expect(other).toMatchObject({ glossLang: word.glosses.en ? "en" : "de" });
  });

  it("round-trips glossLang for a user-published collection", async () => {
    const { token } = await register("gl4@example.com", "en");
    const row = {
      id: "coll-0000000010", kind: "media", mediaType: "song", title: "My song", description: "", lang: "ja", level: null,
      visibility: "public", ownerName: "Olaf", glossLang: "en",
      items: [{ lemma: "水", lang: "ja", lexemeId: null, gloss: "water", cefr: null }],
      createdAt: 1, updatedAt: 1, deleted: false,
    };
    await app.request("/sync/push", json({ ops: [{ entity: "collections", row }] }, token));
    const en = await (await app.request("/catalog/collections/coll-0000000010?native=en")).json();
    expect(en.glossLang).toBe("en");
    expect(en.items[0]).toMatchObject({ gloss: "water", glossLang: "en" });
    const de = await (await app.request("/catalog/collections/coll-0000000010?native=de")).json();
    expect(de.items[0]).toMatchObject({ gloss: "water", glossLang: "en" }); // keine deutsche Bedeutung bekannt
    const list = await (await app.request("/catalog/collections?kind=media")).json();
    expect(list[0].glossLang).toBe("en");
    const pull = await (await app.request("/sync/changes?since=0", get(token))).json();
    expect(pull.changes[0].row.glossLang).toBe("en");
  });

  it("leaves the language of an old user collection unknown", async () => {
    const { token } = await register("gl5@example.com");
    const row = {
      id: "coll-0000000011", kind: "media", mediaType: "song", title: "Alt", description: "", lang: "ja", level: null,
      visibility: "public", ownerName: "Olaf",
      items: [{ lemma: "水", lang: "ja", lexemeId: null, gloss: "Wasser", cefr: null }],
      createdAt: 1, updatedAt: 1, deleted: false,
    };
    await app.request("/sync/push", json({ ops: [{ entity: "collections", row }] }, token));
    const detail = await (await app.request("/catalog/collections/coll-0000000011?native=de")).json();
    expect(detail.glossLang).toBeNull();
    expect(detail.items[0]).toMatchObject({ gloss: "Wasser", glossLang: null });
  });
});
