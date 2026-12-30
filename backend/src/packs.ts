/**
 * Wörterbuch-Pakete zum Offline-Laden (Vertrag: packages/shared/src/packs.ts).
 *
 * `publishDictionary` vergleicht je Stammwort einen Hash über alles, was im Paket stehen kann, und zählt die Version
 * der Sprache nur hoch, wenn sich etwas geändert hat. Die Reihenfolge der Wörter wird je Version festgehalten, damit
 * die nacheinander gebauten Teile lückenlos und überschneidungsfrei zusammenpassen. Teile werden beim ersten Abruf
 * gebaut, gzip-komprimiert und auf Platte (oder im Speicher) zwischengespeichert.
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { gzip as gzipCallback } from "node:zlib";
import {
  isLangCode,
  LANG_CODES,
  lemmaKey,
  PACK_FORMAT,
  PACK_PART_SIZE,
  type CatalogCollection,
  type LangCode,
  type PackCatalog,
  type PackChanges,
  type PackForm,
  type PackInfo,
  type PackPart,
  type PackWord,
} from "@vochat/shared";
import { builtinPathDetail, builtinPaths, getPublicCollection, levelChecks, listPublicCollections, roadmap, staticCatalogSource, SYSTEM_USER_ID } from "./catalog.js";
import type { Db, Param } from "./db/index.js";
import { formMatchesScript } from "./importers/common.js";

const gzip = promisify(gzipCallback);

export const DEFAULT_PACK_CACHE_DIR = fileURLToPath(new URL("../data/cache/packs", import.meta.url));

const MAX_GLOSSES = 4;
const MAX_FORMS = 120;
/** Ab diesem Anteil geänderter Wörter lohnt das Delta nicht mehr. */
const FULL_RELOAD_SHARE = 0.2;
const CHUNK = 5000;

const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

function* chunks<T>(list: T[], size = CHUNK): Generator<T[]> {
  for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size);
}

/* ---------- Wörter lesen ---------- */

/** Alles, was zu einem Wort in irgendeinem Paket stehen kann (Bedeutungen aller Sprachen). */
interface RawWord {
  id: number;
  lemma: string;
  pos: string | null;
  gender: string | null;
  cefr: string | null;
  rank: number | null;
  romanization: string | null;
  common: 0 | 1;
  glosses: Partial<Record<string, string[]>>;
  spellings: string[];
  forms: PackForm[];
}

