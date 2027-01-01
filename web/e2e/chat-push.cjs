const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
// Chat über eine angetippte Mitteilung öffnen, nachdem die App im Hintergrund lag: Handys kappen dann die Verbindung zum
// Gerätespeicher. Der Verlauf muss trotzdem vollständig da sein, auch beim Sprung von einem offenen Chat in den anderen, und
// offline Gelerntes darf nicht verloren gehen. Braucht Build, `vite preview --port 41740` und die Datenbank des Backends.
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
const seed = (a, b, count) =>
  JSON.parse(execFileSync("npm", ["run", "-s", "seed:chat", "-w", "backend", "--", "--a", a, "--b", b, "--count", String(count)], { cwd: path.resolve(__dirname, "../.."), shell: true, stdio: ["ignore", "pipe", "ignore"] }).toString().trim().split("\n").pop()).conversationId;

(async () => {
  const stamp = Date.now();
  const mail = (n) => `push-${n}${stamp}@example.com`;
  const register = (n, name) => call("/auth/register", null, { email: mail(n), password: "geheimes-passwort", name, nativeLang: "de" });
  const anna = await register("a", "Anna");
  await call("/me", anna.token, { learnLangs: [{ lang: "fa", targetCefr: null }] }, "PATCH");
  const ben = await register("b", "Ben");
  const cem = await register("c", "Cem");
  const chatB = seed(mail("a"), mail("b"), 120);
  const chatC = seed(mail("a"), mail("c"), 150);
  const browser = await chromium.launch({ channel: "chrome" });
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.setDefaultTimeout(15000);
  await p.addInitScript(() => {
    localStorage.setItem("vochat.packLater.fa", "1");
    const open = [];
    const real = IDBFactory.prototype.open;
    IDBFactory.prototype.open = function (...a) {
      const r = real.apply(this, a);
      r.addEventListener("success", () => open.push(r.result));
      return r;
    };
    window.__kill = () => open.splice(0).forEach((d) => d.close());
  });
  await p.goto(BASE + "/profile", { waitUntil: "load" });
  const konto = p.locator("section.card");
  await konto.getByLabel("E-Mail").fill(mail("a"));
  await konto.getByLabel(/Passwort/).fill("geheimes-passwort");
  await konto.locator("button.primary").click();
  await p.getByText(/Angemeldet als/).waitFor();
  await p.goto(BASE + "/vocab", { waitUntil: "load" });
  await p.waitForTimeout(4500); // der Abgleich holt beide Chats ganz aufs Gerät

  const say = (conv, who, body) => call(`/conversations/${conv}/messages`, who.token, { body, clientId: `${body}-${stamp}` });
  /** Wie push-sw.js nach dem Antippen. */
  const tap = (conv) => p.evaluate((url) => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "open", url } })), `/chat/${conv}`);
  const state = () => p.evaluate(() => {
    const el = document.querySelector(".chat-scroll");
    return { rows: document.querySelectorAll(".msg").length, end: Math.round(el.scrollHeight - el.scrollTop - el.clientHeight), last: [...document.querySelectorAll(".msg-text")].at(-1)?.textContent.trim() };
  });
  const toStart = () => p.evaluate(async () => {
    const el = document.querySelector(".chat-scroll");
    for (const end = performance.now() + 12000; performance.now() < end; ) {
      el.scrollTop = 0;
      await new Promise((r) => setTimeout(r, 40));
      if (document.querySelector(".chat-start") && el.scrollTop < 4) return (document.querySelector(".msg-text")?.textContent ?? "").includes("#0");
    }
    return false;
  });
  const verify = async (label, text) => {
    await p.getByText(text).first().waitFor();
    await p.waitForTimeout(900);
    const s = await state();
    check(s.rows > 5 && Math.abs(s.end) < 6 && s.last.includes(text), `${label}: ${s.rows} Nachrichten im Bild, ${s.end} px vom Ende`);
    check(await toStart(), `${label}: Verlauf bis zum Anfang`);
  };

  await p.evaluate(() => window.__kill());
  await say(chatB, ben, "Erste Nachricht");
  await tap(chatB);
  await verify("Speicherverbindung gekappt", "Erste Nachricht");

  await say(chatC, cem, "Aus dem anderen Chat");
  await tap(chatC);
  await verify("aus offenem Chat in den anderen", "Aus dem anderen Chat");
  check((await p.locator(".conv-who").innerText()).includes("Cem"), "Kopf zeigt den neuen Gesprächspartner");

  // Gar kein Gerätespeicher mehr: Dann kommt der Verlauf vom Server.
  await p.goto(BASE + "/vocab", { waitUntil: "load" });
  await p.waitForTimeout(2500);
  await p.evaluate(() => {
    window.__kill();
    IDBFactory.prototype.open = () => { throw new DOMException("weg", "UnknownError"); };
  });
  await say(chatB, ben, "Ohne Speicher");
  await tap(chatB);
  await verify("ohne Gerätespeicher", "Ohne Speicher");

  // Lernstand: Gespeichertes überlebt eine gekappte Verbindung (ohne Netz, dann Neustart)
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  await p.goto(BASE + "/vocab", { waitUntil: "load" });
  await p.locator(".wr-new").first().waitFor();
  await p.waitForTimeout(500);
  await ctx.setOffline(true);
  await p.evaluate(() => window.__kill());
  await p.locator(".wr-new").first().click();
  await p.locator(".stage").first().waitFor();
  await p.waitForTimeout(500);
  await p.reload({ waitUntil: "load" });
  await p.waitForTimeout(1500);
  const saved = await p.evaluate(() => new Promise((yes) => {
    const r = indexedDB.open("vochat-device");
    r.onsuccess = () => { const q = r.result.transaction("rows").objectStore("rows").count(IDBKeyRange.bound("data/cards/", "data/cards/\uffff")); q.onsuccess = () => yes(q.result); };
  }));
  check(saved === 1, `offline hinzugefügtes Wort nach gekappter Verbindung und Neustart noch da (${saved})`);
  // Mitten im Lernen kommt eine Nachricht: aus dem Chat zurück in die Runde
  await ctx.setOffline(false);
  await p.evaluate(() => { localStorage.setItem("vochat.packLater.fa", "1"); localStorage.setItem("vochat.activeLang", "fa"); localStorage.setItem("vochat.learning", JSON.stringify({ intro: false, typing: false, typingDefault: true })); });
  await p.goto(BASE + "/collections", { waitUntil: "load" });
  await p.locator(".collection-title").first().click();
  await p.getByRole("button", { name: /^Jetzt lernen/ }).click();
  await p.getByRole("dialog").getByRole("button", { name: /^Alles/ }).click();
  await p.getByRole("button", { name: "Bedeutung zeigen" }).click();
  await p.locator(".grade-good").click();
  const before = await p.locator(".pack-numbers span").first().innerText();
  await say(chatB, ben, "Hast du kurz Zeit?");
  await p.locator(".toast").getByText("Hast du kurz Zeit?").click();
  await p.locator(".resume-bar").waitFor();
  await p.waitForTimeout(600);
  await p.screenshot({ path: `${process.env.SHOTS_DIR || "e2e-shots"}/chat-weiterlernen.png` });
  await p.getByLabel("Nachricht schreiben").fill("Klar!");
  await p.getByRole("button", { name: "Senden", exact: true }).click();
  await p.locator(".resume-bar a").click();
  await p.getByRole("button", { name: "Bedeutung zeigen" }).waitFor();
  const after = await p.locator(".pack-numbers span").first().innerText();
  check(before === after, `nach der Antwort im Chat weiter in derselben Runde: ${before} → ${after}`);

  await browser.close();
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error("FEHLER", e.message.split("\n").slice(0, 6).join(" / "));
  process.exit(1);
});
