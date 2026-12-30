import { lemmaKey } from "@vochat/shared";
import type { Db } from "../db/index.js";
import { addForm, addSense, clearSource, recordRun } from "./common.js";
import { linkBaseForms } from "./forms.js";
import { guessLegacyPos } from "./legacy-pos.js";
import { mergeBareEntries } from "./merge-bare.js";

/**
 * Ergänzungen zum Wörterbuch (`data/sources/supplement-<sprache>.jsonl`): Bedeutungen, die in den freien Quellen
 * fehlen, und einzelne fehlende Wörter (v. a. Umgangssprache). Die Texte sind maschinell erzeugt (Sprachmodell)
 * und noch nicht von Muttersprachlern geprüft – deshalb eigene Quelle `ai:<sprache>`, die im Experten-Review
 * sichtbar ist, und die Regel: **Ergänzungen füllen nur Lücken.** Hat ein Lexem in der Sprache schon eine
 * Bedeutung aus einer anderen Quelle, wird nichts hinzugefügt; kommt später eine bessere Quelle dazu, fällt die
 * Ergänzung beim nächsten Lauf von selbst weg.
 *
 * Eine Zeile je Eintrag:
 *   {"lemma":"…","pos":"noun","reading":"かな","rom":"…","de":["…"],"en":["…"],"forms":["…"],"create":true}
 * - `lemma` (+ `pos`, bei Japanisch `reading`) bestimmt das Lexem; ohne `create` werden nur vorhandene ergänzt.
 * - `main`: deutsche Hauptbedeutung. Steht vorn, auch wenn eine Quelle eine seltenere zuerst nennt (گزارش „Bericht“ vor
 *   „Gutachten“); die übrigen bleiben. Dadurch finden auch doppelte Einträge ohne Wortart zusammen.
 * - `de`/`en`/…: Bedeutungen je Sprache. `rom`: Umschrift, falls noch keine da ist. `forms`: weitere Schreibweisen (suchbar).
 *
 * Danach (nur Persisch) drei regelbasierte Schritte ohne Sprachmodell:
 * - deutsche Bedeutung für reine Verweis-Einträge („plural of X“ → „Plural von X (…)“), Quelle `derived:<sprache>`;
 * - Schreibvarianten ohne Hamza-Träger (تأثیر → تاثیر) als suchbare Formen;
 * - Wortart für Einträge, die nur aus der Legacy-Liste stammen (aus der deutschen Bedeutung: Substantiv oder Verb).
 */
export interface SupplementEntry {
  lemma: string;
  pos?: string;
  reading?: string;
  rom?: string;
  forms?: string[];
  create?: boolean;
  main?: string;
  [glossLang: string]: unknown;
}

const GLOSS_LANGS = ["de", "en", "es", "fa", "ja"] as const;
/** Quellen, die Lücken füllen und deshalb nicht als „schon vorhanden“ zählen. */
const FILLER = "(source LIKE 'ai:%' OR source LIKE 'derived:%')";

export type SupplementResult = { entries: number; senses: number; created: number; unmatched: number; derived: number; variants: number; pos: number; merged: number; linked: number };

type Candidate = { id: number; lemma: string; pos: string; romanization: string | null };

/** Passendes Lexem: gleicher Wortschlüssel, dann Wortart, dann Lesung; bei mehreren gleich guten das älteste. */
function pick(cands: Candidate[], e: SupplementEntry): Candidate | null {
  if (cands.length === 0) return null;
  const score = (c: Candidate) =>
    (c.lemma === e.lemma ? 4 : 0) + (e.pos !== undefined && c.pos === e.pos ? 2 : 0) + (e.reading && c.romanization === e.reading ? 1 : 0);
  const best = [...cands].sort((a, b) => score(b) - score(a) || a.id - b.id)[0];
  // Wortart angegeben, aber keine passt: nur zuordnen, wenn es genau einen Kandidaten gibt (sonst träfe es einen Homographen).
  if (e.pos && best.pos !== e.pos && best.pos !== "" && cands.length > 1) return null;
  return best;
}

