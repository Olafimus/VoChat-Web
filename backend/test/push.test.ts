import { createECDH, createPublicKey, verify } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { RELEASE_NEWS, type PushPayload } from "@vochat/shared";
import { createApp } from "../src/app.js";
import type { Db } from "../src/db/index.js";
import { localTime, PushService } from "../src/push.js";
import { createVapidKeys, encryptPush, isPushEndpoint, vapidHeader, type PushResult } from "../src/webpush.js";
import { testDb } from "./helpers.js";

describe("Web Push", () => {
  it("verschlüsselt wie im Beispiel aus RFC 8291", () => {
    const body = encryptPush(
      { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" },
      "When I grow up, I want to be a watermelon",
      { privateKey: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw", salt: "DGv6ra1nlYgDCS1FRnbzlw" },
    );
    expect(body.toString("base64url")).toBe(
      "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN",
    );
  });

  it("unterschreibt die Absenderkennung gültig", () => {
    const keys = createVapidKeys();
    const [, token] = /t=([^,]+)/.exec(vapidHeader("https://fcm.googleapis.com/fcm/send/x", keys, "mailto:a@b.invalid", 0))!;
    const [head, claims, signature] = token!.split(".");
    const { d: _d, ...pub } = keys.privateJwk;
    expect(verify("sha256", Buffer.from(`${head}.${claims}`), { key: createPublicKey({ key: pub, format: "jwk" }), dsaEncoding: "ieee-p1363" }, Buffer.from(signature!, "base64url"))).toBe(true);
    expect(JSON.parse(Buffer.from(claims!, "base64url").toString())).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "mailto:a@b.invalid" });
  });

  it("spricht nur bekannte Push-Dienste an", () => {
    for (const ok of ["https://fcm.googleapis.com/fcm/send/a", "https://web.push.apple.com/Q", "https://updates.push.services.mozilla.com/wpush/v2/x", "https://db5p.notify.windows.com/w/?token=a"]) expect(isPushEndpoint(ok)).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://fcm.googleapis.com.evil.example/x", "https://fcm.googleapis.com:8080/x", "https://evilpush.apple.com.example", "https://db/x", "x"]) expect(isPushEndpoint(bad)).toBe(false);
  });
});

let db: Db;
let app: ReturnType<typeof createApp>;
let push: PushService;
let t = 0;
let sent: { to: string; p: PushPayload }[];
let answer: PushResult;
const later = () => new Promise((r) => setTimeout(r, 30));

const req = (path: string, token: string, method = "GET", body?: unknown) =>
  app.request(path, { method, headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: body === undefined ? undefined : JSON.stringify(body) });
const user = async (name: string) =>
  (await (await req("/auth/register", "", "POST", { email: `${name}@example.com`, password: "geheimes-passwort", name, nativeLang: "de" })).json()) as { token: string; user: { id: string } };
const device = (id: string, over: object = {}) => {
  const ecdh = createECDH("prime256v1");
  return {
    endpoint: `https://fcm.googleapis.com/fcm/send/${id}`,
    keys: { p256dh: ecdh.generateKeys().toString("base64url"), auth: Buffer.alloc(16, 7).toString("base64url") },
    kinds: ["chat"], preview: true, reviewAt: 18 * 60, timeZone: "Europe/Berlin", uiLang: "de", ...over,
  };
};
const card = (id: string, over: object) => ({
  entity: "cards",
  row: { id: `card-${id}-000`, lang: "fa", lemma: id, lexemeId: null, gloss: null, note: "", cefr: null, status: "review", ease: 2.5, intervalDays: 1, dueAt: 0, reps: 1, lapses: 0, createdAt: 1, updatedAt: 1, deleted: false, ...over },
});

beforeEach(async () => {
  db = await testDb();
  sent = [];
  answer = "sent";
  t = Date.UTC(2026, 10, 4, 10); // 11 Uhr in Berlin
  push = new PushService(db, "schluessel", async (to, payload) => (sent.push({ to: to.endpoint.split("/").pop()!, p: JSON.parse(payload) as PushPayload }), answer), "v2", () => t);
  app = createApp({ db, push, now: () => (t += 1000) });
});

