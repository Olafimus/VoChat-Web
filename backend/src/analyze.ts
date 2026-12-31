import { formLabel, GRAMMAR, lemmaKey, parseTags, PERSIAN_NOUN_FIRST, persianReadings, slotFor, textTokens, type Analysis, type ExtractResult, type FormMatch, type FormTag, type LangCode, type LexemeSummary, type OcrReading, type WordSuggestion } from "@vochat/shared";
import type { Db } from "./db/index.js";
import { lexemesByIds } from "./dictionary.js";

/**
 * Textwörter auf Grundwörter zurückführen. Kandidaten kommen aus dem gleich geschriebenen Lexem, aus Formeinträgen
 * (base_id), aus den Beugungstabellen und aus den Regeln des Grammatik-Katalogs; gültig ist nur, was das Wörterbuch
 * kennt. Die Kosten entscheiden (kleiner gewinnt), bei Gleichstand die Häufigkeit des Grundworts.
 */

type Lex = {
  id: number;
  lemma: string;
  lemma_key: string;
  pos: string;
  frequency_rank: number | null;
  base_id: number | null;
  base_label: string | null;
  base_own: number;
  senses: number;
};

export interface Resolution {
  lexemeId: number;
  match: FormMatch;
  /** Kosten der Deutung und Häufigkeitsrang des Grundworts (null = selten). */
  cost: number;
  rank: number | null;
}

type Candidate = { lex: Lex; tags: FormTag[]; notes: string[]; cost: number };

/** Kosten eines gleich geschriebenen Worts mit eigener Bedeutung: nur eindeutige Verbformen (≤ 1) schlagen es. */
const DIRECT = 1.2;
const AFFIX = new Set(["character", "suffix", "prefix", "interfix", "punct", "symbol"]);
/** Reihenfolge gleich geschriebener Einträge ohne andere Unterscheidung. */
const POS_ORDER = ["verb", "noun", "prep", "conj", "pronoun", "adjective", "adverb", "det", "num", "particle", "intj", "phrase", "", "name"];
/** Kurze Funktionswörter, die zugleich seltene Nomen sind (در = „in“, nicht „Tür“). */
const FUNCTION_WORDS: Record<string, Set<string>> = {
  fa: new Set(["و", "در", "به", "از", "با", "تا", "که", "را", "بر", "این", "آن", "چه", "ولی", "ما", "پس", "بعد", "هم", "اگر", "چون", "نه", "یک"]),
};
const FUNCTION_POS = new Set(["prep", "conj", "pronoun", "det", "particle", "postp", "adverb", "num"]);
/** Persische Artikel, Bindewörter u. Ä. bekommen weder unbestimmtes ی noch Steigerung (هری ist nicht „هر + ی“). */
const NO_ENDING_POS = new Set(["conj", "det", "particle", "num"]);
const BLOCKED_TAGS: FormTag[] = ["indefinite", "comparative", "superlative"];
/** Verben, die seltener als dieser Häufigkeitsrang sind, verdrängen kein gleich geschriebenes Wort. */
const COMMON_VERB_RANK = 8000;

/** Die Quellen schreiben Wortarten verschieden (adj/adjective); verglichen wird die Langform. */
const POS_ALIAS: Record<string, string> = { adj: "adjective", adv: "adverb", pron: "pronoun", conjunction: "conj", numeral: "num" };

const CHUNK = 2000;
async function inChunks<T>(values: readonly (string | number)[], run: (marks: string, chunk: (string | number)[]) => Promise<T[]>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < values.length; i += CHUNK) {
    const chunk = values.slice(i, i + CHUNK);
    for (const row of await run(chunk.map(() => "?").join(", "), chunk)) out.push(row);
  }
  return out;
}

const LEX_SELECT = `SELECT l.id, l.lemma, l.lemma_key, l.pos, l.frequency_rank, l.base_id, l.base_label, l.base_own,
  (SELECT COUNT(*) FROM senses s WHERE s.lexeme_id = l.id AND s.hidden = 0) AS senses
  FROM lexemes l WHERE l.lang = ? AND l.hidden = 0`;

