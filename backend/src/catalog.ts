import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import {
  CEFR_LEVELS,
  CEFR_OF_JLPT,
  LANG_CODES,
  lemmaKey,
  levelLabel,
  type CatalogCollection,
  type CatalogItem,
  type Cefr,
  type LangCode,
  type LevelCheck,
  type LexemeSummary,
  type LocalText,
  type RoadmapStation,
} from "@vochat/shared";
import type { Db, Param } from "./db/index.js";
import { browseLexemes, lexemesByIds, resolveWords } from "./dictionary.js";
import { LEVEL_PATHS, levelTitle, parseStarterWord, pathRomaji, ROADMAPS, STARTER_PATHS, type StarterEntry, type StarterSentence } from "./starter-paths.js";

/** Niveau-Listen (z. B. JLPT), eine Datei je Sprache: `<lang>.json`. */
const LEVELS_DIR = process.env.LEVELS_DIR ?? fileURLToPath(new URL("../reference/levels/", import.meta.url));

/** Konto der kuratierten Sammlungen (Seeds); ihre Bedeutungen sind deutsch, auch ohne Eintrag in `gloss_lang`. */
export const SYSTEM_USER_ID = "system-vochat";

interface PublicRow {
  id: string;
  user_id: string;
  gloss_lang: string | null;
  kind: "path" | "media";
  media_type: string | null;
  lang: LangCode;
  level: CatalogCollection["level"];
  title: string;
  description: string;
  owner_name: string;
  item_count: number;
  group_key?: string | null;
  texts?: string | null;
  items?: string;
  rating_avg: number | null;
  rating_count: number | null;
}

export interface CatalogFilter {
  owner?: string;
  kind?: "path" | "media";
  mediaType?: string;
  lang?: LangCode;
  q?: string;
}

const RATING_JOIN = `LEFT JOIN (
    SELECT collection_id, CAST(AVG(difficulty) AS DOUBLE PRECISION) AS rating_avg, COUNT(*) AS rating_count
    FROM ratings GROUP BY collection_id
  ) r ON r.collection_id = p.id`;

/** Sprache der Bedeutungen einer Sammlung: gespeichert, sonst Deutsch bei Systemsammlungen, sonst unbekannt. */
const collectionGlossLang = (row: Pick<PublicRow, "user_id" | "gloss_lang">): string | null =>
  row.gloss_lang ?? (row.user_id === SYSTEM_USER_ID ? "de" : null);

const PUBLIC_COLUMNS = `p.id, p.user_id, p.gloss_lang, p.kind, p.media_type, p.lang, p.level, p.title, p.description, p.owner_name, p.item_count,
            p.group_key, p.texts, p.items, r.rating_avg, r.rating_count`;

/** Vorkommende Niveaus einer Wortliste, leichtestes zuerst. */
const levelsOf = (items: { cefr: string | null }[]): Cefr[] => CEFR_LEVELS.filter((level) => items.some((i) => i.cefr === level));

function toCatalog(row: PublicRow, withItems: boolean): CatalogCollection {
  const avg = row.rating_avg === null ? null : Math.round(Number(row.rating_avg) * 10) / 10;
  const items = row.items ? (JSON.parse(row.items) as CatalogItem[]) : [];
  const texts = row.texts ? (JSON.parse(row.texts) as { title?: LocalText; description?: LocalText }) : null;
  const levels = levelsOf(items);
  return {
    id: row.id,
    kind: row.kind,
    mediaType: row.media_type,
    title: row.title,
    description: row.description,
    ...(texts?.title ? { titleText: texts.title } : {}),
    ...(texts?.description ? { descriptionText: texts.description } : {}),
    ...(row.group_key ? { group: row.group_key } : {}),
    ...(levels.length ? { levels } : {}),
    lang: row.lang,
    level: row.level,
    ownerName: row.owner_name,
    glossLang: collectionGlossLang(row),
    itemCount: Number(row.item_count),
    rating: { average: avg, count: Number(row.rating_count ?? 0) },
    ...(withItems ? (row.items ? { items } : {}) : { words: items.map((i) => i.lexemeId ?? i.lemma) }),
  };
}

