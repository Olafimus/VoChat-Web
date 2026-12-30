/**
 * Wörterbuch-Import.
 *
 *   npm run import:dictionary -- starter                 # alle Quellen des Presets
 *   npm run import:dictionary -- frequency --lang de --url <url|file>
 *   npm run import:dictionary -- wordhoard --lang de --file data/sources/wordhoard-de-top2000.csv
 *   npm run import:dictionary -- kaikki --lang de --gloss-lang en --file German.jsonl
 *   npm run import:dictionary -- freedict --from es --to en --file spa-eng.tei
 *   npm run import:dictionary -- jmdict --file data/cache/jmdict-eng-3.6.2.json [--force]   # Japanisch (jmdict-simplified)
 *   npm run import:dictionary -- jmdict-examples --file data/cache/jmdict-examples-eng-3.6.2.json
 *   npm run import:dictionary -- legacy-fa-de --file data/sources/legacy-fa-de.json
 *   npm run import:dictionary -- wiktionary-de [--file raw-wiktextract-data.jsonl.gz] [--frequency de_50k.txt]   # deutsche Grundwörter
 *   npm run import:dictionary -- course           # Lernpfad- und Themenwörter (Kursinhalte)
 *   npm run import:dictionary -- commons-audio --lang de [--max 20000]   # Lingua-Libre-Aufnahmen (Links)
 *
 * Optionen: --db <ziel> (Standard: DATABASE_URL oder data/vochat.db), --limit <n> (Häufigkeit).
 * Entfernte Dateien (http/https) werden nach data/cache geladen.
 */
import { resolve } from "node:path";
import { openDatabase } from "../src/db/index.js";
import { markPending, publishAndLog } from "../src/packs.js";
import { backendDir, parseArgs, runOne, runStarter } from "../src/seeds/dictionary.js";

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (!command) throw new Error("Befehl fehlt (starter | frequency | wordhoard | kaikki | freedict | jmdict | jmdict-examples | legacy-fa-de | wiktionary-de | course | commons-audio)");
  const target = flags.db ?? process.env.DATABASE_URL ?? process.env.DB_PATH ?? "data/vochat.db";
  const db = await openDatabase(/^(postgres|pglite:)/.test(target) ? target : resolve(backendDir, target));
  const started = Date.now();

  // Danach neue Paketversion, sonst erfahren Geräte mit geladenem Paket nichts davon (bricht der Lauf ab, holt es der Serverstart nach).
  await markPending(db, "*");
  if (command === "starter") await runStarter(db, console.log);
  else await runOne(db, command, flags, console.log);
  console.log(`fertig in ${((Date.now() - started) / 1000).toFixed(1)}s`);
  await publishAndLog(db, console.log);
  await db.close();
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
