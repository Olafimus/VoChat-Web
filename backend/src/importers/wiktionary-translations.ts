import { lemmaKey } from "@vochat/shared";
import type { Db } from "../db/index.js";
import { addSense, clearSource, recordRun, upsertLexeme } from "./common.js";

/** Übersetzung in einer Wiktionary-Übersetzungstabelle (Wiktextract). */
interface WikiTranslation {
  word?: string;
  tags?: string[];
  lang_code?: string;
  code?: string;
  /** Bedeutung, zu der die Übersetzung gehört (Text der Tabellenüberschrift). */
  sense?: string;
  sense_index?: string;
}

interface WikiEntry {
  word?: string;
  lang_code?: string;
  pos?: string;
  translations?: WikiTranslation[];
  senses?: { glosses?: string[]; translations?: WikiTranslation[] }[];
}

/** Höchstens so viele Bedeutungen in der Bedeutungssprache je Wort und Bedeutungszeile (Tabellen listen oft viele Synonyme). */
const MAX_PER_GROUP = 3;
/** Höchstens so viele Bedeutungen je Wort und Wortart aus dieser Quelle, die am häufigsten belegten zuerst. */
const MAX_PER_WORD = 6;
/** Eigennamen, Affixe, Abkürzungen, Zeichen: keine Übersetzungen für den Wortschatz („Man“ → من, „-gänger“ → رو). */
/**
 * Mindestgewicht, um ein Wort oder eine neue Wortart anzulegen: ein direktes Paar (2) oder eine Bestätigung in
 * zwei Tabellen. Einzelne Treffer aus nur einer englischen Tabelle sind oft Zufall (ما → „muh“, می → „Wii“).
 */
const MIN_WEIGHT_TO_CREATE = 2;
const SKIP_POS = new Set(["name", "proper noun", "prefix", "suffix", "infix", "affix", "interfix", "abbrev", "symbol", "character", "letter", "proverb"]);

const codeOf = (t: WikiTranslation) => t.lang_code ?? t.code;
/** Mundarten und veraltete Wörter („chlii“ Alemannisch, „lütt“ Niederdeutsch) gehören nicht in die Bedeutung. */
const standard = (t: WikiTranslation) =>
  !(t.tags ?? []).some((tag) => /German$|^(dialectal|regional|obsolete|archaic|dated|rare)$/i.test(tag) && tag !== "Standard-German");
/** Klammerzusätze und Hinweise abschneiden: „Haus (n)“ → „Haus“. */
const cleanWord = (w: string) => w.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
/** Wortbestandteile („ent-“, „-gänger“) und Auslassungen sind keine Bedeutungen. */
const usable = (w: string) => !!w && /\p{L}/u.test(w) && !/^[-‐]|[-‐]$/.test(w) && !w.includes("...") && !w.includes("…");

/**
 * Bedeutungen für `target` (z. B. Persisch) in `glossLang` (z. B. Deutsch) aus Wiktionary-Übersetzungstabellen:
 *
 * - Einträge in `glossLang` (deutsches Wiktionary: „Haus“) mit Übersetzung nach `target` (خانه) → Paar direkt.
 * - Einträge in `target` selbst mit kurzen Bedeutungen in `glossLang` (deutsches Wiktionary hat auch persische Einträge).
 * - Einträge einer dritten Sprache (englisches Wiktionary: „water“): Übersetzungen nach `target` und `glossLang`
 *   aus **derselben Bedeutungszeile** werden gepaart (آب ↔ Wasser). Ohne Bedeutungsangabe wird nicht gepaart –
 *   sonst würden z. B. „bank“ (Ufer) und „bank“ (Geldinstitut) vermischt.
 *
 * Die Wortart des Quell-Eintrags bestimmt das Lexem: „small“ (Adjektiv) → که bekommt „klein“ nur als Adjektiv,
 * nicht bei der Konjunktion که. Fehlt das Lexem mit dieser Wortart, wird es angelegt (bzw. übernimmt ein Lexem
 * ohne Wortart) – aber nur, wenn das Paar ausreichend belegt ist (MIN_WEIGHT_TO_CREATE). Zeilen ohne `target`-Code werden vor dem JSON-Parsen übersprungen (große Dateien).
 */
