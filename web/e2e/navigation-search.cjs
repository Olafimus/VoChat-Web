const { chromium } = require("playwright");
// Navigation (Leiste unten, Glocke, im Profil einstellbar), Wortsuche (Lupe, Wortschatz), gleiche Plätze für Marken und Knöpfe in
// Wortlisten, Nachrichten an Leute, die nicht befreundet sind. Voraussetzung: Backend mit Wörterbuch. BASE_URL, API_URL; VIEWPORT=mobile|tablet|desktop.
const BASE = process.env.BASE_URL || "http://localhost:41730";
const API = process.env.API_URL || "http://localhost:41787";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
const post = async (path, body, token) =>
  (await fetch(API + path, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) })).json();

async function run(browser, vp) {
  const stamp = `${Date.now()}${vp.name}`;
  const account = (n) => post("/auth/register", { email: `nav-${n}-${stamp}@example.com`, password: "geheimes-passwort", name: `${n}${stamp}`, nativeLang: "de" });
  const me = await account("Mia");
  const other = await account("Toni");
  const learnLangs = [{ lang: "es", targetCefr: "B1", level: null }, { lang: "fa", targetCefr: "B1", level: null }];
  me.user = await (await fetch(API + "/me", { method: "PATCH", headers: { "content-type": "application/json", authorization: `Bearer ${me.token}` }, body: JSON.stringify({ learnLangs }) })).json();
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, hasTouch: vp.name === "mobile" });
  await ctx.addInitScript(({ token, user }) => {
    localStorage.setItem("vochat.onboarded", "1");
    for (const l of ["es", "fa"]) localStorage.setItem("vochat.packLater." + l, "1");
    if (sessionStorage.getItem("ready")) return;
    sessionStorage.setItem("ready", "1");
    localStorage.setItem("vochat.activeLang", "fa");
    localStorage.setItem("vochat.token", token);
    localStorage.setItem("vochat.accountProfile", JSON.stringify(user));
  }, me);
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (n) => page.screenshot({ path: `${SHOTS}/nav-${vp.name}-${n}.png` });
  const noOverflow = async (n) => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.querySelector(".topbar").scrollWidth <= document.querySelector(".topbar").clientWidth + 1), `${vp.name}: ${n} ohne Überlauf`);
  /** Rechte Spalte aller sichtbaren Wortzeilen: gleiche Kanten und gleiche Abstände zur Zeilenmitte. */
  const aligned = async (n) => {
    const r = await page.evaluate(() => {
      const spread = (xs) => (xs.length ? Math.max(...xs) - Math.min(...xs) : 0);
      const rows = [...document.querySelectorAll(".word-row")].filter((e) => e.offsetParent);
      const box = (row, sel) => row.querySelector(sel)?.getBoundingClientRect();
      const levels = rows.map((r) => box(r, ".wr-level .badge")).filter(Boolean);
      const acts = rows.map((r) => box(r, ".wr-action > *"));
      return { n: rows.length, left: spread(acts.map((b) => b.left)), width: spread(acts.map((b) => b.width)), height: Math.max(...[true, false].map((alone) => spread(rows.filter((r) => (r.querySelector(".wr-action").children.length === 1) === alone).map((r) => box(r, ".wr-action > *").height)))), level: spread(levels.map((b) => b.right)), min: Math.min(44, ...rows.flatMap((r) => [...r.querySelectorAll(".wr-action button")]).map((b) => b.getBoundingClientRect().height)) };
    });
    assert(r.n > 1 && r.left < 1 && r.width < 1 && r.height < 1 && r.level < 1 && r.min >= 44, `${vp.name}: ${n}: Marken und Knöpfe an gleicher Stelle ${JSON.stringify(r)}`);
  };

  // Startseite: Leiste und Kopf
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.getByRole("button", { name: "Wort suchen" }).waitFor();
  if (vp.name === "mobile") {
    const bar = await page.locator(".tabs-mobile a").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    assert(JSON.stringify(bar) === JSON.stringify(["/", "/learn", "/paths", "/collections"]), "mobile: Leiste mit Lernpfad statt Chats");
  }
  await noOverflow("Start");
  await shot("start");

  // Wörterbuch: Zeilen und Blättern
  await page.goto(BASE + "/vocab", { waitUntil: "load" });
  const rows = page.locator(".word-row");
  await rows.first().waitFor();
  assert((await page.locator(".content [role=tab]").count()) === 0, `${vp.name}: Wortschatz ohne Reiter`);
  await aligned("Wörterbuch");
  await noOverflow("Wörterbuch");
  await shot("woerterbuch");
  await rows.nth(0).locator(".wr-action button").click();
  await rows.nth(1).locator(".wr-action button").click();
  assert((await rows.count()) === 50, `${vp.name}: Wörterbuch bleibt stehen, wenn das erste Wort dazukommt`);
  await page.getByRole("button", { name: "Meine Wörter" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".word-row").length === 2);
  await shot("meine");
  await aligned("eigene Wörter");

  // Suche: eigene Treffer oben, dann das Wörterbuch
  const own = (await rows.first().locator(".lemma").innerText()).trim();
  await page.getByRole("searchbox", { name: "Wort suchen" }).fill(own);
  await page.getByRole("heading", { name: "Aus dem Wörterbuch" }).waitFor();
  await page.locator(".dict .word-row").first().waitFor();
  assert((await rows.first().locator(".lemma").innerText()).trim() === own && (await page.locator(".virtual-list .word-row").count()) >= 1, `${vp.name}: eigener Treffer steht oben, Wörterbuch darunter`);
  assert(new URL(page.url()).searchParams.get("q") === own, `${vp.name}: Suche steht in der Adresse`);
  await aligned("Suche");
  await noOverflow("Suche");
  await shot("suche");

  // Filter: ein Knopf ganz rechts
  const filter = page.getByRole("button", { name: /^Filter & Ansicht/ });
  const [f, s] = [await filter.boundingBox(), await page.getByRole("searchbox", { name: "Wort suchen" }).boundingBox()];
  assert(f.x >= s.x + s.width && vp.width - (f.x + f.width) < (vp.width > 1000 ? 200 : 40), `${vp.name}: Filterknopf rechts neben der Suche`);
  await page.getByRole("searchbox", { name: "Wort suchen" }).fill("");
  await page.getByRole("button", { name: "Ganzes Wörterbuch" }).click();
  await filter.click();
  await page.locator(".filter-menu label").filter({ hasText: /^Niveau/ }).locator("select").selectOption("A1");
  await page.locator(".filter-menu label").filter({ hasText: /^Gruppieren/ }).locator("select").selectOption("letter");
  await shot("filter");
  await page.getByRole("button", { name: "Fertig" }).click();
  await page.locator(".list-group-head").first().waitFor();
  assert((await filter.getAttribute("aria-label")) === "Filter & Ansicht (2 aktiv)", `${vp.name}: Zahl der aktiven Filter am Knopf`);
  assert((await page.locator(".dict .wr-level").allInnerTexts()).every((x) => x.trim() === "A1"), `${vp.name}: Niveau gefiltert`);
  await filter.click();
  await page.getByRole("button", { name: "Zurücksetzen" }).click();
  await page.getByRole("button", { name: "Fertig" }).click();

  // Lupe im Kopf
  await page.goto(BASE + "/stats", { waitUntil: "load" });
  await page.getByRole("button", { name: "Wort suchen" }).click();
  const dialog = page.getByRole("dialog");
  await page.keyboard.type("Wasser");
  await dialog.locator(".word-row", { hasText: "آب" }).first().waitFor();
  await aligned("Lupe");
  await shot("lupe");
  await dialog.locator(".lemma-link").first().click();
  await page.locator(".word-modal").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".word-modal").waitFor({ state: "detached" });
  await dialog.getByRole("link", { name: "Alle Treffer im Wortschatz" }).click();
  await page.locator(".dict .word-row", { hasText: "آب" }).first().waitFor();
  assert((await page.getByRole("searchbox", { name: "Wort suchen" }).inputValue()) === "Wasser", `${vp.name}: Lupe führt zu allen Treffern`);

  // Jemandem schreiben, der nicht befreundet ist
  await page.goto(BASE + "/community", { waitUntil: "load" });
  await page.getByRole("tab", { name: "Mitmachen" }).waitFor();
  assert((await page.locator("[role=tablist]").count()) === 1, `${vp.name}: Community mit nur einer Reiterzeile`);
  await page.getByRole("searchbox", { name: "Personen suchen" }).fill(other.user.name);
  await page.getByRole("button", { name: `${other.user.name} schreiben` }).waitFor();
  await noOverflow("Leute");
  await shot("leute");
  await page.getByRole("button", { name: `${other.user.name} schreiben` }).click();
  await page.waitForURL(/\/chat\/.+/);
  await page.locator(".composer-bar textarea").fill("Hallo!");
  await page.locator(".composer-bar textarea").press("Enter");
  if (vp.name === "mobile") await page.getByRole("button", { name: "Senden" }).click().catch(() => {});
  await page.locator(".chat-row", { hasText: "Hallo!" }).waitFor();
  const conv = page.url().split("/").pop();
  await page.waitForTimeout(500);
  const theirs = await (await fetch(API + "/conversations", { headers: { authorization: `Bearer ${other.token}` } })).json();
  assert(theirs[0]?.id === conv && theirs[0].unread === 1, `${vp.name}: Nachricht ohne Freundschaft kommt an`);
  await page.goto(BASE + "/community?tab=mitmachen", { waitUntil: "load" });
  await page.getByRole("button", { name: "Vorschlag" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Vorschlag abschicken" }).waitFor();
  await page.keyboard.press("Escape");
  await shot("mitmachen");

  // Glocke: ungelesene Nachricht und Anfrage
  await post(`/conversations/${conv}/messages`, { body: "Hallo zurück" }, other.token);
  await post(`/social/friends/${me.user.id}`, {}, other.token);
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.getByRole("button", { name: /^Benachrichtigungen \(/ }).click();
  await dialog.getByText("Hallo zurück").waitFor();
  await dialog.getByText("möchte mit dir befreundet sein").waitFor();
  await page.waitForTimeout(300);
  await shot("glocke");
  await dialog.getByText("Hallo zurück").click();
  await page.waitForURL(/\/chat\/.+/);

  // Im Profil einstellen
  await page.goto(BASE + "/profile#navigation", { waitUntil: "load" });
  await page.getByLabel("Platz 3").selectOption("/chat");
  await page.getByLabel("Platz 1").selectOption("/learn");
  await page.getByLabel("Glocke: Benachrichtigungen").uncheck();
  await page.locator("#navigation").scrollIntoViewIfNeeded();
  await shot("profil");
  await noOverflow("Profil");
  const strangers = page.getByLabel(/Nachrichten auch von Leuten erlauben/);
  await strangers.uncheck();
  await page.getByText("Gespeichert.").waitFor();
  await page.reload({ waitUntil: "load" });
  assert(!(await strangers.isChecked()), `${vp.name}: Nachrichten von anderen abgeschaltet`);
  assert((await page.locator(".bell").count()) === 0, `${vp.name}: Glocke ausgeblendet`);
  if (vp.name === "mobile") {
    const bar = await page.locator(".tabs-mobile a").evaluateAll((els) => els.map((e) => e.getAttribute("href")));
    assert(JSON.stringify(bar) === JSON.stringify(["/learn", "/", "/chat", "/collections"]), "mobile: eigene Leiste bleibt, doppelte Plätze tauschen");
  }
  await page.locator("#navigation").getByRole("button", { name: "Zurücksetzen" }).click();
  await page.locator(".bell").waitFor();
  assert(errors.length === 0, `${vp.name}: keine Seitenfehler ${errors.join("; ")}`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const vp of [{ name: "mobile", width: 360, height: 780 }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }]) {
      if (!process.env.VIEWPORT || process.env.VIEWPORT === vp.name) await run(browser, vp);
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
