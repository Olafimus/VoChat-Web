import type { Db } from "../db/index.js";
import { addCategory, addExample, addForm, addRelation, addSense, clearSource, recordRun, upsertLexeme } from "./common.js";

/**
 * JMdict im Format von jmdict-simplified (https://github.com/scriptin/jmdict-simplified, JSON):
 * `jmdict-eng`, `jmdict-ger` (Glossen) und `jmdict-examples-eng` (Beispielsätze aus Tatoeba).
 * Lizenz: JMdict © EDRDG (CC BY-SA 4.0), Beispielsätze Tatoeba (CC BY 2.0 FR).
 */
interface JmdictGloss {
  lang: string;
  text: string;
}
interface JmdictExample {
  text: string;
  sentences: { lang: string; text: string }[];
}
interface JmdictSense {
  partOfSpeech: string[];
  field?: string[];
  misc?: string[];
  related?: (string | number)[][];
  antonym?: (string | number)[][];
  gloss: JmdictGloss[];
  examples?: JmdictExample[];
}
interface JmdictWord {
  id: string;
  kanji: { common: boolean; text: string; tags: string[] }[];
  kana: { common: boolean; text: string; tags: string[]; appliesToKanji: string[] }[];
  sense: JmdictSense[];
}
export interface JmdictFile {
  version: string;
  dictDate: string;
  tags: Record<string, string>;
  words: JmdictWord[];
}

const GLOSS_LANG: Record<string, string> = { eng: "en", ger: "de", spa: "es" };
/** Selten, irregulär oder veraltet geschriebene Kanji taugen nicht als Lemma. */
const BAD_KANJI_TAGS = new Set(["rK", "iK", "oK", "sK"]);
const MAX_SENSES = 8;
const MAX_EXAMPLES = 5;

/** JMdict-Wortartkürzel → die Bezeichnungen, die auch die anderen Importer verwenden. */
export function jmdictPos(tags: readonly string[]): string {
  for (const t of tags) {
    if (t === "n" || t.startsWith("n-")) return "noun";
    if (t === "pn") return "pronoun";
    if (/^v(1|2|4|5|i|k|n|r|s|t|u|z)/.test(t)) return "verb";
    if (t.startsWith("adj-")) return "adjective";
    if (t === "adv" || t === "adv-to") return "adverb";
    if (t === "prt") return "particle";
    if (t === "conj") return "conjunction";
    if (t === "int") return "interjection";
    if (t === "ctr") return "counter";
    if (t === "num") return "numeral";
    if (t === "pref") return "prefix";
    if (t === "suf") return "suffix";
    if (t === "aux" || t.startsWith("aux-")) return "auxiliary";
    if (t === "exp") return "expression";
    if (t === "cop") return "copula";
  }
  return "";
}

/** Beugungsklasse, aus der der Grammatik-Katalog Formen bilden kann, mit der zugehörigen Wortart; sonst null. */
export function jmdictInflection(tags: readonly string[]): { inflection: string; pos: "verb" | "adjective" } | null {
  for (const t of tags) {
    if (/^(v1(-s)?|v5.+|vk|vs-i|vs-s)$/.test(t)) return { inflection: t, pos: "verb" };
    if (t === "adj-i" || t === "adj-ix") return { inflection: t, pos: "adjective" };
  }
  return null;
}

