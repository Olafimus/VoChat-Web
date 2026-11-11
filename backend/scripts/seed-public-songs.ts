/**
 * Legt die gemeinfreien Lied- und Themen-Sammlungen als öffentliche Medien-Sammlungen an (Logik: src/seeds/publicCollections.ts).
 * Vorher `import:dictionary` ausführen. Eigentümer ist ein System-Konto ohne Anmeldung. Ausführen: npm run seed:songs
 */
import { resolve } from "node:path";
import { openDatabase } from "../src/db/index.js";
import { backendDir } from "../src/seeds/dictionary.js";
import { seedPublicCollections } from "../src/seeds/publicCollections.js";

const target = process.env.DATABASE_URL ?? process.env.DB_PATH ?? "data/vochat.db";
const db = await openDatabase(/^(postgres|pglite:)/.test(target) ? target : resolve(backendDir, target));
await seedPublicCollections(db, { log: console.log });
await db.close();