/** Sichtbare Wörter zu den IDs, mengenweise (je Tabelle eine Abfrage). */
async function loadWords(db: Db, lang: string, ids: number[]): Promise<Map<number, RawWord>> {
  const out = new Map<number, RawWord>();
  if (ids.length === 0) return out;
  const m = marks(ids.length);
  // `lang` wird hier in JS geprüft: Als SQL-Bedingung könnte es den Planer auf den Sprach-Index lenken.
  const words = await db.all<{
    id: number;
    lang: string;
    lemma: string;
    lemma_key: string;
    pos: string;
    gender: string | null;
    cefr: string | null;
    frequency_rank: number | null;
    romanization: string | null;
    common: number;
  }>(`SELECT id, lang, lemma, lemma_key, pos, gender, cefr, frequency_rank, romanization, common FROM lexemes WHERE id IN (${m}) AND hidden = 0`, ids);
  const senses = await db.all<{ lexeme_id: number; gloss_lang: string; gloss: string }>(
    `SELECT lexeme_id, gloss_lang, gloss FROM senses WHERE lexeme_id IN (${m}) AND hidden = 0 ORDER BY lexeme_id, gloss_lang, position, id`,
    ids,
  );
  const inflections = await db.all<{ lexeme_id: number; form: string; tags: string }>(
    `SELECT lexeme_id, form, tags FROM lexeme_inflections WHERE lexeme_id IN (${m}) ORDER BY lexeme_id, position, form, tags`,
    ids,
  );
  const formLexemes = await db.all<{ base_id: number; lang: string; lemma: string; base_label: string | null }>(
    `SELECT base_id, lang, lemma, base_label FROM lexemes WHERE base_id IN (${m}) AND hidden = 0
     ORDER BY base_id, frequency_rank IS NULL, frequency_rank, common DESC, lemma_key, id`,
    ids,
  );
  const keys = await db.all<{ lexeme_id: number; form_key: string }>(`SELECT lexeme_id, form_key FROM lexeme_forms WHERE lexeme_id IN (${m})`, ids);

  const lemmaKeys = new Map<number, string>();
  for (const w of words) {
    if (w.lang !== lang) continue;
    const id = Number(w.id);
    lemmaKeys.set(id, w.lemma_key);
    out.set(id, {
      id,
      lemma: w.lemma,
      pos: w.pos || null,
      gender: w.gender,
      cefr: w.cefr,
      rank: w.frequency_rank === null ? null : Number(w.frequency_rank),
      romanization: w.romanization,
      common: Number(w.common) ? 1 : 0,
      glosses: {},
      spellings: [],
      forms: [],
    });
  }
  for (const s of senses) {
    const w = out.get(Number(s.lexeme_id));
    if (!w) continue;
    const list = (w.glosses[s.gloss_lang] ??= []);
    if (list.length < MAX_GLOSSES) list.push(s.gloss);
  }

  const seen = new Map<number, { entries: Set<string>; forms: Set<string> }>();
  const addForm = (id: number, form: string, tags: string, label: string | null) => {
    const w = out.get(id);
    if (!w || !formMatchesScript(lang, form)) return;
    let s = seen.get(id);
    if (!s) seen.set(id, (s = { entries: new Set(), forms: new Set() }));
    const entry = `${form}\u0000${tags}\u0000${label ?? ""}`;
    // Ein Form-Eintrag ohne Beschriftung sagt nichts Neues, wenn die Form schon dasteht.
    if (s.entries.has(entry) || (!tags && label === null && s.forms.has(form)) || w.forms.length >= MAX_FORMS) return;
    s.entries.add(entry);
    s.forms.add(form);
    w.forms.push([form, tags, label]);
  };
  for (const f of inflections) addForm(Number(f.lexeme_id), f.form, f.tags, null);
  for (const f of formLexemes) if (f.lang === lang) addForm(Number(f.base_id), f.lemma, "", f.base_label);

  const formKeys = new Map<number, Set<string>>();
  for (const k of keys) {
    const id = Number(k.lexeme_id);
    const w = out.get(id);
    if (!w || k.form_key === lemmaKeys.get(id)) continue;
    let own = formKeys.get(id);
    if (!own) formKeys.set(id, (own = new Set(w.forms.map((f) => lemmaKey(f[0])))));
    if (!own.has(k.form_key)) w.spellings.push(k.form_key);
  }
  for (const w of out.values()) w.spellings.sort();
  return out;
}

function toPackWord(w: RawWord, native: LangCode): PackWord {
  const glossLang = w.glosses[native] ? native : w.glosses.en ? "en" : null;
  return [w.id, w.lemma, w.pos, w.gender, w.cefr, w.rank, w.romanization, glossLang ? w.glosses[glossLang]! : [], glossLang, w.common, w.spellings, w.forms];
}

function wordHash(w: RawWord): string {
  const content = [w.lemma, w.pos, w.gender, w.cefr, w.rank, w.romanization, w.common, LANG_CODES.map((l) => w.glosses[l] ?? null), w.spellings, w.forms];
  return createHash("sha1").update(JSON.stringify(content)).digest("base64url").slice(0, 16);
}

/* ---------- Veröffentlichen ---------- */

export interface PublishResult {
  lang: LangCode;
  version: number;
  words: number;
  /** Neue oder geänderte und entfernte Wörter dieses Laufs (0 = Version unverändert). */
  changed: number;
  removed: number;
}

/**
 * Vormerkung „muss veröffentlicht werden“ in `app_settings`, damit ein Abbruch oder Neustart nichts verschluckt.
 * `lang` "*" = alle Sprachen. Der Wert ist je Vormerkung neu: Ein Lauf löscht nur, was er beim Start gesehen hat.
 */
