import { lemmaKey } from "@vochat/shared";
import type { Db } from "../db/index.js";
import { addExample, addSense, clearSource, recordRun, upsertLexeme } from "./common.js";
import { guessLegacyPos, OTHER_POS } from "./legacy-pos.js";
import { findPosEntry } from "./merge-bare.js";

export { guessLegacyPos };

interface LegacyItem {
  vocab?: string[];
  vocLanguage?: string;
  transLanguage?: string;
  translation?: string[];
  pronunciation?: string[];
  hints?: { voc?: string; trans?: string[] }[];
}

const PERSIAN_TAIL = /[؀-ۿ].*$/u;
const cleanGerman = (s: string) => s.replace(PERSIAN_TAIL, "").replace(/\s+/g, " ").trim();
/**
 * Einträge, deren Quelle keine brauchbare Bedeutung hat (nur die Übersetzung eines Beispielsatzes).
 * Hier eine kurze, kuratierte Bedeutung statt des Satzes.
 */
const GLOSS_FIX: Record<string, string[]> = {
  "را": ["Objektmarker (bestimmtes direktes Objekt)"],
  "چکاره": ["was (beruflich)?", "welchen Beruf"],
};

/** Bedeutung, die wörtlich die Übersetzung eines Beispielsatzes (ab 4 Wörtern) ist – ein Satz, kein Wort. */
const isExampleSentence = (gloss: string, item: LegacyItem) =>
  gloss.split(/\s+/).length >= 4 &&
  (item.hints ?? []).some((h) => (h.trans ?? []).some((t) => cleanGerman(t).toLowerCase() === gloss.toLowerCase()));

const cleanPersianPhrase = (s: string) => s.replace(/\s*\[[^\]]*\]\s*$/, "").trim();

/**
 * Lexem für einen Legacy-Eintrag. Die Liste kennt keine Wortart: Auf einer leeren Datenbank entsteht ein Lexem ohne
 * Wortart, das der erste Wiktionary-Eintrag mit gleichem Wortschlüssel später übernimmt. Gibt es das Wort schon
 * (erneuter Lauf, eingespielter Snapshot), wird der vorhandene Eintrag ergänzt – sonst stünde jedes Wort doppelt da,
 * einmal mit englischer und einmal mit deutscher Bedeutung. Der eindeutig passende Eintrag mit Wortart geht einem
 * leeren vor (siehe merge-bare.ts); bei Homographen entscheidet sonst die geratene Wortart.
 */
async function legacyLexeme(db: Db, lemma: string, glosses: string[], romanization: string | null): Promise<number> {
  const cands = await db.all<{ id: number; lemma: string; pos: string }>(
    "SELECT id, lemma, pos FROM lexemes WHERE lang = 'fa' AND lemma_key = ? AND hidden = 0 ORDER BY id",
    [lemmaKey(lemma)],
  );
  if (cands.length === 0) return upsertLexeme(db, "fa", lemma, "");
  const known = await findPosEntry(db, "fa", lemma, romanization, glosses);
  if (known !== null) return known;
  const bare = cands.find((c) => c.pos === "" && c.lemma === lemma) ?? cands.find((c) => c.pos === "");
  if (bare) return Number(bare.id);
  const guess = guessLegacyPos(lemma, glosses);
  const fits = (pos: string) => (guess === "other" ? OTHER_POS.has(pos) : pos === guess);
  // Groß geschrieben kann auch ein Eigenname sein (آلمان „Deutschland“) – nach dem Substantiv die zweite Wahl.
  const name = guess === "noun" ? cands.find((c) => c.pos === "name") : undefined;
  return Number((cands.find((c) => fits(c.pos)) ?? name ?? cands[0]).id);
}

/**
 * Bestehende Farsi→Deutsch-Vokabelliste (Export der alten App).
 * Lemma = vocab[0], Aussprache = pronunciation[0], Bedeutungen = translation[],
 * Redewendungen aus hints (als Beispiele mit deutscher Übersetzung).
 */
export async function importLegacyFaDe(db: Db, file: string, json: string): Promise<number> {
  const items = JSON.parse(json) as LegacyItem[];
  const source = "legacy:fa-de";
  let rows = 0;
  await db.tx(async (t) => {
    await clearSource(t, source);
    for (const item of items) {
      const lemma = item.vocab?.[0]?.trim();
      if (!lemma || item.vocLanguage !== "Farsi") continue;
      const glosses = (item.translation ?? []).map(cleanGerman).filter(Boolean);
      const id = await legacyLexeme(t, lemma, glosses, item.pronunciation?.[0] ?? null);
      if (item.pronunciation?.[0]) {
        await t.run("UPDATE lexemes SET romanization = COALESCE(romanization, ?) WHERE id = ?", [item.pronunciation[0], id]);
      }
      // Beispielsätze als Bedeutung verwerfen – außer es bliebe gar nichts übrig.
      const words = glosses.filter((g) => !isExampleSentence(g, item));
      for (const de of GLOSS_FIX[lemma] ?? (words.length ? words : glosses)) await addSense(t, id, "de", de, source);
      for (const hint of item.hints ?? []) {
        const phrase = cleanPersianPhrase(hint.voc ?? "");
        const de = cleanGerman(hint.trans?.[0] ?? "");
        if (phrase) await addExample(t, id, phrase, de || null, de ? "de" : null, source);
      }
      rows++;
    }
    await recordRun(t, "legacy", "fa", file, rows);
  });
  return rows;
}
