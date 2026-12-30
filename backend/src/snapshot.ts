/**
 * Inhalts-Snapshot: Wörterbuch, Experten-Bewertungen und die öffentlichen VoChat-Sammlungen – ohne Nutzerdaten.
 *
 * Gedacht als „Initial-Datenbank“: einmal kuratieren (Seeds, Importe, Experten-Reviews), exportieren und auf neuen
 * Installationen statt der einzelnen Seeds und Downloads einspielen.
 *
 * Format (dialektunabhängig, SQLite ↔ Postgres): JSON Lines, gzip-komprimiert.
 *   {"format":"vochat-content","version":1,"schema":"0010_…","createdAt":…}
 *   {"table":"lexemes","columns":["id","lang",…]}
 *   [1,"de",…]                      ← eine Zeile je Datensatz, Werte in Spaltenreihenfolge
 *   {"end":"lexemes","rows":12345}
 *   …
 *   {"done":true,"tables":{"lexemes":12345,…}}   ← fehlt die Zeile, ist die Datei abgeschnitten
 *
 * Nicht enthalten: Konten, Sitzungen, Lernstände, Chats, Kommentare, Vorschläge, eigene Aufnahmen (deren Dateien
 * liegen im Medienspeicher), app_settings (enthält das Geheimnis der Installation).
 */
import type { Db, Param } from "./db/index.js";
import { SYSTEM_USER_ID } from "./catalog.js";

export const SNAPSHOT_FORMAT = "vochat-content";
export const SNAPSHOT_VERSION = 1;

type Log = (line: string) => void;

interface TableSpec {
  table: string;
  /** Schlüssel für das seitenweise Lesen (große Tabellen); ohne Angabe wird die Tabelle auf einmal gelesen. */
  range?: "id" | "lexeme_id";
  where?: string;
  params?: Param[];
  /** Spalten, die nicht exportiert werden (beim Import neu gesetzt). */
  omit?: string[];
  /** Spalten, die als NULL exportiert werden (Verweise auf Nutzer). */
  nullify?: string[];
}

/** Reihenfolge = Einspiel-Reihenfolge (Fremdschlüssel zuerst). */
const TABLES: TableSpec[] = [
  { table: "categories" },
  // listed/glossed leiten Trigger aus den Daten ab (auch beim Einspielen).
  { table: "lexemes", range: "id", omit: ["listed", "glossed"] },
  { table: "lexeme_forms", range: "lexeme_id" },
  { table: "senses", range: "lexeme_id" },
  { table: "examples", range: "lexeme_id" },
  { table: "lexeme_categories", range: "lexeme_id" },
  { table: "lexeme_inflections", range: "lexeme_id" },
  { table: "lexeme_relations", range: "lexeme_id" },
  // Nur Aufnahmen aus freien Quellen (Commons); eigene Aufnahmen gehören Nutzern und liegen im Medienspeicher.
  { table: "lexeme_audio", range: "lexeme_id", where: "user_id IS NULL" },
  { table: "entry_reviews", range: "lexeme_id", nullify: ["reviewer_id"] },
  { table: "import_runs" },
  // Öffentliche VoChat-Sammlungen (Lieder, Themen) des Systemkontos
  { table: "public_collections", where: "user_id = ?", params: [SYSTEM_USER_ID] },
  { table: "sync_rows", where: "user_id = ? AND entity = 'collections'", params: [SYSTEM_USER_ID], omit: ["user_id", "seq"] },
];

/** Tabellen mit Identity-/Autoincrement-ID: nach dem Einspielen den Zähler nachziehen (Postgres). */
const ID_TABLES = ["categories", "lexemes", "senses", "examples", "lexeme_audio", "import_runs"];

const PAGE = 5000;
/** Höchstzahl an Parametern je INSERT (SQLite und Postgres vertragen deutlich mehr). */
const MAX_PARAMS = 5000;

export async function tableColumns(db: Db, table: string): Promise<string[]> {
  if (db.dialect === "sqlite") return (await db.all<{ name: string }>(`PRAGMA table_info(${table})`)).map((r) => r.name);
  return (
    await db.all<{ name: string }>(
      "SELECT column_name AS name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = ? ORDER BY ordinal_position",
      [table],
    )
  ).map((r) => r.name);
}

export async function schemaVersion(db: Db): Promise<string | null> {
  const row = await db.get<{ v: string | null }>("SELECT MAX(version) AS v FROM schema_migrations");
  return row?.v ?? null;
}

