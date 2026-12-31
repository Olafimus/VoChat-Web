/**
 * Kursinhalte ins Wörterbuch: die Wörter der Lernpfade (`reference/paths/{de,ja}/*.json`, gebaut mit
 * `scripts/content.mjs build`) und die Begriffe der Themen (`data/seeds/themes.json`). Fehlende Dateien werden
 * übersprungen.
 *
 * - Pfadwörter: passendes Lexem suchen (sonst anlegen), Bedeutungen der Datei an die erste Stelle, Beispielsatz mit
 *   je einer Zeile pro Übersetzungssprache, Genus/Lesung ergänzen.
 * - Themen: fehlende Wörter je Sprache anlegen, die Begriffe der anderen Sprachen als Bedeutungen anhängen.
 * - Niveau (`lexemes.cefr`): bei Deutsch gilt die Pfad-Stufe, sonst wird nur Fehlendes ergänzt (Japanisch: Pfad,
 *   dann JLPT-Liste; Persisch: Pfad; zuletzt die Themen).
 *
 * Quelle `ai:course`, idempotent. Kein Lexem wird gelöscht, Lemma und Wortart bleiben (Karten hängen an den IDs).
 * Wörter, an denen Menschen gearbeitet haben (human-edits.ts), bleiben unberührt.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { lemmaKey } from "@vochat/shared";
import type { Db, Param } from "../db/index.js";
import { clearSourceUnlessHuman, insertMany, recordRun } from "./common.js";
import { humanEditedLexemes } from "./human-edits.js";

export const COURSE_SOURCE = "ai:course";
/** Deutsche Übersetzung zu Sätzen, die in der Quelle nur englisch übersetzt sind. */
export const TRANSLATION_SOURCE = "ai:translation";

const LANGS = ["de", "en", "fa", "ja"] as const;
type Lang = (typeof LANGS)[number];
const CEFR_OF_JLPT: Record<string, string> = { n5: "A1", n4: "A2", n3: "B1", n2: "B2", n1: "C1" };

export interface PathWord {
  lemma: string;
  reading?: string;
  pos: string;
  gender?: string;
  gloss: Partial<Record<Lang, string>>;
  example?: { text: string } & Partial<Record<Lang, string>>;
}
type ThemeTerm = { lemma: string; reading?: string; gender?: string; cefr?: string | null };
export type ThemeWord = { pos: string } & Partial<Record<Lang, ThemeTerm>>;

export interface CourseFiles {
  paths: Record<"de" | "ja", { level: string; word: PathWord }[]>;
  /** Persische Lernpfade und JLPT-Liste: nur für das Niveau. */
  faLevels: { lemma: string; reading: string | null; level: string }[];
  /** Persische Pfadwörter: je ein einfacher und ein längerer Satz (`reference/examples/fa.json`). */
  faExamples: Record<string, ({ text: string } & Partial<Record<Lang, string>>)[]>;
  /** Persischer Satz → Deutsch, für Sätze aus dem Wiktionary (`reference/examples/fa-de.json`). */
  faTranslations: Record<string, string>;
  jaLevels: { lemma: string; reading: string; level: string }[];
  themes: ThemeWord[];
}

