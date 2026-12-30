/**
 * Datenbank zurücksetzen: alles löschen (Konten, Lernstände, Chats, Wörterbuch, Medien) und wie eine frische
 * Installation neu aufbauen. Aufrufer: `npm run db:reset` und Verwaltung → Daten.
 *
 * Schema, Admin-Konto und Protokoll entstehen in EINER Transaktion: Scheitert etwas (z. B. kein brauchbares
 * Admin-Passwort), bleibt die alte Datenbank unverändert. Das Wörterbuch spielt danach der Aufrufer ein.
 */
import type { LangCode } from "@vochat/shared";
import { bootstrapAdmin, type InitialAdminConfig } from "./bootstrap.js";
import { grantRole } from "./community.js";
import { migrate, type Db } from "./db/index.js";
import type { MediaStore } from "./media.js";
import { PACK_FLOOR } from "./packs.js";
import { createUser } from "./users.js";

export class ResetError extends Error {}

export interface ResetOptions {
  /** Admin aus ADMIN_EMAIL/ADMIN_PASSWORD. */
  initialAdmin: InitialAdminConfig | null;
  /** Dieses Konto mit E-Mail, Name und Passwort übernehmen (Reset aus dem Admin-Bereich). */
  keepAdminId?: string;
  media?: MediaStore | null;
  now?: number;
  log?: (line: string) => void;
}

/** Alle Tabellen entfernen. Nur innerhalb einer Transaktion aufrufen. */
async function dropEverything(t: Db): Promise<void> {
  if (t.dialect === "postgres") {
    const row = await t.get<{ name: string }>("SELECT current_schema() AS name");
    const schema = `"${row!.name.replace(/"/g, '""')}"`;
    await t.exec(`DROP SCHEMA ${schema} CASCADE; CREATE SCHEMA ${schema};`);
    return;
  }
  const tables = await t.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
  for (const { name } of tables) await t.exec(`DROP TABLE "${name.replace(/"/g, '""')}"`);
}

export async function resetDatabase(db: Db, opts: ResetOptions): Promise<void> {
  const now = opts.now ?? Date.now();
  const log = opts.log ?? console.log;
  // SQLite prüft Fremdschlüssel sonst bei jedem DROP TABLE; innerhalb einer Transaktion lässt sich das nicht umschalten.
  if (db.dialect === "sqlite") await db.exec("PRAGMA foreign_keys = OFF");
  try {
    await db.tx(async (t) => {
      // Das Geheimnis der Installation bleibt: Der laufende Server hat es im Speicher.
      const secret = await t.get<{ value: string }>("SELECT value FROM app_settings WHERE key = 'app_secret'");
      // Paket-Versionen zählen weiter, damit Geräte mit altem Stand das neue Wörterbuch als neuer erkennen.
      const versions = await t.all<{ key: string; value: string }>(
        `SELECT key, value FROM app_settings WHERE key LIKE '${PACK_FLOOR}%' AND key NOT IN (SELECT '${PACK_FLOOR}' || lang FROM dict_versions)
         UNION ALL SELECT '${PACK_FLOOR}' || lang, CAST(version AS TEXT) FROM dict_versions`,
      );
      const keep = opts.keepAdminId
        ? await t.get<{ email: string; name: string; password_hash: string; native_lang: LangCode }>(
            "SELECT email, name, password_hash, native_lang FROM users WHERE id = ?",
            [opts.keepAdminId],
          )
        : undefined;

      await dropEverything(t);
      await migrate(t);

      if (secret) await t.run("INSERT INTO app_settings (key, value) VALUES ('app_secret', ?)", [secret.value]);
      for (const v of versions) await t.run("INSERT INTO app_settings (key, value) VALUES (?, ?)", [v.key, v.value]);

      // Bewusst eine neue ID: Geräte erkennen daran das neue Konto und verwerfen ihren alten Abgleich-Stand.
      if (keep) {
        const id = await createUser(t, { email: keep.email, name: keep.name, nativeLang: keep.native_lang, passwordHash: keep.password_hash }, now);
        await grantRole(t, id, "admin", "", now);
      } else if ((await bootstrapAdmin(t, opts.initialAdmin, now, log)) !== "created") {
        throw new ResetError(
          "Kein Admin-Konto möglich: ADMIN_EMAIL und ADMIN_PASSWORD (mindestens 8 Zeichen) müssen gesetzt sein. Es wurde nichts gelöscht.",
        );
      }
      await t.run("INSERT INTO audit_log (actor_id, action, item_type, item_id, created_at) VALUES (NULL, 'admin.db_reset', 'database', '', ?)", [now]);
    });
  } finally {
    if (db.dialect === "sqlite") await db.exec("PRAGMA foreign_keys = ON");
  }
  log("Datenbank geleert, Schema und Admin-Konto neu angelegt.");

  if (!opts.media) return;
  if (!opts.media.clear) return log("Hinweis: Dateien im S3-Speicher werden nicht gelöscht – den Bucket bitte selbst leeren.");
  try {
    await opts.media.clear();
    log("Hochgeladene Bilder und Aufnahmen gelöscht.");
  } catch (err) {
    log(`Hochgeladene Dateien nicht vollständig gelöscht: ${err instanceof Error ? err.message : err}`);
  }
}
