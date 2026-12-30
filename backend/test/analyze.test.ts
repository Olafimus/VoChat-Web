import { beforeAll, describe, expect, it } from "vitest";
import { analyzeText } from "../src/analyze.js";
import type { Db } from "../src/db/index.js";
import { lexemeDetail } from "../src/dictionary.js";
import { importJmdict } from "../src/importers/jmdict.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

let db: Db;

/** Kleines persisches Wörterbuch; `pos` wie in den Quellen (adj, adv, pron). */
beforeAll(async () => {
  db = await testDb();
  const words: [lemma: string, pos: string, rank: number, gloss?: string][] = [
    ["کردن", "verb", 20], ["شدن", "verb", 30], ["گفتن", "verb", 40], ["رفتن", "verb", 50], ["کوشیدن", "verb", 9000], ["دریدن", "verb", 9500],
    ["خط", "noun", 600], ["خطه", "noun", 9000], ["کتاب", "noun", 300], ["مرفه", "adj", 7000], ["پا", "noun", 700], ["هر", "det", 60],
    ["بعد", "noun", 100, "Rektaszension"], ["بعد", "adv", 100, "danach"], ["ما", "intj", 16, "muh"], ["ما", "pron", 16, "wir"],
    ["آن‌ها", "pron", 90], ["خانواده", "noun", 400],
    ["از", "pron", 5, "ich (dialektal)"], ["از", "prep", 5, "von"], ["که", "pron", 2, "der"], ["که", "conj", 2, "dass"],
  ];
  for (const [lemma, pos, rank, gloss] of words) {
    const id = await addLexeme(db, { lang: "fa", lemma, pos, rank });
    await addGloss(db, id, "de", gloss ?? lemma);
  }
});

/** Textwort → „Grundwort (Formbeschreibung)“. */
async function read(text: string) {
  const r = await analyzeText(db, "fa", text, "de");
  const out: Record<string, string> = {};
  for (const m of r.matches) for (const f of r.forms?.[m.id] ?? [{ form: m.lemma, label: null }]) out[f.form] = f.label ? `${m.lemma} (${f.label})` : m.lemma;
  return { out, unknown: r.unknown, matches: r.matches };
}

describe("persischer Text", () => {
  it("führt Verbformen auf den Infinitiv mit Beschreibung", async () => {
    const { out } = await read("می‌شد، نکرده، نگوید، می‌کوشید، رفتم");
    expect(out).toEqual({
      "می‌شد": "شدن (3. Person Singular Imperfekt)",
      "نکرده": "کردن (Partizip Perfekt, verneint)",
      "نگوید": "گفتن (3. Person Singular Präsens Konjunktiv, verneint)",
      "می‌کوشید": "کوشیدن (3. Person Singular Imperfekt)",
      "رفتم": "رفتن (1. Person Singular Präteritum)",
    });
  });

  it("nennt den bloßen Stamm als fertige Form, aber مرد bleibt der Mann", async () => {
    const mann = await addLexeme(db, { lang: "fa", lemma: "مرد", pos: "noun", rank: 200 });
    await addGloss(db, mann, "de", "Mann");
    const sterben = await addLexeme(db, { lang: "fa", lemma: "مردن", pos: "verb", rank: 700 });
    await addGloss(db, sterben, "de", "sterben");
    const forms: [string, string, string][] = [["کن", "کردن", "Präsensstamm"], ["رفت", "رفتن", "Präteritumstamm"], ["مرد", "مردن", "Präteritumstamm"]];
    for (const [form, base, label] of forms) {
      const id = await addLexeme(db, { lang: "fa", lemma: form, pos: "verb" });
      await db.run("UPDATE lexemes SET base_id = (SELECT id FROM lexemes WHERE lemma = ? AND pos = 'verb'), base_label = ? WHERE id = ?", [base, label, id]);
    }
    const { out } = await read("کن رفت مرد کتابم");
    expect(out).toEqual({ "کن": "کردن (2. Person Singular Imperativ)", "رفت": "رفتن (3. Person Singular Präteritum)", "مرد": "مرد", "کتابم": "کتاب (mein)" });
  });

  it("zerlegt Nomen mit angehängten Teilen", async () => {
    const { out } = await read("خط‌های کتابش مرفهی");
    expect(out).toEqual({ "خط‌های": "خط (Plural + Ezafe)", "کتابش": "کتاب (sein/ihr)", "مرفهی": "مرفه (unbestimmt)" });
  });

  it("verbindet getrennt geschriebene Teile", async () => {
    const { out } = await read("خانواده ی آن ها می کرد");
    expect(out["خانواده‌ی"]).toBe("خانواده (Ezafe)");
    expect(out["آن‌ها"]).toBe("آن‌ها");
    expect(out["می‌کرد"]).toBe("کردن (3. Person Singular Imperfekt)");
  });

  it("liest zusammengeklebte Wörter und Einzelbuchstaben nicht als seltene Formen", async () => {
    // Regelhaft wäre درین „ihr zerreißt“ (دریدن), gesprochen und selten.
    const { unknown, matches } = await read("درین ی ب و");
    expect(matches).toEqual([]);
    expect(unknown).toEqual(["درین", "و"]);
  });

  it("wählt bei gleicher Schreibung das Funktionswort", async () => {
    const { matches } = await read("ما بعد از که");
    expect(matches.map((m) => m.gloss)).toEqual(["wir", "danach", "von", "dass"]);
  });

  it("errät nichts an Namen und festen Wendungen", async () => {
    // هری ist nicht „هر + ی“, پاتر nicht „Fuß + Komparativ“, ندرت nicht „reiß dich nicht“.
    const { unknown, matches } = await read("هری پاتر ندرت");
    expect(unknown).toEqual(["هری", "پاتر", "ندرت"]);
    expect(matches).toEqual([]);
    // Mehrere Endungen an einem Kurzwort: nicht „Fuß + Plural + را“.
    expect((await read("پاهارو")).unknown).toEqual(["پاهارو"]);
  });
});

