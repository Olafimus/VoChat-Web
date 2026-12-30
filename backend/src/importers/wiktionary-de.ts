/**
 * Deutsche Grundwörter aus dem deutschen Wiktionary (Wiktextract, kaikki.org/dewiktionary; CC BY-SA 4.0).
 *
 * Die Datei ist dieselbe wie beim Übersetzungs-Import (alle Sprachen, 1,35 Mio. Zeilen). Übernommen werden nur
 * deutsche Grundwörter, die in der Häufigkeitsliste oder in den Kursinhalten stehen: Wortart, Genus, Bedeutungen als
 * Übersetzungen (Englisch, Persisch – keine deutschen Definitionen), Formen und, falls das Wort sonst keines hat,
 * kurze Beispielsätze. Vorhandene Lexeme (z. B. aus wordhoard) werden wiederverwendet; Lemma und Wortart bleiben.
 * Wörter ohne jede Übersetzung werden nicht neu angelegt (außer sie stehen im Kurs). Idempotent.
 */
import { lemmaKey, normalizeFormTags, serializeTags } from "@vochat/shared";
import type { Db, Param } from "../db/index.js";
import { clearSourceUnlessHuman, formMatchesScript, insertMany, recordRun } from "./common.js";
import { humanEditedLexemes } from "./human-edits.js";

export const DEWIKT_SOURCE = "dewiktionary:de";

interface DeForm {
  form?: string;
  tags?: string[];
  pronouns?: string[];
  source?: string;
}
interface DeSense {
  glosses?: string[];
  tags?: string[];
  form_of?: unknown[];
  alt_of?: unknown[];
  examples?: { text?: string }[];
  translations?: DeTranslation[];
}
interface DeTranslation {
  word?: string;
  lang_code?: string;
  sense?: string;
  sense_index?: string;
}
export interface DeWiktEntry {
  word?: string;
  lang_code?: string;
  pos?: string;
  tags?: string[];
  forms?: DeForm[];
  senses?: DeSense[];
  translations?: DeTranslation[];
}