/** Snapshot zeilenweise erzeugen (jede Zeile mit \n). Liest große Tabellen seitenweise, damit der Speicher klein bleibt. */
export async function* snapshotLines(db: Db, now = Date.now()): AsyncGenerator<string> {
  yield JSON.stringify({ format: SNAPSHOT_FORMAT, version: SNAPSHOT_VERSION, schema: await schemaVersion(db), createdAt: now }) + "\n";
  const bounds = await db.get<{ lo: number | null; hi: number | null }>("SELECT MIN(id) AS lo, MAX(id) AS hi FROM lexemes");
  const lo = Number(bounds?.lo ?? 0);
  const hi = Number(bounds?.hi ?? 0);
  const counts: Record<string, number> = {};

  for (const spec of TABLES) {
    const all = await tableColumns(db, spec.table);
    if (all.length === 0) continue; // Tabelle gibt es in diesem Schema nicht
    const columns = all.filter((c) => !spec.omit?.includes(c));
    const nullIdx = new Set((spec.nullify ?? []).map((c) => columns.indexOf(c)).filter((i) => i >= 0));
    yield JSON.stringify({ table: spec.table, columns }) + "\n";
    const select = `SELECT ${columns.join(", ")} FROM ${spec.table}`;
    const conds = spec.where ? [spec.where] : [];
    let n = 0;
    const emit = function* (rows: Record<string, unknown>[]) {
      for (const r of rows) {
        n++;
        yield JSON.stringify(columns.map((c, i) => (nullIdx.has(i) ? null : (r[c] ?? null)))) + "\n";
      }
    };
    if (spec.range) {
      const where = [...conds, `${spec.range} >= ? AND ${spec.range} < ?`].join(" AND ");
      const order = spec.range === "id" ? "id" : columns.includes("id") ? "lexeme_id, id" : "lexeme_id";
      for (let from = lo; hi > 0 && from <= hi; from += PAGE) {
        yield* emit(await db.all(`${select} WHERE ${where} ORDER BY ${order}`, [...(spec.params ?? []), from, from + PAGE]));
      }
    } else {
      const order = columns.includes("id") ? " ORDER BY id" : "";
      yield* emit(await db.all(`${select}${conds.length ? ` WHERE ${conds.join(" AND ")}` : ""}${order}`, spec.params ?? []));
    }
    counts[spec.table] = n;
    yield JSON.stringify({ end: spec.table, rows: n }) + "\n";
  }
  yield JSON.stringify({ done: true, tables: counts }) + "\n";
}

export async function dictionaryIsEmpty(db: Db): Promise<boolean> {
  return !(await db.get("SELECT 1 AS ok FROM lexemes LIMIT 1"));
}

/** Stand der zuletzt eingespielten Initial-Datenbank (`createdAt` der Datei). Fehlt, wenn das Wörterbuch anders entstanden ist. */
const KEY = "content_snapshot";