export function readCourseFiles(referenceDir: string, themesFile: string): CourseFiles {
  const json = <T>(file: string): T => JSON.parse(readFileSync(file, "utf8")) as T;
  const levels = <W>(lang: string): { level: string; word: W }[] => {
    const dir = join(referenceDir, "paths", lang);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => f.endsWith(".json") && f !== "texts.json") // texts.json: nur Titel, keine Stufe
      .sort()
      .flatMap((f) => {
        const file = json<{ level: string; units: { words: W[] }[] }>(join(dir, f));
        return file.units.flatMap((u) => u.words.map((word) => ({ level: file.level, word })));
      });
  };
  const jlpt = join(referenceDir, "levels", "ja.json");
  const faExamples = join(referenceDir, "examples", "fa.json");
  const faTranslations = join(referenceDir, "examples", "fa-de.json");
  return {
    paths: { de: levels<PathWord>("de"), ja: levels<PathWord>("ja") },
    faLevels: levels<string>("fa").map(({ level, word }) => {
      const [lemma, reading] = word.split("|");
      return { lemma: lemma.trim(), reading: reading?.trim() || null, level };
    }),
    faExamples: existsSync(faExamples) ? json<CourseFiles["faExamples"]>(faExamples) : {},
    faTranslations: existsSync(faTranslations) ? json<Record<string, string>>(faTranslations) : {},
    jaLevels: existsSync(jlpt)
      ? json<{ levels: { id: string; words: string[] }[] }>(jlpt).levels.flatMap((l) =>
          l.words.map((w) => {
            const [lemma, reading] = w.split("|");
            return { lemma, reading: reading || lemma, level: CEFR_OF_JLPT[l.id.replace("jlpt-", "")] };
          }),
        )
      : [],
    themes: existsSync(themesFile) ? json<{ words: ThemeWord[] }[]>(themesFile).flatMap((t) => t.words) : [],
  };
}

/** Alle Lemmas einer Sprache aus den Kursinhalten (für den Wiktionary-Import). */
export const courseLemmas = (files: CourseFiles, lang: "de" | "ja"): Set<string> =>
  new Set([...files.paths[lang].map((p) => p.word.lemma), ...files.themes.flatMap((w) => (w[lang] ? [w[lang].lemma] : []))]);

/** Verträgliche Wortarten, wenn keine genau passt. */
const COMPATIBLE = [["verb", "auxiliary"], ["determiner", "pronoun", "article"], ["noun", "proper noun"], ["expression", "phrase"], ["adverb", "particle"]];

type Lexeme = { id: number; lemma: string; pos: string; romanization: string | null };
type Sense = { id: number | null; lang: string; gloss: string; position: number; source: string; hidden: boolean };

/** Passendes Lexem: exakte Schreibung, bei Japanisch passende Lesung, dann gleiche, verträgliche oder fehlende Wortart. */
export function matchLexeme(candidates: Lexeme[], pos: string, reading?: string): Lexeme | undefined {
  const fits = candidates
    .filter((c) => !reading || !c.romanization || c.romanization === reading)
    .sort((a, b) => Number(b.romanization === reading) - Number(a.romanization === reading) || a.id - b.id);
  return (
    fits.find((c) => c.pos === pos) ??
    fits.find((c) => COMPATIBLE.some((g) => g.includes(pos) && g.includes(c.pos))) ??
    fits.find((c) => c.pos === "")
  );
}

const plain = (g: string) => g.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
const parts = (g: string) => new Set([plain(g), ...plain(g).split(/[,;،]/).map((x) => x.trim())].filter(Boolean));
const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const marks = (n: number) => Array(n).fill("?").join(", ");
/** Englische Verben stehen in den Themen als „to vacuum“, im Wörterbuch ohne „to“. */
export const headword = (lang: Lang, lemma: string, pos: string) => (lang === "en" && pos === "verb" ? lemma.replace(/^to (?=\S)/, "") : lemma);

/** Übersetzte Sätze als zusätzliche Zeile neben der englischen; die Anzeige nimmt je Satz die Übersetzung der Muttersprache. */
export async function importTranslations(t: Db, translations: Record<string, string>, human: ReadonlySet<number>): Promise<number> {
  await clearSourceUnlessHuman(t, "examples", TRANSLATION_SOURCE, human);
  if (!Object.keys(translations).length) return 0;
  const rows = await t.all<{ lexeme_id: number; text: string; translation_lang: string | null; romanization: string | null; furigana: string | null }>(
    "SELECT e.lexeme_id, e.text, e.translation_lang, e.romanization, e.furigana FROM examples e JOIN lexemes l ON l.id = e.lexeme_id WHERE l.lang = 'fa' AND e.hidden = 0 ORDER BY e.id",
  );
  const done = new Set(rows.filter((r) => r.translation_lang === "de").map((r) => `${r.lexeme_id}|${r.text}`));
  const out: Param[][] = [];
  for (const r of rows) {
    const id = Number(r.lexeme_id);
    const german = Object.hasOwn(translations, r.text) ? translations[r.text]! : null;
    if (!german || human.has(id) || done.has(`${r.lexeme_id}|${r.text}`)) continue;
    done.add(`${r.lexeme_id}|${r.text}`);
    out.push([id, r.text, german, "de", TRANSLATION_SOURCE, r.romanization, r.furigana]);
  }
  await insertMany(t, "examples (lexeme_id, text, translation, translation_lang, source, romanization, furigana)", out);
  return out.length;
}