const PENDING = "pack_pending:";

/** Letzte Paket-Version vor einem Zurücksetzen der Datenbank (`app_settings`): Die Zählung geht dort weiter. */
export const PACK_FLOOR = "pack_floor:";

export async function markPending(db: Db, lang: string): Promise<void> {
  await db.run("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [PENDING + lang, randomUUID()]);
}

async function pendingMarks(db: Db): Promise<Map<string, string>> {
  const rows = await db.all<{ key: string; value: string }>("SELECT key, value FROM app_settings WHERE key >= ? AND key < ?", [PENDING, PENDING + "\uffff"]);
  return new Map(rows.map((r) => [r.key.slice(PENDING.length), r.value]));
}

/** Je Datenbank nacheinander, damit sich zwei Läufe nicht gegenseitig überholen. */
const queues = new WeakMap<Db, Promise<unknown>>();

export function publishDictionary(db: Db, langs?: string[], now: number = Date.now()): Promise<PublishResult[]> {
  const run = (queues.get(db) ?? Promise.resolve()).then(async () => {
    const list =
      langs ??
      (await db.all<{ lang: string }>("SELECT DISTINCT lang FROM lexemes UNION SELECT lang FROM dict_versions")).map((r) => r.lang);
    const out: PublishResult[] = [];
    const pending = await pendingMarks(db);
    const done = async (lang: string) => {
      const value = pending.get(lang);
      if (value !== undefined) await db.run("DELETE FROM app_settings WHERE key = ? AND value = ?", [PENDING + lang, value]);
    };
    for (const lang of list.filter(isLangCode).sort()) {
      // Postgres: alles in einer Transaktion, gesperrt gegen parallele Läufe anderer Prozesse (Server und Skript).
      // SQLite: erst lesen, dann schreiben – eine lange Transaktion würde alle anderen Anfragen anhalten.
      const result =
        db.dialect === "postgres"
          ? await db.tx(async (t) => {
              await t.get("SELECT pg_advisory_xact_lock(hashtext('vochat-publish')) AS locked");
              return publishLang(t, t, lang, now);
            })
          : await publishLang(db, null, lang, now);
      if (result) out.push(result);
      await done(lang);
    }
    if (!langs) await done("*");
    // Nach großen Läufen Statistik und Sichtbarkeitskarte auffrischen, sonst zählt die Liste langsam.
    if (db.dialect === "postgres" && out.reduce((n, r) => n + r.changed + r.removed, 0) > 1000) {
      for (const table of ["lexemes", "senses", "lexeme_versions"]) await db.exec(`VACUUM (ANALYZE) ${table}`).catch(() => undefined);
    }
    return out;
  });
  queues.set(
    db,
    run.catch(() => undefined),
  );
  return run;
}

async function publishLang(db: Db, tx: Db | null, lang: LangCode, now: number): Promise<PublishResult | null> {
  const order = (
    await db.all<{ id: number }>(
      "SELECT id FROM lexemes l WHERE l.lang = ? AND l.listed = 1 ORDER BY l.frequency_rank IS NULL, l.frequency_rank, l.common DESC, l.lemma_key, l.id",
      [lang],
    )
  ).map((r) => Number(r.id));

  const hashes = new Map<number, string>();
  // Nach ID gebündelt: Das liest die Nebentabellen zusammenhängend.
  for (const chunk of chunks([...order].sort((a, b) => a - b))) {
    for (const [id, w] of await loadWords(db, lang, chunk)) hashes.set(id, wordHash(w));
  }

  const known = new Map(
    (await db.all<{ lexeme_id: number; hash: string; removed: number }>("SELECT lexeme_id, hash, removed FROM lexeme_versions WHERE lang = ?", [lang])).map((r) => [
      Number(r.lexeme_id),
      r,
    ]),
  );
  const changed = order.filter((id) => {
    const old = known.get(id);
    return hashes.has(id) && (!old || Number(old.removed) === 1 || old.hash !== hashes.get(id));
  });
  const removed = [...known].filter(([id, r]) => Number(r.removed) === 0 && !hashes.has(id)).map(([id]) => id);
  const previous = await db.get<{ version: number }>("SELECT version FROM dict_versions WHERE lang = ?", [lang]);
  if (changed.length === 0 && removed.length === 0) {
    return previous ? { lang, version: Number(previous.version), words: hashes.size, changed: 0, removed: 0 } : null;
  }
  const floor = previous ? undefined : await db.get<{ value: string }>("SELECT value FROM app_settings WHERE key = ?", [PACK_FLOOR + lang]);
  const version = Number(previous?.version ?? floor?.value ?? 0) + 1;
  const ids = order.filter((id) => hashes.has(id));

  const write = async (t: Db) => {
    for (const chunk of chunks(changed, 1000)) {
      const params: Param[] = [];
      for (const id of chunk) params.push(id, lang, hashes.get(id)!, version);
      await t.run(
        `INSERT INTO lexeme_versions (lexeme_id, lang, hash, version) VALUES ${chunk.map(() => "(?, ?, ?, ?)").join(", ")}
         ON CONFLICT (lexeme_id) DO UPDATE SET lang = excluded.lang, hash = excluded.hash, version = excluded.version, removed = 0`,
        params,
      );
    }
    for (const chunk of chunks(removed)) {
      await t.run(`UPDATE lexeme_versions SET removed = 1, version = ? WHERE lexeme_id IN (${marks(chunk.length)})`, [version, ...chunk]);
    }
    await t.run(
      `INSERT INTO dict_versions (lang, version, updated_at, words, word_order) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (lang) DO UPDATE SET version = excluded.version, updated_at = excluded.updated_at, words = excluded.words, word_order = excluded.word_order`,
      [lang, version, now, ids.length, JSON.stringify(ids)],
    );
  };
  if (tx) await write(tx);
  else await db.tx(write);
  return { lang, version, words: ids.length, changed: changed.length, removed: removed.length };
}

const describe = (results: PublishResult[]) =>
  results
    .filter((r) => r.changed || r.removed)
    .map((r) => `${r.lang} v${r.version} (${r.changed} neu/geändert, ${r.removed} entfernt)`)
    .join(", ");

/** Veröffentlichen mit einer Zeile fürs Protokoll (Seed-Jobs, Skripte). */
export async function publishAndLog(db: Db, log: (line: string) => void, langs?: string[]): Promise<void> {
  const started = Date.now();
  const changes = describe(await publishDictionary(db, langs));
  log(`Offline-Pakete: ${changes || "unverändert"} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
}

/** Beim Serverstart: nie veröffentlichte Sprachen und alles, was vorgemerkt, aber nicht fertig geworden ist. */
export async function publishPending(db: Db, log: (line: string) => void = console.log): Promise<void> {
  const marked = await pendingMarks(db);
  if (marked.has("*")) return publishAndLog(db, log);
  const rows = await db.all<{ lang: string }>("SELECT DISTINCT lang FROM lexemes WHERE lang NOT IN (SELECT lang FROM dict_versions)");
  const langs = [...new Set([...rows.map((r) => r.lang), ...marked.keys()])];
  if (langs.length) await publishAndLog(db, log, langs);
}

const timers = new WeakMap<Db, Map<string, NodeJS.Timeout>>();

/** Nach Änderungen durch Experten oder Community: entprellt neu veröffentlichen. */
export function markDictionaryDirty(db: Db, lang: string, delayMs = 30_000): void {
  let pending = timers.get(db);
  if (!pending) timers.set(db, (pending = new Map()));
  clearTimeout(pending.get(lang));
  // Sofort vormerken: Startet der Server vor Ablauf der Entprellzeit neu, holt der Start es nach.
  markPending(db, lang).catch((err) => console.error(`Offline-Paket ${lang} nicht vorgemerkt:`, err));
  const timer = setTimeout(() => {
    pending.delete(lang);
    publishDictionary(db, [lang]).catch((err) => console.error(`Offline-Paket ${lang} nicht veröffentlicht:`, err));
  }, delayMs);
  timer.unref();
  pending.set(lang, timer);
}

/* ---------- Ausliefern ---------- */

interface LangState {
  version: number;
  updatedAt: number;
  words: number;
}

export type PartResult = { gzip: Buffer } | { conflict: number } | null;

/** Schätzwerte (komprimierte Bytes), bis ein Teil bzw. Katalog gebaut ist. */
const BYTES_PER_WORD: Record<LangCode, number> = { de: 75, en: 60, es: 170, fa: 120, ja: 55 };
const CATALOG_BYTES = 60_000;

const partCount = (words: number) => Math.ceil(words / PACK_PART_SIZE);
const encode = (value: unknown) => gzip(JSON.stringify(value));

export class Packs {
  /** Größe gebauter Teile (Schlüssel wie im Cache). */
  private readonly sizes = new Map<string, number>();
  private readonly memory = new Map<string, Buffer>();
  private readonly building = new Map<string, Promise<Buffer | null>>();
  private readonly orders = new Map<string, { version: number; updatedAt: number; ids: number[] }>();
  private readonly catalogs = new Map<string, { stamp: string; gzip: Buffer }>();
  private readonly staticSources = new Map<LangCode, string>();
  private readonly catalogVersions = new Map<LangCode, { signature: string; version: string }>();

  /** `cacheDir` = null: nur im Speicher. */
  constructor(
    private readonly db: Db,
    private readonly cacheDir: string | null = null,
  ) {}

  private async state(lang: LangCode): Promise<LangState | null> {
    const row = await this.db.get<{ version: number; updated_at: number; words: number }>("SELECT version, updated_at, words FROM dict_versions WHERE lang = ?", [lang]);
    return row ? { version: Number(row.version), updatedAt: Number(row.updated_at), words: Number(row.words) } : null;
  }

  async list(native: LangCode): Promise<PackInfo[]> {
    const rows = await this.db.all<{ lang: string; version: number; updated_at: number; words: number }>(
      "SELECT lang, version, updated_at, words FROM dict_versions WHERE words > 0 ORDER BY lang",
    );
    return Promise.all(
      rows.filter((r) => isLangCode(r.lang)).map(async (r): Promise<PackInfo> => {
        const lang = r.lang as LangCode;
        const state = { version: Number(r.version), updatedAt: Number(r.updated_at), words: Number(r.words) };
        const parts = partCount(state.words);
        const sizes = await Promise.all(
          Array.from({ length: parts }, async (_, n) => {
            const words = Math.min(PACK_PART_SIZE, state.words - n * PACK_PART_SIZE);
            return (await this.size(this.partKey(lang, native, state, n))) ?? words * BYTES_PER_WORD[lang];
          }),
        );
        const catalog = this.catalogs.get(`${lang}.${native}`)?.gzip.length ?? CATALOG_BYTES;
        const bytes = sizes.reduce((a, b) => a + b, catalog);
        return { lang, version: state.version, updatedAt: state.updatedAt, words: state.words, parts, bytes, catalogVersion: await this.catalogVersion(lang) };
      }),
    );
  }

  private partKey(lang: LangCode, native: LangCode, state: LangState, n: number): string {
    // Mit Zeitstempel: Nach einem Zurücksetzen der Datenbank beginnt die Zählung neu.
    return `${lang}.${native}.f${PACK_FORMAT}-${state.version}-${state.updatedAt}.${n}.json.gz`;
  }

  private async size(key: string): Promise<number | null> {
    const known = this.sizes.get(key);
    if (known !== undefined || !this.cacheDir) return known ?? null;
    const found = await stat(join(this.cacheDir, key)).catch(() => null);
    if (found) this.sizes.set(key, found.size);
    return found?.size ?? null;
  }

  private async cached(key: string): Promise<Buffer | null> {
    if (!this.cacheDir) return this.memory.get(key) ?? null;
    return readFile(join(this.cacheDir, key)).catch(() => this.memory.get(key) ?? null);
  }

  /** Teil speichern und ältere Stände derselben Sprache und Muttersprache löschen. */
  private async store(key: string, data: Buffer): Promise<void> {
    this.sizes.set(key, data.length);
    const [lang, native, stamp] = key.split(".");
    const outdated = (name: string) => name.startsWith(`${lang}.${native}.`) && name.split(".")[2] !== stamp;
    for (const k of this.memory.keys()) if (outdated(k)) this.memory.delete(k);
    if (!this.cacheDir) {
      this.memory.set(key, data);
      return;
    }
    try {
      await mkdir(this.cacheDir, { recursive: true });
      const tmp = join(this.cacheDir, `${key}.${process.pid}.tmp`);
      await writeFile(tmp, data);
      await rename(tmp, join(this.cacheDir, key));
      for (const name of await readdir(this.cacheDir)) if (outdated(name)) await rm(join(this.cacheDir, name), { force: true });
    } catch (err) {
      console.error("Paket-Cache nicht beschreibbar:", err instanceof Error ? err.message : err);
      this.memory.set(key, data);
    }
  }

  private async wordOrder(lang: LangCode, state: LangState): Promise<number[] | null> {
    const hit = this.orders.get(lang);
    if (hit && hit.version === state.version && hit.updatedAt === state.updatedAt) return hit.ids;
    const row = await this.db.get<{ word_order: string }>("SELECT word_order FROM dict_versions WHERE lang = ? AND version = ?", [lang, state.version]);
    if (!row) return null;
    const ids = JSON.parse(row.word_order) as number[];
    this.orders.set(lang, { version: state.version, updatedAt: state.updatedAt, ids });
    return ids;
  }

  /** Teil `n` der aktuellen Version; `null`: gibt es nicht, `conflict`: `version` ist veraltet. */
  async part(lang: LangCode, native: LangCode, version: number, n: number): Promise<PartResult> {
    const state = await this.state(lang);
    if (!state) return null;
    if (version !== state.version) return { conflict: state.version };
    if (!Number.isInteger(n) || n < 0 || n >= partCount(state.words)) return null;
    const key = this.partKey(lang, native, state, n);
    // Schon laufende Bauten zuerst prüfen (ohne await dazwischen), damit jeder Teil nur einmal entsteht.
    let pending = this.building.get(key);
    if (!pending) {
      pending = (async () => (await this.cached(key)) ?? this.buildPart(lang, native, state, n, key))().finally(() => this.building.delete(key));
      this.building.set(key, pending);
    }
    const data = await pending;
    return data ? { gzip: data } : { conflict: (await this.state(lang))?.version ?? 0 };
  }

  private async buildPart(lang: LangCode, native: LangCode, state: LangState, n: number, key: string): Promise<Buffer | null> {
    const order = await this.wordOrder(lang, state);
    if (!order) return null; // inzwischen neu veröffentlicht
    const ids = order.slice(n * PACK_PART_SIZE, (n + 1) * PACK_PART_SIZE);
    const words = await loadWords(this.db, lang, ids);
    const part: PackPart = {
      format: PACK_FORMAT,
      lang,
      version: state.version,
      part: n,
      words: ids.flatMap((id) => (words.has(id) ? [toPackWord(words.get(id)!, native)] : [])),
    };
    const data = await encode(part);
    await this.store(key, data);
    return data;
  }

  async changes(lang: LangCode, native: LangCode, since: number): Promise<Buffer | null> {
    const state = await this.state(lang);
    if (!state) return null;
    const base: PackChanges = { format: PACK_FORMAT, lang, from: since, version: state.version, full: false, words: [], removed: [] };
    const full = () => encode({ ...base, full: true });
    if (since < 1 || since > state.version) return full();
    const count = await this.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM lexeme_versions WHERE lang = ? AND version > ?", [lang, since]);
    if (Number(count?.n ?? 0) > state.words * FULL_RELOAD_SHARE) return full();
    const rows = await this.db.all<{ lexeme_id: number; removed: number }>(
      "SELECT lexeme_id, removed FROM lexeme_versions WHERE lang = ? AND version > ? ORDER BY lexeme_id",
      [lang, since],
    );
    const ids = rows.filter((r) => Number(r.removed) === 0).map((r) => Number(r.lexeme_id));
    base.removed = rows.filter((r) => Number(r.removed) === 1).map((r) => Number(r.lexeme_id));
    for (const chunk of chunks(ids)) {
      const words = await loadWords(this.db, lang, chunk);
      for (const id of chunk) {
        const w = words.get(id);
        if (w) base.words.push(toPackWord(w, native));
        else base.removed.push(id); // seit der Veröffentlichung ausgeblendet
      }
    }
    return encode(base);
  }

  /** Lernpfade, Fahrplan, Niveau-Tests und VoChat-Sammlungen. Im Speicher gehalten, bis sich Wörterbuch oder Sammlungen ändern. */
  /**
   * Kennung dessen, was sich im Katalog ohne neue Wörterbuch-Version ändern kann: Pfade, Niveaus und VoChat-Sammlungen.
   * Gehasht wird der Inhalt (erneutes Seeden ändert nichts); neu gerechnet nur, wenn sich Zeitstempel ändern.
   */
  async catalogVersion(lang: LangCode): Promise<string> {
    const owner: Param[] = [SYSTEM_USER_ID, lang];
    const rows = await this.db.all<{ id: string; updated_at: number }>("SELECT id, updated_at FROM public_collections WHERE user_id = ? AND lang = ? ORDER BY id", owner);
    const signature = rows.map((r) => `${r.id}@${Number(r.updated_at)}`).join();
    const known = this.catalogVersions.get(lang);
    if (known?.signature === signature) return known.version;
    let fixed = this.staticSources.get(lang);
    if (fixed === undefined) this.staticSources.set(lang, (fixed = staticCatalogSource(lang)));
    const collections = await this.db.all(
      "SELECT id, kind, media_type, level, title, description, gloss_lang, items, group_key, texts FROM public_collections WHERE user_id = ? AND lang = ? ORDER BY id",
      owner,
    );
    const version = createHash("sha1").update(fixed).update(JSON.stringify(collections)).digest("hex").slice(0, 12);
    this.catalogVersions.set(lang, { signature, version });
    return version;
  }

  async catalog(lang: LangCode, native: LangCode): Promise<Buffer> {
    const state = await this.state(lang);
    const catalogVersion = await this.catalogVersion(lang);
    const stamp = `${state?.version ?? 0}-${state?.updatedAt ?? 0}-${catalogVersion}`;
    const key = `${lang}.${native}`;
    const hit = this.catalogs.get(key);
    if (hit?.stamp === stamp) return hit.gzip;

    const body: PackCatalog = { format: PACK_FORMAT, lang, version: state?.version ?? 0, catalogVersion, paths: [], roadmap: [], levels: [], collections: [], details: {} };
    // Ohne Wörterbuch oder Sammlungen dieser Sprache bleiben die Listen leer.
    if (state?.words || this.catalogVersions.get(lang)?.signature) {
      body.paths = await builtinPaths(this.db, lang);
      body.roadmap = await roadmap(this.db, lang);
      body.levels = await levelChecks(this.db, lang, native);
      body.collections = await listPublicCollections(this.db, { owner: SYSTEM_USER_ID, lang }, "new", 1000);
      const add = (detail: CatalogCollection | null) => {
        if (detail) body.details[detail.id] = detail;
      };
      for (const p of body.paths) add(await builtinPathDetail(this.db, p.id, native));
      for (const c of body.collections) add(await getPublicCollection(this.db, c.id, native));
    }
    const data = await encode(body);
    this.catalogs.set(key, { stamp, gzip: data });
    return data;
  }
}
