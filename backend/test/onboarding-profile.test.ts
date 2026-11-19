import { beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { testDb } from "./helpers.js";

let app: ReturnType<typeof createApp>;

const json = (body: unknown, token?: string, method = "POST") => ({
  method,
  headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: JSON.stringify(body),
});
const auth = (token: string) => ({ headers: { authorization: `Bearer ${token}` } });

async function register(email: string) {
  const res = await app.request("/auth/register", json({ email, password: "geheimes-passwort", name: "Neu", nativeLang: "de" }));
  return (await res.json()) as { token: string };
}

beforeEach(async () => {
  app = createApp({ db: await testDb() });
});

describe("Lernsprachen mit aktuellem Stand", () => {
  it("speichert und liefert level", async () => {
    const { token } = await register("onb1@example.com");
    const res = await app.request(
      "/me",
      json({ learnLangs: [{ lang: "fa", targetCefr: "A2", level: "A1" }, { lang: "ja", targetCefr: "A2", level: null }] }, token, "PATCH"),
    );
    expect(res.status).toBe(200);
    const me = await (await app.request("/me", auth(token))).json();
    expect(me.learnLangs).toEqual([
      { lang: "fa", targetCefr: "A2", level: "A1" },
      { lang: "ja", targetCefr: "A2", level: null },
    ]);
  });

  it("level darf fehlen", async () => {
    const { token } = await register("onb2@example.com");
    await app.request("/me", json({ learnLangs: [{ lang: "es", targetCefr: "B1" }] }, token, "PATCH"));
    const me = await (await app.request("/me", auth(token))).json();
    expect(me.learnLangs).toEqual([{ lang: "es", targetCefr: "B1", level: null }]);
  });

  it("lehnt ungültiges level ab", async () => {
    const { token } = await register("onb3@example.com");
    const res = await app.request("/me", json({ learnLangs: [{ lang: "es", targetCefr: null, level: "Z9" }] }, token, "PATCH"));
    expect(res.status).toBe(400);
  });
});
