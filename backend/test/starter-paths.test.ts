import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COLLECTION_GROUPS, collectionSchema, GRAMMAR, type LangCode } from "@vochat/shared";
import { LEVEL_PATHS, ROADMAPS, STARTER_PATHS, parseStarterWord } from "../src/starter-paths.js";
import { SEED_DIR } from "../src/seeds/publicCollections.js";
import { loadThemes, themeId } from "../src/themes.js";

type SeedItem = { lemma: string; gloss: string; pronunciation?: string };
type SeedCollection = { id: string; title: string; mediaType: string; description: string; level: string; group?: string; items: SeedItem[] };

function seedCollections(lang: string): SeedCollection[] {
  return readdirSync(SEED_DIR)
    .filter((f) => new RegExp(`^public-(songs|themes)-${lang}\\.json$`).test(f))
    .flatMap((f) => (JSON.parse(readFileSync(join(SEED_DIR, f), "utf8")) as { collections: SeedCollection[] }).collections);
}

const ARABIC_VARIANTS = /[يك]/; // arabisches Ya und Kaf; Persisch nutzt ی und ک
const LEVEL_ORDER = ["A1", "A2", "B1", "B2", "C1", "C2"];

describe("Einstiegspfade", () => {
  for (const [lang, steps] of Object.entries(STARTER_PATHS)) {
    describe(lang, () => {
      it("Wörter haben Lemma und mindestens eine Bedeutung", () => {
        for (const [i, step] of steps!.entries()) {
          expect(step.words.length, `Schritt ${i + 1}`).toBeGreaterThan(0);
          for (const raw of step.words) {
            const w = parseStarterWord(raw);
            expect(w.lemma.trim(), JSON.stringify(raw)).not.toBe("");
            expect(Object.values(w.glosses).some((g) => g?.trim()), w.lemma).toBe(true);
          }
        }
      });

      it("kein Lemma kommt zweimal vor", () => {
        const seen = new Map<string, number>();
        for (const [i, step] of steps!.entries()) {
          for (const raw of step.words) {
            const w = parseStarterWord(raw);
            // Japanisch: gleiche Schreibung mit anderer Lesung ist ein anderes Wort.
            const key = lang === "ja" ? `${w.lemma}|${w.reading ?? ""}` : w.lemma;
            expect(seen.has(key), `${key} in Schritt ${i + 1} bereits in Schritt ${seen.get(key)}`).toBe(false);
            seen.set(key, i + 1);
          }
        }
      });

      it("Sätze haben Text und eine Übersetzung", () => {
        for (const step of steps!) {
          expect(step.sentences.length).toBeGreaterThan(0);
          for (const s of step.sentences) {
            expect(s.text.trim()).not.toBe("");
            expect((s.de ?? s.en ?? "").trim(), s.text).not.toBe("");
          }
        }
      });

      it("Titel, Beschreibung und Niveau sind gesetzt", () => {
        for (const step of steps!) {
          for (const text of [step.title, step.description]) {
            expect(text.de.trim()).not.toBe("");
            if (!LEVEL_PATHS.has(lang as LangCode)) continue;
            expect(text.en?.trim(), text.de).toBeTruthy();
            expect(text.fa?.trim(), text.de).toBeTruthy();
          }
          expect(LEVEL_ORDER).toContain(step.level);
        }
      });

      it("Niveaus steigen von Schritt zu Schritt nicht ab", () => {
        const idx = steps!.map((s) => LEVEL_ORDER.indexOf(s.level));
        expect(idx).toEqual([...idx].sort((a, b) => a - b));
      });
    });
  }

  it("Persisch: keine arabischen Buchstaben ي/ك und Lesung nur in lateinischer Umschrift", () => {
    for (const step of STARTER_PATHS.fa!) {
      for (const text of [...step.words.map((w) => parseStarterWord(w).lemma), ...step.sentences.map((s) => s.text)]) expect(text, text).not.toMatch(ARABIC_VARIANTS);
      for (const raw of step.words) {
        const { lemma, reading } = parseStarterWord(raw);
        if (reading) expect(reading, lemma).not.toMatch(/[؀-ۿ]/);
      }
    }
  });

  it("Persisch: „می“ steht als Präfix mit Halbraum, nicht als eigenes Wort", () => {
    for (const step of STARTER_PATHS.fa!) {
      for (const { text } of step.sentences) expect(text).not.toMatch(/(^|\s)ن?می\s/);
    }
  });

  it("Persisch: geübte Formen stehen im Grammatik-Katalog", () => {
    const slots = new Set(GRAMMAR.fa!.slots.map((x) => x.id));
    for (const step of STARTER_PATHS.fa!) for (const id of step.grammar ?? []) expect(slots.has(id), `${step.title.de}: ${id}`).toBe(true);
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
        const themes = loadThemes().filter((t) => (t.langs as string[]).includes(lang));
        const ids = new Set([...seedCollections(lang).map((c) => c.id), ...themes.map((t) => themeId(t, lang as LangCode))]);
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

describe("Sammlungsgruppen", () => {
  it("jede Sammlung aus Seed-Dateien und themes.json nennt eine bekannte Gruppe", () => {
    const seeds = ["fa", "ja"].flatMap(seedCollections);
    for (const c of [...seeds, ...loadThemes()]) expect(Object.keys(COLLECTION_GROUPS), c.id).toContain(c.group);
  });
});

describe("Japanisch für Einsteiger", () => {
  it("Romaji-Wörter, Hiragana, Wörter, Katakana, Lehnwörter, einfache Kanji, dann freier", () => {
    const first = ROADMAPS.ja!.slice(0, 8).map((s) => ("glyphs" in s ? `${s.glyphs}${s.cat ? `:${s.cat}` : ""}` : "words" in s ? s.words : s.collection));
    expect(first).toEqual(["theme-ja-erste-woerter-japanisch", "hiragana", 1, 2, "katakana", "theme-ja-erste-katakana-woerter", "kanji:first", 3]);
  });

  it("die ersten Wörter sind ohne Kanji, die Lehnwörter nur in Katakana", () => {
    const words = (id: string) => loadThemes().find((t) => t.id === id)!.words.map((w) => w.ja!.lemma);
    for (const w of words("erste-woerter-japanisch")) expect(w).toMatch(/^[ぁ-んー]+$/);
    for (const w of words("erste-katakana-woerter")) expect(w).toMatch(/^[ァ-ヶー]+$/);
  });
});

describe("Persisch für Einsteiger", () => {
  it("beginnt mit dem Alphabet, vor den ersten Wörtern", () => {
    const fa = ROADMAPS.fa!;
    expect(fa.slice(0, 2)).toEqual([{ glyphs: "farsi" }, { glyphs: "farsi_forms" }]);
    expect(fa.findIndex((s) => "glyphs" in s && s.glyphs === "farsi_digits")).toBeGreaterThan(fa.findIndex((s) => "words" in s));
  });
});
