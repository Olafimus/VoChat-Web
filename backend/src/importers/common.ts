import { LANG_CODES, lemmaKey, serializeTags, type LangCode, type RelationKind } from "@vochat/shared";
import type { Db, Param } from "../db/index.js";

export const isKnownLang = (value: string): value is LangCode => (LANG_CODES as string[]).includes(value);

/** Alle Zeilen einer Quelle vorher entfernen, damit ein erneuter Import idempotent ist. */
export async function clearSource(db: Db, source: string): Promise<void> {
  await db.run("DELETE FROM senses WHERE source = ?", [source]);
  await db.run("DELETE FROM examples WHERE source = ?", [source]);
  await db.run("DELETE FROM lexeme_audio WHERE source = ?", [source]);
  await db.run("DELETE FROM lexeme_inflections WHERE source = ?", [source]);
  await db.run("DELETE FROM lexeme_relations WHERE source = ?", [source]);
  await db.run("DELETE FROM lexeme_categories WHERE category_id IN (SELECT id FROM categories WHERE kind = ?)", [source]);
}

/**
 * Liefert die Lexem-ID für (Sprache, Lemma, Wortart). Gibt es noch kein Lexem mit dieser
 * Wortart, übernimmt ein Lexem ohne Wortart mit gleichem Wortschlüssel (z. B. aus der
 * Häufigkeitsliste) den Eintrag – so entstehen keine Duplikate wie "haus" neben "Haus".
 */
export async function upsertLexeme(db: Db, lang: string, lemma: string, pos: string): Promise<number> {
  return (await upsertLexemeInfo(db, lang, lemma, pos)).id;
}

/** Wie upsertLexeme, meldet zusätzlich, ob das Lexem neu angelegt wurde. */
export async function upsertLexemeInfo(db: Db, lang: string, lemma: string, pos: string): Promise<{ id: number; created: boolean }> {
  const exact = await db.get<{ id: number }>("SELECT id FROM lexemes WHERE lang = ? AND lemma = ? AND pos = ?", [lang, lemma, pos]);
  if (exact) return { id: Number(exact.id), created: false };
  const key = lemmaKey(lemma);

  if (pos !== "") {
    const bare = await db.get<{ id: number }>("SELECT id FROM lexemes WHERE lang = ? AND pos = '' AND hidden = 0 AND lemma_key = ? ORDER BY id LIMIT 1", [
      lang,
      key,
    ]);
    if (bare) {
      await db.run("UPDATE lexemes SET lemma = ?, pos = ? WHERE id = ?", [lemma, pos, bare.id]);
      return { id: Number(bare.id), created: false };
    }
  }

  const inserted = await db.get<{ id: number }>("INSERT INTO lexemes (lang, lemma, lemma_key, pos) VALUES (?, ?, ?, ?) RETURNING id", [
    lang,
    lemma,
    key,
    pos,
  ]);
  return { id: Number(inserted!.id), created: true };
}

export async function addForm(db: Db, lexemeId: number, lang: string, form: string): Promise<void> {
  const key = lemmaKey(form);
  if (!key) return;
  await db.run("INSERT INTO lexeme_forms (lexeme_id, lang, form_key) VALUES (?, ?, ?) ON CONFLICT DO NOTHING", [lexemeId, lang, key]);
}

/**
 * Gebeugte Form mit grammatischen Tags: lesbar für die Anzeige und als Wortschlüssel für die Suche
 * (so findet „sah“ weiterhin „sehen“). Tags vorher mit normalizeFormTags/parseShortTags vereinheitlichen.
 */
/** Schrift, in der Formen einer Sprache stehen müssen (Quellen mischen Umschriften und fremde Schriften unter). */
const SCRIPT: Record<string, RegExp> = {
  fa: /\p{Script=Arabic}/u,
  ja: /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u,
  de: /\p{Script=Latin}/u,
  en: /\p{Script=Latin}/u,
  es: /\p{Script=Latin}/u,
};
export const formMatchesScript = (lang: string, form: string): boolean => !SCRIPT[lang] || SCRIPT[lang].test(form);

export async function addInflection(db: Db, lexemeId: number, lang: string, form: string, tags: readonly string[], position: number, source: string): Promise<void> {
  const text = form.replace(/\s+/g, " ").trim();
  if (!text || text.length > 200 || !formMatchesScript(lang, text)) return;
  await addForm(db, lexemeId, lang, text);
  await db.run(
    "INSERT INTO lexeme_inflections (lexeme_id, form, tags, position, source) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    [lexemeId, text, serializeTags(tags), position, source],
  );
}

/** Wortbeziehung; das Ziel wird über seinen Wortschlüssel gefunden (gleiche Sprache). */
export async function addRelation(db: Db, lexemeId: number, kind: RelationKind, target: string, source: string): Promise<void> {
  const lemma = target.replace(/\s+/g, " ").trim();
  const key = lemmaKey(lemma);
  if (!key || lemma.length > 200) return;
  await db.run(
    "INSERT INTO lexeme_relations (lexeme_id, kind, target_lemma, target_key, source) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
    [lexemeId, kind, lemma, key, source],
  );
}