/** Öffentliche Sammlungen, gefiltert, nach Neuheit oder Bewertung sortiert (ohne Wortlisten). */
export async function listPublicCollections(
  db: Db,
  filter: CatalogFilter,
  sort: "new" | "rating",
  limit: number,
): Promise<CatalogCollection[]> {
  const where: string[] = [];
  const params: Param[] = [];
  const add = (sql: string, value: Param) => {
    where.push(sql);
    params.push(value);
  };
  if (filter.kind) add("p.kind = ?", filter.kind);
  if (filter.mediaType) add("p.media_type = ?", filter.mediaType);
  if (filter.lang) add("p.lang = ?", filter.lang);
  if (filter.owner) add("p.user_id = ?", filter.owner);
  if (filter.q) {
    const key = lemmaKey(filter.q);
    where.push("p.title_key LIKE ?");
    params.push(`%${key.replace(/[%_]/g, "")}%`);
  }
  const order = sort === "rating" ? "COALESCE(r.rating_avg, 0) DESC, COALESCE(r.rating_count, 0) DESC, p.updated_at DESC" : "p.updated_at DESC";
  const rows = await db.all<PublicRow>(
    `SELECT ${PUBLIC_COLUMNS}
     FROM public_collections p ${RATING_JOIN}
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY ${order} LIMIT ?`,
    [...params, limit],
  );
  return rows.map((r) => toCatalog(r, false));
}

const publicRow = (db: Db, id: string) =>
  db.get<PublicRow>(`SELECT ${PUBLIC_COLUMNS} FROM public_collections p ${RATING_JOIN} WHERE p.id = ?`, [id]);

/** Öffentliche Sammlung mit Wortliste; die Bedeutungen kommen möglichst in `nativeLang` (siehe `localizeGlosses`). */
export async function getPublicCollection(db: Db, id: string, nativeLang: LangCode = "de"): Promise<CatalogCollection | null> {
  const row = await publicRow(db, id);
  if (!row) return null;
  const coll = toCatalog(row, true);
  if (coll.items) coll.items = await localizeGlosses(db, coll.items, coll.glossLang ?? null, nativeLang);
  return coll;
}

/**
 * Bedeutungen von Wortlisten in die Muttersprache bringen – für alle Listen mit kuratierten Bedeutungen
 * (öffentliche Sammlungen, Einstiegsschritte). Je Wort:
 * 1. Gibt es eine kuratierte Bedeutung in `nativeLang` (`glosses`, sonst `gloss` in der Sprache am Wort bzw. `curatedLang`), bleibt sie.
 * 2. Sonst gewinnt die Wörterbuch-Bedeutung in `nativeLang`, wenn das Wort verknüpft ist und eine sichtbare hat
 *    (gleiche Auswahl wie bei den Wort-Zusammenfassungen).
 * 3. Sonst bleibt die kuratierte Bedeutung – die englische aus `glosses`, sonst `gloss` – mit ihrer eigenen Sprache
 *    (null, wenn unbekannt), damit die Oberfläche sie kennzeichnen kann.
 * `glosses` steht nicht in der Antwort. Die Wörterbuch-Abfragen laufen gebündelt (je 500 Wörter eine), nicht je Wort.
 */
export async function localizeGlosses<T extends { lexemeId: number | null; gloss: string | null; glossLang?: string | null; glosses?: Partial<Record<string, string>> }>(
  db: Db,
  items: T[],
  curatedLang: string | null,
  nativeLang: LangCode,
): Promise<T[]> {
  const own = (i: T) => (i.gloss ? (i.glossLang ?? curatedLang) : null);
  const curated = (i: T) => !!i.glosses?.[nativeLang] || own(i) === nativeLang;
  const ids = [...new Set(items.filter((i) => i.lexemeId && !curated(i)).map((i) => i.lexemeId!))];
  const dict = new Map<number, LexemeSummary>();
  for (let n = 0; n < ids.length; n += 500) for (const l of await lexemesByIds(db, ids.slice(n, n + 500), nativeLang)) dict.set(l.id, l);
  return items.map((i) => {
    const { glosses, ...rest } = i;
    const out = rest as T;
    const native = glosses?.[nativeLang];
    if (native) return { ...out, gloss: native, glossLang: nativeLang };
    const lang = own(i);
    if (lang === nativeLang) return { ...out, glossLang: lang };
    const hit = i.lexemeId ? dict.get(i.lexemeId) : undefined;
    if (hit?.gloss && hit.glossLang === nativeLang) return { ...out, gloss: hit.gloss, glossLang: nativeLang };
    if (glosses?.en) return { ...out, gloss: glosses.en, glossLang: "en" };
    return { ...out, glossLang: lang };
  });
}

