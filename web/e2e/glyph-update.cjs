const { chromium } = require("playwright");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
// Nach einem Update dürfen keine alten Zeichendaten mehr erscheinen, auch wenn der Zwischenspeicher sie noch hat; offline bleibt er nutzbar.
// Braucht den Build: `npm run build -w web`, dann `vite preview`.
const BASE = process.env.BASE_URL || "http://localhost:41740";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const DIST = join(__dirname, "../dist");
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
const FA = "/glyphs/fa/strokes/letters.json";
const JA = "/glyphs/ja/strokes/k0.json";

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: 375, height: 800 }, reducedMotion: "reduce" });
    const page = await ctx.newPage();
    page.setDefaultTimeout(15000);
    await page.addInitScript(() => localStorage.setItem("vochat.onboarded", "1"));
    await page.goto(BASE + "/", { waitUntil: "load" });
    await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);

    // Zustand vor dem Update nachstellen: alter Stand im Zwischenspeicher.
    await page.evaluate(async (urls) => {
      const cache = await caches.open("glyphs");
      for (const url of urls) await cache.put(url, new Response('{"alt":["M0 0"]}', { headers: { "content-type": "application/json" } }));
    }, [FA, JA]);
    const load = (url) => page.evaluate((u) => fetch(u).then((r) => r.text()), url);
    const dist = (url) => readFileSync(join(DIST, url), "utf8");
    assert((await load(FA)) === dist(FA), "persische Zeichen kommen sofort im neuen Stand");
    assert((await load(JA)) === dist(JA), "japanische Zeichen kommen sofort im neuen Stand");
    await ctx.setOffline(true);
    assert((await load(FA)) === dist(FA), "persische Zeichen auch offline");
    assert((await load(JA)) === dist(JA), "japanische Zeichen offline aus dem Zwischenspeicher");
    await ctx.setOffline(false);

    await page.goto(BASE + "/glyphs?script=farsi", { waitUntil: "load" });
    await page.waitForTimeout(800);
    await page.screenshot({ path: `${SHOTS}/glyph-update.png` });
    console.log("ALLES OK");
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