/** Grammatische Angaben aus dem deutschen Label eines Formeintrags („3. Person Singular Präteritum Indikativ“). */
const LABEL_TAGS: [RegExp, FormTag[]][] = [
  [/1\. Person/, ["first-person"]], [/2\. Person/, ["second-person"]], [/3\. Person/, ["third-person"]],
  [/Plural/, ["plural"]], [/Singular/, ["singular"]], [/Plusquamperfekt/, ["pluperfect"]], [/Präteritum/, ["past"]], [/Präsens/, ["present"]],
  [/(?<!Plusquam)[Pp]erfekt|Imperfekt/, ["perfect"]], [/Futur/, ["future"]], [/Konjunktiv/, ["subjunctive"]], [/Imperativ/, ["imperative"]],
  [/Partizip/, ["participle"]], [/Komparativ/, ["comparative"]], [/Superlativ/, ["superlative"]], [/Ez[aā]fe/i, ["ezafe"]], [/verneint|Verneinung/i, ["negative"]],
];
/** Der bloße Stamm ist im persischen Text eine fertige Form: کن „mach!“, رفت „er/sie ging“. */
const PRESENT_STEM: FormTag[] = ["imperative", "second-person", "singular"];
const PAST_STEM: FormTag[] = ["past", "third-person", "singular"];
const tagsOfLabel = (label: string): FormTag[] => {
  const first = label.split(";")[0]!;
  if (/^Präsensstamm/.test(first)) return PRESENT_STEM;
  if (/^Präteritumstamm/.test(first)) return PAST_STEM;
  return LABEL_TAGS.filter(([re]) => re.test(first)).flatMap(([, tags]) => tags);
};

