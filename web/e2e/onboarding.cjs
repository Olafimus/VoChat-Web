const { chromium } = require("playwright");
// Einführung für neue Nutzer: "/" → /welcome → Gast → Persisch → A1 → Empfehlung starten → Lernseite;
// danach zeigt "/" die Startseite. BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  for (const vp of [{ name: "mobile", width: 360, height: 740, isMobile: true, hasTouch: true }, { name: "small", width: 375, height: 600 }, { name: "tablet", width: 768, height: 700 }, { name: "desktop", width: 1280, height: 800 }]) {
    const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // Nur die Auswahl scrollt: Die Seite selbst steht, Titel und Knöpfe bleiben im Fenster.
    const fixedFrame = async (where) => {
      const r = await page.evaluate(() => {
        const box = (sel) => document.querySelector(sel).getBoundingClientRect();
        const list = document.querySelector(".onb-scroll");
        list.scrollTop = list.scrollHeight;
        const last = list.lastElementChild.getBoundingClientRect();
        const out = { page: document.documentElement.scrollHeight - innerHeight, title: box(".onb-title").top, nav: innerHeight - box(".onb-nav").bottom, list: Math.round(list.clientHeight), more: list.scrollHeight - list.clientHeight, lastCut: last.bottom - list.getBoundingClientRect().bottom, squashed: [...list.querySelectorAll("button, .onb-rec")].filter((el) => el.scrollHeight > el.clientHeight + 1).length };
        list.scrollTop = 0;
        return out;
      });
      assert(r.page <= 0 && r.title >= 0 && r.nav >= 0 && r.list >= 120 && r.lastCut <= 1 && r.squashed === 0, `${vp.name}: ${where} – nur die Auswahl scrollt ${JSON.stringify(r)}`);
    };
    await page.goto(BASE + "/", { waitUntil: "load" });
    await page.waitForURL(/\/welcome$/, { timeout: 15000 });
    assert(true, `${vp.name}: "/" leitet auf /welcome`);
    await page.getByRole("heading", { name: /Willkommen/ }).waitFor();
    await page.screenshot({ path: `${SHOTS}/onboarding-${vp.name}-1.png` });
    await fixedFrame("Willkommen");
    await page.getByRole("button", { name: "Als Gast starten" }).click();
    await page.getByRole("button", { name: /Persisch/ }).click();
    await page.screenshot({ path: `${SHOTS}/onboarding-${vp.name}-2.png` });
    await fixedFrame("Sprache");
    await page.getByRole("button", { name: "Weiter" }).click();
    await page.getByRole("radio", { name: /A1/ }).click();
    await page.screenshot({ path: `${SHOTS}/onboarding-${vp.name}-3.png` });
    await fixedFrame("Stand");
    await page.getByRole("radio", { name: /C2/ }).click();
    await page.getByRole("button", { name: "Weiter" }).click();
    await page.getByRole("button", { name: "Zurück" }).click();
    assert(await page.getByRole("radio", { name: /C2/ }).evaluate((el) => el.getBoundingClientRect().bottom <= el.parentElement.getBoundingClientRect().bottom + 1), `${vp.name}: gewählte Stufe nach dem Zurückgehen sichtbar`);
    await page.getByRole("radio", { name: /A1/ }).click();
    await page.getByRole("button", { name: "Weiter" }).click();
    await page.getByRole("radio", { name: /Karte umdrehen/ }).click();
    await page.getByRole("radio", { name: "30", exact: true }).click();
    await page.screenshot({ path: `${SHOTS}/onboarding-${vp.name}-3b.png` });
    await fixedFrame("Lernart");
    await page.getByRole("button", { name: "Weiter" }).click();
    await page.locator(".onb-rec").first().waitFor({ timeout: 15000 });
    const n = await page.locator(".onb-rec").count();
    assert(n >= 1 && n <= 5, `${vp.name}: ${n} Empfehlungen sichtbar`);
    await fixedFrame("Empfehlungen");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    assert(!overflow, `${vp.name}: kein horizontaler Überlauf`);
    await page.screenshot({ path: `${SHOTS}/onboarding-${vp.name}-4.png` });
    await page.locator(".onb-rec").first().getByRole("button", { name: "Starten" }).click();
    await page.waitForURL(/\/(glyphs|paths|collections|learn)/, { timeout: 15000 });
    assert(true, `${vp.name}: gelandet auf ${new URL(page.url()).pathname}${new URL(page.url()).search}`);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/onboarding-${vp.name}-5.png` });
    await page.goto(BASE + "/", { waitUntil: "load" });
    await page.getByText(/Heute lernen/).waitFor({ timeout: 15000 });
    assert(!page.url().includes("/welcome"), `${vp.name}: "/" zeigt danach die Startseite`);
    assert(errors.length === 0, `${vp.name}: keine Seitenfehler ${errors.join("; ")}`);
    await ctx.close();
  }
  await browser.close();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
