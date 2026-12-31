const { chromium } = require("playwright");
// Vollbild: Knopf im Profil und im Seitenmenü, Wahl bleibt nach dem Neuladen, ohne Unterstützung steht dort ein Hinweis.
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
const full = (page, on) => page.waitForFunction((on) => !!document.fullscreenElement === on, on, { timeout: 5000 });
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const open = async (width, init) => {
    const ctx = await browser.newContext({ locale: "de-DE", viewport: { width, height: 800 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(10000);
    await page.addInitScript(() => localStorage.setItem("vochat.onboarded", "1"));
    if (init) await page.addInitScript(init);
    await page.goto(BASE + "/profile", { waitUntil: "load" });
    await page.getByRole("heading", { name: "Darstellung" }).waitFor();
    return page;
  };
  try {
    let page = await open(1280);
    await page.getByRole("button", { name: "Vollbild einschalten" }).click();
    await full(page, true);
    await page.getByRole("button", { name: "Vollbild beenden" }).waitFor();
    assert(true, "Profil: eingeschaltet, Knopf zeigt „beenden“");
    await page.goto(BASE + "/stats", { waitUntil: "load" });
    await page.getByRole("heading", { level: 1 }).click();
    await full(page, true);
    assert(true, "nach dem Neuladen mit dem ersten Tippen wieder da");
    await page.evaluate(() => document.exitFullscreen());
    await full(page, false);
    await page.waitForTimeout(200);
    await page.reload({ waitUntil: "load" });
    await page.getByRole("heading", { level: 1 }).click();
    await page.waitForTimeout(500);
    assert(!(await page.evaluate(() => !!document.fullscreenElement)), "mit Esc verlassen: bleibt aus");
    await page.context().close();

    page = await open(375);
    await page.locator(".fullscreen-btn").scrollIntoViewIfNeeded();
    await page.screenshot({ path: SHOTS + "/vollbild-profil.png" });
    await page.getByRole("button", { name: "Mehr", exact: true }).click();
    const entry = page.locator(".drawer-links").getByRole("button", { name: "Vollbild", exact: true });
    await entry.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    await page.screenshot({ path: SHOTS + "/vollbild-menue.png" });
    await entry.click();
    await full(page, true);
    assert((await page.locator(".side-drawer").count()) === 0, "Menü: eingeschaltet und Menü geschlossen");
    await page.context().close();

    page = await open(375, () => Object.defineProperty(Document.prototype, "fullscreenEnabled", { get: () => false }));
    if (await page.evaluate(() => !!document.webkitFullscreenEnabled)) {
      await page.addInitScript(() => Object.defineProperty(Document.prototype, "webkitFullscreenEnabled", { get: () => false }));
      await page.reload({ waitUntil: "load" });
    }
    await page.getByText("Dieser Browser kann kein Vollbild").waitFor();
    assert((await page.locator(".fullscreen-btn").count()) === 0, "ohne Unterstützung (iPhone): Hinweis statt Knopf");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
