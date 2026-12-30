/**
 * Neuere Initial-Datenbank in ein Wörterbuch einspielen, mit dem schon gelernt wird.
 *
 * Wörter behalten ihre ID (Karten, Lernstände, Sammlungen und Aufnahmen hängen daran): Zugeordnet wird über Sprache,
 * Schreibung und Wortart, nicht über die ID der Datei. Neue Wörter kommen dazu, geänderte werden angeglichen, gelöscht wird
 * keins. Unberührt bleiben Einträge, an denen hier Menschen gearbeitet haben (importers/human-edits.ts), eigene Aufnahmen und
 * alle Nutzerdaten. Geänderte Bedeutungen landen wie immer als Vorschlag an den Karten (linker.ts), nicht ungefragt.
 *
 * Alles in einer Transaktion: ganz oder gar nicht.
 */
import { SYSTEM_USER_ID } from "./catalog.js";
import type { Db, Param } from "./db/index.js";
import { humanEditedLexemes } from "./importers/human-edits.js";
import { repoint, repointDocuments } from "./importers/merge-bare.js";
import { markPending } from "./packs.js";
import { ensureSystemUser, rememberSnapshot, schemaVersion, SNAPSHOT_FORMAT, SNAPSHOT_VERSION, tableColumns } from "./snapshot.js";

/** Tabellen, deren Zeilen zu einem Wort gehören und je Wort ausgetauscht werden. `ignore`: zählt nicht als Unterschied. */
const CHILDREN: { table: string; where?: string; ignore?: string[] }[] = [
  { table: "senses" },
  { table: "examples" },
  { table: "lexeme_forms" },
  { table: "lexeme_categories" },
  { table: "lexeme_inflections" },
  { table: "lexeme_relations" },
  { table: "lexeme_audio", where: "user_id IS NULL", ignore: ["created_at", "user_id"] },
];
const STAGED = ["categories", "lexemes", ...CHILDREN.map((c) => c.table), "public_collections", "sync_rows"];
/** Leiten Trigger ab bzw. vergibt diese Datenbank selbst. */
const DERIVED = new Set(["id", "lang", "listed", "glossed"]);

const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));

export interface SnapshotUpdateResult {
  createdAt: number;
  added: number;
  changed: number;
  /** Von Menschen bearbeitet und deshalb nicht angeglichen. */
  kept: number;
  collections: number;
}