/** Analysiert jedes Wort einzeln; Ergebnis: Wortschlüssel → Grundwort mit Formbeschreibung. Mengenweise Abfragen. */
export async function analyzeWords(db: Db, lang: LangCode, words: string[]): Promise<Map<string, Resolution>> {
  const catalog = GRAMMAR[lang];
  const analyses = new Map<string, { word: string; list: Analysis[] }>();
  for (const word of words) {
    const key = lemmaKey(word);
    if (key && !analyses.has(key)) analyses.set(key, { word, list: catalog ? catalog.analyze(word) : [{ key, tags: [], notes: [], cost: 0 }] });
  }
  const result = new Map<string, Resolution>();
  if (analyses.size === 0) return result;

  const byKey = new Map<string, Lex[]>();
  const byId = new Map<number, Lex>();
  const remember = (rows: Lex[]) => {
    for (const r of rows) {
      r.id = Number(r.id);
      r.base_id = r.base_id === null ? null : Number(r.base_id);
      r.pos = POS_ALIAS[r.pos] ?? r.pos;
      r.senses = Number(r.senses);
      r.frequency_rank = r.frequency_rank === null ? null : Number(r.frequency_rank);
      byId.set(r.id, r);
    }
    return rows;
  };
  const loadIds = async (ids: Iterable<number>) => {
    const missing = [...new Set(ids)].filter((id) => !byId.has(id));
    remember(await inChunks(missing, (marks, chunk) => db.all<Lex>(`${LEX_SELECT} AND l.id IN (${marks})`, [lang, ...chunk])));
  };

  const keys = [...new Set([...analyses.values()].flatMap((a) => a.list.map((x) => x.key)))];
  for (const r of remember(await inChunks(keys, (marks, chunk) => db.all<Lex>(`${LEX_SELECT} AND l.lemma_key IN (${marks})`, [lang, ...chunk])))) {
    const list = byKey.get(r.lemma_key);
    if (list) list.push(r);
    else byKey.set(r.lemma_key, [r]);
  }

  // Formen und Schreibvarianten: für die Textwörter; im Japanischen auch für Regel-Schlüssel (Kana statt Kanji).
  const formKeys = new Set(analyses.keys());
  if (lang === "ja") for (const k of keys) if (!byKey.has(k)) formKeys.add(k);
  const formHits = await inChunks([...formKeys], (marks, chunk) =>
    db.all<{ form_key: string; lexeme_id: number }>(`SELECT form_key, lexeme_id FROM lexeme_forms WHERE lang = ? AND form_key IN (${marks})`, [lang, ...chunk]),
  );
  const hitsByForm = new Map<string, number[]>();
  for (const h of formHits) {
    const list = hitsByForm.get(h.form_key);
    if (list) list.push(Number(h.lexeme_id));
    else hitsByForm.set(h.form_key, [Number(h.lexeme_id)]);
  }
  await loadIds(formHits.map((h) => Number(h.lexeme_id)));
  await loadIds([...byId.values()].flatMap((l) => (l.base_id === null ? [] : [l.base_id])));

  // Beugungs-Tags der getroffenen Formen (nur für Lexeme, deren Form im Text vorkommt).
  const inflected = new Map<string, FormTag[][]>();
  const hitIds = [...new Set(formHits.map((h) => Number(h.lexeme_id)))];
  const rows = await inChunks(hitIds, (marks, chunk) =>
    db.all<{ lexeme_id: number; form: string; tags: string }>(`SELECT lexeme_id, form, tags FROM lexeme_inflections WHERE lexeme_id IN (${marks}) ORDER BY lexeme_id, position, tags`, chunk),
  );
  for (const r of rows) {
    const k = lemmaKey(r.form);
    if (!formKeys.has(k)) continue;
    const id = `${Number(r.lexeme_id)}|${k}`;
    const list = inflected.get(id);
    if (list) list.push(parseTags(r.tags));
    else inflected.set(id, [parseTags(r.tags)]);
  }

  /** Grundwort eines reinen Formeintrags. */
  const baseOf = (l: Lex): Lex | null => (l.base_id === null ? null : (byId.get(l.base_id) ?? null));
  const rank = (l: Lex) => l.frequency_rank ?? 1e9;
  const posRank = (l: Lex) => {
    const i = POS_ORDER.indexOf(l.pos);
    return i < 0 ? POS_ORDER.length : i;
  };

  for (const [key, { word, list }] of analyses) {
    const candidates: Candidate[] = [];
    const add = (lex: Lex, tags: readonly FormTag[], notes: string[], cost: number) => {
      // Nie ein reiner Formeintrag: immer auf das Stammwort.
      const base = baseOf(lex);
      const target = base && !Number(lex.base_own) ? base : lex;
      candidates.push({ lex: target, tags: [...tags], notes, cost });
    };
    const direct = byKey.get(key) ?? [];
    const functionWord = FUNCTION_WORDS[lang]?.has(key) ?? false;
    const closed = direct.some((l) => l.senses > 0 && (l.pos === "num" || l.pos === "pronoun" || l.pos === "conj" || l.pos === "det"));

    // a) Gleich geschriebene Lexeme: eigenes Wort oder Formeintrag.
    for (const l of direct) {
      const base = baseOf(l);
      if (base) {
        const label = l.base_label;
        const known = inflected.get(`${base.id}|${key}`)?.[0];
        const tags = label ? tagsOfLabel(label) : (known ?? []);
        let cost = !label ? 3.5 : /Präteritum|Partizip|perfekt/i.test(label) ? 1 : /stamm/.test(label) ? 3 : 1.6;
        // رویا ist „Traum“ (رؤیا) vor dem seltenen Beiwort; Funktionswörter (ما, جز) bleiben, was sie sind.
        if (label && /ohne Hamza/.test(label) && base.frequency_rank !== null && !direct.some((d) => FUNCTION_POS.has(d.pos) || d.pos === "conj")) cost = 1.1;
        if (lang === "fa" && PERSIAN_NOUN_FIRST.has(key)) cost = 2.5;
        if (Number(l.base_own)) cost += 1;
        if (base.senses > 0) candidates.push({ lex: base, tags, notes: [], cost });
        if (!Number(l.base_own)) continue;
      }
      let cost = l.senses === 0 ? 6 : AFFIX.has(l.pos) ? 4 : DIRECT;
      if (functionWord && FUNCTION_POS.has(l.pos)) cost -= 0.1;
      if (l.lemma === word) cost -= 0.02;
      candidates.push({ lex: l, tags: [], notes: [], cost });
    }

    // b) Beugungstabellen und Schreibvarianten.
    for (const id of hitsByForm.get(key) ?? []) {
      const l = byId.get(id);
      if (!l || l.lemma_key === key) continue;
      // Ohne Bedeutung nur, wenn es nichts Besseres gibt.
      const bare = l.senses === 0 ? 3 : 0;
      const tagged = inflected.get(`${id}|${key}`);
      if (!tagged) {
        add(l, [], [], bare + (lang === "ja" ? 1.3 : 3.5));
        continue;
      }
      for (const tags of tagged) {
        // Der Schlüssel kennt keinen Halbabstand: „کیسه‌ای“ (ه gehört zum Wort) ist nicht „کیس‌های“.
        if (lang === "fa" && tags.includes("plural") && word.includes("ه\u200cا") && !l.lemma_key.endsWith("ه")) continue;
        // Ohne grammatische Angabe ist unklar, was die Form ist (oft Mundart): Regeln gehen vor.
        let cost = lang === "fa" && tags.length === 0 ? 3.5 : 1.8;
        if (lang === "fa" && l.pos === "verb") {
          const past = tags.some((t) => t === "past" || t === "perfect" || t === "participle" || t === "imperfect" || t === "pluperfect");
          // Bei gleicher Schreibung (می‌کوشید) ist in Texten die Vergangenheit häufiger.
          cost = past ? (PERSIAN_NOUN_FIRST.has(key) ? 2.5 : 1.05) : /^ن?می/.test(key) ? 1.06 : 2.5;
          // Gegenwart ohne Vorsilbe ist bei seltenen Verben veraltet; meist fehlt nur ein Leerzeichen („دراین“ ist „در این“).
          if (cost === 2.5 && rank(l) > COMMON_VERB_RANK && !/^[بن]/.test(key)) continue;
        }
        // An Nomen heißt م „mein“ (دوستم), nicht „ich bin …“: das beschreibt die Regel.
        if (lang === "fa" && l.pos !== "verb" && l.pos !== "adjective" && tags.some((t) => t.endsWith("-person"))) cost = 3.5;
        const stem = lang === "fa" && l.pos === "verb" && tags.length === 1 ? (tags[0] === "present" ? PRESENT_STEM : tags[0] === "past" ? PAST_STEM : null) : null;
        add(l, stem ?? tags, [], cost + bare);
      }
    }

    // c) Regeln des Katalogs.
    for (const a of list) {
      if (a.cost === 0) continue;
      // Mehrere Endungen an einem Kurzwort sind fast immer Zufall („تاهارو“ ist nicht „تا + ها + رو“).
      if (lang === "fa" && a.cost > 4 && a.key.length <= 2 && a.pos !== "verb") continue;
      let found = byKey.get(a.key) ?? [];
      if (found.length === 0 && lang === "ja") found = (hitsByForm.get(a.key) ?? []).flatMap((id) => byId.get(id) ?? []);
      let fit: Lex[];
      if (a.pos === "verb") {
        fit = found.filter((l) => l.pos === "verb" || l.pos === "auxiliary" || l.pos === "copula");
        if (fit.length === 0) fit = found.filter((l) => l.pos === "");
      } else if (a.pos === "adjective") fit = found.filter((l) => l.pos === "adjective" || l.pos === "" || l.pos === "adverb");
      else fit = found.filter((l) => !AFFIX.has(l.pos) && (l.pos !== "verb" || (lang === "fa" && a.key.endsWith("ن"))));
      if (lang === "fa" && a.tags.some((t) => BLOCKED_TAGS.includes(t)) && found.some((l) => NO_ENDING_POS.has(l.pos))) continue;
      // Der Aufschlag für seltene Verben gilt nur, wenn es ein gleich geschriebenes Wort zu verdrängen gäbe.
      const competing = direct.some((l) => l.senses > 0);
      for (const l of fit) {
        const base = baseOf(l);
        const target = base && !Number(l.base_own) ? base : l;
        if (target.senses === 0) continue;
        // Ebenso nach der Regel: Gegenwart seltener Verben ohne Vorsilbe.
        if (lang === "fa" && a.pos === "verb" && a.cost > 2.5 && a.tags.includes("subjunctive") && !/^[بن]/.test(key) && rank(target) > COMMON_VERB_RANK) continue;
        const tags = target !== l && l.base_label ? [...new Set([...a.tags, ...tagsOfLabel(l.base_label).filter((t) => t === "plural")])] : a.tags;
        const rare = a.pos === "verb" && competing && rank(target) > COMMON_VERB_RANK;
        candidates.push({ lex: target, tags, notes: a.notes, cost: a.cost + (rare && a.cost <= 1.1 ? 1.5 : 0) });
      }
    }
    if (candidates.length === 0) continue;

    // Fürwörter, Zahlwörter u. Ä. werden nicht als Verbform gelesen (آن ist nicht „sie kommen“).
    if (closed) for (const c of candidates) if (c.tags.length > 0 && c.lex.pos === "verb") c.cost += 1;
    candidates.sort((a, b) => a.cost - b.cost || rank(a.lex) - rank(b.lex) || posRank(a.lex) - posRank(b.lex) || b.lex.senses - a.lex.senses || a.lex.id - b.lex.id);
    const best = candidates[0]!;
    // Dieselbe Deutung aus mehreren Quellen: die erste mit grammatischer Angabe beschreibt die Form.
    const described = best.tags.length > 0 || best.notes.length > 0 ? best : (candidates.find((c) => c.lex.id === best.lex.id && c.cost <= best.cost + 1.5 && (c.tags.length > 0 || c.notes.length > 0)) ?? best);
    const tags = best.lex.lemma_key === key ? [] : described.tags;
    const notes = best.lex.lemma_key === key ? [] : described.notes;
    result.set(key, {
      lexemeId: best.lex.id,
      match: { form: word, label: formLabel(lang, tags, notes), tags, slot: slotFor(lang, tags)?.id ?? null },
      cost: best.cost,
      rank: best.lex.frequency_rank,
    });
  }
  return result;
}

