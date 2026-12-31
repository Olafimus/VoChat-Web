import { lemmaKey, orderExamples, parseTags, type AudioRecording, type Cefr, type ExtractResult, type LangCode, type LexemeDetail, type LexemeSummary } from "@vochat/shared";
import { analyzeText, analyzeWords } from "./analyze.js";
import type { Db, Param } from "./db/index.js";
import { formMatchesScript } from "./importers/common.js";

type SummaryRow = {
  id: number;
  lang: string;
  lemma: string;
  pos: string;
  gender: string | null;
  cefr: string | null;
  frequency_rank: number | null;
  romanization: string | null;
  gloss: string | null;
  /** Rückfall, wenn es keine Bedeutung in der Muttersprache gibt (die meisten Quellen glossieren englisch). */
  gloss_en?: string | null;
};

/** Zusammenfassung eines Lexems; der erste Parameter ist jeweils die Muttersprache. */
const SUMMARY_SELECT = `
  SELECT l.id, l.lang, l.lemma, l.pos, l.gender, l.cefr, l.frequency_rank, l.romanization,
    (SELECT s.gloss FROM senses s WHERE s.lexeme_id = l.id AND s.hidden = 0 AND s.gloss_lang = ?
      ORDER BY s.position, s.id LIMIT 1) AS gloss,
    (SELECT s.gloss FROM senses s WHERE s.lexeme_id = l.id AND s.hidden = 0 AND s.gloss_lang = 'en'
      ORDER BY s.position, s.id LIMIT 1) AS gloss_en
  FROM lexemes l`;

/** Bedeutung in der Muttersprache; sonst die erste englische, dann mit `glossLang` "en" (ohne Textzusatz). */
function toSummary(row: SummaryRow, nativeLang: LangCode): LexemeSummary {
  return {
    id: Number(row.id),
    lang: row.lang as LangCode,
    lemma: row.lemma,
    pos: row.pos || null,
    gender: row.gender,
    cefr: row.cefr,
    frequencyRank: row.frequency_rank === null ? null : Number(row.frequency_rank),
    romanization: row.romanization,
    gloss: row.gloss ?? row.gloss_en ?? null,
    glossLang: row.gloss !== null ? nativeLang : row.gloss_en ? "en" : null,
  };
}

const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

/**
 * Liste und Suche zeigen nur Einträge mit `listed = 1`: sichtbar und keine reine Wortform (base_id gesetzt, Grundwort
 * sichtbar, ohne eigene Bedeutung – die erscheinen unter ihrem Grundwort). Die Spalte pflegen Trigger (Migration 0015);
 * die Bedingungen stehen wörtlich so in den Abfragen, damit die Teil-Indizes greifen.
 */

/**
 * Präfix-Suche über den normalisierten Wortschlüssel – des Stichworts und seiner anderen Schreibweisen und Formen
 * (Japanisch: たべる findet 食べる; Persisch: تاثیر findet تأثیر, رفتم findet رفتن).
 * Wortformen mit eigenem Eintrag (کنم) erscheinen nicht selbst, sondern finden ihr Grundwort (کردن).
 * Reihenfolge: genaues Stichwort, genaue Form, dann Präfixtreffer; darin nach Häufigkeit, gebräuchliche Wörter zuerst.
 */
