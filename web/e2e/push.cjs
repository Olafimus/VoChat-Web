const { chromium } = require("playwright");
const os = require("node:os"), fs = require("node:fs"), path = require("node:path");
// Mitteilungen wirklich zustellen: einschalten, Testmitteilung, Chatnachricht bei geschlossener App-Seite, abschaltbare Arten, ausschalten.
// Braucht Internet (Zustelldienst des Browsers), Edge oder Chrome (CHANNEL=chrome) mit Fenster außerhalb des Bildschirms und den Produktions-Build: BASE_URL=http://localhost:41740
const BASE = process.env.BASE_URL || "http://localhost:41740";
const API = process.env.API_URL || "http://localhost:41787";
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
  const mail = `push-a${stamp}@example.com`;
  const [a, b] = [await call("/auth/register", null, { email: mail, password: "geheimes-passwort", name: "Anna", nativeLang: "de" }), await call("/auth/register", null, { email: `push-b${stamp}@example.com`, password: "geheimes-passwort", name: "Ben", nativeLang: "de" })];
  await call(`/social/friends/${b.user.id}`, a.token);
  await call(`/social/friends/${a.user.id}/accept`, b.token);
  const { id: conv } = await call("/conversations", a.token, { userId: b.user.id });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vochat-push-"));
  const ctx = await chromium.launchPersistentContext(dir, {
    channel: process.env.CHANNEL || "msedge",
    headless: false,
    // Die üblichen Testschalter kappen die Verbindung zum Zustelldienst.
    ignoreDefaultArgs: true,
    args: ["--remote-debugging-pipe", "--no-first-run", "--no-default-browser-check", "--window-position=-2400,0", `--user-data-dir=${dir}`], locale: "de-DE", viewport: { width: 375, height: 812 } });
  await ctx.grantPermissions(["notifications"], { origin: BASE });
  const page = await ctx.newPage();
  page.setDefaultTimeout(80000);
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  const konto = page.locator("section.card");
  await konto.getByLabel("E-Mail").fill(mail);
  await konto.getByLabel(/Passwort/).fill("geheimes-passwort");
  await konto.locator("form button.primary, button.primary").filter({ hasText: "Anmelden" }).click();
  await page.getByText(/Angemeldet als/).waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const step = page.evaluate(async () => [Notification.permission, !!(await navigator.serviceWorker.ready)]);
  console.log("       Erlaubnis, Service Worker:", (await step).join(", "));
  const push = page.locator("#push");
  await push.getByRole("button", { name: "Mitteilungen einschalten" }).click();
  await push.getByText("Eingeschaltet auf diesem Gerät").waitFor().catch(async (e) => {
    console.log("Hinweis der App:", await push.locator(".push-note").innerText());
    throw e;
  });
  check(true, "eingeschaltet");
  const shown = () => page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.map((x) => ({ title: x.title, body: x.body, url: x.data?.url }))));
  const wait = async (match, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) {
      const hit = (await shown()).find(match);
      if (hit) return hit;
    }
  };
  await push.getByRole("button", { name: "Testmitteilung senden" }).click();
  check(await wait(() => true), `Testmitteilung angekommen: ${JSON.stringify((await shown())[0])}`);
  const send = (body, k) => call(`/conversations/${conv}/messages`, b.token, { body, clientId: `push-${stamp}-${k}` });
  await send("Kommst du heute?", 1);
  const hit = await wait((x) => /Kommst du heute/.test(x.body));
  check(hit && hit.title.includes("Ben") && hit.url === `/chat/${conv}`, `Chatnachricht als Mitteilung: ${JSON.stringify(hit)}`);
  await push.getByText("Text der Nachricht zeigen").click();
  await page.waitForTimeout(800);
  await send("Geheimer Inhalt", 2);
  const hidden = await wait((x) => x.url === `/chat/${conv}` && !/Kommst/.test(x.body));
  check(hidden && !/Geheimer/.test(JSON.stringify(hidden)), `ohne Text: ${JSON.stringify(hidden)}`);
  await push.getByText("Chatnachrichten").click(); // aus
  await page.waitForTimeout(800);
  await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.getNotifications()).then((l) => l.forEach((x) => x.close())));
  await send("Darf nicht kommen", 3);
  check(!(await wait(() => true, 6000)), "Chatnachrichten abgeschaltet: keine Mitteilung");
  await push.getByRole("button", { name: "Ausschalten" }).click();
  await push.getByRole("button", { name: "Mitteilungen einschalten" }).waitFor();
  check(await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.pushManager.getSubscription()).then((s) => s === null)), "ausgeschaltet und abgemeldet");
  await ctx.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  console.log(bad ? `${bad} Problem(e)` : "alles ok");
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error("FEHLER", e.message.split("\n").slice(0, 5).join(" / "));
  process.exit(1);
});
