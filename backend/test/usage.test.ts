import { beforeEach, describe, expect, it } from "vitest";
import type { UsageStats } from "@vochat/shared";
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