export async function searchLexemes(
  db: Db,
  opts: { lang: LangCode; q: string; nativeLang: LangCode; limit: number },
): Promise<LexemeSummary[]> {
  const key = lemmaKey(opts.q);
  if (!key) return [];
  const end = key + "\uffff";
  const order = "l.frequency_rank IS NULL, l.frequency_rank, l.common DESC, l.lemma, l.id";
  const byLemma = await db.all<SummaryRow & { exact: number }>(
    `${SUMMARY_SELECT.replace("FROM lexemes l", ", CASE WHEN l.lemma_key = ? THEN 1 ELSE 0 END AS exact FROM lexemes l")}
     WHERE l.lang = ? AND l.listed = 1 AND l.lemma_key >= ? AND l.lemma_key < ?
     ORDER BY exact DESC, ${order}
     LIMIT ?`,
    [opts.nativeLang, key, opts.lang, key, end, opts.limit],
  );
  const exactForm = "EXISTS (SELECT 1 FROM lexeme_forms x WHERE x.lexeme_id = l.id AND x.lang = l.lang AND x.form_key = ?)";
  const exactFormLexeme = "EXISTS (SELECT 1 FROM lexemes fl WHERE fl.base_id = l.id AND fl.hidden = 0 AND fl.lang = l.lang AND fl.lemma_key = ?)";
  // Erst die Treffer in Formen sammeln, dann deren Grundwörter lesen – nicht alle Wörter der Sprache prüfen.
  const byForm = await db.all<SummaryRow & { exact: number }>(
    `${SUMMARY_SELECT.replace("FROM lexemes l", `, CASE WHEN ${exactForm} OR ${exactFormLexeme} THEN 1 ELSE 0 END AS exact FROM lexemes l`)}
     WHERE l.lang = ? AND l.listed = 1
       AND l.id IN (SELECT f.lexeme_id FROM lexeme_forms f WHERE f.lang = ? AND f.form_key >= ? AND f.form_key < ?
                    UNION ALL
                    SELECT fl.base_id FROM lexemes fl WHERE fl.lang = ? AND fl.hidden = 0 AND fl.base_id IS NOT NULL AND fl.lemma_key >= ? AND fl.lemma_key < ?)
       AND NOT (l.lemma_key >= ? AND l.lemma_key < ?)
     ORDER BY exact DESC, ${order}
     LIMIT ?`,
    [opts.nativeLang, key, key, opts.lang, opts.lang, key, end, opts.lang, key, end, key, end, opts.limit],
  );
  const isExact = (r: { exact: number }) => Number(r.exact) === 1;
  const merged = [...byLemma.filter(isExact), ...byForm.filter(isExact), ...byLemma.filter((r) => !isExact(r)), ...byForm.filter((r) => !isExact(r))];
  return merged.slice(0, opts.limit).map((r) => toSummary(r, opts.nativeLang));
}

/**
 * Suchbedingung über Lemma und gebeugte Formen (Wortschlüssel als Präfix) sowie Aussprache und
 * Bedeutungen in `glossLang` (Teilstring) – dazu Formen mit eigenem Eintrag (Grundwort findet sich über seine Formen,
 * deren Bedeutungen zählen nicht). Liefert null, wenn nichts zu suchen ist.
 * Gesammelt wird je Quelle über deren Index (statt je Wort zu prüfen).
 */
export function lexemeSearchClause(q: string | undefined, glossLang: string, lang: string): { sql: string; params: Param[] } | null {
  const text = q?.trim();
  if (!text) return null;
  const key = lemmaKey(text);
  const like = `%${text.toLowerCase().replace(/[!%_]/g, (m) => `!${m}`)}%`;
  const parts = [
    "SELECT id FROM lexemes WHERE lang = ? AND LOWER(romanization) LIKE ? ESCAPE '!'",
    "SELECT lexeme_id FROM senses WHERE hidden = 0 AND gloss_lang = ? AND LOWER(gloss) LIKE ? ESCAPE '!'",
  ];
  const params: Param[] = [lang, like, glossLang, like];
  if (key) {
    parts.push(
      "SELECT id FROM lexemes WHERE lang = ? AND lemma_key >= ? AND lemma_key < ?",
      "SELECT lexeme_id FROM lexeme_forms WHERE lang = ? AND form_key >= ? AND form_key < ?",
      "SELECT base_id FROM lexemes WHERE lang = ? AND hidden = 0 AND base_id IS NOT NULL AND lemma_key >= ? AND lemma_key < ?",
    );
    for (let i = 0; i < 3; i++) params.push(lang, key, key + "\uffff");
  }
  return { sql: `l.id IN (${parts.join(" UNION ALL ")})`, params };
}