export async function updateFromSnapshot(db: Db, lines: AsyncIterable<string>, log: (line: string) => void = () => {}): Promise<SnapshotUpdateResult> {
  return db.tx(async (t) => {
    const { createdAt, columns } = await stage(t, lines, log);
    const human = await humanEditedLexemes(t);
    await t.exec("CREATE TEMP TABLE snap_human (id INTEGER PRIMARY KEY)");
    await insertRows(t, "snap_human", ["id"], [...human].map((id) => [id]));

    // ---- Zuordnung Datei-ID → ID hier ----
    await t.exec("CREATE TEMP TABLE snap_map (old_id INTEGER PRIMARY KEY, new_id INTEGER NOT NULL)");
    const byKey = `INSERT INTO snap_map (old_id, new_id) SELECT s.id, l.id FROM snap_lexemes s JOIN lexemes l ON l.lang = s.lang AND l.lemma = s.lemma AND l.pos = s.pos
      WHERE NOT EXISTS (SELECT 1 FROM snap_map m WHERE m.old_id = s.id)`;
    await t.run(byKey);
    // Berichtigte Wortart oder gekürztes Stichwort: gleiche ID und dieselbe Schreibung bis zur Kürzung.
    await t.run(`INSERT INTO snap_map (old_id, new_id) SELECT s.id, l.id FROM snap_lexemes s JOIN lexemes l ON l.id = s.id AND l.lang = s.lang
      WHERE substr(l.lemma_key, 1, length(s.lemma_key)) = s.lemma_key
        AND NOT EXISTS (SELECT 1 FROM snap_map m WHERE m.old_id = s.id) AND NOT EXISTS (SELECT 1 FROM snap_map m WHERE m.new_id = l.id)
        AND NOT EXISTS (SELECT 1 FROM snap_human h WHERE h.id = l.id)`);
    const fields = columns.get("lexemes")!.filter((c) => !DERIVED.has(c));
    const plain = fields.filter((c) => c !== "base_id");
    const { changes: added } = await t.run(
      `INSERT INTO lexemes (lang, ${plain.join(", ")}) SELECT s.lang, ${plain.map((c) => `s.${c}`).join(", ")} FROM snap_lexemes s
       WHERE NOT EXISTS (SELECT 1 FROM snap_map m WHERE m.old_id = s.id) ORDER BY s.id`,
    );
    await t.run(byKey);
    await t.exec("CREATE INDEX snap_map_new ON snap_map (new_id)");
    if (t.dialect === "postgres") await t.exec("ANALYZE snap_map; ANALYZE snap_human; ANALYZE lexemes;");
    await t.run("UPDATE snap_lexemes SET base_id = (SELECT m.new_id FROM snap_map m WHERE m.old_id = snap_lexemes.base_id) WHERE base_id IS NOT NULL");

    // ---- Angaben am Wort ----
    const touched = new Set<number>();
    const differ = fields.map((c) => `l.${c} IS DISTINCT FROM s.${c}`).join(" OR ");
    const rows = await t.all<Record<string, Param> & { live_id: number; was_hidden: number }>(
      `SELECT l.id AS live_id, l.hidden AS was_hidden, ${fields.map((c) => `s.${c} AS ${c}`).join(", ")}
       FROM snap_map m JOIN snap_lexemes s ON s.id = m.old_id JOIN lexemes l ON l.id = m.new_id
       WHERE (${differ}) AND NOT EXISTS (SELECT 1 FROM snap_human h WHERE h.id = l.id)`,
    );
    const nowHidden: number[] = [];
    for (const r of rows) {
      const id = Number(r.live_id);
      await t.run(`UPDATE lexemes SET ${fields.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, [...fields.map((c) => r[c]), id]);
      touched.add(id);
      if (!Number(r.was_hidden) && Number(r.hidden)) nowHidden.push(id);
    }

    // ---- Bedeutungen, Beispiele, Formen … ----
    await t.run(`INSERT INTO categories (name, kind) SELECT s.name, s.kind FROM snap_categories s
      WHERE NOT EXISTS (SELECT 1 FROM categories c WHERE c.name = s.name AND c.kind = s.kind)`);
    await t.run(`UPDATE snap_lexeme_categories SET category_id =
      (SELECT c.id FROM snap_categories s JOIN categories c ON c.name = s.name AND c.kind = s.kind WHERE s.id = snap_lexeme_categories.category_id)`);
    await t.exec("CREATE TEMP TABLE snap_changed (id INTEGER PRIMARY KEY)");
    for (const child of CHILDREN) {
      const all = columns.get(child.table);
      if (!all) continue;
      const own = all.filter((c) => c !== "id" && c !== "lexeme_id");
      const compared = own.filter((c) => !child.ignore?.includes(c));
      const cols = (from: string, list: string[]) => list.map((c) => `, ${from}.${c}`).join("");
      const file = `SELECT m.new_id AS lexeme_id${cols("s", compared)} FROM snap_${child.table} s JOIN snap_map m ON m.old_id = s.lexeme_id`;
      const here = `SELECT x.lexeme_id${cols("x", compared)} FROM ${child.table} x JOIN snap_map m ON m.new_id = x.lexeme_id${child.where ? ` WHERE x.${child.where}` : ""}`;
      await t.run(`INSERT INTO snap_changed (id) SELECT DISTINCT lexeme_id FROM
          (SELECT * FROM (${file} EXCEPT ${here}) a UNION ALL SELECT * FROM (${here} EXCEPT ${file}) b) d
        WHERE NOT EXISTS (SELECT 1 FROM snap_human h WHERE h.id = d.lexeme_id)`);
      const ids = (await t.all<{ id: number }>("SELECT id FROM snap_changed")).map((r) => Number(r.id));
      if (ids.length) {
        await t.run(`DELETE FROM ${child.table} WHERE lexeme_id IN (SELECT id FROM snap_changed)${child.where ? ` AND ${child.where}` : ""}`);
        await t.run(`INSERT INTO ${child.table} (lexeme_id, ${own.join(", ")}) SELECT m.new_id${cols("s", own)} FROM snap_${child.table} s
          JOIN snap_map m ON m.old_id = s.lexeme_id JOIN snap_changed c ON c.id = m.new_id${all.includes("id") ? " ORDER BY s.id" : ""}${t.dialect === "sqlite" && !all.includes("id") ? " WHERE true" : ""} ON CONFLICT DO NOTHING`);
        await t.run("DELETE FROM snap_changed");
        log(`  ${child.table}: ${ids.length.toLocaleString("de-DE")} Wörter angeglichen`);
      }
      for (const id of ids) touched.add(id);
    }

    // Doppelte, die inzwischen zusammengeführt sind: Karten und Sammlungen an den verbliebenen Eintrag hängen.
    const moved = new Map<number, number>();
    for (const id of nowHidden) {
      const rest = await t.all<{ id: number }>("SELECT o.id FROM lexemes l JOIN lexemes o ON o.lang = l.lang AND o.lemma_key = l.lemma_key AND o.id <> l.id AND o.hidden = 0 WHERE l.id = ?", [id]);
      if (rest.length === 1) moved.set(id, Number(rest[0].id));
    }
    if (moved.size) await repointDocuments(t, moved);

    const collections = await updateCollections(t, columns);

    const langs = new Set<string>();
    for (const part of chunks([...touched], 1000)) {
      for (const r of await t.all<{ lang: string }>(`SELECT DISTINCT lang FROM lexemes WHERE id IN (${part.map(() => "?").join(", ")})`, part)) langs.add(r.lang);
    }
    if (added) for (const r of await t.all<{ lang: string }>("SELECT DISTINCT lang FROM snap_lexemes")) langs.add(r.lang);
    for (const lang of langs) await markPending(t, lang);
    await rememberSnapshot(t, createdAt);
    for (const table of ["snap_human", "snap_map", "snap_changed", ...[...columns.keys()].map((c) => `snap_${c}`)]) await t.exec(`DROP TABLE ${table}`);

    const result = { createdAt, added, changed: touched.size, kept: human.size, collections };
    log(`${added.toLocaleString("de-DE")} neue Wörter, ${touched.size.toLocaleString("de-DE")} geändert, ${human.size} von Hand bearbeitete unverändert gelassen, ${collections} Sammlungen erneuert`);
    return result;
  });
}

/** Datei in Hilfstabellen `snap_*` laden; liefert die übernommenen Spalten je Tabelle. */
async function stage(t: Db, lines: AsyncIterable<string>, log: (line: string) => void): Promise<{ createdAt: number; columns: Map<string, string[]> }> {
  const columns = new Map<string, string[]>();
  let createdAt: number | null = null;
  let table: string | null = null;
  let keep: number[] = [];
  let batch: Param[][] = [];
  let count = 0;
  const flush = async () => {
    if (table && batch.length) await insertRows(t, `snap_${table}`, columns.get(table)!, batch);
    batch = [];
  };
  for await (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith("[")) {
      if (!table) continue;
      const values = JSON.parse(line) as Param[];
      batch.push(keep.map((i) => values[i]));
      count++;
      if (batch.length >= 5000) await flush();
      continue;
    }
    const ctl = JSON.parse(line) as Record<string, unknown>;
    if (createdAt === null) {
      if (ctl.format !== SNAPSHOT_FORMAT || Number(ctl.version) > SNAPSHOT_VERSION) throw new Error("Keine passende VoChat-Inhaltsdatei.");
      const current = await schemaVersion(t);
      if (ctl.schema && current && String(ctl.schema) > current) throw new Error(`Snapshot stammt von einer neueren Version (Schema ${ctl.schema}, Server ${current}).`);
      createdAt = Number(ctl.createdAt);
      log(`Aktualisierung mit Stand ${new Date(createdAt).toISOString().slice(0, 10)}`);
    } else if (typeof ctl.table === "string") {
      if (!STAGED.includes(ctl.table)) continue;
      const known = new Set(await tableColumns(t, ctl.table));
      const inFile = ctl.columns as string[];
      keep = inFile.flatMap((c, i) => (known.has(c) ? [i] : []));
      const cols = keep.map((i) => inFile[i]);
      if (cols.length === 0) continue;
      table = ctl.table;
      count = 0;
      columns.set(table, cols);
      await t.exec(`CREATE TEMP TABLE snap_${table} AS SELECT ${cols.join(", ")} FROM ${table} WHERE 1 = 0`);
    } else if (typeof ctl.end === "string") {
      if (table !== ctl.end) continue;
      await flush();
      if (Number(ctl.rows) !== count) throw new Error(`${table}: ${count} Zeilen gelesen, laut Datei ${ctl.rows}`);
      const key = columns.get(table)!.includes("lexeme_id") ? "lexeme_id" : "id";
      await t.exec(`CREATE INDEX snap_${table}_key ON snap_${table} (${key})`);
      if (t.dialect === "postgres") await t.exec(`ANALYZE snap_${table}`);
      table = null;
    } else if (ctl.done === true) {
      if (!columns.has("lexemes") || !columns.has("categories")) throw new Error("Die Datei enthält kein Wörterbuch.");
      return { createdAt, columns };
    }
  }
  throw new Error("Datei ist unvollständig (Endmarke fehlt) – nichts übernommen.");
}

async function insertRows(t: Db, table: string, cols: string[], rows: Param[][]): Promise<void> {
  const row = `(${cols.map(() => "?").join(", ")})`;
  for (const part of chunks(rows, Math.max(1, Math.floor(5000 / cols.length)))) {
    await t.run(`INSERT INTO ${table} (${cols.join(", ")}) VALUES ${part.map(() => row).join(", ")}`, part.flat());
  }
}

/** Öffentliche VoChat-Sammlungen (Themen, Lieder) erneuern; Verweise auf die IDs dieser Datenbank umschreiben. */
async function updateCollections(t: Db, columns: Map<string, string[]>): Promise<number> {
  await ensureSystemUser(t, Date.now());
  const ids = new Map((await t.all<{ old_id: number; new_id: number }>("SELECT old_id, new_id FROM snap_map WHERE old_id <> new_id")).map((r) => [Number(r.old_id), Number(r.new_id)]));
  const translate = (json: string) => {
    const value = JSON.parse(json) as unknown;
    return repoint(value, ids) ? JSON.stringify(value) : json;
  };
  let changed = 0;
  const publicCols = columns.get("public_collections");
  if (publicCols) {
    const set = publicCols.filter((c) => c !== "id" && c !== "user_id");
    for (const r of await t.all<Record<string, Param>>("SELECT * FROM snap_public_collections")) {
      const items = translate(String(r.items));
      const live = await t.get<Record<string, Param>>("SELECT * FROM public_collections WHERE id = ?", [r.id]);
      if (live && (live.user_id !== SYSTEM_USER_ID || set.every((c) => c === "updated_at" || String(live[c]) === String(c === "items" ? items : r[c])))) continue;
      const all = ["id", "user_id", ...set];
      await t.run(
        `INSERT INTO public_collections (${all.join(", ")}) VALUES (${all.map(() => "?").join(", ")}) ON CONFLICT (id) DO UPDATE SET ${set.map((c) => `${c} = excluded.${c}`).join(", ")}`,
        all.map((c) => (c === "user_id" ? SYSTEM_USER_ID : c === "items" ? items : r[c])),
      );
      changed++;
    }
  }
  const syncCols = columns.get("sync_rows");
  if (syncCols) {
    const set = syncCols.filter((c) => c !== "id" && c !== "entity");
    for (const r of await t.all<Record<string, Param>>("SELECT * FROM snap_sync_rows")) {
      const data = translate(String(r.data));
      const live = await t.get<{ data: string }>("SELECT data FROM sync_rows WHERE user_id = ? AND entity = ? AND id = ?", [SYSTEM_USER_ID, r.entity, r.id]);
      if (live?.data === data) continue;
      const seq = (await t.get<{ value: number }>("UPDATE counters SET value = value + 1 WHERE name = 'seq' RETURNING value"))!.value;
      const all = ["user_id", "entity", "id", "seq", ...set];
      await t.run(
        `INSERT INTO sync_rows (${all.join(", ")}) VALUES (${all.map(() => "?").join(", ")})
         ON CONFLICT (user_id, entity, id) DO UPDATE SET seq = excluded.seq, ${set.map((c) => `${c} = excluded.${c}`).join(", ")}`,
        all.map((c) => (c === "user_id" ? SYSTEM_USER_ID : c === "seq" ? seq : c === "data" ? data : r[c])),
      );
    }
  }
  return changed;
}