/**
 * Bedeutung eines Lexems in einer Sprache (Sprachpaar Lexem-Sprache -> glossLang). Eine sichtbare Bedeutung
 * mit gleichem Text (ohne Beachtung der Groß-/Kleinschreibung) wird nicht doppelt angelegt; dann kommt die
 * vorhandene zurück. Rückgabe: ID der Bedeutung (null bei leerem Text).
 */
export async function addSense(db: Db, lexemeId: number, glossLang: string, gloss: string, source: string): Promise<number | null> {
  const text = gloss.replace(/\s+/g, " ").trim();
  if (!text) return null;
  const rows = await db.all<{ id: number; position: number; gloss: string; hidden: number }>(
    "SELECT id, position, gloss, hidden FROM senses WHERE lexeme_id = ? AND gloss_lang = ?",
    [lexemeId, glossLang],
  );
  const lower = text.toLowerCase();
  const same = rows.find((r) => Number(r.hidden) === 0 && r.gloss.toLowerCase() === lower);
  if (same) return Number(same.id);
  const position = rows.reduce((max, r) => Math.max(max, Number(r.position)), -1) + 1;
  const inserted = await db.get<{ id: number }>(
    "INSERT INTO senses (lexeme_id, position, gloss_lang, gloss, source) VALUES (?, ?, ?, ?, ?) RETURNING id",
    [lexemeId, position, glossLang, text, source],
  );
  return Number(inserted!.id);
}

export async function addExample(
  db: Db,
  lexemeId: number,
  text: string,
  translation: string | null,
  translationLang: string | null,
  source: string,
): Promise<void> {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return;
  await db.run("INSERT INTO examples (lexeme_id, text, translation, translation_lang, source) VALUES (?, ?, ?, ?, ?)", [
    lexemeId,
    t,
    translation?.trim() || null,
    translationLang,
    source,
  ]);
}

export async function addCategory(db: Db, lexemeId: number, name: string, kind: string): Promise<void> {
  await db.run("INSERT INTO categories (name, kind) VALUES (?, ?) ON CONFLICT (name, kind) DO NOTHING", [name, kind]);
  const cat = await db.get<{ id: number }>("SELECT id FROM categories WHERE name = ? AND kind = ?", [name, kind]);
  await db.run("INSERT INTO lexeme_categories (lexeme_id, category_id) VALUES (?, ?) ON CONFLICT DO NOTHING", [lexemeId, cat!.id]);
}

export async function recordRun(db: Db, source: string, lang: string | null, file: string, rows: number): Promise<void> {
  await db.run("INSERT INTO import_runs (source, lang, file, rows, imported_at) VALUES (?, ?, ?, ?, ?)", [source, lang, file, rows, Date.now()]);
}

/** Minimaler CSV-Parser (RFC 4180, mit Anführungszeichen). */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      if (row.some((f) => f !== "")) rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  if (field !== "" || row.length > 0) {
    row.push(field);
    if (row.some((f) => f !== "")) rows.push(row);
  }
  return rows;
}

/** Verweis auf eine Aussprache-Aufnahme (nur URL + Lizenz, keine Datei). */
export async function addAudio(
  db: Db,
  lexemeId: number,
  a: { url: string; source: string; license?: string | null; speaker?: string | null; region?: string | null },
): Promise<void> {
  if (!/^https:\/\//.test(a.url)) return;
  await db.run(
    `INSERT INTO lexeme_audio (lexeme_id, url, source, license, speaker, region, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT (lexeme_id, url) DO NOTHING`,
    [lexemeId, a.url, a.source, a.license ?? null, a.speaker ?? null, a.region ?? null, Date.now()],
  );
}

/** Viele Zeilen in Bündeln einfügen: `into` ist „tabelle (spalten…)“. Vorhandene Zeilen (eindeutige Schlüssel) bleiben. */
export async function insertMany(db: Db, into: string, rows: Param[][]): Promise<void> {
  if (rows.length === 0) return;
  const size = Math.floor(900 / rows[0].length);
  const marks = `(${rows[0].map(() => "?").join(", ")})`;
  for (let i = 0; i < rows.length; i += size) {
    const part = rows.slice(i, i + size);
    await db.run(`INSERT INTO ${into} VALUES ${Array(part.length).fill(marks).join(", ")} ON CONFLICT DO NOTHING`, part.flat());
  }
}

/** Zeilen einer Quelle entfernen (vor einem erneuten Import) – außer an Wörtern, an denen Menschen gearbeitet haben. */
export async function clearSourceUnlessHuman(db: Db, table: "senses" | "examples" | "lexeme_inflections", source: string, human: ReadonlySet<number>): Promise<void> {
  const rows = await db.all<{ id: number }>(`SELECT DISTINCT lexeme_id AS id FROM ${table} WHERE source = ?`, [source]);
  const ids = rows.map((r) => Number(r.id)).filter((id) => !human.has(id));
  for (let i = 0; i < ids.length; i += 500) {
    const part = ids.slice(i, i + 500);
    await db.run(`DELETE FROM ${table} WHERE source = ? AND lexeme_id IN (${part.map(() => "?").join(", ")})`, [source, ...part]);
  }
}
