import { beforeEach, describe, expect, it } from "vitest";
import type { Note, UnknownWords, UsageStats } from "@vochat/shared";
import { createApp } from "../src/app.js";
import type { MessageView } from "../src/chat.js";
import type { Db } from "../src/db/index.js";
import { addGloss, addLexeme, testDb } from "./helpers.js";

let db: Db;
let app: ReturnType<typeof createApp>;
let t = Date.UTC(2026, 10, 4, 12);
const req = (path: string, token: string, method = "GET", body?: unknown) =>
  app.request(path, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
const json = async <T>(r: Response | Promise<Response>) => (await (await r).json()) as T;
const user = (name: string) => json<{ token: string; user: { id: string } }>(req("/auth/register", "", "POST", { email: `${name}@example.com`, password: "geheimes-passwort", name, nativeLang: "de" }));

beforeEach(async () => {
  db = await testDb();
  app = createApp({ db, now: () => (t += 1000) });
});

describe("Sprache und Wörter in Chats", () => {
  it("hängt die Sprache an die Nachricht und zählt eigene Wörter und Formen", async () => {
    const [a, b] = [await user("Anna"), await user("Ben")];
    await req("/me", a.token, "PATCH", { learnLangs: [{ lang: "fa", targetCefr: null }, { lang: "en", targetCefr: null }] });
    const book = await addLexeme(db, { lang: "fa", lemma: "کتاب", pos: "noun", rank: 100 });
    await addGloss(db, book, "de", "Buch");
    const home = await addLexeme(db, { lang: "en", lemma: "home", pos: "noun", rank: 100 });
    await addGloss(db, home, "de", "Zuhause");
    const { id } = await json<{ id: string }>(req("/conversations", a.token, "POST", { userId: b.user.id }));
    const send = (body: string, who = a) => json<MessageView>(req(`/conversations/${id}/messages`, who.token, "POST", { body }));

    const fa = await send("کتاب کتاب‌ها کتاب");
    const en = await send("I want to go home");
    const mixed = await send("Das ist mein کتاب");
    expect([fa.lang, en.lang, mixed.lang, (await send("ok")).lang]).toEqual(["fa", "en", "de", null]);
    await send("کتاب", b);

    const usage = (lang: string) => json<UsageStats>(req(`/usage?lang=${lang}&native=de`, a.token));
    let fu = await usage("fa");
    expect(fu.used).toEqual({ [book]: 4 });
    expect(fu.messages).toBe(2);
    expect(fu.top[0]).toMatchObject({ n: 4, lexeme: { lemma: "کتاب", gloss: "Buch" } });
    expect(Object.values(fu.slots).reduce((x, y) => x + y, 0)).toBeGreaterThan(0);
    expect((await usage("en")).used).toEqual({ [home]: 1 });
    expect((await usage("de")).words).toBe(0); // Muttersprache zählt nicht

    // Bearbeiten und Löschen zählen neu.
    await req(`/messages/${mixed.id}`, a.token, "PATCH", { body: "Das ist mein Buch" });
    await req(`/messages/${en.id}`, a.token, "DELETE");
    fu = await usage("fa");
    expect(fu.used).toEqual({ [book]: 3 });
    expect((await usage("en")).words).toBe(0);

    // Sprache von Hand: bleibt auch nach dem Bearbeiten, nur die Verfasserin darf.
    expect((await req(`/messages/${mixed.id}/lang`, b.token, "POST", { lang: "en" })).status).toBe(404);
    expect((await req(`/messages/${mixed.id}/lang`, a.token, "POST", { lang: "xx" })).status).toBe(400);
    expect(await json(req(`/messages/${mixed.id}/lang`, a.token, "POST", { lang: "en" }))).toMatchObject({ lang: "en", langManual: true });
    expect(await json(req(`/messages/${mixed.id}`, a.token, "PATCH", { body: "Hallo du" }))).toMatchObject({ lang: "en" });
    expect(await json(req(`/messages/${mixed.id}/lang`, a.token, "POST", { lang: null }))).toMatchObject({ lang: "de", langManual: false });
  });

  it("verwirft die Korrektur beim Bearbeiten, aber nicht beim unveränderten Speichern", async () => {
    const [a, b] = [await user("Anna"), await user("Ben")];
    const { id } = await json<{ id: string }>(req("/conversations", a.token, "POST", { userId: b.user.id }));
    const m = await json<MessageView>(req(`/conversations/${id}/messages`, a.token, "POST", { body: "Ich bin gegangen Hause" }));
    await req(`/messages/${m.id}/correction`, b.token, "POST", { body: "Ich bin nach Hause gegangen" });
    expect((await json<MessageView>(req(`/messages/${m.id}`, a.token, "PATCH", { body: "Ich bin gegangen Hause" }))).correction?.byId).toBe(b.user.id);
    expect((await json<MessageView>(req(`/messages/${m.id}`, a.token, "PATCH", { body: "Ich bin nach Hause gegangen" }))).correction).toBeNull();
  });
});

describe("Unbekannte Wörter aus Chats", () => {
  async function setup() {
    const [a, b, c] = [await user("Anna"), await user("Ben"), await user("Cleo")];
    await req("/me", a.token, "PATCH", { learnLangs: [{ lang: "fa", targetCefr: null }] });
    // Für Ben ist Persisch die Muttersprache: Seine Nachrichten sind für Anna Lernstoff.
    await req("/me", b.token, "PATCH", { nativeLang: "fa" });
    const word = async (lemma: string, rank: number) => {
      const id = await addLexeme(db, { lang: "fa", lemma, pos: "noun", rank });
      await addGloss(db, id, "de", lemma);
      return id;
    };
    const ids = { book: await word("کتاب", 100), water: await word("آب", 101), bread: await word("نان", 102), tree: await word("درخت", 103), secret: await word("راز", 104) };
    const open = async (x: typeof a, y: typeof a) => (await json<{ id: string }>(req("/conversations", x.token, "POST", { userId: y.user.id }))).id;
    const chat = await open(a, b);
    const foreign = await open(b, c);
    const send = (conv: string, who: typeof a, body: string) => json<MessageView>(req(`/conversations/${conv}/messages`, who.token, "POST", { body }));
    const unknown = (token: string, query = "") => json<UnknownWords>(req(`/usage/unknown?lang=fa&native=de${query}`, token));
    return { a, b, c, ids, chat, foreign, send, unknown };
  }

  it("zählt fremde Nachrichten, nur aus eigenen Chats, häufigste zuerst", async () => {
    const { a, b, c, ids, chat, foreign, send, unknown } = await setup();
    await send(chat, b, "کتاب");
    const last = await send(chat, b, "آب آب کتاب آب");
    await send(foreign, c, "راز");
    const deleted = await send(chat, b, "درخت");
    await req(`/messages/${deleted.id}`, b.token, "DELETE");

    const mine = await unknown(a.token);
    expect(mine.items.map((i) => [i.lexeme.id, i.n, i.stage])).toEqual([[ids.water, 3, "new"], [ids.book, 2, "new"]]);
    expect(mine).toMatchObject({ total: 2, counts: { new: 2, met: 0 }, pending: 0 });
    expect(mine.items[0]!.example).toMatchObject({ conversationId: chat, messageId: last.id, text: "آب آب کتاب آب" });
    expect((await unknown(a.token, "&offset=1&limit=1")).items.map((i) => i.lexeme.id)).toEqual([ids.book]);

    // Wer nicht im Chat ist, sieht nichts davon.
    expect((await unknown(c.token)).items.map((i) => i.lexeme.id)).toEqual([ids.secret]);
    expect((await app.request("/usage/unknown?lang=fa&native=de")).status).toBe(401);
    // Die eigene Auswertung zählt fremde Nachrichten nicht, und die Muttersprache auch nicht.
    expect((await json<UsageStats>(req("/usage?lang=fa&native=de", a.token))).words).toBe(0);
    expect((await json<UsageStats>(req("/usage?lang=fa&native=fa", b.token))).words).toBe(0);
  });

  it("schließt Gelerntes aus und trennt neu von kennengelernt", async () => {
    const { a, b, ids, chat, send, unknown } = await setup();
    await send(chat, b, "کتاب آب نان درخت");
    const now = Date.now();
    const card = (id: string, lemma: string, lexemeId: number | null, patch: Record<string, unknown>) => ({
      entity: "cards",
      row: {
        id, lang: "fa", lemma, lexemeId, gloss: null, note: "", cefr: null, status: "new", ease: 2.5, intervalDays: 0, dueAt: now, reps: 0, lapses: 0,
        createdAt: now, updatedAt: now, deleted: false, ...patch,
      },
    });
    const pushed = await json<{ accepted: number }>(
      req("/sync/push", a.token, "POST", {
        ops: [
          card("card-book1", "کتاب", ids.book, { status: "learning", lastReviewAt: now }),
          card("card-water", "آب", null, { ignored: true }),
          card("card-bread", "نان", ids.bread, { introducedAt: now }),
          card("card-tree1", "درخت", ids.tree, {}),
        ],
      }),
    );
    expect(pushed.accepted).toBe(4);
    const all = await unknown(a.token);
    expect(all.items.map((i) => [i.lexeme.id, i.stage]).sort()).toEqual([[ids.bread, "met"], [ids.tree, "new"]].sort());
    expect(all.counts).toEqual({ new: 1, met: 1 });
    expect((await unknown(a.token, "&stage=new")).items.map((i) => i.lexeme.id)).toEqual([ids.tree]);
    expect((await unknown(a.token, "&stage=met")).items.map((i) => i.lexeme.id)).toEqual([ids.bread]);
  });

  it("behält Nachrichtenbezug und Zitat einer Notiz beim Abgleich", async () => {
    const a = await user("Anna");
    const now = Date.now();
    const links = [{ type: "chat", id: "conv-1", label: "Ben", messageId: 12, quote: "سلام" }];
    const row = { id: "note-0001", title: "سلام", body: "Gruß", lang: "fa", links, createdAt: now, updatedAt: now, deleted: false };
    expect(await json(req("/sync/push", a.token, "POST", { ops: [{ entity: "notes", row }] }))).toMatchObject({ accepted: 1 });
    const pulled = await json<{ changes: { entity: string; row: Note }[] }>(req("/sync/changes?since=0", a.token));
    expect(pulled.changes.find((c) => c.entity === "notes")!.row.links).toEqual(links);
  });
});