export async function upsertRating(db: Db, collectionId: string, userId: string, difficulty: number, now: number): Promise<boolean> {
  const exists = await db.get("SELECT 1 AS ok FROM public_collections WHERE id = ?", [collectionId]);
  if (!exists) return false;
  await db.run(
    `INSERT INTO ratings (collection_id, user_id, difficulty, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (collection_id, user_id) DO UPDATE SET difficulty = excluded.difficulty, created_at = excluded.created_at`,
    [collectionId, userId, difficulty, now],
  );
  return true;
}

export async function myRating(db: Db, collectionId: string, userId: string): Promise<number | null> {
  const row = await db.get<{ difficulty: number }>("SELECT difficulty FROM ratings WHERE collection_id = ? AND user_id = ?", [
    collectionId,
    userId,
  ]);
  return row ? Number(row.difficulty) : null;
}

/** Titel und Beschreibung eines berechneten Pfads: deutsch für alte Clients, dazu alle Sprachfassungen. */
const texts = (titleText: LocalText, descriptionText: LocalText) => ({ title: titleText.de, description: descriptionText.de, titleText, descriptionText });

/**
 * Empfohlene Lernpfade je Sprache: die kuratierten Einheiten, „Top 500“ nach Häufigkeit und – nur für Sprachen ohne
 * Stufen-Pfade – je CEFR-Niveau mit Daten ein Pfad aus dem Wörterbuch. Berechnet, nicht gespeichert.
 */
export async function builtinPaths(db: Db, lang: LangCode): Promise<CatalogCollection[]> {
  // Kuratierte Einstiegsschritte zuerst – kleine Portionen statt gleich 300–500 Wörter.
  const starter: CatalogCollection[] = (STARTER_PATHS[lang] ?? []).map((s, i) => ({
    id: `builtin:${lang}:start${i + 1}`,
    kind: "path",
    mediaType: null,
    ...texts(
      LEVEL_PATHS.has(lang)
        ? levelTitle(lang, s)
        : { de: `Schritt ${i + 1}: ${s.title.de}`, en: `Step ${i + 1}: ${s.title.en ?? s.title.de}`, fa: `گام ${i + 1}: ${s.title.fa ?? s.title.en ?? s.title.de}` },
      s.description,
    ),
    lang,
    level: s.level,
    ownerName: "VoChat",
    itemCount: s.words.length,
    rating: { average: null, count: 0 },
    step: i + 1,
    ...(s.grammar?.length ? { grammar: s.grammar } : {}),
  }));
  const ranked = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM lexemes WHERE lang = ? AND hidden = 0 AND frequency_rank IS NOT NULL", [lang]);
  // Stufen-Pfade decken die Niveaus schon ab; berechnete daneben wären doppelt.
  const levels = LEVEL_PATHS.has(lang)
    ? []
    : await db.all<{ cefr: string; n: number }>(
        "SELECT cefr, COUNT(*) AS n FROM lexemes WHERE lang = ? AND hidden = 0 AND cefr IS NOT NULL GROUP BY cefr ORDER BY cefr",
        [lang],
      );
  const code = lang.toUpperCase();
  const paths: CatalogCollection[] = levels.map((l) => ({
    id: `builtin:${lang}:${l.cefr}`,
    kind: "path",
    mediaType: null,
    ...texts(
      { de: `${code} ${l.cefr}: Grundwortschatz`, en: `${code} ${l.cefr}: Core vocabulary`, fa: `${code} ${l.cefr}: واژگان پایه` },
      {
        de: `Die häufigsten ${l.cefr}-Wörter (${Number(l.n)} verfügbar).`,
        en: `The most frequent ${l.cefr} words (${Number(l.n)} available).`,
        fa: `پرکاربردترین واژه‌های ${l.cefr} (${Number(l.n)} واژه موجود است).`,
      },
    ),
    lang,
    level: l.cefr as (typeof CEFR_LEVELS)[number],
    ownerName: "VoChat",
    itemCount: Math.min(300, Number(l.n)),
    rating: { average: null, count: 0 },
  }));
  // Ohne Häufigkeitsdaten wäre „Top 500“ nur alphabetisch – dann weglassen.
  if (Number(ranked?.n ?? 0) >= 100) paths.push(top500(lang));
  return [...starter, ...paths];
}