/** Getrennt geschriebene Teile eines persischen Worts: می کرد, خانواده ی, آن ها, داده اند. */
const FA_PREFIX = /^ن?می$/;
const FA_SUFFIX = /^(ی|ای|یی|ها|های|هایی|هایم|هایت|هایش|هایمان|هایتان|هایشان|تر|ترین|ام|ایم|اید|اند)$/;
const ZWNJ = "‌";

/** Nachbarwörter, die im Text nur durch ein Leerzeichen getrennt sind und zusammen ein Wort sein könnten. */
function joinable(lang: LangCode, text: string, tokens: string[]): Map<number, string> {
  const out = new Map<number, string>();
  if (lang !== "fa") return out;
  for (let i = 0; i + 1 < tokens.length; i++) {
    const [a, b] = [tokens[i]!, tokens[i + 1]!];
    if ((FA_PREFIX.test(a) || FA_SUFFIX.test(b)) && text.includes(`${a} ${b}`)) out.set(i, `${a}${ZWNJ}${b}`);
  }
  return out;
}

/** Jedes Wort jedes Texts mit Grundwort und Form, mit Wiederholungen (für die Auswertung, was jemand benutzt). */
export async function countWords(db: Db, lang: LangCode, texts: string[]): Promise<{ key: string; lexemeId: number | null; slot: string | null }[][]> {
  const parsed = texts.map((raw) => {
    const text = raw.normalize("NFC");
    const tokens = textTokens(lang, text);
    return { tokens, joins: joinable(lang, text, tokens) };
  });
  const resolved = await analyzeWords(db, lang, [...new Set(parsed.flatMap((p) => [...p.tokens, ...p.joins.values()]))]);
  return parsed.map(({ tokens, joins }) => {
    const out: { key: string; lexemeId: number | null; slot: string | null }[] = [];
    for (let i = 0; i < tokens.length; i++) {
      const joined = joins.get(i);
      const both = joined && resolved.has(lemmaKey(joined)) ? joined : null;
      const key = lemmaKey(both ?? tokens[i]!);
      if (both) i++;
      if (lang === "fa" && key.length === 1 && key !== "و") continue;
      const hit = resolved.get(key);
      out.push({ key: key.slice(0, 200), lexemeId: hit?.lexemeId ?? null, slot: hit?.match.slot ?? null });
    }
    return out;
  });
}

