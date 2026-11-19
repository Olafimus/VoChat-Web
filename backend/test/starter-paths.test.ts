import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { collectionSchema } from "@vochat/shared";
import { ROADMAPS, STARTER_PATHS, parseStarterWord } from "../src/starter-paths.js";
import { SEED_DIR } from "../src/seeds/publicCollections.js";

type SeedItem = { lemma: string; gloss: string; pronunciation?: string };
type SeedCollection = { id: string; title: string; mediaType: string; description: string; level: string; items: SeedItem[] };

function seedCollections(lang: string): SeedCollection[] {
  return readdirSync(SEED_DIR)
    .filter((f) => new RegExp(`^public-(songs|themes)-${lang}\\.json$`).test(f))
    .flatMap((f) => (JSON.parse(readFileSync(join(SEED_DIR, f), "utf8")) as { collections: SeedCollection[] }).collections);
}

const ARABIC_VARIANTS = /[يك]/; // arabisches Ya und Kaf; Persisch nutzt ی und ک

describe("Einstiegspfade", () => {
  for (const [lang, steps] of Object.entries(STARTER_PATHS)) {
    describe(lang, () => {
      it("Wörter sind „Lemma|Lesung|Bedeutung“ mit Lemma und Bedeutung", () => {
        for (const [i, step] of steps!.entries()) {
          expect(step.words.length, `Schritt ${i + 1}`).toBeGreaterThan(0);
          for (const raw of step.words) {
            expect(raw.split("|").length, raw).toBe(3);
            const w = parseStarterWord(raw);
            expect(w.lemma, raw).not.toBe("");
            expect(w.de, raw).not.toBe("");
          }
        }
      });

      it("kein Lemma kommt zweimal vor", () => {
        const seen = new Map<string, number>();
        for (const [i, step] of steps!.entries()) {
          for (const raw of step.words) {
            const { lemma } = parseStarterWord(raw);
            expect(seen.has(lemma), `${lemma} in Schritt ${i + 1} bereits in Schritt ${seen.get(lemma)}`).toBe(false);
            seen.set(lemma, i + 1);
          }
        }
      });

      it("Sätze haben Text, Deutsch und Englisch", () => {
        for (const step of steps!) {
          expect(step.sentences.length).toBeGreaterThan(0);
          for (const s of step.sentences) {
            expect(s.length).toBe(3);
            for (const part of s) expect(part.trim(), s[0]).not.toBe("");
          }
        }
      });

      it("Titel, Beschreibung und Niveau sind gesetzt", () => {
        for (const step of steps!) {
          expect(step.title).not.toBe("");
          expect(step.description).not.toBe("");
          expect(["A1", "A2", "B1", "B2"]).toContain(step.level);
        }
      });
    });
  }

  it("Persisch: keine arabischen Buchstaben ي/ك und Lesung nur in lateinischer Umschrift", () => {
    for (const step of STARTER_PATHS.fa!) {
      for (const text of [...step.words, ...step.sentences.map((s) => s[0])]) expect(text, text).not.toMatch(ARABIC_VARIANTS);
      for (const raw of step.words) {
        const { lemma, reading } = parseStarterWord(raw);
        if (reading) expect(reading, lemma).not.toMatch(/[؀-ۿ]/);
      }
    }
  });

  it("Persisch: „می“ steht als Präfix mit Halbraum, nicht als eigenes Wort", () => {
    for (const step of STARTER_PATHS.fa!) {
      for (const [text] of step.sentences) expect(text).not.toMatch(/(^|\s)ن?می\s/);
    }
  });

  it("Persisch: Niveaus steigen von Schritt zu Schritt nicht ab", () => {
    const order = ["A1", "A2", "B1", "B2"];
    const idx = STARTER_PATHS.fa!.map((s) => order.indexOf(s.level));
    expect(idx).toEqual([...idx].sort((a, b) => a - b));
  });
});

describe("Lernreihenfolge (ROADMAPS)", () => {
  for (const [lang, stations] of Object.entries(ROADMAPS)) {
    describe(lang, () => {
      it("verweist nur auf vorhandene Schritte", () => {
        const stepCount = STARTER_PATHS[lang as keyof typeof STARTER_PATHS]?.length ?? 0;
        const used = stations!.flatMap((s) => ("words" in s ? [s.words] : []));
        for (const n of used) {
          expect(n).toBeGreaterThanOrEqual(1);
          expect(n).toBeLessThanOrEqual(stepCount);
        }
        expect(new Set(used).size, "Schritt doppelt in der Reihenfolge").toBe(used.length);
      });

      it("verweist nur auf Sammlungen aus den Seed-Dateien", () => {
        const ids = new Set(seedCollections(lang).map((c) => c.id));
        for (const s of stations!) {
          if ("collection" in s) {
            expect(ids.has(s.collection), s.collection).toBe(true);
            expect(s.note.trim()).not.toBe("");
          }
        }
        const refs = stations!.flatMap((s) => ("collection" in s ? [s.collection] : []));
        expect(new Set(refs).size, "Sammlung doppelt").toBe(refs.length);
      });
    });
  }

  it("Persisch: alle Schritte kommen in der Reihenfolge vor", () => {
    const used = ROADMAPS.fa!.flatMap((s) => ("words" in s ? [s.words] : []));
    expect(used).toEqual(STARTER_PATHS.fa!.map((_, i) => i + 1));
  });
});

describe("Seed-Sammlungen (Persisch)", () => {
  const collections = seedCollections("fa");

  it("IDs sind eindeutig und erfüllen collectionSchema", () => {
    expect(new Set(collections.map((c) => c.id)).size).toBe(collections.length);
    for (const c of collections) {
      const parsed = collectionSchema.safeParse({
        id: c.id,
        kind: "media",
        mediaType: c.mediaType,
        title: c.title,
        description: c.description,
        lang: "fa",
        level: c.level,
        visibility: "public",
        ownerName: "VoChat",
        glossLang: "de",
        items: c.items.map((i) => ({
          lemma: i.lemma,
          lang: "fa",
          lexemeId: null,
          gloss: i.gloss,
          glossLang: null,
          pronunciation: i.pronunciation ?? null,
          cefr: null,
        })),
        createdAt: 1,
        updatedAt: 1,
        deleted: false,
      });
      expect(parsed.success, `${c.id}: ${parsed.success ? "" : JSON.stringify(parsed.error.issues)}`).toBe(true);
    }
  });

  it("Einträge sind nicht leer, ohne doppelte Lemmata und ohne arabische Buchstaben ي/ك", () => {
    for (const c of collections) {
      expect(c.items.length, c.id).toBeGreaterThan(0);
      const seen = new Set<string>();
      for (const item of c.items) {
        expect(item.lemma.trim(), c.id).not.toBe("");
        expect(item.gloss.trim(), `${c.id}: ${item.lemma}`).not.toBe("");
        expect(seen.has(item.lemma), `${c.id}: doppeltes Lemma ${item.lemma}`).toBe(false);
        seen.add(item.lemma);
        expect(item.lemma, c.id).not.toMatch(ARABIC_VARIANTS);
      }
    }
  });

  it("Themen haben Lesung und 15–40 Einträge", () => {
    for (const c of collections.filter((x) => x.id.startsWith("theme-fa-"))) {
      expect(c.items.length, c.id).toBeGreaterThanOrEqual(15);
      expect(c.items.length, c.id).toBeLessThanOrEqual(40);
      for (const item of c.items) expect(item.pronunciation?.trim(), `${c.id}: ${item.lemma}`).toBeTruthy();
    }
  });
});