export async function importSupplement(
  db: Db,
  opts: { lang: string; file: string; text: string; log?: (line: string) => void },
): Promise<SupplementResult> {
  const { lang } = opts;
  const source = `ai:${lang}`;
  const result: SupplementResult = { entries: 0, senses: 0, created: 0, unmatched: 0, derived: 0, variants: 0, pos: 0, merged: 0, linked: 0 };

  // Je Lexem und Sprache zählt der erste Eintrag der Datei – ein zweiter (z. B. dasselbe Wort als „neues Wort“ und als
  // Lückenfüller) würde dieselbe Bedeutung nur in anderen Worten wiederholen.
  const filled = new Set<string>();

  await db.tx(async (t) => {
    await clearSource(t, source);
    for (const line of opts.text.split("\n")) {
      if (!line.trim()) continue;
      let e: SupplementEntry;
      try {
        e = JSON.parse(line) as SupplementEntry;
      } catch {
        continue;
      }
      const lemma = e.lemma?.trim();
      const key = lemma ? lemmaKey(lemma) : "";
      if (!lemma || !key) continue;
      result.entries++;

      const cands = await t.all<Candidate & { hidden: number }>("SELECT id, lemma, pos, romanization, hidden FROM lexemes WHERE lang = ? AND lemma_key = ? ORDER BY id", [lang, key]);
      // Ausgeblendete (z. B. zusammengeführte) Einträge bekommen nichts mehr.
      let hit = pick(cands.filter((c) => !Number(c.hidden)).map((c) => ({ ...c, id: Number(c.id) })), { ...e, lemma });
      if (!hit) {
        if (!e.create || cands.length > 0) {
          result.unmatched++;
          continue;
        }
        const row = await t.get<{ id: number }>("INSERT INTO lexemes (lang, lemma, lemma_key, pos) VALUES (?, ?, ?, ?) RETURNING id", [lang, lemma, key, e.pos ?? ""]);
        hit = { id: Number(row!.id), lemma, pos: e.pos ?? "", romanization: null };
        result.created++;
      }
      const id = hit.id;
      if (e.pos && hit.pos === "") {
        // Wortart nachtragen – außer es gäbe dann zwei gleiche Einträge (lang, lemma, pos ist eindeutig).
        const clash = await t.get("SELECT 1 AS x FROM lexemes WHERE lang = ? AND lemma = ? AND pos = ? LIMIT 1", [lang, hit.lemma, e.pos]);
        if (!clash) await t.run("UPDATE lexemes SET pos = ? WHERE id = ?", [e.pos, id]);
      }
      const rom = e.rom ?? e.reading;
      if (rom && rom !== hit.lemma) await t.run("UPDATE lexemes SET romanization = COALESCE(romanization, ?) WHERE id = ?", [rom, id]);
      for (const f of e.forms ?? []) await addForm(t, id, lang, f);

      for (const gl of GLOSS_LANGS) {
        const glosses = e[gl];
        if (gl === lang || !Array.isArray(glosses) || glosses.length === 0) continue;
        const has = await t.get(`SELECT 1 AS x FROM senses WHERE lexeme_id = ? AND gloss_lang = ? AND hidden = 0 AND NOT ${FILLER} LIMIT 1`, [id, gl]);
        if (has || filled.has(`${id}:${gl}`)) continue;
        filled.add(`${id}:${gl}`);
        for (const g of glosses) if (typeof g === "string" && (await addSense(t, id, gl, g, source)) !== null) result.senses++;
      }
      if (typeof e.main === "string" && e.main.trim() && lang !== "de") result.senses += await putFirst(t, id, e.main.trim(), source);
    }
    if (lang === "fa") {
      result.derived = await deriveGermanFormOf(t, lang);
      result.variants = await addHamzaVariants(t, lang);
      result.merged = (await mergeBareEntries(t, lang)).merged.length;
      result.pos = await fillLegacyPos(t);
    }
    // Formen unter ihrem Grundwort zusammenfassen (nach den abgeleiteten Verweisen).
    result.linked = await linkBaseForms(t, lang);
    await recordRun(t, "supplement", lang, opts.file, result.entries);
  });
  opts.log?.(
    `  ${result.entries} Einträge, ${result.senses} Bedeutungen, ${result.created} Wörter neu, ${result.unmatched} ohne passendes Lexem` +
      (lang === "fa" ? `, ${result.derived} Verweise übersetzt, ${result.variants} Schreibvarianten, ${result.pos} Wortarten ergänzt, ${result.merged} doppelte Einträge zusammengeführt` : "") +
      `, ${result.linked} Wortformen zugeordnet`,
  );
  return result;
}