export async function importWiktionaryTranslations(
  db: Db,
  opts: {
    target: string;
    glossLang: string;
    source: string;
    file: string;
    lines: AsyncIterable<string> | Iterable<string>;
    /** Das Wiktionary ist in `glossLang` geschrieben: Einträge des Zielworts tragen dann Bedeutungen in `glossLang`. */
    glossesInGlossLang?: boolean;
    log?: (line: string) => void;
  },
): Promise<{ entries: number; pairs: number; created: number }> {
  const marker = `"${opts.target}"`;
  let entries = 0;

  // 1. Datei lesen und Paare zählen (ohne Datenbank – die Dateien sind mehrere GB groß).
  //    Häufig belegte Paare zuerst: „Wasser“ steht bei آب in vielen Tabellen, Randbedeutungen nur in einer.
  const found = new Map<string, { word: string; pos: string; glosses: Map<string, number> }>();
  const add = (targetWord: string, pos: string, gloss: string, weight: number) => {
    const w = cleanWord(targetWord);
    const g = cleanWord(gloss).replace(/!$/, "");
    if (!usable(w) || !usable(g)) return;
    const key = `${lemmaKey(w)}\u0000${pos}`;
    const entry = found.get(key) ?? { word: w, pos, glosses: new Map<string, number>() };
    entry.glosses.set(g, (entry.glosses.get(g) ?? 0) + weight);
    found.set(key, entry);
  };

  for await (const line of opts.lines) {
    if (!line.includes(marker)) continue;
    let e: WikiEntry;
    try {
      e = JSON.parse(line) as WikiEntry;
    } catch {
      continue;
    }
    const pos = e.pos ?? "";
    if (!e.word || SKIP_POS.has(pos)) continue;
    const all = [...(e.translations ?? []), ...(e.senses ?? []).flatMap((s) => s.translations ?? [])];

    if (e.lang_code === opts.target) {
      // Eintrag des Zielworts: im deutschen Wiktionary sind die Bedeutungen deutsch. Nur kurze Angaben
      // übernehmen – längere sind Erklärungen, keine Übersetzungen.
      if (!opts.glossesInGlossLang) continue;
      for (const s of e.senses ?? []) {
        const gloss = s.glosses?.at(-1);
        if (gloss && gloss.split(/\s+/).length <= 4) add(e.word, pos, gloss, 2);
      }
    } else if (e.lang_code === opts.glossLang) {
      // Eintrag in der Bedeutungssprache mit Übersetzung ins Ziel: direktes Paar.
      for (const w of new Set(all.filter((tr) => codeOf(tr) === opts.target && tr.word).map((tr) => tr.word!))) add(w, pos, e.word, 2);
    } else {
      // Dritte Sprache: nach Bedeutungszeile gruppieren und nur innerhalb einer Zeile paaren.
      const groups = new Map<string, { target: string[]; gloss: string[] }>();
      for (const tr of all) {
        const code = codeOf(tr);
        const sense = tr.sense ?? tr.sense_index;
        if (!tr.word || !sense || (code !== opts.target && code !== opts.glossLang) || (code === opts.glossLang && !standard(tr))) continue;
        const g = groups.get(sense) ?? { target: [], gloss: [] };
        (code === opts.target ? g.target : g.gloss).push(tr.word);
        groups.set(sense, g);
      }
      for (const g of groups.values()) {
        if (g.target.length === 0 || g.gloss.length === 0) continue;
        const glosses = [...new Set(g.gloss.map(cleanWord))].slice(0, MAX_PER_GROUP);
        for (const w of new Set(g.target)) for (const gloss of glosses) add(w, pos, gloss, 1);
      }
    }
    entries++;
    if (entries % 20000 === 0) opts.log?.(`  … ${entries} Einträge gelesen, ${found.size} Wörter mit Bedeutung`);
  }

  // 2. Schreiben: Lexem mit passender Wortart ergänzen; fehlt es, anlegen (oder ein Lexem ohne Wortart übernehmen).
  let pairs = 0;
  let created = 0;
  await db.tx(async (t) => {
    await clearSource(t, opts.source);
    const lexemes = new Map<string, { id: number; pos: string }[]>();
    for (const r of await t.all<{ id: number; lemma_key: string; pos: string }>("SELECT id, lemma_key, pos FROM lexemes WHERE lang = ? AND hidden = 0", [opts.target])) {
      lexemes.set(r.lemma_key, [...(lexemes.get(r.lemma_key) ?? []), { id: Number(r.id), pos: r.pos }]);
    }
    for (const entry of found.values()) {
      const key = lemmaKey(entry.word);
      const known = lexemes.get(key) ?? [];
      const same = known.filter((l) => l.pos === entry.pos);
      let targets = same.map((l) => l.id);
      if (targets.length === 0 && !entry.pos && known.length > 0) targets = known.map((l) => l.id); // Quelle ohne Wortart
      if (targets.length === 0) {
        if (Math.max(...entry.glosses.values()) < MIN_WEIGHT_TO_CREATE) continue;
        const id = await upsertLexeme(t, opts.target, entry.word, entry.pos);
        if (!known.some((l) => l.id === id)) created++;
        lexemes.set(key, [...known.filter((l) => l.id !== id), { id, pos: entry.pos }]);
        targets = [id];
      }
      const glosses = [...entry.glosses].sort((a, b) => b[1] - a[1]).slice(0, MAX_PER_WORD).map(([g]) => g);
      for (const id of targets) for (const g of glosses) if ((await addSense(t, id, opts.glossLang, g, opts.source)) !== null) pairs++;
    }
    await recordRun(t, opts.source.split(":")[0], opts.target, opts.file, pairs);
  });
  return { entries, pairs, created };
}
