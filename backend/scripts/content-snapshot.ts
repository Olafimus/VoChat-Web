/**
 * Inhalts-Snapshot (Wörterbuch, Experten-Bewertungen, öffentliche Sammlungen – ohne Nutzer) als Datei.
 *
 *   npm run snapshot:export -- data/snapshot/vochat-content.jsonl.gz
 *   npm run snapshot:import -- data/snapshot/vochat-content.jsonl.gz     # nur in eine DB mit leerem Wörterbuch
 *
 * Datenbank wie beim Server: DATABASE_URL / DB_PATH (oder --db <ziel>).
 */
import { createWriteStream, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import { openDatabase } from "../src/db/index.js";
import { recordRun } from "../src/importers/common.js";
import { markPending, publishAndLog } from "../src/packs.js";
import { backendDir, jsonlLines, parseArgs } from "../src/seeds/dictionary.js";
import { importSnapshot, snapshotLines } from "../src/snapshot.js";

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const file = process.argv.slice(3).find((a) => !a.startsWith("--") && a !== flags.db);
  if ((command !== "export" && command !== "import") || !file) throw new Error("Aufruf: content-snapshot.ts export|import <datei.jsonl.gz> [--db <ziel>]");
  const target = flags.db ?? process.env.DATABASE_URL ?? process.env.DB_PATH ?? "data/vochat.db";
  const db = await openDatabase(/^(postgres|pglite:)/.test(target) ? target : resolve(backendDir, target));
  const path = resolve(file);
  const started = Date.now();
  try {
    if (command === "export") {
      mkdirSync(dirname(path), { recursive: true });
      const lines = Readable.from(snapshotLines(db));
      if (path.endsWith(".gz")) await pipeline(lines, createGzip(), createWriteStream(path));
      else await pipeline(lines, createWriteStream(path));
      console.log(`exportiert nach ${path}`);
    } else {
      await markPending(db, "*");
      const r = await importSnapshot(db, jsonlLines(path), console.log);
      const rows = Object.values(r.tables).reduce((a, b) => a + b, 0);
      await recordRun(db, "snapshot", null, `${path.split(/[\\/]/).pop()}@${new Date(r.createdAt).toISOString().slice(0, 10)}`, rows);
      console.log(`${rows.toLocaleString("de-DE")} Zeilen eingespielt`);
      await publishAndLog(db, console.log);
    }
    console.log(`fertig in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
