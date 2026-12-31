const { chromium } = require("playwright");
// Installieren auf dem iPhone: Knopf statt Hinweistext, Anleitung passend zum Browser. Dazu der Sprachwechsel auf der Sprachseite.
// Nur die Browserkennung ist nachgestellt (Chromium); echtes iOS-Verhalten prüft das nicht. UI=de|en|fa
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const UI = process.env.UI || "de";
const IOS = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ";
const BROWSERS = {
  safari: { ua: IOS + "Version/18.5 Mobile/15E148 Safari/604.1", steps: 3 },
  chrome: { ua: IOS + "CriOS/140.0.0.0 Mobile/15E148 Safari/604.1", steps: 3 },
  inapp: { ua: IOS + "Mobile/15E148 Instagram 300.0", steps: 4 },
};
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const run = async ([name, b]) => {
    const ctx = await browser.newContext({ locale: { de: "de-DE", en: "en-US", fa: "fa-IR" }[UI], userAgent: b.ua, viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true, colorScheme: name === "chrome" ? "dark" : "light" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    await page.addInitScript(() => localStorage.setItem("vochat.onboarded", "1"));
    await page.goto(BASE + "/", { waitUntil: "load" });
    const button = page.locator(".hero .quick > button");
    await button.waitFor();
    const box = await button.boundingBox();
    assert(box.height >= 44 && box.width > 250, `${UI} ${name}: Knopf in voller Breite (${Math.round(box.width)}×${Math.round(box.height)})`);
    await page.screenshot({ path: `${SHOTS}/ios-${UI}-${name}-home.png` });
    await button.click();
    const dialog = page.getByRole("dialog");
    await dialog.waitFor();
    assert((await dialog.locator(".install-steps li").count()) === b.steps, `${UI} ${name}: ${b.steps} Schritte`);
    assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${UI} ${name}: kein horizontaler Überlauf`);
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/ios-${UI}-${name}-guide.png` });
    await dialog.locator(".modal-foot button").click();
    assert((await page.getByRole("dialog").count()) === 0, `${UI} ${name}: Anleitung geschlossen`);
    await ctx.close();
  };
  const switchLang = async () => {
    const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    await page.addInitScript(() => { localStorage.setItem("vochat.onboarded", "1"); for (const l of ["fa", "es"]) localStorage.setItem("vochat.packLater." + l, "1"); });
    await page.goto(BASE + "/profile", { waitUntil: "load" });
    for (const name of ["Persisch", "Spanisch"]) await page.getByRole("checkbox", { name, exact: true }).check();
    await page.getByRole("button", { name: "Speichern" }).first().click();
    await page.waitForTimeout(500);
    for (const code of ["es", "fa"]) {
      await page.goto(BASE + "/lang/" + code, { waitUntil: "load" });
      await page.waitForTimeout(700);
      assert(page.url().endsWith("/lang/" + code), `direkter Aufruf bleibt bei ${code}`);
    }
    const later = page.getByRole("dialog").getByRole("button", { name: "Später" });
    await later.waitFor({ timeout: 2500 }).then(() => later.click(), () => undefined);
    await page.locator(".lang-focus-btn").click();
    await page.getByRole("menuitemradio", { name: "Spanisch" }).click();
    await page.waitForURL(/\/lang\/es$/);
    await page.getByRole("heading", { level: 1, name: "Spanisch" }).waitFor();
    assert(true, "Wechsel in der Kopfzeile zeigt die andere Sprache");
    await page.goto(BASE + "/lang", { waitUntil: "load" });
    await page.waitForURL(/\/lang\/es$/);
    assert(true, "ohne Kürzel öffnet die Fokussprache");
    await page.goto(BASE + "/lang/xx", { waitUntil: "load" });
    await page.waitForURL(BASE + "/");
    assert(true, "unbekannte Sprache führt zur Startseite");
    await ctx.close();
  };
  try {
    await Promise.all([...Object.entries(BROWSERS).map(run), ...(UI === "de" ? [switchLang()] : [])]);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