export type BrowseSort = "rank" | "alpha" | "alpha_desc" | "level";
export const BROWSE_SORTS: readonly BrowseSort[] = ["rank", "alpha", "alpha_desc", "level"];

const BROWSE_ORDER: Record<BrowseSort, string> = {
  rank: "l.frequency_rank IS NULL, l.frequency_rank, l.common DESC, l.lemma_key, l.id",
  alpha: "l.lemma_key, l.lemma, l.id",
  alpha_desc: "l.lemma_key DESC, l.lemma DESC, l.id",
  // CEFR-Stufen sortieren als Text richtig (A1 < A2 < B1 …); ohne Niveau ans Ende.
  level: "l.cefr IS NULL, l.cefr, l.frequency_rank IS NULL, l.frequency_rank, l.id",
};

/** Durchstöbern nach Sprache mit Suche, optionalem CEFR-Niveau und Sortierung; mit Gesamtzahl fürs Blättern. */
export async function browseLexemes(
  db: Db,
  opts: { lang: LangCode; nativeLang: LangCode; cefr?: Cefr; q?: string; sort?: BrowseSort; glossed?: boolean; limit: number; offset: number },
): Promise<{ total: number; items: LexemeSummary[] }> {
  const where = ["l.lang = ?", "l.listed = 1"];
  const params: Param[] = [opts.lang];
  // Nur Einträge mit irgendeiner Bedeutung (Häufigkeitslisten legen auch reine Wortformen ohne Bedeutung an).
  if (opts.glossed) where.push("l.glossed = 1");
  if (opts.cefr) {
    where.push("l.cefr = ?");
    params.push(opts.cefr);
  }
  const search = lexemeSearchClause(opts.q, opts.nativeLang, opts.lang);
  if (search) {
    where.push(search.sql);
    params.push(...search.params);
  }
  // Erst nur die IDs der Seite holen (auch bei großem offset billig), dann ihre Zusammenfassungen.
  const [totalRow, page] = await Promise.all([
    db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM lexemes l WHERE ${where.join(" AND ")}`, params),
    db.all<{ id: number }>(
      `SELECT l.id FROM lexemes l WHERE ${where.join(" AND ")} ORDER BY ${BROWSE_ORDER[opts.sort ?? "rank"]} LIMIT ? OFFSET ?`,
      [...params, opts.limit, opts.offset],
    ),
  ]);
  const ids = page.map((r) => Number(r.id));
  const rows = ids.length ? await db.all<SummaryRow>(`${SUMMARY_SELECT} WHERE l.id IN (${marks(ids.length)})`, [opts.nativeLang, ...ids]) : [];
  const byId = new Map(rows.map((r) => [Number(r.id), r]));
  return { total: Number(totalRow?.n ?? 0), items: ids.flatMap((id) => (byId.has(id) ? [toSummary(byId.get(id)!, opts.nativeLang)] : [])) };
}

/** Mehrere Lexeme auf einmal (z. B. um verknüpfte Karten zu aktualisieren). */
export async function lexemesByIds(db: Db, ids: number[], nativeLang: LangCode): Promise<LexemeSummary[]> {
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 500);
  if (unique.length === 0) return [];
  const rows = await db.all<SummaryRow>(`${SUMMARY_SELECT} WHERE l.hidden = 0 AND l.id IN (${marks(unique.length)})`, [
    nativeLang,
    ...unique,
  ]);
  return rows.map((r) => toSummary(r, nativeLang));
}

/**
 * Wörter zu Lexemen auflösen, mit derselben Rangfolge wie die Texterkennung (siehe analyze.ts): gleich geschriebenes
 * Wort, Form eines Grundworts oder grammatische Zerlegung. Ergebnis: Schlüssel -> Lexem.
 */
export async function resolveWords(
  db: Db,
  lang: LangCode,
  words: string[],
  nativeLang: LangCode,
): Promise<Map<string, LexemeSummary>> {
  const resolved = await analyzeWords(db, lang, words.filter((w) => lemmaKey(w)).slice(0, 500));
  const byId = new Map((await lexemesByIds(db, [...resolved.values()].map((r) => r.lexemeId), nativeLang)).map((s) => [s.id, s]));
  const result = new Map<string, LexemeSummary>();
  for (const [key, r] of resolved) {
    const summary = byId.get(r.lexemeId);
    if (summary) result.set(key, summary);
  }
  return result;
}

/**
 * Wörter aus einem Text extrahieren. Gefundene Wörter werden zu Stammwörtern aufgelöst, mit Beschreibung der Form im
 * Text; der Text selbst wird nicht gespeichert.
 */
export async function extractWords(db: Db, lang: LangCode, text: string, nativeLang: LangCode, limit = 400, suggest = false): Promise<ExtractResult> {
  return analyzeText(db, lang, text, nativeLang, limit, suggest);
}

export async function lexemeDetail(db: Db, id: number, nativeLang: LangCode): Promise<LexemeDetail | null> {
  const row = await db.get<SummaryRow>(`${SUMMARY_SELECT} WHERE l.id = ? AND l.hidden = 0`, [nativeLang, id]);
  if (!row) return null;

  // Ist dieser Eintrag selbst eine Form, steht das Grundwort (Root) im Vordergrund; Formen und Formenliste sind die des Roots.
  const baseRow = await db.get<{ base_id: number | null; base_label: string | null; base_own: number }>("SELECT base_id, base_label, base_own FROM lexemes WHERE id = ?", [id]);
  let formOf: LexemeDetail["formOf"] = null;
  if (baseRow?.base_id !== null && baseRow?.base_id !== undefined) {
    const base = await db.get<SummaryRow>(`${SUMMARY_SELECT} WHERE l.id = ? AND l.hidden = 0 AND l.lang = ?`, [nativeLang, Number(baseRow.base_id), row.lang]);
    if (base) formOf = { lexemeId: Number(base.id), lemma: base.lemma, romanization: base.romanization, gloss: base.gloss ?? base.gloss_en ?? null, label: baseRow.base_label };
  }
  const rootId = formOf ? formOf.lexemeId : id;
  // Wort mit eigener Bedeutung, das zusätzlich Form eines anderen ist: eigene Beugungen bleiben zusätzlich erhalten.
  const formOwn = !!formOf && Number(baseRow?.base_own) === 1;

  const [senses, examples, categories, audio, ipaRow, forms, relations, formRows] = await Promise.all([
    db.all<{ position: number; gloss_lang: string; gloss: string; source: string }>(
      "SELECT position, gloss_lang, gloss, source FROM senses WHERE lexeme_id = ? AND hidden = 0 ORDER BY (gloss_lang = ?) DESC, gloss_lang, position LIMIT 80",
      [id, nativeLang],
    ),
    db.all<{ text: string; romanization: string | null; furigana: string | null; translation: string | null; translation_lang: string | null; source: string }>(
      "SELECT text, romanization, furigana, translation, translation_lang, source FROM examples WHERE lexeme_id = ? AND hidden = 0 ORDER BY id LIMIT 200",
      [id],
    ),
    db.all<{ name: string; kind: string }>(
      `SELECT c.name, c.kind FROM lexeme_categories lc JOIN categories c ON c.id = lc.category_id
       WHERE lc.lexeme_id = ? ORDER BY c.kind, c.name`,
      [id],
    ),
    lexemeAudio(db, id),
    db.get<{ ipa: string | null; inflection: string | null }>("SELECT ipa, inflection FROM lexemes WHERE id = ?", [id]),
    db.all<{ form: string; tags: string }>(`SELECT form, tags FROM lexeme_inflections WHERE lexeme_id IN (${formOwn ? "?, ?" : "?"}) ORDER BY position, form LIMIT 200`, formOwn ? [rootId, id] : [rootId]),
    // Ziel über Sprache + Wortschlüssel auflösen (häufigstes sichtbares Lexem), damit es verlinkbar ist.
    db.all<{ kind: string; target_lemma: string; target_id: number | null }>(
      `SELECT r.kind, r.target_lemma,
              (SELECT l2.id FROM lexemes l2 WHERE l2.lang = l.lang AND l2.lemma_key = r.target_key AND l2.hidden = 0 AND l2.id <> l.id
               ORDER BY CASE WHEN l2.frequency_rank IS NULL THEN 1 ELSE 0 END, l2.frequency_rank, l2.id LIMIT 1) AS target_id
       FROM lexeme_relations r JOIN lexemes l ON l.id = r.lexeme_id
       WHERE r.lexeme_id = ? ORDER BY r.kind, r.target_lemma LIMIT 90`,
      [id],
    ),
    // Eigene Einträge, die Formen dieses Worts sind (کنم → کردن), häufigste zuerst.
    db.all<{ id: number; lemma: string; romanization: string | null; base_label: string | null }>(
      `SELECT id, lemma, romanization, base_label FROM lexemes WHERE base_id = ? AND hidden = 0 AND lang = ?
       ORDER BY frequency_rank IS NULL, frequency_rank, common DESC, lemma_key, id LIMIT 150`,
      [rootId, row.lang],
    ),
  ]);

  return {
    ...toSummary(row, nativeLang),
    senses: senses.map((s) => ({ position: Number(s.position), glossLang: s.gloss_lang, gloss: s.gloss, source: s.source })),
    examples: orderExamples(
      examples.map((e) => ({ text: e.text, ...(e.romanization ? { romanization: e.romanization } : {}), ...(e.furigana ? { furigana: e.furigana } : {}), translation: e.translation, translationLang: e.translation_lang, source: e.source })),
      row.lang as LangCode,
      nativeLang,
    ).slice(0, 30),
    categories,
    ipa: ipaRow?.ipa ?? null,
    inflection: ipaRow?.inflection ?? null,
    audio,
    forms: forms.filter((f, i) => formMatchesScript(row.lang, f.form) && forms.findIndex((g) => g.form === f.form && g.tags === f.tags) === i).map((f) => ({ form: f.form, tags: parseTags(f.tags) })),
    relations: relations.map((r) => ({ kind: r.kind, lemma: r.target_lemma, lexemeId: r.target_id === null ? null : Number(r.target_id) })),
    formOf,
    ...(formOwn ? { formOwn: true } : {}),
    formLexemes: formRows.filter((f) => formMatchesScript(row.lang, f.lemma)).map((f) => ({ lexemeId: Number(f.id), form: f.lemma, romanization: f.romanization, label: f.base_label })),
  };
}

export async function lexemeAudio(db: Db, id: number): Promise<AudioRecording[]> {
  const rows = await db.all<{ url: string; license: string | null; speaker: string | null; region: string | null; source: string }>(
    "SELECT url, license, speaker, region, source FROM lexeme_audio WHERE lexeme_id = ? AND status = 'approved' ORDER BY CASE WHEN user_id IS NULL THEN 0 ELSE 1 END, id LIMIT 5",
    [id],
  );
  return rows.map((r) => ({ url: r.url, license: r.license, speaker: r.speaker, region: r.region, source: r.source }));
}

export async function languageStats(db: Db): Promise<{ lang: string; lexemes: number; withCefr: number; withFrequency: number }[]> {
  const rows = await db.all<{ lang: string; lexemes: number; with_cefr: number; with_frequency: number }>(
    `SELECT lang, COUNT(*) AS lexemes, COUNT(cefr) AS with_cefr, COUNT(frequency_rank) AS with_frequency
     FROM lexemes WHERE hidden = 0 GROUP BY lang ORDER BY lang`,
  );
  return rows.map((r) => ({ lang: r.lang, lexemes: Number(r.lexemes), withCefr: Number(r.with_cefr), withFrequency: Number(r.with_frequency) }));
}
