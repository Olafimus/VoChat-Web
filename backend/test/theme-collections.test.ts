import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import type { Db } from "../src/db/index.js";
import { seedPublicCollections } from "../src/seeds/publicCollections.js";
import { addLexeme, testDb } from "./helpers.js";

let db: Db;
let tmp: string;
let app: ReturnType<typeof createApp>;

const themes = [
  {
    id: "cleaning-test",
    group: "haushalt",
    title: { de: "Putzen", en: "Cleaning", fa: "نظافت" },
    description: { de: "Rund ums Putzen", en: "All about cleaning", fa: "همه‌چیز دربارهٔ نظافت" },
    langs: ["de", "en"],
    words: [
      { pos: "verb", de: { lemma: "saugen", cefr: "A2" }, en: { lemma: "to vacuum", cefr: "B1" }, fa: { lemma: "جارو کشیدن" } },
      { pos: "noun", de: { lemma: "Besen", cefr: "A2" }, en: { lemma: "broom", cefr: "A1" } },
      { pos: "noun", de: { lemma: "Eimer", cefr: "B1" }, en: { lemma: "bucket" } },
    ],
  },
];

type Item = { lemma: string; lexemeId: number | null; gloss: string; glossLang: string; glosses?: unknown; cefr: string | null };
type Collection = { id: string; title: string; titleText?: unknown; descriptionText?: unknown; group?: string; level: string | null; levels?: string[]; items: Item[] };

const get = async (id: string, native: string) => (await (await app.request(`/catalog/collections/${id}?native=${native}`)).json()) as Collection;
const seed = () => seedPublicCollections(db, { seedDir: tmp });

beforeEach(async () => {
  db = await testDb();
  app = createApp({ db });
  tmp = mkdtempSync(join(tmpdir(), "vochat-themes-"));
  writeFileSync(join(tmp, "themes.json"), JSON.stringify(themes));
});
afterEach(async () => {
  await db.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe("Sammlungen aus themes.json", () => {
  it("legt je Lernsprache eine Sammlung mit Gruppe, Titeln und Niveaus an", async () => {
    await seed();
    const list = (await (await app.request("/catalog/collections?kind=media")).json()) as Collection[];
    expect(list.map((c) => c.id).sort()).toEqual(["theme-de-cleaning-test", "theme-en-cleaning-test"]);
    const de = list.find((c) => c.id === "theme-de-cleaning-test")!;
    expect(de).toMatchObject({ title: "Putzen", titleText: themes[0].title, descriptionText: themes[0].description, group: "haushalt", level: "A2", levels: ["A2", "B1"] });
    // Bei Gleichstand gilt das leichtere Niveau.
    expect(list.find((c) => c.id === "theme-en-cleaning-test")).toMatchObject({ level: "A1", levels: ["A1", "B1"] });
  });

  it("liefert Bedeutungen in der Muttersprache, sonst Englisch", async () => {
    await seed();
    const fa = await get("theme-de-cleaning-test", "fa");
    expect(fa.items.map((i) => [i.lemma, i.gloss, i.glossLang])).toEqual([
      ["saugen", "جارو کشیدن", "fa"],
      ["Besen", "broom", "en"],
      ["Eimer", "bucket", "en"],
    ]);
    expect(fa.items.every((i) => i.glosses === undefined)).toBe(true);
    const de = await get("theme-en-cleaning-test", "de");
    expect(de.items[0]).toMatchObject({ gloss: "saugen", glossLang: "de" });
  });

  it("verknüpft englische Verben ohne „to“ mit dem Wörterbuch", async () => {
    const id = await addLexeme(db, { lang: "en", lemma: "vacuum", pos: "verb" });
    await seed();
    const en = await get("theme-en-cleaning-test", "de");
    expect(en.items[0]).toMatchObject({ lemma: "vacuum", lexemeId: id, cefr: "B1" });
  });

  it("überschreibt keine gepflegte Sammlung mit derselben ID", async () => {
    writeFileSync(
      join(tmp, "public-themes-de.json"),
      JSON.stringify({ collections: [{ id: "theme-de-cleaning-test", title: "Gepflegt", mediaType: "topic", description: "", level: "A1", items: [{ lemma: "Lappen", gloss: "cloth" }] }] }),
    );
    expect((await seed()).collections).toBe(2);
    const de = await get("theme-de-cleaning-test", "de");
    expect(de.title).toBe("Gepflegt");
    expect(de.items.map((i) => i.lemma)).toEqual(["Lappen"]);
  });
});