/** Wortarten auf die Namen im Bestand; alles andere (Affixe, Abkürzungen, Zeichen …) wird ausgelassen. */
const POS: Record<string, string> = {
  noun: "noun", verb: "verb", adj: "adjective", adv: "adverb", pron: "pronoun", det: "determiner", article: "determiner",
  prep: "preposition", postp: "preposition", contraction: "preposition", conj: "conjunction", particle: "particle",
  num: "numeral", intj: "interjection", phrase: "expression", name: "proper noun",
};
const GENDER: Record<string, string> = { masculine: "m", feminine: "f", neuter: "n" };
const MAX_GLOSSES = 4;
const MAX_EXAMPLES = 2;
const MAX_EXAMPLE_LENGTH = 90;
const MAX_FORMS = 90;
const QUOTES = /["„“”«»‚‘‹›→]/;

export interface DeForms {
  form: string;
  tags: string[];
}

/** Formen mit diesen Angaben sind zusammengesetzt, veraltet oder gehören nicht in die Tabellen. */
const SKIP_TAGS =
  /^(obsolete|archaic|outdated|rare|uncommon|variant|alternative|abbreviation|diminutive|augmentative|regional|colloquial|poetic|honorific|auxiliary|gerundive|subordinate-clause|pluperfect|future-i|future-ii|processual-passive|statal-passive|statal-reflexive|passive|jargon|derogatory|Austrian German|Swiss Standard German|Switzerland|Liechtenstein|Alemannic|Bavarian|Swabian|South-German|North German)$/;
const PERSON_OF: Record<string, [string, string]> = {
  ich: ["first-person", "singular"],
  du: ["second-person", "singular"],
  er: ["third-person", "singular"],
  es: ["third-person", "singular"],
  "er/sie/es": ["third-person", "singular"],
  wir: ["first-person", "plural"],
  ihr: ["second-person", "plural"],
};
const ARTICLE = /^(der|die|das|den|dem|des|ein|eine|einen|einem|einer|eines) /;

/** Formen eines Nomens: nur die Kopftabelle. Nominativ Plural und die Fälle im Singular passen zu den Lern-Slots. */
function nounForms(f: DeForm): DeForms | null {
  const tags = f.tags ?? [];
  if (f.source || !f.form || ARTICLE.test(f.form)) return null;
  const kase = ["genitive", "dative", "accusative"].find((c) => tags.includes(c));
  if (tags.includes("plural")) return kase ? { form: f.form, tags: [kase, "plural"] } : tags.includes("nominative") ? { form: f.form, tags: ["plural"] } : null;
  return kase ? { form: f.form, tags: [kase] } : null;
}

function verbForm(f: DeForm): DeForms | null {
  let form = (f.form ?? "").replace(/!/g, "").trim();
  const tags = f.tags ?? [];
  if (!form || form.includes("…")) return null;
  if (tags.includes("participle-2")) return form.includes(" ") ? null : { form, tags: ["participle", "past"] };
  if (tags.includes("participle")) return tags.includes("present") && !form.includes(" ") ? { form, tags: ["participle", "present"] } : null;
  if (tags.includes("perfect")) return null;
  if (tags.includes("infinitive")) {
    // Nur der zu-Infinitiv („anzurufen“, „zu gehen“).
    return tags.includes("extended") && (/^zu \S+$/.test(form) || !form.includes(" ")) ? { form, tags: ["infinitive"] } : null;
  }

  // Flexionstabelle: „du rufst an“, „er/sie/es ruft an“.
  const lead = /^(ich|du|er\/sie\/es|er|es|wir|ihr|sie) /.exec(form);
  if (lead && !tags.includes("imperative")) form = form.slice(lead[0].length);
  const words = form.split(" ");
  // „rufe an“ und „erinnere mich“ bleiben, „würde gehen“ und längere Zusammensetzungen nicht.
  if (words.length > 3 || (words.length > 1 && /^würde/.test(words[0]))) return null;

  if (tags.includes("imperative")) {
    if (tags.includes("singular") === tags.includes("plural")) return null;
    return { form, tags: ["imperative", "second-person", tags.includes("plural") ? "plural" : "singular"] };
  }
  const mood = tags.includes("subjunctive-i")
    ? ["present", "subjunctive"]
    : tags.includes("subjunctive-ii")
      ? ["past", "subjunctive"]
      : tags.includes("present")
        ? ["present"]
        : tags.includes("past")
          ? ["past"]
          : null;
  if (!mood) return null;
  // Person: aus dem vorangestellten Pronomen, aus `pronouns` oder aus den Tags.
  let person: [string, string] | null = null;
  const pronoun = lead?.[1] ?? f.pronouns?.[0];
  if (pronoun === "sie") person = tags.includes("plural") || (lead && !tags.includes("singular")) ? ["third-person", "plural"] : ["third-person", "singular"];
  else if (pronoun) person = PERSON_OF[pronoun] ?? null;
  if (!person) {
    const p = ["first-person", "second-person", "third-person"].find((x) => tags.includes(x));
    const n = ["singular", "plural"].find((x) => tags.includes(x));
    if (p && n) person = [p, n];
  }
  return person ? { form, tags: [...mood, ...person] } : null;
}

function adjectiveForm(f: DeForm): DeForms | null {
  const tags = f.tags ?? [];
  const degree = ["comparative", "superlative"].find((t) => tags.includes(t));
  return !f.source && f.form && degree ? { form: f.form, tags: [degree] } : null;
}

/** Formen eines Eintrags mit vereinheitlichten Tags, Kopftabelle vor Flexionstabelle. */
export function germanForms(pos: string, forms: DeForm[]): DeForms[] {
  const read = pos === "noun" || pos === "proper noun" ? nounForms : pos === "verb" ? verbForm : pos === "adjective" || pos === "adverb" ? adjectiveForm : null;
  if (!read) return [];
  const out = new Map<string, DeForms>();
  for (const f of [...forms.filter((x) => !x.source), ...forms.filter((x) => x.source)]) {
    if ((f.tags ?? []).some((t) => SKIP_TAGS.test(t))) continue;
    const r = read(f);
    if (!r || r.form === "—" || r.form === "-") continue;
    const tags = normalizeFormTags(r.tags);
    const key = `${r.form}\u0000${tags.join(" ")}`;
    if (!out.has(key)) out.set(key, { form: r.form, tags });
    if (out.size >= MAX_FORMS) break;
  }
  return [...out.values()];
}

const stripNotes = (w: string) => w.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
/** Persische Vokalzeichen weg, arabisches ي/ك auf die persischen Buchstaben. */
export const normalizeFaGloss = (w: string) => stripNotes(w).replace(/[\u064b-\u065f\u0670]/g, "").replace(/[يى]/g, "ی").replace(/ك/g, "ک");

/** Übersetzungen je Bedeutung gruppiert (in Reihenfolge des ersten Auftretens). */
function translationGroups(e: DeWiktEntry, lang: "en" | "fa"): string[][] {
  const groups = new Map<string, string[]>();
  for (const tr of [...(e.translations ?? []), ...(e.senses ?? []).flatMap((s) => s.translations ?? [])]) {
    if (tr.lang_code !== lang || !tr.word) continue;
    const word = lang === "fa" ? normalizeFaGloss(tr.word) : stripNotes(tr.word);
    if (!word || word.length > 60 || !formMatchesScript(lang, word)) continue;
    const key = tr.sense_index ?? tr.sense ?? "";
    groups.set(key, [...(groups.get(key) ?? []), word]);
  }
  return [...groups.values()];
}

/** Abwechselnd aus jeder Liste: erst alle ersten, dann alle zweiten … */
function interleave<T>(lists: T[][]): T[] {
  const out: T[] = [];
  for (let i = 0; lists.some((l) => i < l.length); i++) for (const l of lists) if (i < l.length) out.push(l[i]);
  return out;
}

/** Höchstens vier Bedeutungen, je Bedeutung zuerst eine; gleich geschriebene Einträge (die/das Bank …) abwechselnd. */
export function germanGlosses(entries: DeWiktEntry[], lang: "en" | "fa"): string[] {
  const groups = interleave(entries.map((e) => translationGroups(e, lang)));
  const seen = new Set<string>();
  return interleave(groups)
    .filter((w) => !seen.has(w.toLowerCase()) && !!seen.add(w.toLowerCase()))
    .slice(0, MAX_GLOSSES);
}

/** Nur eigene Grundwörter: keine gebeugten Formen oder alten Schreibungen („ging“, „daß“). */
const isBaseWord = (e: DeWiktEntry) =>
  !e.tags?.includes("form-of") &&
  !e.tags?.includes("abbreviation") &&
  !!e.senses?.length &&
  !e.senses.every((s) => s.form_of?.length || s.alt_of?.length || s.tags?.some((t) => t === "form-of" || t === "alt-of"));

/** Verträgliche Wortarten, wenn keine genau passt. */
const COMPATIBLE = [["determiner", "pronoun", "article"], ["adverb", "particle"], ["expression", "phrase"]];

type Lexeme = { id: number; pos: string };

export async function importWiktionaryDe(
  db: Db,
  opts: {
    file: string;
    lines: AsyncIterable<string> | Iterable<string>;
    /** Häufigkeitsliste („wort anzahl“ je Zeile). */
    frequency: string;
    /** Lemmas der Kursinhalte (exakte Schreibung). */
    required?: ReadonlySet<string>;
    log?: (line: string) => void;
  },
): Promise<{ words: number; created: number; senses: number; forms: number }> {
  const required = opts.required ?? new Set<string>();
  const wanted = new Set<string>([...required].map(lemmaKey));
  for (const line of opts.frequency.split("\n")) {
    const word = line.trim().split(/\s+/)[0];
    if (word && /\p{L}/u.test(word)) wanted.add(lemmaKey(word));
  }

  // 1. Datei lesen, ohne Datenbank. Wort und Sprache per Muster prüfen, bevor JSON geparst wird (Laufzeit).
  const found = new Map<string, { lemma: string; pos: string; entries: DeWiktEntry[] }>();
  let read = 0;
  for await (const line of opts.lines) {
    if (++read % 200000 === 0) opts.log?.(`  … ${read} Zeilen gelesen, ${found.size} deutsche Wörter`);
    const m = /^\{"word": ?"([^"\\]+)"/.exec(line);
    if (m && !wanted.has(lemmaKey(m[1]))) continue;
    if (!/"lang_code": ?"de"/.test(line)) continue;
    let e: DeWiktEntry;
    try {
      e = JSON.parse(line) as DeWiktEntry;
    } catch {
      continue;
    }
    const pos = POS[e.pos ?? ""];
    const lemma = e.word?.trim();
    if (e.lang_code !== "de" || !lemma || !pos || /^-|-$/.test(lemma) || !wanted.has(lemmaKey(lemma))) continue;
    if ((pos === "proper noun" && !required.has(lemma)) || !isBaseWord(e)) continue;
    const key = `${lemma}\u0000${pos}`;
    const hit = found.get(key) ?? { lemma, pos, entries: [] };
    hit.entries.push(e);
    found.set(key, hit);
  }

  // 2. Schreiben.
  const result = { words: 0, created: 0, senses: 0, forms: 0 };
  await db.tx(async (t) => {
    const human = await humanEditedLexemes(t, "de");
    for (const table of ["senses", "examples", "lexeme_inflections"] as const) await clearSourceUnlessHuman(t, table, DEWIKT_SOURCE, human);

    const lexemes = new Map<string, Lexeme[]>();
    for (const r of await t.all<{ id: number; lemma: string; pos: string }>("SELECT id, lemma, pos FROM lexemes WHERE lang = 'de' AND hidden = 0 ORDER BY id")) {
      lexemes.set(r.lemma, [...(lexemes.get(r.lemma) ?? []), { id: Number(r.id), pos: r.pos }]);
    }
    const glossed = new Map<string, { texts: Set<string>; next: number }>();
    for (const r of await t.all<{ id: number; gloss_lang: string; gloss: string; position: number }>(
      "SELECT s.lexeme_id AS id, s.gloss_lang, s.gloss, s.position FROM senses s JOIN lexemes l ON l.id = s.lexeme_id WHERE l.lang = 'de'",
    )) {
      const key = `${Number(r.id)}:${r.gloss_lang}`;
      const g = glossed.get(key) ?? { texts: new Set<string>(), next: 0 };
      g.texts.add(r.gloss.toLowerCase());
      g.next = Math.max(g.next, Number(r.position) + 1);
      glossed.set(key, g);
    }
    const exampled = new Set(
      (await t.all<{ id: number }>("SELECT DISTINCT e.lexeme_id AS id FROM examples e JOIN lexemes l ON l.id = e.lexeme_id WHERE l.lang = 'de'")).map((r) => Number(r.id)),
    );

    const senses: Param[][] = [];
    const examples: Param[][] = [];
    const inflections: Param[][] = [];
    const formKeys: Param[][] = [];
    const genders = new Map<string, number[]>();

    for (const { lemma, pos, entries } of found.values()) {
      const glosses = (["en", "fa"] as const).map((l) => [l, germanGlosses(entries, l)] as const);
      const known = lexemes.get(lemma) ?? [];
      // Hilfsverben (sein, haben) bekommen dasselbe wie das Verb.
      let targets = known.filter((l) => l.pos === pos || (pos === "verb" && l.pos === "auxiliary"));
      if (targets.length === 0) targets = known.filter((l) => COMPATIBLE.some((g) => g.includes(pos) && g.includes(l.pos))).slice(0, 1);
      if (targets.length === 0) targets = known.filter((l) => l.pos === "").slice(0, 1);
      if (targets.length === 0) {
        if (!required.has(lemma) && glosses.every(([, g]) => g.length === 0)) continue;
        const row = await t.get<{ id: number }>(
          "INSERT INTO lexemes (lang, lemma, lemma_key, pos) VALUES ('de', ?, ?, ?) ON CONFLICT (lang, lemma, pos) DO UPDATE SET hidden = 0 RETURNING id",
          [lemma, lemmaKey(lemma), pos],
        );
        targets = [{ id: Number(row!.id), pos }];
        lexemes.set(lemma, [...known, targets[0]]);
        result.created++;
      }

      const gender = pos === "noun" || pos === "proper noun" ? entries.flatMap((e) => e.tags ?? []).map((tag) => GENDER[tag]).find(Boolean) : undefined;
      const forms = germanForms(pos, entries.flatMap((e) => e.forms ?? []));
      const sentences = [...new Set(entries.flatMap((e) => (e.senses ?? []).flatMap((s) => (s.examples ?? []).map((x) => (x.text ?? "").replace(/\s+/g, " ").trim()))))]
        .filter((x) => x && x.length < MAX_EXAMPLE_LENGTH && !QUOTES.test(x))
        .slice(0, MAX_EXAMPLES);

      for (const { id } of targets) {
        if (human.has(id)) continue;
        result.words++;
        if (gender) genders.set(gender, [...(genders.get(gender) ?? []), id]);
        for (const [lang, list] of glosses) {
          const key = `${id}:${lang}`;
          const g = glossed.get(key) ?? { texts: new Set<string>(), next: 0 };
          glossed.set(key, g);
          for (const gloss of list) {
            if (g.texts.has(gloss.toLowerCase())) continue;
            g.texts.add(gloss.toLowerCase());
            senses.push([id, g.next++, lang, gloss, DEWIKT_SOURCE]);
          }
        }
        if (!exampled.has(id)) {
          exampled.add(id);
          for (const text of sentences) examples.push([id, text, DEWIKT_SOURCE]);
        }
        forms.forEach((f, position) => {
          const formKey = lemmaKey(f.form);
          if (!formKey || f.form.length > 200 || !formMatchesScript("de", f.form)) return;
          inflections.push([id, f.form, serializeTags(f.tags), position, DEWIKT_SOURCE]);
          formKeys.push([id, "de", formKey]);
        });
      }
    }

    for (const [gender, ids] of genders) {
      for (let i = 0; i < ids.length; i += 500) {
        const part = ids.slice(i, i + 500);
        await t.run(`UPDATE lexemes SET gender = ? WHERE gender IS NULL AND id IN (${part.map(() => "?").join(", ")})`, [gender, ...part]);
      }
    }
    await insertMany(t, "senses (lexeme_id, position, gloss_lang, gloss, source)", senses);
    await insertMany(t, "examples (lexeme_id, text, source)", examples);
    await insertMany(t, "lexeme_inflections (lexeme_id, form, tags, position, source)", inflections);
    await insertMany(t, "lexeme_forms (lexeme_id, lang, form_key)", formKeys);
    result.senses = senses.length;
    result.forms = inflections.length;
    await recordRun(t, "dewiktionary", "de", opts.file, result.words);
  });
  return result;
}