/** Deutsche Hauptbedeutung nach vorn stellen; fehlt sie, wird sie ergänzt. Rückgabe: Anzahl neuer Bedeutungen. */
async function putFirst(t: Db, id: number, gloss: string, source: string): Promise<number> {
  const added = (await addSense(t, id, "de", gloss, source)) !== null ? 1 : 0;
  await t.run(
    `UPDATE senses SET position = (SELECT MIN(o.position) FROM senses o WHERE o.lexeme_id = ? AND o.gloss_lang = 'de') - 1
     WHERE lexeme_id = ? AND gloss_lang = 'de' AND gloss = ? AND hidden = 0
       AND EXISTS (SELECT 1 FROM senses o WHERE o.lexeme_id = ? AND o.gloss_lang = 'de' AND o.hidden = 0 AND o.gloss <> ? AND o.position <= senses.position)`,
    [id, id, gloss, id, gloss],
  );
  return added;
}

// --- Verweis-Einträge („plural of X“) regelbasiert ins Deutsche ------------------------------------------------

const ARABIC = "[\\u0600-\\u06FF\\u200c\\u0640ـ]";
/** Zielwort eines Verweises: persische Schrift, optional gefolgt von (Umschrift, „Bedeutung“). */
const TARGET = new RegExp(`^((?:${ARABIC}+[ \\-]?)+?)\\s*(?:\\([^)]*\\))?(?:[;:,] [a-zA-Z()' ]{1,24})?[.;]?$`, "u");

const SIMPLE: [RegExp, string][] = [
  [/^(?:broken |Arabic |sound )?plural of /i, "Plural von"],
  [/^singular of /i, "Singular von"],
  [/^alternative (?:form|spelling) of /i, "Nebenform von"],
  [/^(?:nonstandard|informal|pronunciation) spelling of /i, "Schreibvariante von"],
  [/^unhamzated form of /i, "Schreibung ohne Hamza von"],
  [/^(?:colloquial|colloquial-un|spoken|informal) form of /i, "umgangssprachliche Form von"],
  [/^(?:nonstandard|obsolete|archaic|dated) (?:form|spelling) of /i, "veraltete oder abweichende Schreibung von"],
  [/^contraction of /i, "Zusammenziehung von"],
  [/^(?:Tehrani|Iranian colloquial) form of /i, "Teheraner Form von"],
  [/^(?:Dari|Kabuli|Hazaragi|Herati|Kabuli and Hazaragi|Hazaragi and Herati) form of /i, "Dari-Form von"],
  [/^dialectal form of /i, "mundartliche Form von"],
  [/^(?:poetic|literary) form of /i, "dichterische Form von"],
  [/^(?:poetic and archaic|archaic|obsolete|dated) form of /i, "veraltete Form von"],
  [/^misspelling of /i, "Falschschreibung von"],
  [/^synonym of /i, "gleichbedeutend mit"],
  [/^(?:clipping|short form|ellipsis|abbreviation) of /i, "Kurzform von"],
  [/^short for /i, "Kurzform von"],
  [/^comparative degree of /i, "Komparativ von"],
  [/^superlative degree of /i, "Superlativ von"],
  [/^present stem (?:form )?of /i, "Präsensstamm von"],
  [/^past stem (?:form )?of /i, "Präteritumstamm von"],
  [/^past participle of /i, "Partizip Perfekt von"],
  [/^present participle of /i, "Partizip Präsens von"],
  [/^verbal noun of /i, "Verbalsubstantiv von"],
  [/^negative of /i, "Verneinung von"],
  [/^ezafe form of /i, "Ezāfe-Form von"],
  [/^female equivalent of /i, "weibliche Form von"],
  [/^diminutive of /i, "Verkleinerungsform von"],
];