/** Lemma, Lesung und Schreibvarianten eines Eintrags – bei „meist in Kana geschrieben“ ist das Kana das Lemma. */
export function jmdictHeadword(w: JmdictWord): { lemma: string; alt: string; reading: string; variants: string[] } | null {
  // Sind alle Kanji-Schreibungen selten, veraltet oder nur zum Suchen gedacht (の: 乃, 之), ist das Kana das Stichwort;
  // die Kanji bleiben als Schreibvarianten suchbar.
  const kanji = w.kanji.find((k) => k.common && !k.tags.some((t) => BAD_KANJI_TAGS.has(t))) ?? w.kanji.find((k) => !k.tags.some((t) => BAD_KANJI_TAGS.has(t)));
  const usuallyKana = w.sense[0]?.misc?.includes("uk") ?? false;
  const pickKana = (forKanji?: string) => {
    const fits = w.kana.filter((k) => !forKanji || k.appliesToKanji.includes("*") || k.appliesToKanji.includes(forKanji) || k.appliesToKanji.length === 0);
    return fits.find((k) => k.common) ?? fits[0] ?? w.kana.find((k) => k.common) ?? w.kana[0];
  };
  const kanaMain = pickKana(usuallyKana ? undefined : kanji?.text);
  if (!kanaMain && !kanji) return null;
  const lemma = !kanji || (usuallyKana && kanaMain) ? kanaMain!.text : kanji.text;
  const reading = kanaMain?.text ?? "";
  const variants = [...w.kanji.map((k) => k.text), ...w.kana.map((k) => k.text)].filter((v) => v && v !== lemma);
  const alt = kanji && kanaMain ? (lemma === kanji.text ? kanaMain.text : kanji.text) : lemma;
  return { lemma, alt, reading: reading === lemma ? "" : reading, variants };
}

/**
 * `source` so vergleichen, dass die Datenbank über das Lexem sucht und nicht über den Index auf `source`: Der träfe
 * bei einer Quelle mit Hunderttausenden Zeilen fast alles – je Eintrag ein Durchlauf, der Import dauerte Stunden.
 */
const BY_LEXEME = (column: string) => `(${column} || '')`;

/**
 * Lexem des Eintrags: ein vorhandenes mit gleichem Lemma (Kanji- oder Kana-Variante), dessen Wortart irgendein Sinn
 * dieses Eintrags trägt, sonst ein neues mit der Wortart des ersten Sinns. So landen -eng, -ger und die Beispiele auf demselben Lexem, auch
 * wenn eine Datei weniger Sinne hat und ihr erster Sinn eine andere Wortart liefert.
 */
async function resolveLexeme(db: Db, head: { lemma: string; alt: string }, w: JmdictWord, source: string, examples: boolean): Promise<number> {
  const all = w.sense.map((s) => jmdictPos(s.partOfSpeech));
  const first = all.find((p) => p) ?? "";
  if (source !== "jmdict:eng") {
    // Die englische Datei ist die Grundlage: Lexeme mit englischen Glossen haben Vorrang. Führt die andere Datei für denselben Eintrag
    // eine andere Wortart (z. B. いろいろ: eng „adjective“, ger „noun“), passt die Wortart nicht – dann zählt der einzige noch freie Kandidat.
    const lemmas = [...new Set([head.lemma, head.alt])];
    const base = await db.all<{ id: number; pos: string }>(
      `SELECT l.id, l.pos FROM lexemes l WHERE l.lang = 'ja' AND l.lemma IN (${lemmas.map(() => "?").join(", ")})
         AND EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = l.id AND ${BY_LEXEME("s.source")} = 'jmdict:eng') ORDER BY l.id`,
      lemmas,
    );
    const byPos = base.find((b) => b.pos === first) ?? base.find((b) => b.pos !== "" && all.includes(b.pos));
    if (byPos) return Number(byPos.id);
    const table = examples ? "examples" : "senses";
    const free: number[] = [];
    for (const b of base) if (!(await db.get(`SELECT 1 AS x FROM ${table} WHERE lexeme_id = ? AND ${BY_LEXEME("source")} = ? LIMIT 1`, [b.id, source]))) free.push(Number(b.id));
    if (free.length === 1) return free[0];
  }
  for (const lemma of new Set([head.lemma, head.alt])) {
    const existing = await db.all<{ id: number; pos: string }>("SELECT id, pos FROM lexemes WHERE lang = 'ja' AND lemma = ? ORDER BY id", [lemma]);
    const hit = existing.find((e) => e.pos === first) ?? existing.find((e) => e.pos !== "" && all.includes(e.pos));
    if (!hit) continue;
    // Die andere Schreibweise nur nehmen, wenn dieses Lexem aus der aktuellen Quelle noch nichts hat – sonst wäre es ein anderer Eintrag.
    if (lemma !== head.lemma) {
      const table = examples ? "examples" : "senses";
      const used = await db.get(`SELECT 1 AS x FROM ${table} WHERE lexeme_id = ? AND ${BY_LEXEME("source")} = ? LIMIT 1`, [hit.id, source]);
      if (used) continue;
    }
    return Number(hit.id);
  }
  return upsertLexeme(db, "ja", head.lemma, first);
}