const top500 = (lang: LangCode): CatalogCollection => ({
  id: `builtin:${lang}:top500`,
  kind: "path",
  mediaType: null,
  ...texts(
    { de: `${lang.toUpperCase()}: Top 500 Wörter`, en: `${lang.toUpperCase()}: Top 500 words`, fa: `${lang.toUpperCase()}: ۵۰۰ واژهٔ پرکاربرد` },
    {
      de: "Die 500 häufigsten Wörter nach Korpus-Frequenz – eher zum Nachschlagen als für den Einstieg.",
      en: "The 500 most frequent words by corpus frequency – more for looking things up than for getting started.",
      fa: "۵۰۰ واژهٔ پرکاربرد بر اساس بسامد در متن‌ها – بیشتر برای مراجعه، نه برای شروع.",
    },
  ),
  lang,
  level: null,
  ownerName: "VoChat",
  itemCount: 500,
  rating: { average: null, count: 0 },
});

/** Empfohlener Lernpfad einer Sprache; Sammlungen, die es (noch) nicht gibt, werden übersprungen. */
export async function roadmap(db: Db, lang: LangCode): Promise<RoadmapStation[]> {
  const spec = ROADMAPS[lang];
  const paths = await builtinPaths(db, lang);
  if (!spec) return paths.filter((p) => p.step).map((path) => ({ kind: "words", path }));
  const byStep = new Map(paths.flatMap((p) => (p.step ? [[p.step, p] as const] : [])));
  const out: RoadmapStation[] = [];
  for (const s of spec) {
    if ("glyphs" in s) out.push({ kind: "glyphs", script: s.glyphs, ...(s.cat ? { cat: s.cat } : {}) });
    else if ("words" in s) {
      const path = byStep.get(s.words);
      const lemmas = LEVEL_PATHS.has(lang) ? STARTER_PATHS[lang]![s.words - 1]!.words.map((w) => parseStarterWord(w).lemma) : undefined;
      if (path) out.push({ kind: "words", path, ...(lemmas ? { lemmas } : {}) });
    } else {
      // Nur die Kopfdaten: Die Wortliste lädt erst, wer die Sammlung öffnet.
      const row = await publicRow(db, s.collection);
      if (row) out.push({ kind: "collection", collection: toCatalog(row, false), note: s.note, ...(s.noteText ? { noteText: s.noteText } : {}) });
    }
  }
  return out;
}

/**
 * Referenzlisten für „Lernstand prüfen“: CEFR-Niveaus aus dem Wörterbuch, eine optionale
 * Niveau-Datei (z. B. JLPT N5–N1, `reference/levels/<lang>.json`) und die Einstiegsschritte.
 */