/** Grammatische Angaben der Verbformen („second-person singular present subjunctive of …“). */
const VERB_WORDS: Record<string, string> = {
  "first-person": "1. Person",
  "second-person": "2. Person",
  "third-person": "3. Person",
  singular: "Singular",
  plural: "Plural",
  present: "Präsens",
  past: "Präteritum",
  preterite: "Präteritum",
  simple: "",
  imperfect: "Imperfekt",
  perfect: "Perfekt",
  pluperfect: "Plusquamperfekt",
  future: "Futur",
  aorist: "Aorist",
  indicative: "Indikativ",
  subjunctive: "Konjunktiv",
  imperative: "Imperativ",
  negative: "verneint",
  progressive: "Verlaufsform",
  colloquial: "umgangssprachlich",
  literary: "literarisch",
  optative: "Optativ",
  imperfective: "",
  and: "und",
  form: "",
  tense: "",
};

const NAMES: [RegExp, string][] = [
  [/^a male given name\b/i, "männlicher Vorname"],
  [/^a female given name\b/i, "weiblicher Vorname"],
  [/^a unisex given name\b/i, "Vorname (männlich und weiblich)"],
  [/^a given name\b/i, "Vorname"],
  [/^a surname\b/i, "Familienname"],
];

/** Übersetzt eine englische Verweis-Glosse; `null`, wenn sie kein reiner Verweis ist oder nicht sicher erkannt wird. */
export function germanFormOf(gloss: string): { text: string; target: string | null; label: string | null } | null {
  const g = gloss.trim();
  for (const [re, de] of NAMES) {
    if (!re.test(g)) continue;
    // „a male given name, Kamyab, from Middle Persian“ → erste lateinische Schreibung übernehmen
    const m = /^[^,]+,\s*([A-Z][\p{L}'’\-]+(?: [A-Z][\p{L}'’\-]+)?)/u.exec(g);
    return { text: m ? `${de} (${m[1]})` : de, target: null, label: null };
  }
  for (const [re, de] of SIMPLE) {
    const m = re.exec(g);
    if (!m) continue;
    const t = TARGET.exec(g.slice(m[0].length).trim());
    return t ? { text: `${de} ${t[1].trim()}`, target: t[1].trim(), label: de.replace(/ von$/, "") } : null;
  }
  const of = g.indexOf(" of ");
  if (of > 0) {
    const words = g.slice(0, of).toLowerCase().split(/[\s/]+/).filter(Boolean);
    if (words.length > 0 && words.length <= 9 && words.every((w) => w in VERB_WORDS)) {
      const t = TARGET.exec(g.slice(of + 4).trim());
      const de = words.map((w) => VERB_WORDS[w]).filter(Boolean).join(" ");
      if (t && de) return { text: `${de} von ${t[1].trim()}`, target: t[1].trim(), label: de };
    }
  }
  return null;
}

/**
 * Lexeme, die nur englische Verweis-Glossen haben („plural of دانشجو“): deutsche Entsprechung „Plural von دانشجو (Student)“.
 * Die Bedeutung des Grundworts wird angehängt, wenn es eine deutsche hat.
 */