export async function installedSnapshot(db: Db): Promise<number | null> {
  const row = await db.get<{ value: string }>("SELECT value FROM app_settings WHERE key = ?", [KEY]);
  return row ? Number(row.value) : null;
}
export async function rememberSnapshot(db: Db, createdAt: number): Promise<void> {
  await db.run("INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [KEY, String(createdAt)]);
}

export type SnapshotImportResult = { schema: string | null; createdAt: number; tables: Record<string, number> };

/**
 * Snapshot in eine Datenbank mit leerem Wörterbuch einspielen (eine Transaktion: ganz oder gar nicht).
 * IDs bleiben erhalten. Spalten, die das aktuelle Schema nicht (mehr) kennt, werden mit Hinweis übergangen;
 * neue Spalten bekommen ihre Standardwerte – so passen auch Snapshots älterer Versionen.
 */
export async function importSnapshot(db: Db, lines: AsyncIterable<string>, log: Log = () => {}, now = Date.now()): Promise<SnapshotImportResult> {
  if (!(await dictionaryIsEmpty(db))) {
    throw new Error("Das Wörterbuch ist nicht leer – ein Snapshot lässt sich nur in eine frische Datenbank einspielen.");
  }
  return db.tx(async (t) => {
    let header: { schema: string | null; createdAt: number } | null = null;
    let done = false;
    const tables: Record<string, number> = {};
    // aktueller Tabellenblock
    let table: string | null = null;
    let keep: number[] = []; // Indizes der übernommenen Spalten
    let insertCols: string[] = [];
    let batch: Param[][] = [];
    let skipTable = false;
    let count = 0;

    const flush = async () => {
      if (!batch.length || !table) return;
      const extra = table === "sync_rows" ? 2 : 0; // user_id, seq
      const width = insertCols.length + extra;
      const per = Math.max(1, Math.floor(MAX_PARAMS / width));
      for (let i = 0; i < batch.length; i += per) {
        const chunk = batch.slice(i, i + per);
        const params: Param[] = [];
        for (const values of chunk) {
          params.push(...values);
          if (extra) {
            const seq = (await t.get<{ value: number }>("UPDATE counters SET value = value + 1 WHERE name = 'seq' RETURNING value"))!.value;
            params.push(SYSTEM_USER_ID, seq);
          }
        }
        const cols = extra ? [...insertCols, "user_id", "seq"] : insertCols;
        const row = `(${cols.map(() => "?").join(", ")})`;
        await t.run(`INSERT INTO ${table} (${cols.join(", ")}) VALUES ${chunk.map(() => row).join(", ")}`, params);
      }
      batch = [];
    };

    for await (const raw of lines) {
      const line = raw.trim();
      if (!line) continue;
      if (line.startsWith("[")) {
        if (!table) throw new Error("Datenzeile außerhalb eines Tabellenblocks");
        if (skipTable) continue;
        const values = JSON.parse(line) as Param[];
        batch.push(keep.map((i) => values[i]));
        count++;
        if (batch.length >= PAGE) await flush();
        continue;
      }
      const ctl = JSON.parse(line) as Record<string, unknown>;
      if (!header) {
        if (ctl.format !== SNAPSHOT_FORMAT) throw new Error("Keine VoChat-Inhaltsdatei (format fehlt)");
        if (Number(ctl.version) > SNAPSHOT_VERSION) throw new Error(`Snapshot-Format ${ctl.version} ist neuer als diese Version (${SNAPSHOT_VERSION}).`);
        header = { schema: (ctl.schema as string | null) ?? null, createdAt: Number(ctl.createdAt) };
        const current = await schemaVersion(t);
        log(`Snapshot vom ${new Date(header.createdAt).toISOString().slice(0, 10)}, Schema ${header.schema ?? "?"} (Server: ${current ?? "?"})`);
        if (header.schema && current && header.schema > current) {
          throw new Error(`Snapshot stammt von einer neueren Version (Schema ${header.schema}, Server ${current}) – erst den Server aktualisieren.`);
        }
        // Die Zeilen-Trigger für listed/glossed würden je Wort die noch unanalysierte Tabelle durchsuchen (Stunden statt
        // Minuten); deriveListed holt das am Ende in einem Rutsch nach.
        if (t.dialect === "postgres") for (const tb of TRIGGER_TABLES) await t.exec(`ALTER TABLE ${tb} DISABLE TRIGGER USER`);
        await ensureSystemUser(t, now); // Eigentümer der öffentlichen Sammlungen
        continue;
      }
      if (typeof ctl.table === "string") {
        table = ctl.table;
        count = 0;
        const columns = ctl.columns as string[];
        const known = TABLES.some((s) => s.table === table);
        const target = known ? await tableColumns(t, table) : [];
        skipTable = target.length === 0;
        if (skipTable) {
          log(`  ${table}: im aktuellen Schema nicht vorhanden – übersprungen`);
          continue;
        }
        keep = columns.map((c, i) => (target.includes(c) && !(table === "sync_rows" && (c === "user_id" || c === "seq")) ? i : -1)).filter((i) => i >= 0);
        insertCols = keep.map((i) => columns[i]);
        const dropped = columns.filter((c) => !target.includes(c));
        if (dropped.length) log(`  ${table}: Spalten nicht mehr im Schema, übergangen: ${dropped.join(", ")}`);
        continue;
      }
      if (typeof ctl.end === "string") {
        if (ctl.end !== table) throw new Error(`Tabellenende ${ctl.end} passt nicht zu ${table}`);
        await flush();
        if (!skipTable) {
          tables[table] = count;
          if (Number(ctl.rows) !== count) throw new Error(`${table}: ${count} Zeilen gelesen, laut Datei ${ctl.rows}`);
          log(`  ${table}: ${count.toLocaleString("de-DE")} Zeilen`);
        }
        table = null;
        continue;
      }
      if (ctl.done === true) {
        done = true;
        break;
      }
    }
    if (!header) throw new Error("Leere Datei");
    if (!done) throw new Error("Datei ist unvollständig (Endmarke fehlt) – nichts übernommen.");

    if (t.dialect === "postgres") {
      await deriveListed(t);
      for (const tb of ID_TABLES) {
        await t.run(`SELECT setval(pg_get_serial_sequence('${tb}', 'id'), COALESCE((SELECT MAX(id) FROM ${tb}), 0) + 1, false)`);
      }
    }
    await rememberSnapshot(t, header.createdAt);
    return { schema: header.schema, createdAt: header.createdAt, tables };
  });
}

const TRIGGER_TABLES = ["lexemes", "senses"];

/** listed/glossed wie in Migration 0015 für alle Wörter berechnen und die Trigger wieder einschalten (Postgres). */
async function deriveListed(t: Db): Promise<void> {
  await t.exec("ANALYZE lexemes; ANALYZE senses;");
  await t.exec(`UPDATE lexemes SET
      listed = CASE WHEN hidden <> 0 OR (base_id IS NOT NULL AND base_own <> 1 AND EXISTS (SELECT 1 FROM lexemes b WHERE b.id = lexemes.base_id AND b.hidden = 0)) THEN 0 ELSE 1 END,
      glossed = CASE WHEN EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = lexemes.id AND s.hidden = 0) THEN 1 ELSE 0 END`);
  for (const tb of TRIGGER_TABLES) await t.exec(`ALTER TABLE ${tb} ENABLE TRIGGER USER`);
}

/** Systemkonto, dem die öffentlichen VoChat-Sammlungen gehören (Anmeldung unmöglich: ungültiger Passwort-Hash). */
export async function ensureSystemUser(db: Db, now: number): Promise<void> {
  await db.run(
    `INSERT INTO users (id, email, name, password_hash, native_lang, created_at, profile_public)
     VALUES (?, 'system@vochat.invalid', 'VoChat', 'disabled', 'de', ?, 1) ON CONFLICT (id) DO NOTHING`,
    [SYSTEM_USER_ID, now],
  );
}
