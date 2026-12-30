/**
 * Datenbank zurücksetzen und die Initial-Datenbank einspielen.
 *
 *   npm run db:reset                 # zeigt nur, was gelöscht würde
 *   npm run db:reset -- --yes        # löscht wirklich alles und baut neu auf
 *   npm run db:reset -- --yes --empty   # ohne Wörterbuch (leer lassen)
 *
 * Ziel: --db, sonst DATABASE_URL / DB_PATH / data/vochat.db. Admin-Konto aus ADMIN_EMAIL und ADMIN_PASSWORD.
 * Den Server vorher anhalten (Raspberry Pi: siehe deploy/raspi/README.md).
 */
import { resolve } from "node:path";
import { loadInitialAdmin } from "../src/bootstrap.js";
import { loadConfig } from "../src/config.js";
import { openDatabase } from "../src/db/index.js";
import { createMediaStore } from "../src/media.js";
import { markPending, publishAndLog } from "../src/packs.js";
import { resetDatabase } from "../src/reset.js";
import { backendDir, parseArgs } from "../src/seeds/dictionary.js";
import { SEED_TASKS } from "../src/seeds/jobs.js";

async function main() {
  // Der Parser erwartet zuerst ein Kommando.
  const { flags } = parseArgs(["reset", ...process.argv.slice(2)]);
  const config = loadConfig();
  const target = flags.db ?? config.database;
  const isServer = /^(postgres(ql)?:|pglite:)/.test(target);
  const shown = target.replace(/\/\/([^:/@]+):[^@]*@/, "//$1:***@");
  const db = await openDatabase(isServer ? target : resolve(backendDir, target));
  try {
    const count = async (table: string, where = "") => Number((await db.get<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} ${where}`))?.n ?? 0);
    console.log(`Datenbank: ${shown}`);
    console.log(`Enthält ${await count("users", "WHERE password_hash <> 'disabled'")} Konten, ${await count("sync_rows")} Lern-Einträge, ${await count("lexemes")} Wörter.`);
    if (!("yes" in flags)) {
      console.log("Nichts geändert. Zum endgültigen Löschen mit --yes aufrufen (vorher Backup machen).");
      return;
    }
    // Medien gehören zur eingestellten Datenbank: bei einem anderen Ziel (--db) nicht anfassen.
    await resetDatabase(db, { initialAdmin: loadInitialAdmin(), media: flags.db ? null : await createMediaStore(config.media) });

    const snapshot = SEED_TASKS.find((t) => t.id === "snapshot")!;
    if ("empty" in flags) return;
    const available = snapshot.available();
    if (!available.ok) {
      console.log(`Keine Initial-Datenbank gefunden (${available.missing.join(", ")}) – das Wörterbuch ist leer.`);
      return;
    }
    await markPending(db, "*");
    await snapshot.run(db, console.log, {});
    await publishAndLog(db, console.log);
    console.log("Fertig.");
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
