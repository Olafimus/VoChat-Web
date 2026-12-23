import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import {
  CEFR_LEVELS,
  CEFR_OF_JLPT,
  LANG_CODES,
  lemmaKey,
  type CatalogCollection,
  type CatalogItem,
  type Cefr,
  type LangCode,
  type LevelCheck,
  type LexemeSummary,
  type RoadmapStation,
} from "@vochat/shared";
import type { Db, Param } from "./db/index.js";
import { browseLexemes, lexemesByIds, resolveWords } from "./dictionary.js";
import { parseStarterWord, ROADMAPS, STARTER_PATHS } from "./starter-paths.js";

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

function toCatalog(row: PublicRow, withItems: boolean): CatalogCollection {
  const avg = row.rating_avg === null ? null : Math.round(Number(row.rating_avg) * 10) / 10;
  return {
    id: row.id,
    kind: row.kind,
    mediaType: row.media_type,
    title: row.title,
    description: row.description,
    lang: row.lang,
    level: row.level,
    ownerName: row.owner_name,
    glossLang: collectionGlossLang(row),
    itemCount: Number(row.item_count),
    rating: { average: avg, count: Number(row.rating_count ?? 0) },
    ...(withItems && row.items ? { items: JSON.parse(row.items) as CatalogItem[] } : {}),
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
    `SELECT p.id, p.user_id, p.gloss_lang, p.kind, p.media_type, p.lang, p.level, p.title, p.description, p.owner_name, p.item_count,
            r.rating_avg, r.rating_count
     FROM public_collections p ${RATING_JOIN}
     ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
     ORDER BY ${order} LIMIT ?`,
    [...params, limit],
  );
  return rows.map((r) => toCatalog(r, false));
}

/** Öffentliche Sammlung mit Wortliste; die Bedeutungen kommen möglichst in `nativeLang` (siehe `localizeGlosses`). */
export async function getPublicCollection(db: Db, id: string, nativeLang: LangCode = "de"): Promise<CatalogCollection | null> {
  const row = await db.get<PublicRow>(
    `SELECT p.id, p.user_id, p.gloss_lang, p.kind, p.media_type, p.lang, p.level, p.title, p.description, p.owner_name, p.item_count, p.items,
            r.rating_avg, r.rating_count
     FROM public_collections p ${RATING_JOIN} WHERE p.id = ?`,
    [id],
  );
  if (!row) return null;
  const coll = toCatalog(row, true);
  if (coll.items) coll.items = await localizeGlosses(db, coll.items, coll.glossLang ?? null, nativeLang);
  return coll;
}

/**
 * Bedeutungen von Wortlisten in die Muttersprache bringen – für alle Listen mit kuratierten Bedeutungen
 * (öffentliche Sammlungen, Einstiegsschritte). Je Wort:
 * 1. Ist die kuratierte Bedeutung (Sprache: die am Wort, sonst `curatedLang`) in `nativeLang`, bleibt sie.
 * 2. Sonst gewinnt die Wörterbuch-Bedeutung in `nativeLang`, wenn das Wort verknüpft ist und eine sichtbare hat
 *    (gleiche Auswahl wie bei den Wort-Zusammenfassungen).
 * 3. Sonst bleibt die kuratierte Bedeutung mit ihrer eigenen Sprache (null, wenn unbekannt), damit die Oberfläche sie kennzeichnen kann.
 * Die Wörterbuch-Abfragen laufen gebündelt (je 500 Wörter eine), nicht je Wort.
 */
