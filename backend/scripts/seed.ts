/**
 * Seed-Aufgaben von der Kommandozeile – dieselben, die der Admin-Bereich unter „Daten“ startet.
 *
 *   npm run seed -- initial                      # alles in der richtigen Reihenfolge (wie „Wörterbuch und Inhalte aufbauen“)
 *   npm run seed -- supplement                   # einzelne Aufgabe: starter | jmdict | kaikki | translations | wiktionary-de | supplement | course | frequency | public-collections | snapshot
 *   npm run seed -- initial --db data/build.db   # in eine andere Datenbank (z. B. um einen Snapshot zu bauen)
 *
 * Optionen: --db <ziel> (Standard: DATABASE_URL oder data/vochat.db), --force (JMdict trotz gleicher Version neu importieren).
 * Läuft ohne Server. Große Importe sind mit SQLite um ein Vielfaches schneller als über Postgres – für einen
 * Snapshot deshalb in eine SQLite-Datei bauen und mit `npm run snapshot:export` exportieren.
 */
import { resolve } from "node:path";
import { openDatabase } from "../src/db/index.js";
import { markPending, publishAndLog } from "../src/packs.js";
import { backendDir, parseArgs } from "../src/seeds/dictionary.js";
import { SEED_TASKS } from "../src/seeds/jobs.js";

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  const task = SEED_TASKS.find((t) => t.id === command);
  if (!task) throw new Error(`Aufgabe fehlt oder unbekannt. Möglich: ${SEED_TASKS.map((t) => t.id).join(" | ")}`);
  const avail = task.available();
  if (!avail.ok) throw new Error(`Nicht verfügbar – es fehlt: ${avail.missing.join(", ")}`);
  const target = flags.db ?? process.env.DATABASE_URL ?? process.env.DB_PATH ?? "data/vochat.db";
  const db = await openDatabase(/^(postgres|pglite:)/.test(target) ? target : resolve(backendDir, target));
  const started = Date.now();
  try {
    console.log(`▶ ${task.title}`);
    await markPending(db, "*");
    await task.run(db, console.log, { force: "force" in flags });
    await publishAndLog(db, console.log);
    console.log(`fertig in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
