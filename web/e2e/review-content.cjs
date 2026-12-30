const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
// Expertenprüfung für Muttersprachler: maschinell erstellte Wörter, Lektionen und persische Buchstaben. Backend und Web müssen laufen.
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};

async function run(browser, vp) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, reducedMotion: "reduce", colorScheme: vp.name === "tablet" ? "light" : "dark" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => page.screenshot({ path: `${SHOTS}/${vp.name}-pruefung-${name}.png` });
  const noOverflow = async (where) => assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)), `${vp.name}: kein horizontaler Überlauf (${where})`);
  await page.addInitScript(() => {
    localStorage.setItem("vochat.onboarded", "1");
    ["fa", "de"].forEach((l) => localStorage.setItem("vochat.packLater." + l, "1"));
  });
  const email = `pruefer${Date.now()}${vp.name}@example.com`;
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
  await page.getByRole("button", { name: "Speichern" }).first().click();
  const konto = page.locator("section.card").filter({ has: page.getByRole("heading", { name: "Konto & Sync" }) });
  await konto.locator(".segmented button").nth(1).click();
  await konto.getByLabel("Name", { exact: true }).fill(`Prüfer ${vp.name}`);
  await konto.getByLabel("E-Mail").fill(email);
  await konto.getByLabel(/Passwort/).fill("geheimes-passwort");
  await konto.locator("button.primary").click();
  await page.getByText(/Angemeldet als/).waitFor();
  for (const lang of ["fa", "de"]) {
    execFileSync("npm", ["run", "-s", "admin:grant", "-w", "backend", "--", "--email", email, "--role", "expert", "--lang", lang], { cwd: path.resolve(__dirname, "../.."), shell: true, stdio: "ignore" });
  }

  await page.goto(BASE + "/community", { waitUntil: "load" });
  await page.getByRole("button", { name: "Experten" }).click();
  await page.getByLabel("Sprache", { exact: true }).selectOption("de");
  await page.getByLabel("Übersetzungen in", { exact: true }).selectOption("fa");
  await page.getByLabel("Herkunft").selectOption("ai");
  await page.locator(".review-row .examples").first().waitFor();
  await shot("woerter");
  await noOverflow("Wörter");
  assert(true, `${vp.name}: maschinell erstellte Wörter mit Beispielsätzen`);

  await page.getByRole("tab", { name: "Lektionen" }).click();
  const rows = page.locator("[data-content]");
  await rows.first().waitFor();
  assert(/[\u0600-\u06ff]/.test(await rows.first().locator(".review-content-title").innerText()), `${vp.name}: deutsche Lektionen in der Prüfsprache Persisch`);
  await shot("lektionen");
  const id = await rows.first().getAttribute("data-content");
  const row = page.locator(`[data-content="${id}"]`);
  await row.locator(".review-content-head").click();
  await row.locator(".review-exercises li").first().waitFor();
  assert((await row.locator(".review-exercises .chip.on").count()) >= 8, `${vp.name}: alle Aufgaben mit Lösung sichtbar`);
  await shot("lektion-offen");
  await noOverflow("Lektion");
  await row.locator(".review-exercises").scrollIntoViewIfNeeded();
  await shot("aufgaben");
  assert(await row.getByRole("button", { name: "Fehler melden" }).isDisabled(), `${vp.name}: Fehler melden erst mit Beschreibung`);
  await row.locator("textarea").fill("Aufgabe 1: Testhinweis");
  await row.getByRole("button", { name: "Fehler melden" }).click();
  await row.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Mit Fehler" }).click();
  await row.getByText("Aufgabe 1: Testhinweis").first().waitFor();
  await row.locator(".review-content-head").click();
  await row.getByRole("button", { name: "Passt" }).click();
  await row.waitFor({ state: "detached" });
  await page.reload({ waitUntil: "load" });
  await page.getByRole("button", { name: "Experten" }).click();
  await page.getByLabel("Sprache", { exact: true }).selectOption("de");
  await page.getByLabel("Übersetzungen in", { exact: true }).selectOption("fa");
  await page.getByRole("tab", { name: "Lektionen" }).click();
  await page.getByRole("button", { name: "Geprüft", exact: true }).click();
  await row.waitFor();
  assert((await row.getByText("geändert seit Prüfung").count()) === 0, `${vp.name}: Ergebnis bleibt gespeichert, Fassung unverändert`);

  await page.getByLabel("Sprache", { exact: true }).selectOption("fa");
  await page.getByRole("tab", { name: "Buchstaben" }).click();
  await page.locator('[data-content="ب"] .review-content-head').click();
  await page.locator('[data-content="ب"] .glyph-anim').waitFor();
  await page.locator('[data-content="ب"]').scrollIntoViewIfNeeded();
  await shot("buchstabe");
  await noOverflow("Buchstabe");
  assert(errors.length === 0, `${vp.name}: keine Seitenfehler ${errors.join("; ")}`);
  await ctx.close();
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const vp of [{ name: "mobile", width: 375, height: 812 }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }]) await run(browser, vp);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