export async function importCourse(
  db: Db,
  opts: { files: CourseFiles; file: string; log?: (line: string) => void },
): Promise<{ words: number; themes: number; created: number; senses: number }> {
  const { files } = opts;
  const result = { words: 0, themes: 0, created: 0, senses: 0 };

  await db.tx(async (t) => {
    const human = await humanEditedLexemes(t);
    for (const table of ["senses", "examples"] as const) await clearSourceUnlessHuman(t, table, COURSE_SOURCE, human);

    // Vorhandene Lexeme zu allen gesuchten Wörtern, je Sprache in Bündeln.
    const lexemes = new Map<string, Lexeme[]>();
    const wanted: Record<Lang, string[]> = {
      de: files.paths.de.map((p) => p.word.lemma),
      en: [],
      fa: files.faLevels.map((w) => w.lemma),
      ja: [...files.paths.ja.map((p) => p.word.lemma), ...files.jaLevels.map((w) => w.lemma)],
    };
    for (const w of files.themes) for (const lang of LANGS) if (w[lang]) wanted[lang].push(headword(lang, w[lang].lemma, w.pos));
    const ids: number[] = [];
    for (const lang of LANGS) {
      for (const part of chunks([...new Set(wanted[lang].map(lemmaKey))], 500)) {
        const rows = await t.all<Lexeme>(`SELECT id, lemma, pos, romanization FROM lexemes WHERE lang = ? AND hidden = 0 AND lemma_key IN (${marks(part.length)}) ORDER BY id`, [lang, ...part]);
        for (const r of rows) {
          const key = `${lang}\u0000${r.lemma}`;
          lexemes.set(key, [...(lexemes.get(key) ?? []), { ...r, id: Number(r.id) }]);
          ids.push(Number(r.id));
        }
      }
    }
    const senses = new Map<number, Sense[]>();
    for (const part of chunks(ids, 500)) {
      const rows = await t.all<{ id: number; lexeme_id: number; gloss_lang: string; gloss: string; position: number; source: string; hidden: number }>(
        `SELECT id, lexeme_id, gloss_lang, gloss, position, source, hidden FROM senses WHERE lexeme_id IN (${marks(part.length)})`,
        part,
      );
      for (const r of rows) {
        const id = Number(r.lexeme_id);
        if (!senses.has(id)) senses.set(id, []);
        senses.get(id)!.push({ id: Number(r.id), lang: r.gloss_lang, gloss: r.gloss, position: Number(r.position), source: r.source, hidden: !!Number(r.hidden) });
      }
    }
    const sensesOf = (id: number) => senses.get(id) ?? senses.set(id, []).get(id)!;

    const examples: Param[][] = [];
    const exampleKeys = new Set<string>();
    const gone: number[] = [];
    const genders = new Map<number, string>();
    const romanizations = new Map<number, string>();
    /** Deutsch: ersetzt das vorhandene Niveau. */
    const levels = new Map<number, string>();
    /** Nur, wenn noch keins da ist; die erste Angabe zählt. */
    const fallback = new Map<number, string>();
    const setOnce = (map: Map<number, string>, id: number, value: string | null | undefined) => {
      if (value && !human.has(id) && !map.has(id)) map.set(id, value);
    };

    const lexeme = async (lang: Lang, lemma: string, pos: string, reading?: string): Promise<number> => {
      const key = `${lang}\u0000${lemma}`;
      const known = lexemes.get(key) ?? [];
      const hit = matchLexeme(known, pos, lang === "ja" ? reading : undefined);
      if (hit) return hit.id;
      // Gibt es (Schreibung, Wortart) schon – z. B. mit anderer Lesung oder ausgeblendet –, wird dieser Eintrag genommen.
      const row = await t.get<{ id: number }>(
        "INSERT INTO lexemes (lang, lemma, lemma_key, pos) VALUES (?, ?, ?, ?) ON CONFLICT (lang, lemma, pos) DO UPDATE SET hidden = 0 RETURNING id",
        [lang, lemma, lemmaKey(lemma), pos],
      );
      const id = Number(row!.id);
      if (!known.some((c) => c.id === id)) {
        lexemes.set(key, [...known, { id, lemma, pos, romanization: reading ?? null }]);
        result.created++;
      }
      return id;
    };

    /** Bedeutung an die erste Stelle; Einträge, die nur sie oder einen Teil davon wiederholen, entfallen. */
    const putFirst = (id: number, lang: string, gloss: string) => {
      const list = sensesOf(id);
      const own = list.filter((s) => s.lang === lang);
      // Ein zweites Pfadwort am selben Lexem: seine Bedeutung folgt hinten.
      if (own.some((s) => s.source === COURSE_SOURCE && s.id === null)) return append(id, lang, gloss);
      const cover = parts(gloss);
      const covered = own.filter((s) => !s.hidden && cover.has(plain(s.gloss)));
      for (const s of covered) {
        if (s.id !== null) gone.push(s.id);
        list.splice(list.indexOf(s), 1);
      }
      const first = own.filter((s) => !covered.includes(s)).reduce((min, s) => Math.min(min, s.position), 1);
      list.push({ id: null, lang, gloss, position: first - 1, source: COURSE_SOURCE, hidden: false });
    };
    /** Fehlende Bedeutung hinten anfügen. */
    const append = (id: number, lang: string, gloss: string) => {
      const list = sensesOf(id);
      const own = list.filter((s) => s.lang === lang);
      if (own.some((s) => s.gloss.toLowerCase() === gloss.toLowerCase() || parts(s.gloss).has(plain(gloss)))) return;
      list.push({ id: null, lang, gloss, position: own.reduce((max, s) => Math.max(max, s.position + 1), 0), source: COURSE_SOURCE, hidden: false });
    };

    const addExample = (id: number, lang: Lang, ex: { text: string } & Partial<Record<Lang, string>>) => {
      const translations = LANGS.filter((gl) => gl !== lang && ex[gl]).map((gl) => [ex[gl]!, gl] as const);
      for (const [translation, gl] of translations.length ? translations : [[null, null] as const]) {
        const key = `${id}\u0000${ex.text}\u0000${gl}`;
        if (exampleKeys.has(key)) continue;
        exampleKeys.add(key);
        examples.push([id, ex.text, translation, gl, COURSE_SOURCE]);
      }
    };

    for (const lang of ["de", "ja"] as const) {
      for (const { level, word } of files.paths[lang]) {
        const id = await lexeme(lang, word.lemma, word.pos, word.reading);
        if (human.has(id)) continue;
        result.words++;
        setOnce(lang === "de" ? levels : fallback, id, level);
        setOnce(genders, id, word.gender);
        setOnce(romanizations, id, word.reading);
        for (const gl of LANGS) if (gl !== lang && word.gloss[gl]) putFirst(id, gl, word.gloss[gl]);
        if (word.example?.text) addExample(id, lang, word.example);
      }
    }

    // Niveaus der vorhandenen persischen und japanischen Listen (legen keine Wörter an).
    const faByKey = new Map<string, Lexeme[]>();
    for (const [key, list] of lexemes) if (key.startsWith("fa\u0000")) for (const l of list) faByKey.set(lemmaKey(l.lemma), [...(faByKey.get(lemmaKey(l.lemma)) ?? []), l]);
    for (const w of files.faLevels) {
      // Andere Schreibung desselben Worts (معمولاً / معمولا, پنجشنبه / پنج‌شنبه) nur bei gleicher Lesung.
      const cands = lexemes.get(`fa\u0000${w.lemma}`) ?? (faByKey.get(lemmaKey(w.lemma)) ?? []).filter((c) => !!w.reading && c.romanization === w.reading);
      const same = cands.filter((c) => c.romanization === w.reading);
      for (const c of same.length ? same : cands.length === 1 ? cands : []) setOnce(fallback, c.id, w.level);
      // Sätze an alle Einträge mit dieser Lesung (Wortarten sind oft doppelt angelegt), nie an ein gleich geschriebenes anderes Wort.
      const unread = cands.filter((c) => !c.romanization);
      for (const c of same.length ? [...same, ...unread] : unread.length ? unread : cands.length === 1 ? cands : []) {
        if (!human.has(c.id)) for (const ex of files.faExamples[w.lemma] ?? []) addExample(c.id, "fa", ex);
      }
    }
    for (const w of files.jaLevels) {
      const cands = (lexemes.get(`ja\u0000${w.lemma}`) ?? []).filter((c) => (c.romanization ?? c.lemma) === w.reading);
      if (cands.length === 1) setOnce(fallback, cands[0].id, w.level);
    }

    for (const word of files.themes) {
      const terms: { lang: Lang; term: ThemeTerm; id: number }[] = [];
      for (const lang of LANGS) {
        const term = word[lang];
        if (!term) continue;
        const lemma = headword(lang, term.lemma, word.pos);
        terms.push({ lang, term, id: await lexeme(lang, lemma, word.pos, term.reading) });
      }
      result.themes++;
      for (const { lang, term, id } of terms) {
        if (human.has(id)) continue;
        setOnce(fallback, id, term.cefr);
        setOnce(genders, id, term.gender);
        setOnce(romanizations, id, term.reading);
        for (const other of terms) if (other.lang !== lang) append(id, other.lang, other.term.lemma);
      }
    }

    for (const part of chunks(gone, 500)) await t.run(`DELETE FROM senses WHERE id IN (${marks(part.length)})`, part);
    const rows = [...senses].flatMap(([id, list]) => list.filter((s) => s.id === null).map((s): Param[] => [id, s.position, s.lang, s.gloss, COURSE_SOURCE]));
    await insertMany(t, "senses (lexeme_id, position, gloss_lang, gloss, source)", rows);
    await insertMany(t, "examples (lexeme_id, text, translation, translation_lang, source)", examples);
    result.senses = rows.length;
    await importTranslations(t, files.faTranslations, human);

    const update = async (column: "cefr" | "gender" | "romanization", values: Map<number, string>, onlyEmpty: boolean) => {
      const byValue = new Map<string, number[]>();
      for (const [id, value] of values) {
        if (!byValue.has(value)) byValue.set(value, []);
        byValue.get(value)!.push(id);
      }
      for (const [value, list] of byValue) {
        for (const part of chunks(list, 500)) {
          await t.run(`UPDATE lexemes SET ${column} = ? WHERE id IN (${marks(part.length)})${onlyEmpty ? ` AND (${column} IS NULL OR ${column} = '')` : ""}`, [value, ...part]);
        }
      }
    };
    await update("cefr", levels, false);
    await update("cefr", fallback, true);
    await update("gender", genders, true);
    await update("romanization", romanizations, true);
    await recordRun(t, "course", null, opts.file, result.words + result.themes);
  });
  opts.log?.(`  ${result.words} Pfadwörter, ${result.themes} Themenbegriffe, ${result.created} Wörter neu, ${result.senses} Bedeutungen`);
  return result;
}