export async function localizeGlosses<T extends { lexemeId: number | null; gloss: string | null; glossLang?: string | null }>(
  db: Db,
  items: T[],
  curatedLang: string | null,
  nativeLang: LangCode,
): Promise<T[]> {
  const own = (i: T) => (i.gloss ? (i.glossLang ?? curatedLang) : null);
  const ids = [...new Set(items.filter((i) => i.lexemeId && own(i) !== nativeLang).map((i) => i.lexemeId!))];
  const dict = new Map<number, LexemeSummary>();
  for (let n = 0; n < ids.length; n += 500) for (const l of await lexemesByIds(db, ids.slice(n, n + 500), nativeLang)) dict.set(l.id, l);
  return items.map((i) => {
    const lang = own(i);
    if (lang === nativeLang) return { ...i, glossLang: lang };
    const hit = i.lexemeId ? dict.get(i.lexemeId) : undefined;
    if (hit?.gloss && hit.glossLang === nativeLang) return { ...i, gloss: hit.gloss, glossLang: nativeLang };
    return { ...i, glossLang: lang };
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

/**
 * Empfohlene Lernpfade je Sprache, aus dem Wörterbuch abgeleitet: ein Pfad je CEFR-Niveau
 * mit Daten, dazu „Top 500“ nach Häufigkeit. Berechnet, nicht gespeichert.
 */
export async function builtinPaths(db: Db, lang: LangCode): Promise<CatalogCollection[]> {
  // Kuratierte Einstiegsschritte zuerst – kleine Portionen statt gleich 300–500 Wörter.
  const starter: CatalogCollection[] = (STARTER_PATHS[lang] ?? []).map((s, i) => ({
    id: `builtin:${lang}:start${i + 1}`,
    kind: "path",
    mediaType: null,
    title: `Schritt ${i + 1}: ${s.title}`,
    description: s.description,
    lang,
    level: s.level,
    ownerName: "VoChat",
    itemCount: s.words.length,
    rating: { average: null, count: 0 },
    step: i + 1,
  }));
  const ranked = await db.get<{ n: number }>("SELECT COUNT(*) AS n FROM lexemes WHERE lang = ? AND hidden = 0 AND frequency_rank IS NOT NULL", [lang]);
  const levels = await db.all<{ cefr: string; n: number }>(
    "SELECT cefr, COUNT(*) AS n FROM lexemes WHERE lang = ? AND hidden = 0 AND cefr IS NOT NULL GROUP BY cefr ORDER BY cefr",
    [lang],
  );
  const paths: CatalogCollection[] = levels.map((l) => ({
    id: `builtin:${lang}:${l.cefr}`,
    kind: "path",
    mediaType: null,
    title: `${lang.toUpperCase()} ${l.cefr}: Grundwortschatz`,
    description: `Die häufigsten ${l.cefr}-Wörter (${Number(l.n)} verfügbar).`,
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
  title: `${lang.toUpperCase()}: Top 500 Wörter`,
  description: "Die 500 häufigsten Wörter nach Korpus-Frequenz – eher zum Nachschlagen als für den Einstieg.",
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
  const out: RoadmapStation[] = [];
  for (const s of spec) {
    if ("glyphs" in s) out.push({ kind: "glyphs", script: s.glyphs });
    else if ("words" in s) {
      const path = paths.find((p) => p.step === s.words);
      if (path) out.push({ kind: "words", path });
    } else {
      const c = await getPublicCollection(db, s.collection);
      if (c) out.push({ kind: "collection", collection: { ...c, items: undefined }, note: s.note });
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
      const resolved = await resolveWordsChunked(db, lang, words.map((w) => w.lemma), nativeLang);
      // Bedeutungen der Datei stehen in `file.glossLang`; in der Muttersprache kommen sie aus dem Wörterbuch (localizeGlosses).
      const fileLang = file.glossLang ?? null;
      const items = words.map((w) => {
        const hit = matchHit(resolved.get(lemmaKey(w.lemma)) ?? null, w, lang);
        return {
          lemma: w.lemma,
          lang,
          lexemeId: hit?.id ?? null,
          gloss: w.de || null,
          glossLang: w.de ? fileLang : null,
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
  for (const p of (await builtinPaths(db, lang)).filter((p) => p.step)) {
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
  levels: { id: string; label: string; words: string[] }[];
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
    levelFiles.set(lang, files);
  }
  return levelFiles.get(lang)!;
}

/** Einstiegsschritt mit Wörterbuch-Verknüpfung (nur bei eindeutiger Zuordnung). */
async function starterDetail(db: Db, base: CatalogCollection, nativeLang: LangCode): Promise<CatalogCollection | null> {
  const step = STARTER_PATHS[base.lang]?.[(base.step ?? 0) - 1];
  if (!step) return null;
  const words = step.words.map(parseStarterWord);
  const resolved = await resolveWords(db, base.lang, words.map((w) => w.lemma), nativeLang);
  // Kuratiert sind die Bedeutungen deutsch; für andere Muttersprachen kommt die Bedeutung aus dem Wörterbuch (localizeGlosses).
  const items = words.map((w) => {
    const hit = matchHit(resolved.get(lemmaKey(w.lemma)) ?? null, w, base.lang);
    return {
      lemma: w.lemma,
      lang: base.lang,
      lexemeId: hit?.id ?? null,
      gloss: w.de || null,
      glossLang: w.de ? "de" : null,
      pronunciation: w.reading ?? hit?.romanization ?? null,
      cefr: step.level,
      rank: hit?.frequencyRank ?? null,
    } satisfies CatalogItem;
  });
  return {
    ...base,
    glossLang: "de",
    // Übersetzung in der Muttersprache, wenn vorhanden (de, en); sonst Englisch.
    sentences: step.sentences.map(([text, de, en]) => ({
      text,
      translation: nativeLang === "de" ? de : en,
      translationLang: nativeLang === "de" ? "de" : "en",
    })),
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