/** Höchstens so viele unbekannte Wörter bekommen Vorschläge (ein schlecht gelesenes Bild hat sonst Hunderte). */
const MAX_SUGGEST = 80;
const MAX_PER_WORD = 3;
/** Schwelle für Lesefehler + Beugung + Seltenheit; darüber ist ein Vorschlag eher geraten. Lange Wörter treffen seltener zufällig. */
const suggestBelow = (parts: string[]) => (parts.length > 1 ? 4.4 : 4 + 0.13 * lemmaKey(parts[0]!).length);
/** Weitere Vorschläge nur, wenn sie fast so gut sind wie der beste. */
const SUGGEST_SPREAD = 1.2;

/**
 * „Gemeint war vielleicht …“: unbekannte Wörter über typische Lesefehler der Texterkennung mit dem Wörterbuch abgleichen.
 * Alle Lesarten gehen gebündelt in eine Abfrage. `next` = Folgewort, falls ein Leerzeichen zu viel erkannt wurde.
 */
async function suggestWords(db: Db, lang: LangCode, unknown: { word: string; next: string | null }[], nativeLang: LangCode): Promise<Record<string, WordSuggestion[]>> {
  if (lang !== "fa" || unknown.length === 0) return {};
  const readings = new Map<string, OcrReading[]>();
  for (const { word, next } of unknown.slice(0, MAX_SUGGEST)) {
    const list = persianReadings(word);
    if (next && lemmaKey(word + next).length >= 4) list.push({ parts: [word + next], cost: 1.2 });
    if (list.length > 0) readings.set(word, list);
  }
  const resolved = await analyzeWords(db, lang, [...new Set([...readings.values()].flatMap((l) => l.flatMap((r) => r.parts)))]);

  const best = new Map<string, { text: string; hits: Resolution[] }[]>();
  for (const [word, list] of readings) {
    const scored: { text: string; hits: Resolution[]; score: number }[] = [];
    for (const r of list) {
      const hits = r.parts.flatMap((p) => resolved.get(lemmaKey(p)) ?? []);
      if (hits.length < r.parts.length) continue;
      // Sehr kurze Teile sind fast immer Zufall, außer bei den häufigsten Wörtern (در, را, او) und „und“.
      const chance = (p: string, h: Resolution) => {
        const n = lemmaKey(p).length;
        return n === 1 ? lemmaKey(p) !== "و" : n === 2 && (h.cost > DIRECT || (h.rank ?? 1e9) > 300);
      };
      if (r.parts.length > 1 && r.parts.some((p, i) => chance(p, hits[i]!))) continue;
      // Bei zwei Wörtern müssen beide naheliegen, deshalb zählt die Seltenheit beider.
      const rarity = hits.reduce((n, h) => n + Math.log10(h.rank ?? 100_000), 0) * (hits.length > 1 ? 0.4 : 0.6);
      const score = r.cost + Math.max(...hits.map((h) => h.cost + (h.match.tags.some((t) => t === "informal" || t === "object") ? 2 : 0))) * 0.4 + rarity;
      if (score < suggestBelow(r.parts)) scored.push({ text: r.parts.join(" "), hits, score });
    }
    scored.sort((a, b) => a.score - b.score);
    if (scored.length > 0) best.set(word, scored.filter((s) => s.score <= scored[0]!.score + SUGGEST_SPREAD).slice(0, MAX_PER_WORD));
  }
  const ids = [...new Set([...best.values()].flatMap((l) => l.flatMap((s) => s.hits.map((h) => h.lexemeId))))];
  const summaries = new Map<number, LexemeSummary>((await lexemesByIds(db, ids, nativeLang)).map((s) => [s.id, s]));
  const out: Record<string, WordSuggestion[]> = {};
  for (const [word, list] of best) {
    const items = list.map((s) => ({ text: s.text, words: s.hits.flatMap((h) => (summaries.has(h.lexemeId) ? [{ lexeme: summaries.get(h.lexemeId)!, form: h.match }] : [])) }));
    out[word] = items.filter((s) => s.words.length > 0);
  }
  return out;
}