export async function levelChecks(db: Db, lang: LangCode, nativeLang: LangCode): Promise<LevelCheck[]> {
  const out: LevelCheck[] = [];
  const files = loadLevelFiles(lang);
  for (const [fileIndex, file] of files.entries()) {
    for (const [i, level] of file.levels.entries()) {
      const words = level.words.map(parseStarterWord);
      // Stufe → internes Niveau (JLPT N5 → A1 …), damit übernommene Wörter zum Ziel-Niveau passen.
      const jlpt = /^jlpt-(n\d)$/i.exec(level.id)?.[1]?.toUpperCase();
      const named = /^cefr-([abc][12])$/i.exec(level.id)?.[1]?.toUpperCase() as Cefr | undefined;
      const cefr = jlpt ? (CEFR_OF_JLPT[jlpt] ?? null) : (named ?? null);
      const link = await linkWords(db, lang, words, nativeLang);
      // Bedeutungen der Datei stehen in `file.glossLang`; in der Muttersprache kommen sie aus dem Wörterbuch (localizeGlosses).
      const fileLang = file.glossLang ?? null;
      const items = words.map((w) => {
        const hit = link(w);
        return {
          lemma: w.lemma,
          lang,
          lexemeId: hit?.id ?? null,
          ...curatedGloss(w, fileLang),
          pronunciation: w.reading ?? hit?.romanization ?? null,
          cefr: cefr ?? hit?.cefr ?? null,
        } satisfies CatalogItem;
      });
      out.push({
        id: `file:${fileIndex}:${level.id}`,
        label: level.label,
        order: (cefr ? CEFR_LEVELS.indexOf(cefr) : 50) * 10 + i,
        description: file.source,
        estimated: !!file.estimated,
        nonCommercial: !!file.nonCommercial,
        items: await localizeGlosses(db, items, fileLang, nativeLang),
      });
    }
  }
  // Geschätzte Wörterbuch-Niveaus nur, wenn es keine echte Referenzliste gibt.
  const levels = files.length
    ? []
    : await db.all<{ cefr: string }>("SELECT DISTINCT cefr FROM lexemes WHERE lang = ? AND hidden = 0 AND cefr IS NOT NULL ORDER BY cefr", [lang]);
  for (const { cefr } of levels) {
    const { items: rows } = await browseLexemes(db, { lang, nativeLang, cefr: cefr as (typeof CEFR_LEVELS)[number], limit: 5000, offset: 0 });
    const seen = new Set<string>();
    const items = rows.filter((r) => !seen.has(lemmaKey(r.lemma)) && seen.add(lemmaKey(r.lemma)));
    out.push({
      id: `cefr:${cefr}`,
      label: `Niveau ${cefr}`,
      order: 100 + CEFR_LEVELS.indexOf(cefr as (typeof CEFR_LEVELS)[number]),
      description: "Wörter dieses Niveaus laut Wörterbuch (geschätzt)",
      items: items.map((r) => ({ lemma: r.lemma, lang, lexemeId: r.id, gloss: r.gloss, glossLang: r.glossLang, pronunciation: r.romanization, cefr: r.cefr, rank: r.frequencyRank })),
    });
  }
  // Niveau-Pfade stecken schon als ganze Stufen in der Liste.
  for (const p of LEVEL_PATHS.has(lang) ? [] : (await builtinPaths(db, lang)).filter((p) => p.step)) {
    const d = await starterDetail(db, p, nativeLang);
    if (d?.items) out.push({ id: `start:${p.step}`, label: `Einstieg ${p.step}`, order: 200 + p.step!, description: p.title, items: d.items });
  }
  return out.sort((a, b) => a.order - b.order);
}

async function resolveWordsChunked(db: Db, lang: LangCode, words: string[], nativeLang: LangCode) {
  const out = new Map<string, LexemeSummary>();
  for (let i = 0; i < words.length; i += 500) for (const [k, v] of await resolveWords(db, lang, words.slice(i, i + 500), nativeLang)) out.set(k, v);
  return out;
}

type CuratedWord = ReturnType<typeof parseStarterWord>;

/** Kuratierte Bedeutung eines Pfadworts: deutsch (bzw. in der Sprache der Niveau-Datei), sonst englisch; dazu alle Fassungen. */
function curatedGloss(w: CuratedWord, fileLang: string | null): Pick<CatalogItem, "gloss" | "glossLang" | "glosses"> {
  const gloss = w.de || w.glosses.en || null;
  return { gloss, glossLang: !gloss ? null : w.de ? fileLang : "en", ...(Object.keys(w.glosses).some((l) => l !== "de") ? { glosses: w.glosses } : {}) };
}

/** Kuratierte Wörter mit dem Wörterbuch verknüpfen. */
async function linkWords(db: Db, lang: LangCode, words: CuratedWord[], nativeLang: LangCode): Promise<(w: CuratedWord) => LexemeSummary | null> {
  if (LEVEL_PATHS.has(lang)) {
    const own = await ownEntries(db, lang, words, nativeLang);
    return (w) => own.get(w.lemma) ?? null;
  }
  const resolved = await resolveWordsChunked(db, lang, words.map((w) => w.lemma), nativeLang);
  return (w) => matchHit(resolved.get(lemmaKey(w.lemma)) ?? null, w, lang);
}

/** Umschriften vergleichbar machen (dour/dowr, â/ā, doppelte Konsonanten). */
export const romKey = (s: string) => s.toLowerCase().replace(/â/g, "ā").replace(/o[uw]/g, "ow").replace(/[^a-zāčšž]/g, "").replace(/(.)\1/g, "$1");
const glossWords = (s: string) => new Set(s.toLowerCase().replace(/\([^)]*\)/g, "").split(/[^a-zäöüß]+/).filter((x) => x.length > 1 && !/^(sich|sein|zu|der|die|das|ein|eine|von|gesprochen|für)$/.test(x)));