/** Zeitpunkt der letzten Importe dieser Datei; "2026-10-26" lässt sich als Text vergleichen. */
async function importedDate(db: Db, tag: string): Promise<string | null> {
  const rows = await db.all<{ file: string }>("SELECT file FROM import_runs WHERE source = 'jmdict' AND file LIKE ?", [`${tag}@%`]);
  return rows.map((r) => r.file.slice(tag.length + 1)).sort().at(-1) ?? null;
}

export type JmdictResult = { rows: number; skipped: boolean; dictDate: string; installedDate: string | null };

/** Importiert Glossen (jmdict-eng/-ger) oder Beispielsätze (jmdict-examples-eng). Ältere oder gleiche Versionen werden übersprungen. */
export async function importJmdict(
  db: Db,
  opts: { json: string; kind: "glosses" | "examples"; force?: boolean; log?: (msg: string) => void },
): Promise<JmdictResult> {
  const data = JSON.parse(opts.json) as JmdictFile;
  const glossCode = data.words.flatMap((w) => w.sense).flatMap((s) => s.gloss).find((g) => g.lang)?.lang ?? "eng";
  const glossLang = GLOSS_LANG[glossCode] ?? glossCode.slice(0, 2);
  const examples = opts.kind === "examples";
  const tag = examples ? `jmdict-examples-${glossCode}` : `jmdict-${glossCode}`;
  const source = `${examples ? "jmdict-examples" : "jmdict"}:${glossCode}`;
  const installedDate = await importedDate(db, tag);
  if (!opts.force && installedDate && installedDate >= data.dictDate) {
    return { rows: 0, skipped: true, dictDate: data.dictDate, installedDate };
  }

  let rows = 0;
  await db.tx(async (t) => {
    await clearSource(t, source);
    for (const w of data.words) {
      const head = jmdictHeadword(w);
      if (!head) continue;
      const id = await resolveLexeme(t, head, w, source, examples);

      if (examples) {
        let count = 0;
        for (const s of w.sense) {
          for (const ex of s.examples ?? []) {
            const jp = ex.sentences.find((x) => x.lang === "jpn")?.text;
            const tr = ex.sentences.find((x) => x.lang === glossCode)?.text;
            if (!jp || !tr || count >= MAX_EXAMPLES) continue;
            await addExample(t, id, jp, tr, glossLang, source);
            count++;
          }
        }
      } else {
        if (head.reading) await t.run("UPDATE lexemes SET romanization = COALESCE(romanization, ?) WHERE id = ?", [head.reading, id]);
        // „common“ = steht in den Häufigkeitslisten von JMdict (news, ichi, spec, gai): ordnet die Suche vor seltene Wörter.
        if (w.kanji.some((k) => k.common) || w.kana.some((k) => k.common)) await t.run("UPDATE lexemes SET common = 1 WHERE id = ? AND common = 0", [id]);
        const cls = jmdictInflection(w.sense.flatMap((s) => s.partOfSpeech));
        if (cls) await t.run("UPDATE lexemes SET inflection = COALESCE(inflection, ?) WHERE id = ? AND pos = ?", [cls.inflection, id, cls.pos]);
        for (const v of head.variants) await addForm(t, id, "ja", v);
        for (const s of w.sense.slice(0, MAX_SENSES)) {
          const glosses = s.gloss.map((g) => g.text).filter(Boolean);
          if (glosses.length === 0) continue;
          await addSense(t, id, glossLang, glosses.join("; "), source);
          for (const f of s.field ?? []) await addCategory(t, id, data.tags[f] ?? f, source);
          for (const [kind, refs] of [["related", s.related], ["antonym", s.antonym]] as const) {
            for (const ref of refs ?? []) if (typeof ref[0] === "string") await addRelation(t, id, kind, ref[0], source);
          }
        }
      }
      if (++rows % 20_000 === 0) opts.log?.(`  ${rows} Einträge`);
    }
    await recordRun(t, "jmdict", "ja", `${tag}@${data.dictDate}`, rows);
  });
  return { rows, skipped: false, dictDate: data.dictDate, installedDate };
}
