const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
// Chat auf dem Handy. Verlauf auf dem Gerät: Direkt nach dem Start zu verschiedenen Zeitpunkten einen Chat öffnen (Hintergrundabgleich und Ansicht
// überholen sich) – nie darf nur die letzte Nachricht dastehen. Danach ohne Netz: Chatliste und ganzer Verlauf bis zum Anfang.
// Braucht den Produktions-Build und `vite preview --port 41740`; füllt dieselbe Datenbank wie das Backend (DATABASE_URL).
const BASE = process.env.BASE_URL || "http://localhost:41740";
const API = process.env.API_URL || "http://localhost:41787";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const COUNT = 300;
let bad = 0;
const check = (ok, text) => {
  console.log(`${ok ? "ok    " : "FEHLER"} ${text}`);
  if (!ok) bad++;
};
const call = async (p, token, body, method = "POST") => {
  const r = await fetch(API + p, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${await r.text()}`);
  return r.json();
};

(async () => {
  const stamp = Date.now();
  const mail = `dev-a${stamp}@example.com`;
  const register = (email, name) => call("/auth/register", null, { email, password: "geheimes-passwort", name, nativeLang: "de" });
  await register(mail, "Anna");
  const ben = await register(`dev-b${stamp}@example.com`, "Ben");
  const { conversationId: conv } = JSON.parse(execFileSync("npm", ["run", "-s", "seed:chat", "-w", "backend", "--", "--a", mail, "--b", `dev-b${stamp}@example.com`, "--count", String(COUNT)], { cwd: path.resolve(__dirname, "../.."), shell: true }).toString().trim().split("\n").pop());
  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  await p.goto(BASE + "/profile", { waitUntil: "load" });
  const konto = p.locator("section.card");
  await konto.getByLabel("E-Mail").fill(mail);
  await konto.getByLabel(/Passwort/).fill("geheimes-passwort");
  await konto.locator("button.primary").click();
  await p.getByText(/Angemeldet als/).waitFor();
  const entry = p.locator(`.chat-item[href="/chat/${conv}"]`);
  const wipe = () => p.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase("vochat-chat-history"); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
  const numbers = async () => (await p.locator(".msg-text").allInnerTexts()).map((x) => Number(x.match(/#(\d+)/)?.[1]));
  const toStart = () =>
    p.evaluate(async () => {
      const el = document.querySelector(".chat-scroll");
      for (const end = performance.now() + 15000; performance.now() < end; ) {
        el.scrollTop = 0;
        await new Promise((r) => setTimeout(r, 40));
        if (document.querySelector(".chat-start") && el.scrollTop < 4) return true;
      }
      return false;
    });

  // Wechselnde Antwortzeiten und Öffnungszeitpunkte; dabei trifft jeweils eine neue Nachricht ein.
  let lag = 0;
  await ctx.route("**/api/conversations/*/messages?*", async (route) => {
    await new Promise((r) => setTimeout(r, lag));
    await route.continue().catch(() => undefined);
  });
  const failed = [];
  for (let i = 0; i < 12; i++) {
    lag = (i % 3) * 250;
    if (i % 4 !== 3) await wipe(); // sonst: schon gespeicherter Verlauf
    await p.goto(BASE + "/chat", { waitUntil: "load" });
    await entry.waitFor();
    await p.waitForTimeout((i * 230) % 2100);
    void call(`/conversations/${conv}/messages`, ben.token, { body: `Neu ${i}`, clientId: `neu-${stamp}-${i}` }).catch(() => undefined);
    await entry.click();
    await p.locator(".msg .bubble").first().waitFor();
    await p.waitForTimeout(900 + lag * 2);
    const shown = await p.locator(".msg").count();
    const start = await toStart();
    const first = (await numbers())[0];
    if (shown < 5 || !start || first !== 0) failed.push(`${i}: ${shown} sichtbar, Anfang ${start}, erste #${first}`);
  }
  check(failed.length === 0, `12-mal geöffnet, immer voller Verlauf bis zum Anfang ${failed.join(" · ")}`);

  lag = 0;
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.goto(BASE + "/chat", { waitUntil: "load" });
  await entry.waitFor();
  await p.waitForTimeout(4000); // der Abgleich holt den Rest
  await ctx.setOffline(true);
  await p.goto(BASE + "/chat", { waitUntil: "load" });
  await entry.waitFor();
  check((await entry.innerText()).includes("Ben"), "offline neu gestartet: Chatliste ist da");
  await entry.click();
  await p.locator(".msg .bubble").first().waitFor();
  check((await p.locator(".conv-who").innerText()).includes("Ben"), "offline: Name im Kopf");
  check((await toStart()) && (await numbers())[0] === 0, "offline: ganzer Verlauf bis zum Anfang");

  await ctx.setOffline(false);
  await call(`/conversations/${conv}/messages`, ben.token, { body: "Wieder verbunden", clientId: `back-${stamp}` });
  await p.locator(".jump-latest").click();
  await p.getByText("Wieder verbunden").waitFor({ timeout: 20000 });
  check(true, "wieder online: Neues kommt von selbst dazu");

  // Einblendung: außerhalb des Chats ja, im offenen Chat nein; Antippen öffnet den Chat
  const toast = p.locator(".toast");
  const say = (body) => call(`/conversations/${conv}/messages`, ben.token, { body, clientId: `${body}-${stamp}` });
  await say("Im offenen Chat");
  await p.getByText("Im offenen Chat").waitFor();
  await p.waitForTimeout(500);
  check((await toast.count()) === 0, "im offenen Chat keine Einblendung");
  await p.goto(BASE + "/vocab", { waitUntil: "load" });
  await p.locator(".word-row").first().waitFor();
  await p.waitForTimeout(1500);
  await say("¿Vienes hoy a la playa?");
  await toast.first().waitFor();
  const text = await toast.first().innerText();
  check(text.includes("Ben") && text.includes("¿Vienes hoy a la playa?"), `Einblendung bei neuer Nachricht: ${text.replace(/\n+/g, " | ")}`);
  await p.screenshot({ path: `${SHOTS}/toast.png` });
  await toast.first().getByText("¿Vienes hoy a la playa?").click();
  await p.waitForURL(new RegExp(`/chat/${conv}`));

  // Gedrückt halten: Details statt Wort; dort als Notiz mit Bemerkung speichern
  const bubble = p.locator(".msg .bubble", { hasText: "¿Vienes hoy a la playa?" }).last();
  await bubble.waitFor();
  await p.waitForTimeout(600);
  const at = await bubble.boundingBox();
  const cdp = await ctx.newCDPSession(p);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: at.x + 30, y: at.y + 15 }] });
  await p.waitForTimeout(650);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  const sheet = p.getByRole("dialog");
  await sheet.getByText("Als Notiz speichern").first().waitFor();
  await p.waitForTimeout(400);
  check((await sheet.count()) === 1, "gedrückt halten öffnet genau das Detailfenster");
  await p.screenshot({ path: `${SHOTS}/details.png` });
  await sheet.getByRole("button", { name: "Als Notiz speichern" }).first().click();
  const remark = sheet.getByLabel(/Bemerkung/);
  await remark.fill("Frage mit du");
  await p.screenshot({ path: `${SHOTS}/notiz.png` });
  await sheet.locator("form button[type=submit]").click();
  await p.waitForTimeout(600); // gespeichert wird gebündelt
  await p.goto(BASE + "/notes", { waitUntil: "load" });
  await p.getByRole("checkbox", { name: "Alle Sprachen" }).check(); // die Sprache der Nachricht kann eine andere sein als die gewählte
  await p.getByText("Frage mit du").first().waitFor();
  check(true, "Notiz mit Bemerkung gespeichert");

  // Seite mit unbekannten Wörtern: häufigste zuerst
  await p.goto(BASE + "/chat", { waitUntil: "load" });
  await p.locator('a[href="/usage/unknown"]').click();
  await p.locator(".wr-new").first().waitFor({ timeout: 30000 });
  const times = (await p.locator("main").innerText()).match(/\d+(?=\s?×)/g)?.map(Number) ?? [];
  check(times.length > 3 && times.every((n, i) => i === 0 || n <= times[i - 1]), `unbekannte Wörter nach Häufigkeit: ${times.slice(0, 8).join(", ")}`);
  check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "unbekannte Wörter ohne Überlauf");
  await p.screenshot({ path: `${SHOTS}/unbekannt.png` });
  check((await p.locator(".tabs:visible, nav.bottom:visible").count()) === 0, "Detailseite ohne untere Leiste");

  // Kleine Höhe wie mit offener Tastatur: Kopf, Suche und Eingabe bleiben im Bild
  await p.goto(`${BASE}/chat/${conv}`, { waitUntil: "load" });
  await p.locator(".msg .bubble").first().waitFor();
  await p.setViewportSize({ width: 375, height: 380 });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${SHOTS}/tastatur-chat.png` });
  const inside = (sel) => p.locator(sel).last().evaluate((e) => { const r = e.getBoundingClientRect(); return r.top >= -1 && r.bottom <= innerHeight + 1; });
  check((await inside(".conv-who")) && (await inside(".composer-wrap")), "kleine Höhe: Kopf und Eingabe sichtbar");
  await p.getByRole("button", { name: "Wort suchen", exact: true }).last().click();
  await p.getByRole("dialog").getByRole("searchbox").fill("agua");
  await p.locator(".ws-row").first().waitFor();
  await p.waitForTimeout(400);
  await p.screenshot({ path: `${SHOTS}/tastatur-suche.png` });
  check((await inside(".word-search input[type=search]")) && (await inside(".word-search h2, .word-search .modal-title")), "kleine Höhe: Titel und Suchfeld der Wortsuche sichtbar");
  await browser.close();
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error("FEHLER", e.message.split("\n").slice(0, 6).join(" / "));
  process.exit(1);
});