/**
 * Gleich geschriebene Einträge eines Grundworts. Die Texterkennung würde hier manches als Verbform lesen (مرد „starb“
 * statt „Mann“). Bei mehreren entscheiden Bedeutung, Umschrift und Wortart.
 */
export async function ownEntries(db: Db, lang: LangCode, words: CuratedWord[], nativeLang: LangCode): Promise<Map<string, LexemeSummary>> {
  type Row = { id: number; lemma: string; lemma_key: string; pos: string; romanization: string | null; base_id: number | null; base_own: number; glosses: string | null };
  const keys = [...new Set(words.map((w) => lemmaKey(w.lemma)))];
  const byKey = new Map<string, Row[]>();
  for (let i = 0; i < keys.length; i += 500) {
    const chunk = keys.slice(i, i + 500);
    const marks = chunk.map(() => "?").join(", ");
    const rows = await db.all<Omit<Row, "glosses">>(
      `SELECT id, lemma, lemma_key, pos, romanization, base_id, base_own FROM lexemes WHERE lang = ? AND hidden = 0 AND lemma_key IN (${marks})`,
      [lang, ...chunk],
    );
    const senses = await db.all<{ lexeme_id: number; gloss: string }>(
      `SELECT s.lexeme_id, s.gloss FROM senses s JOIN lexemes l ON l.id = s.lexeme_id
       WHERE l.lang = ? AND l.hidden = 0 AND l.lemma_key IN (${marks}) AND s.hidden = 0 AND s.gloss_lang = 'de'`,
      [lang, ...chunk],
    );
    const glosses = new Map<number, string>();
    for (const g of senses) glosses.set(Number(g.lexeme_id), `${glosses.get(Number(g.lexeme_id)) ?? ""} ${g.gloss}`);
    for (const r of rows) byKey.set(r.lemma_key, [...(byKey.get(r.lemma_key) ?? []), { ...r, id: Number(r.id), glosses: glosses.get(Number(r.id)) ?? null }]);
  }
  const best = new Map<string, number>();
  for (const w of words) {
    const want = glossWords(w.de);
    // Kana lassen sich nicht wie Umschriften vereinfachen: Japanisch vergleicht die Lesung genau.
    const sameReading = (r: Row) => !!w.reading && !!r.romanization && (lang === "ja" ? r.romanization === w.reading : romKey(r.romanization) === romKey(w.reading));
    const overlaps = (r: Row) => [...glossWords(r.glosses ?? "")].some((x) => want.has(x));
    const score = (r: Row) =>
      (overlaps(r) ? 4 : 0) +
      (sameReading(r) ? 2 : 0) +
      // Mit Wortart hat ein Eintrag Formen und Beispiele: bei gleicher Lesung auch dem leeren mit passender Bedeutung vorziehen.
      (r.pos && r.pos !== "name" && r.pos !== "classifier" ? (sameReading(r) ? 5 : 2) : 0) +
      // Großgeschriebene Bedeutung: Substantiv (تار „Tar“ statt تار „dunkel“).
      (r.pos && w.de && /^[A-ZÄÖÜ]/.test(w.de) === (r.pos === "noun") ? 1 : 0) +
      // Pfade nennen die Wortart; im Deutschen trennt auch die Großschreibung (Essen/essen).
      (w.pos && r.pos === w.pos ? 6 : 0) +
      (w.pos && r.lemma === w.lemma ? 3 : 0) +
      // Verben haben ihre Beugungstabelle nur am Eintrag mit Wortart.
      (r.pos === "verb" && /[دت]ن$/.test(w.lemma) ? 4 : 0) +
      (r.glosses ? 1 : 0) -
      (r.base_id !== null && !Number(r.base_own) ? 5 : 0);
    // Ein Eigenname mit anderer Lesung und Bedeutung ist ein anderes Wort (به‌روز „aktuell“ / بهروز „Behruz“).
    const top = (byKey.get(lemmaKey(w.lemma)) ?? [])
      .filter((r) => r.pos !== "name" || w.pos === "proper noun" || sameReading(r) || overlaps(r))
      // Japanisch: Ein Eintrag mit anderer Lesung ist ein anderes Wort.
      .filter((r) => lang !== "ja" || !w.reading || !r.romanization || sameReading(r)).map((r) => [score(r), r.id] as const).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0];
    // Unter 1 nur Einträge ohne Bedeutung oder reine Verweise: lieber keine Verknüpfung.
    if (top && top[0] >= 1) best.set(w.lemma, top[1]);
  }
  const ids = [...new Set(best.values())];
  const byId = new Map<number, LexemeSummary>();
  for (let i = 0; i < ids.length; i += 500) for (const l of await lexemesByIds(db, ids.slice(i, i + 500), nativeLang)) byId.set(l.id, l);
  return new Map([...best].flatMap(([lemma, id]) => (byId.has(id) ? [[lemma, byId.get(id)!] as const] : [])));
}