async function deriveGermanFormOf(db: Db, lang: string): Promise<number> {
  const source = `derived:${lang}`;
  await clearSource(db, source);
  const rows = await db.all<{ id: number; gloss: string }>(
    `SELECT s.lexeme_id AS id, s.gloss FROM senses s JOIN lexemes l ON l.id = s.lexeme_id
     WHERE l.lang = ? AND s.gloss_lang = 'en' AND s.hidden = 0
       AND NOT EXISTS (SELECT 1 FROM senses d WHERE d.lexeme_id = l.id AND d.gloss_lang = 'de')
     ORDER BY s.lexeme_id, s.position, s.id`,
    [lang],
  );
  const byLexeme = new Map<number, string[]>();
  for (const r of rows) byLexeme.set(Number(r.id), [...(byLexeme.get(Number(r.id)) ?? []), r.gloss]);
  let n = 0;
  for (const [id, glosses] of byLexeme) {
    const parsed = glosses.map(germanFormOf);
    // Nur wenn alle Bedeutungen Verweise sind – sonst ist es ein eigenes Wort und braucht eine echte Übersetzung.
    if (parsed.some((p) => p === null)) continue;
    for (const p of parsed.slice(0, 4)) {
      let text = p!.text;
      if (p!.target) {
        const base = await db.get<{ gloss: string }>(
          `SELECT s.gloss FROM senses s JOIN lexemes l ON l.id = s.lexeme_id
           WHERE l.lang = ? AND l.lemma_key = ? AND l.id <> ? AND s.gloss_lang = 'de' AND s.hidden = 0 AND s.source <> ?
           ORDER BY l.frequency_rank IS NULL, l.frequency_rank, l.id, s.position LIMIT 1`,
          [lang, lemmaKey(p!.target), id, source],
        );
        if (base && base.gloss.length <= 60) text += ` (${base.gloss})`;
      }
      if ((await addSense(db, id, "de", text, source)) !== null) n++;
    }
  }
  return n;
}

/**
 * Persisch wird oft ohne Hamza-Träger getippt (تاثیر statt تأثیر, سوال statt سؤال, مسئول ↔ مسوول bleibt außen vor).
 * Die vereinfachte Schreibung wird als Form hinterlegt, damit Suche, Textabgleich und Häufigkeiten das Wort finden.
 */
async function addHamzaVariants(db: Db, lang: string): Promise<number> {
  const rows = await db.all<{ id: number; lemma: string }>("SELECT id, lemma FROM lexemes WHERE lang = ? AND (lemma LIKE '%أ%' OR lemma LIKE '%ؤ%')", [lang]);
  let n = 0;
  for (const r of rows) {
    const plain = r.lemma.replace(/أ/g, "ا").replace(/ؤ/g, "و");
    if (plain === r.lemma) continue;
    // Gibt es die vereinfachte Schreibung als eigenes Wort (anderes Lexem), bleibt sie dessen Schreibung.
    const other = await db.get("SELECT 1 AS x FROM lexemes WHERE lang = ? AND lemma_key = ? AND id <> ? LIMIT 1", [lang, lemmaKey(plain), r.id]);
    if (other) continue;
    await addForm(db, Number(r.id), lang, plain);
    n++;
  }
  return n;
}

/**
 * Persische Lexeme ohne Wortart (nur aus der Legacy-Liste, die keine kennt): Substantiv oder Verb lässt sich an der
 * deutschen Bedeutung sicher ablesen. Alles andere (Adjektiv, Adverb, Wendung …) bleibt offen.
 */
async function fillLegacyPos(db: Db): Promise<number> {
  const rows = await db.all<{ id: number; lemma: string; gloss: string }>(
    `SELECT l.id, l.lemma, s.gloss FROM lexemes l JOIN senses s ON s.lexeme_id = l.id
     WHERE l.lang = 'fa' AND l.pos = '' AND l.hidden = 0 AND s.gloss_lang = 'de' AND s.hidden = 0 AND s.source = 'legacy:fa-de'
     ORDER BY l.id, s.position, s.id`,
  );
  const glosses = new Map<number, { lemma: string; de: string[] }>();
  for (const r of rows) {
    const e = glosses.get(Number(r.id)) ?? { lemma: r.lemma, de: [] };
    e.de.push(r.gloss);
    glosses.set(Number(r.id), e);
  }
  let n = 0;
  for (const [id, e] of glosses) {
    const guess = guessLegacyPos(e.lemma, e.de);
    if (guess !== "noun" && guess !== "verb") continue;
    // Mehrwort-Einträge mit groß geschriebener Bedeutung sind oft Wendungen („Guten Tag“), keine Substantive.
    if (guess === "noun" && /\s/.test(e.lemma.trim())) continue;
    const clash = await db.get("SELECT 1 AS x FROM lexemes WHERE lang = 'fa' AND lemma = ? AND pos = ? LIMIT 1", [e.lemma, guess]);
    if (clash) continue;
    await db.run("UPDATE lexemes SET pos = ? WHERE id = ?", [guess, id]);
    n++;
  }
  return n;
}
