/**
 * Entwicklerwerkzeug: füllt einen Direktchat zwischen zwei Konten mit vielen Nachrichten
 * (für Performance-Tests der virtualisierten Chat-Ansicht). Macht die beiden zu Freunden.
 *
 *   npm run seed:chat -w backend -- --a anna@example.com --b ben@example.com --count 5000
 */
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { openDatabase } from "../src/db/index.js";
import { openDm } from "../src/chat.js";

const args = Object.fromEntries(process.argv.slice(2).join(" ").split("--").filter(Boolean).map((p) => p.trim().split(/\s+/)));
const backendDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const target = process.env.DATABASE_URL ?? process.env.DB_PATH ?? "data/vochat.db";
const db = await openDatabase(/^(postgres|pglite:)/.test(target) ? target : resolve(backendDir, target));
const id = async (email: string) => (await db.get<{ id: string }>("SELECT id FROM users WHERE email = ?", [email.toLowerCase()]))?.id;
const a = await id(args.a);
const b = await id(args.b);
if (!a || !b) throw new Error("Konten nicht gefunden (--a, --b)");
const [low, high] = [a, b].sort();
await db.run(
  `INSERT INTO friendships (user_low, user_high, status, requested_by, created_at) VALUES (?, ?, 'accepted', ?, ?)
   ON CONFLICT (user_low, user_high) DO UPDATE SET status = 'accepted'`,
  [low, high, a, Date.now()],
);
const dm = await openDm(db, a, b, Date.now());
if (!dm.ok) throw new Error(dm.error);
const count = Number(args.count ?? 2000);
const words = "hola qué tal muy bien gracias y tú hoy comí paella con mis amigos mañana vamos al cine la película es buena".split(" ");
/** Wie in echten Sprachchats: dazwischen Sätze in anderen Sprachen und mit anderer Schrift, Antworten, Reaktionen, Korrekturen. */
const others = ["Ich komme heute etwas später, der Zug hat Verspätung.", "See you tomorrow at the station, take care!", "سلام، حال شما چطور است؟ من امروز خوبم.", "Danke!", "کتاب من کجاست؟"];
const start = Date.now() - count * 60_000;
await db.tx(async (t) => {
  for (let i = 0; i < count; i++) {
    const len = 2 + ((i * 7) % 30);
    const text = i % 6 === 5 ? others[i % others.length] : Array.from({ length: len }, (_, j) => words[(i + j * 3) % words.length]).join(" ");
    const body = text + (i % 9 === 0 ? " 😀" : "") + ` #${i}`;
    await t.run("INSERT INTO chat_messages (conversation_id, author_id, kind, body, created_at) VALUES (?, ?, 'text', ?, ?)", [
      dm.id,
      i % 2 ? a : b,
      body,
      start + i * 60_000,
    ]);
  }
  const { first } = (await t.get<{ first: number }>("SELECT MIN(id) AS first FROM chat_messages WHERE conversation_id = ?", [dm.id]))!;
  const now = Date.now();
  await t.run("UPDATE chat_messages SET reply_to = id - 7 WHERE conversation_id = ? AND id % 23 = 0 AND id > ?", [dm.id, Number(first) + 7]);
  await t.run("UPDATE chat_messages SET correction = 'muy ' || body, corrected_by = ?, changed_at = ? WHERE conversation_id = ? AND author_id = ? AND id % 31 = 0", [a, now, dm.id, b]);
  await t.run("INSERT INTO chat_reactions (message_id, user_id, emoji, created_at) SELECT id, ?, '👍', ? FROM chat_messages WHERE conversation_id = ? AND id % 17 = 0", [a, now, dm.id]);
  await t.run("UPDATE conversations SET last_message_at = ? WHERE id = ?", [Date.now(), dm.id]);
});
console.log(JSON.stringify({ conversationId: dm.id, count }));
await db.close?.();