/** Nur verknüpfen, wenn es wirklich dasselbe Wort ist (nicht über eine gebeugte Form oder ein gleich
 *  geschriebenes Wort mit anderer Lesung) – sonst kämen später falsche Korrekturen an Karten. */
function matchHit(hit: LexemeSummary | null, w: { lemma: string; reading: string | null }, lang: LangCode): LexemeSummary | null {
  if (!hit || lemmaKey(hit.lemma) !== lemmaKey(w.lemma)) return null;
  if (lang === "ja" && w.reading && hit.romanization && hit.romanization !== w.reading) return null;
  return hit;
}

interface LevelFile {
  source: string;
  /** Stufen nur geschätzt (z. B. nach Häufigkeit). */
  estimated?: boolean;
  /** Lizenz erlaubt nur nicht-kommerzielle Nutzung (Datei `<lang>.nc.json`). */
  nonCommercial?: boolean;
  /** Sprache der Bedeutungen in `words` (fehlt, wenn die Datei keine enthält). */
  glossLang?: string;
  levels: { id: string; label: string; words: StarterEntry[] }[];
}
const levelFiles = new Map<string, LevelFile[]>();
/** `<lang>.json` (offen) und `<lang>.nc.json` (nur nicht-kommerziell; abschaltbar mit LEVELS_NONCOMMERCIAL=off). */
function loadLevelFiles(lang: LangCode): LevelFile[] {
  if (!levelFiles.has(lang)) {
    const names = [`${lang}.json`, ...(process.env.LEVELS_NONCOMMERCIAL === "off" ? [] : [`${lang}.nc.json`])];
    const files: LevelFile[] = [];
    for (const name of names) {
      try {
        files.push(JSON.parse(readFileSync(join(LEVELS_DIR, name), "utf8")) as LevelFile);
      } catch {
        // Datei fehlt – dann eben nicht
      }
    }
    if (LEVEL_PATHS.has(lang)) files.splice(0, files.length, ...withPathLevels(lang, files));
    levelFiles.set(lang, files);
  }
  return levelFiles.get(lang)!;
}

/** Alles, was der Katalog einer Sprache aus Dateien und Code bezieht (einmal beim Start gelesen). */
export const staticCatalogSource = (lang: LangCode): string => JSON.stringify([STARTER_PATHS[lang] ?? null, ROADMAPS[lang] ?? null, loadLevelFiles(lang)]);

/** Niveau einer Liste aus ihrer ID (`jlpt-n5`, `cefr-a1`). */
function levelOfList(id: string): Cefr | null {
  const jlpt = /^jlpt-(n\d)$/i.exec(id)?.[1]?.toUpperCase();
  if (jlpt) return CEFR_OF_JLPT[jlpt] ?? null;
  return (/^cefr-([abc][12])$/i.exec(id)?.[1]?.toUpperCase() as Cefr | undefined) ?? null;
}

/**
 * Niveau-Listen aus den Lernpfaden: Wer alle Einheiten einer Stufe kann, hat auch die Stufe geschafft.
 * Stufen, die der Pfad nicht hat (z. B. N1, C2), kommen weiter aus den Niveau-Dateien.
 */
function withPathLevels(lang: LangCode, files: LevelFile[]): LevelFile[] {
  const steps = STARTER_PATHS[lang] ?? [];
  const covered = [...new Set(steps.map((s) => s.level))];
  const basis = files[0];
  const own: LevelFile = {
    source: `Zusammengestellt von VoChat, Stufen geschätzt.${basis ? ` Grundlage: ${basis.source}` : ""}`,
    estimated: true,
    glossLang: "de",
    levels: covered.map((level) => ({
      id: `cefr-${level.toLowerCase()}`,
      label: lang === "ja" ? `JLPT ${levelLabel(lang, level)} (geschätzt)` : `Niveau ${level} (geschätzt)`,
      words: steps.filter((s) => s.level === level).flatMap((s) => s.words),
    })),
  };
  const rest = files.map((f) => ({ ...f, levels: f.levels.filter((l) => !covered.includes(levelOfList(l.id)!)) })).filter((f) => f.levels.length);
  return [own, ...rest];
}