describe("Mitteilungen", () => {
  it("meldet Chatnachrichten nur den anderen, auf Wunsch ohne Text, und räumt abgemeldete Geräte weg", async () => {
    const [a, b] = [await user("Anna"), await user("Ben")];
    expect((await req("/push/key", a.token)).status).toBe(200);
    expect((await req("/push/subscriptions", a.token, "POST", device("a"))).status).toBe(200);
    await req("/push/subscriptions", b.token, "POST", device("b"));
    await req("/push/subscriptions", b.token, "POST", device("b2", { preview: false, uiLang: "en" }));
    await req("/push/subscriptions", b.token, "POST", device("b3", { kinds: ["review"] }));
    expect((await req("/push/subscriptions", b.token, "POST", device("x", { endpoint: "https://db:5432/" }))).status).toBe(400);
    const { id } = (await (await req("/conversations", a.token, "POST", { userId: b.user.id })).json()) as { id: string };
    const m = (await (await req(`/conversations/${id}/messages`, a.token, "POST", { body: "Hallo Ben" })).json()) as { id: number };
    await later();
    expect(sent.map((s) => [s.to, s.p.title, s.p.body, s.p.url]).sort()).toEqual([["b", "Anna", "Hallo Ben", `/chat/${id}`], ["b2", "Anna", "New message", `/chat/${id}`]]);

    sent = [];
    answer = "gone";
    await req(`/messages/${m.id}/correction`, b.token, "POST", { body: "Hallo, Ben" });
    await later();
    expect(sent.map((s) => [s.to, s.p.title, s.p.body])).toEqual([["a", "Ben", "hat deine Nachricht korrigiert"]]);
    expect(await db.all("SELECT endpoint FROM push_subscriptions WHERE user_id = ?", [a.user.id])).toEqual([]);

    await req("/push/unsubscribe", b.token, "POST", { endpoint: device("b").endpoint });
    expect(await db.all("SELECT 1 AS x FROM push_subscriptions")).toHaveLength(2);
  });

  it("erinnert einmal am Tag zur gewählten Uhrzeit, nur wenn etwas fällig ist", async () => {
    const a = await user("Anna");
    await req("/sync/push", a.token, "POST", { ops: [card("eins", {}), card("zwei", { lang: "ja" }), card("drei", {}), card("neu", { status: "new" }), card("weg", { ignored: true }), card("spaet", { dueAt: t + 9e9 })] });
    await req("/push/subscriptions", a.token, "POST", device("a", { kinds: ["review"], reviewAt: 11 * 60 + 30 }));
    await push.tick();
    expect(sent).toEqual([]);
    t += 31 * 60_000;
    await push.tick();
    await push.tick();
    expect(sent.map((s) => [s.p.body, s.p.url])).toEqual([["3 Wörter warten auf dich: Persisch, Japanisch", "/lang/fa"]]);
    // Heute schon vorbei: erst morgen.
    await req("/push/subscriptions", a.token, "POST", device("a", { kinds: ["review"], reviewAt: 11 * 60 }));
    await push.tick();
    expect(sent).toHaveLength(1);
    t += 24 * 3600_000;
    await push.tick();
    expect(sent).toHaveLength(2);
  });

  it("meldet Soziales, Neuigkeiten und Updates je einmal und nichts von früher", async () => {
    const [a, b, c] = [await user("Anna"), await user("Ben"), await user("Cem")];
    await req(`/social/friends/${a.user.id}`, c.token, "POST");
    await req("/push/subscriptions", a.token, "POST", device("a", { kinds: ["social", "news", "updates"] }));
    await push.tick();
    expect(sent).toEqual([]);
    await req(`/social/friends/${a.user.id}`, b.token, "POST");
    await push.tick();
    await push.tick();
    expect(sent.map((s) => [s.p.title, s.p.body, s.p.url])).toEqual([["Ben", "möchte mit dir befreundet sein", `/users/${b.user.id}`]]);

    sent = [];
    await db.run("UPDATE push_subscriptions SET news_seen = ?, release_seen = 'v1'", [RELEASE_NEWS[1]!.id]);
    t = Date.UTC(2026, 10, 4, 1); // nachts bleibt es still
    await push.tick();
    expect(sent).toEqual([]);
    t = Date.UTC(2026, 10, 4, 12);
    await push.tick();
    await push.tick();
    expect(sent.map((s) => [s.p.title, s.p.body])).toEqual([["Neu in VoChat", RELEASE_NEWS[0]!.text.de]]);
    await db.run("UPDATE push_subscriptions SET release_seen = 'v1'");
    await push.tick();
    expect(sent.at(-1)!.p.title).toBe("Neue Version von VoChat");
  });

  it("kommt mit unbekannten Zeitzonen zurecht", () => {
    expect(localTime(Date.UTC(2026, 0, 1, 23, 30), "Europe/Berlin")).toEqual({ day: "2026-01-02", minute: 30 });
    expect(localTime(Date.UTC(2026, 0, 1, 12), "Nirgendwo/Stadt").minute).toBe(13 * 60);
  });
});