describe("Vorschläge für Lesefehler", () => {
  const suggest = async (text: string) => {
    const r = await analyzeText(db, "fa", text, "de", 400, true);
    return { ...r, texts: Object.fromEntries(Object.entries(r.suggestions ?? {}).map(([w, list]) => [w, list.map((s) => s.text)])) };
  };

  it("schlägt ähnliche Wörter vor, ohne sie einzusetzen", async () => {
    const r = await suggest("کتات خاتواده");
    expect(r.matches).toEqual([]);
    expect(r.unknown).toEqual(["کتات", "خاتواده"]);
    expect(r.texts["کتات"]).toContain("کتاب");
    expect(r.texts["خاتواده"]).toEqual(["خانواده"]);
  });

  it("führt auch verlesene Formen auf das Grundwort mit Bezeichnung", async () => {
    const r = await suggest("کتات‌ها");
    expect(r.suggestions!["کتات‌ها"]![0]!.words).toMatchObject([{ lexeme: { lemma: "کتاب", gloss: "کتاب" }, form: { form: "کتاب‌ها", label: "Plural" } }]);
  });

  it("trennt zusammengeklebte und verbindet zerteilte Wörter", async () => {
    const r = await suggest("ازخانواده کتا ب");
    expect(r.texts["ازخانواده"]![0]).toBe("از خانواده");
    expect(r.texts["کتا"]).toContain("کتاب");
  });

  it("schweigt bei Namen und ohne Auftrag", async () => {
    expect((await suggest("پاتر دورسلی")).texts).toEqual({});
    expect((await analyzeText(db, "fa", "کتات", "de")).suggestions).toBeUndefined();
  });
});

describe("japanische Beugungsklasse", () => {
  it("kommt aus JMdict bis in die Wortdetails", async () => {
    const ja = await testDb();
    const json = JSON.stringify({
      version: "1",
      dictDate: "2026-01-01",
      tags: {},
      words: [{ id: "1", kanji: [{ common: true, text: "書く", tags: [] }], kana: [{ common: true, text: "かく", tags: [], appliesToKanji: ["*"] }], sense: [{ partOfSpeech: ["v5k", "vt"], gloss: [{ lang: "eng", text: "to write" }] }] }],
    });
    await importJmdict(ja, { json, kind: "glosses" });
    const { id } = (await ja.get<{ id: number }>("SELECT id FROM lexemes WHERE lemma = ?", ["書く"]))!;
    expect((await lexemeDetail(ja, Number(id), "de"))?.inflection).toBe("v5k");
  });
});