/**
 * Wörter eines Texts erkennen: je Textwort genau ein Stammwort und die Beschreibung seiner Form. Der Text selbst wird
 * nicht gespeichert. `suggest`: für unbekannte Wörter mögliche Lesefehler vorschlagen (Text aus einem Foto).
 */
export async function analyzeText(db: Db, lang: LangCode, text: string, nativeLang: LangCode, limit = 400, suggest = false): Promise<ExtractResult> {
  const source = text.normalize("NFC");
  const tokens = textTokens(lang, source);
  const seenKeys = new Set<string>();
  const words = tokens.filter((t) => {
    const key = lemmaKey(t);
    return !seenKeys.has(key) && seenKeys.size < limit && !!seenKeys.add(key);
  });
  const joins = joinable(lang, source, tokens);
  const resolved = await analyzeWords(db, lang, [...words, ...joins.values()]);

  const forms: Record<number, FormMatch[]> = {};
  const unknown: string[] = [];
  const open: { word: string; next: string | null }[] = [];
  const ids: number[] = [];
  const done = new Set<string>();
  for (let i = 0; i < tokens.length; i++) {
    let token = tokens[i]!;
    const joined = joins.get(i);
    if (joined && resolved.has(lemmaKey(joined))) {
      token = joined;
      i++;
    }
    const key = lemmaKey(token);
    // Einzelne Buchstaben sind im Persischen kein Wort (außer و), im Foto aber häufiges Rauschen.
    if (lang === "fa" && key.length === 1 && key !== "و") continue;
    if (done.has(key) || !seenKeys.has(lemmaKey(tokens[i]!))) continue;
    done.add(key);
    const hit = resolved.get(key);
    if (!hit) {
      unknown.push(token);
      const next = tokens[i + 1];
      open.push({ word: token, next: next && source.includes(`${token} ${next}`) ? next : null });
      continue;
    }
    if (!ids.includes(hit.lexemeId)) ids.push(hit.lexemeId);
    (forms[hit.lexemeId] ??= []).push(hit.match);
  }

  const summaries = new Map((await lexemesByIds(db, ids, nativeLang)).map((s) => [s.id, s]));
  const matches = ids.flatMap((id) => summaries.get(id) ?? []);
  // Nur Formen aufführen, die sich vom Grundwort unterscheiden.
  for (const m of matches) {
    forms[m.id] = forms[m.id]!.filter((f) => f.label !== null || lemmaKey(f.form) !== lemmaKey(m.lemma));
    if (forms[m.id]!.length === 0) delete forms[m.id];
  }
  return { matches, unknown, forms, ...(suggest ? { suggestions: await suggestWords(db, lang, open, nativeLang) } : {}) };
}