/** Übersetzung in der Muttersprache, wenn vorhanden; sonst Englisch, sonst Deutsch. */
function sentence(s: StarterSentence, nativeLang: LangCode) {
  const lang = ([nativeLang, "en", "de"] as ("de" | "en" | "fa")[]).find((l) => s[l]);
  const [romanization, furigana] = pathRomaji()[s.text] ?? [];
  return { text: s.text, ...(romanization ? { romanization } : {}), ...(furigana ? { furigana } : {}), translation: lang ? s[lang]! : "", translationLang: lang ?? nativeLang };
}

/** Einstiegsschritt mit Wörterbuch-Verknüpfung (nur bei eindeutiger Zuordnung). */
async function starterDetail(db: Db, base: CatalogCollection, nativeLang: LangCode): Promise<CatalogCollection | null> {
  const step = STARTER_PATHS[base.lang]?.[(base.step ?? 0) - 1];
  if (!step) return null;
  const words = step.words.map(parseStarterWord);
  const link = await linkWords(db, base.lang, words, nativeLang);
  // Fehlt die kuratierte Bedeutung in der Muttersprache, kommt sie aus dem Wörterbuch (localizeGlosses).
  const items = words.map((w) => {
    const hit = link(w);
    return {
      lemma: w.lemma,
      lang: base.lang,
      lexemeId: hit?.id ?? null,
      ...curatedGloss(w, "de"),
      pronunciation: w.reading ?? hit?.romanization ?? null,
      cefr: step.level,
      rank: hit?.frequencyRank ?? null,
    } satisfies CatalogItem;
  });
  return {
    ...base,
    // Deutsch lernen: kuratiert sind Englisch und Persisch.
    glossLang: base.lang === "de" ? "en" : "de",
    sentences: step.sentences.map((s) => sentence(s, nativeLang)),
    items: await localizeGlosses(db, items, "de", nativeLang),
  };
}

export async function builtinPathDetail(db: Db, id: string, nativeLang: LangCode): Promise<CatalogCollection | null> {
  const [prefix, lang, level] = id.split(":");
  if (prefix !== "builtin" || !LANG_CODES.includes(lang as LangCode)) return null;
  if (/^start\d+$/.test(level ?? "")) {
    const base = (await builtinPaths(db, lang as LangCode)).find((p) => p.id === id);
    return base ? starterDetail(db, base, nativeLang) : null;
  }
  const isTop = level === "top500";
  if (!isTop && !(CEFR_LEVELS as readonly string[]).includes(level)) return null;
  // Direkte Links auf „Top 500“ funktionieren auch, wenn der Pfad mangels Häufigkeitsdaten nicht gelistet ist.
  const base = isTop ? top500(lang as LangCode) : (await builtinPaths(db, lang as LangCode)).find((p) => p.id === id);
  if (!base) return null;
  const want = isTop ? 500 : 300;
  const { items: fetched } = await browseLexemes(db, {
    lang: lang as LangCode,
    nativeLang,
    cefr: isTop ? undefined : (level as (typeof CEFR_LEVELS)[number]),
    limit: want * 2,
    offset: 0,
  });
  // Gleiches Wort mit mehreren Wortarten (z. B. „acuerdo“) nur einmal – das häufigste, bevorzugt mit Bedeutung.
  const seen = new Map<string, (typeof fetched)[number]>();
  for (const r of fetched) {
    const key = lemmaKey(r.lemma);
    const prev = seen.get(key);
    if (!prev || (!prev.gloss && r.gloss)) seen.set(key, r);
  }
  const rows = [...seen.values()].slice(0, want);
  return {
    ...base,
    items: rows.map((r) => ({ lemma: r.lemma, lang: r.lang, lexemeId: r.id, gloss: r.gloss, glossLang: r.glossLang, pronunciation: r.romanization, cefr: r.cefr, rank: r.frequencyRank })),
  };
}
