const { chromium } = require("playwright");
const { readFileSync, writeFileSync } = require("node:fs");
const { join } = require("node:path");
// Versionsanzeige, Update-Erkennung, Installationsknopf und deckende Leisten. Braucht den Build: `npm run build -w web`, dann `vite preview`.
const BASE = process.env.BASE_URL || "http://localhost:41740";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const DIST = join(__dirname, "../dist");
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
/** Kontrast (WCAG) zwischen Schrift und Fläche; Farben über Canvas aufgelöst. */
const contrast = (el) =>
  el.evaluate((node) => {
    const rgb = (color) => {
      const c = document.createElement("canvas").getContext("2d");
      c.fillStyle = color;
      c.fillRect(0, 0, 1, 1);
      return [...c.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    };
    const lum = (color) => rgb(color).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
    const s = getComputedStyle(node);
    const [a, b] = [lum(s.color), lum(s.backgroundColor)].sort((x, y) => y - x);
    return (a + 0.05) / (b + 0.05);
  });

async function run(browser, vp) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, reducedMotion: "reduce", colorScheme: vp.scheme });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const noOverflow = async (where) => assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)), `${vp.name}: kein horizontaler Überlauf (${where})`);
  await page.addInitScript(() => {
    localStorage.setItem("vochat.onboarded", "1");
    localStorage.setItem("vochat.accent", "#d4790b");
  });
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.locator(".hero").waitFor();
  await page.evaluate(() => window.dispatchEvent(new Event("beforeinstallprompt")));
  const install = page.locator(".quick").getByRole("button", { name: "App installieren" });
  await install.waitFor();
  assert((await contrast(install)) > 4.5, `${vp.name}: „App installieren“ gut lesbar`);
  await install.hover();
  await page.waitForTimeout(250);
  assert((await contrast(install)) > 4.5, `${vp.name}: auch beim Überfahren lesbar`);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-version-start.png` });
  await page.evaluate(() => window.scrollTo(0, 90));
  await page.waitForTimeout(200);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-version-gescrollt.png` });
  await noOverflow("Start");

  await page.goto(BASE + "/profile", { waitUntil: "load" });
  const box = page.locator(".app-version");
  await box.getByText("Du hast die neueste Version.").waitFor();
  assert(/Version vom .*20\d\d/.test(await box.innerText()), `${vp.name}: Version mit Datum sichtbar`);
  await box.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${SHOTS}/${vp.name}-version-profil.png` });
  await noOverflow("Profil");

  // Neue Fassung auf dem Server: Der Service Worker ändert sich, die App bietet das Neuladen an.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  const files = ["version.json", "sw.js"].map((f) => join(DIST, f));
  const before = files.map((f) => readFileSync(f, "utf8"));
  try {
    writeFileSync(files[0], JSON.stringify({ commit: "test", builtAt: "2099-01-01T00:00:00.000Z" }));
    writeFileSync(files[1], before[1] + "\n// neue Fassung");
    await box.getByRole("button", { name: "Nach Updates suchen" }).click();
    await box.getByRole("button", { name: "Neu laden" }).waitFor();
    assert(true, `${vp.name}: neue Version erkannt, „Neu laden“ angeboten`);
    await page.screenshot({ path: `${SHOTS}/${vp.name}-version-neu.png` });
  } finally {
    files.forEach((f, i) => writeFileSync(f, before[i]));
  }
  await ctx.close();
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const vp of [{ name: "mobile", width: 375, height: 812, scheme: "dark" }, { name: "tablet", width: 768, height: 1024, scheme: "light" }, { name: "desktop", width: 1280, height: 800, scheme: "dark" }]) await run(browser, vp);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
