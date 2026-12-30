const { chromium } = require("playwright");
// Lernpfad nach Niveaus (Persisch): Stufen mit Fortschritt, Einheit öffnen und zurück, Link zum Lernstand.
// Voraussetzung: Backend (mit persischem Wörterbuch) und Web laufen. BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const VIEWPORTS = [{ name: "mobile", width: 375, height: 812 }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }];
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height } });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const noOverflow = async (where) =>
        assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)), `${vp.name}: ${where} ohne horizontalen Überlauf`);

      await page.goto(BASE + "/profile", { waitUntil: "load" });
      await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
      await page.getByRole("button", { name: "Speichern" }).first().click();
      const offer = page.getByRole("dialog").getByRole("button", { name: "Später" });
      await offer.waitFor({ timeout: 5000 }).then(() => offer.click(), () => undefined);
      await page.evaluate(() => localStorage.setItem("vochat.onboarded", "1"));

      // Zwei Karten der ersten Einheit: eine sitzt, eine ist neu.
      await page.evaluate(() => new Promise((resolve, reject) => {
        const open = indexedDB.open("vochat-device");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const now = Date.now();
          const tx = open.result.transaction("rows", "readwrite");
          for (const [i, [lemma, status]] of [["من", "review"], ["تو", "new"]].entries()) {
            const id = `e2e-level-card-${i}`;
            tx.objectStore("rows").put({ id, lang: "fa", lemma, lexemeId: null, gloss: "x", glossLang: "de", pronunciation: null, custom: [], note: "", glosses: [], examples: [], cefr: null, status, ease: 2.5, intervalDays: 30, dueAt: now + 1e9, reps: 5, lapses: 0, stability: 30, difficulty: 4, lastReviewAt: now, createdAt: now, updatedAt: now, deleted: false }, `data/cards/${id}`);
          }
          tx.oncomplete = () => { open.result.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      }));

      await page.goto(BASE + "/paths", { waitUntil: "load" });
      await page.locator(".level-tab").first().waitFor();
      const stations = page.locator(".roadmap-step");
      assert(/Das persische Alphabet/.test(await stations.first().innerText()), `${vp.name}: das Alphabet steht an erster Stelle`);
      const first = page.locator(".roadmap-step:has(.level-unit)").first();
      assert(/1 von \d+ Wörtern sicher · 1 in Arbeit/.test(await first.innerText()), `${vp.name}: Fortschritt der ersten Einheit`);
      await page.locator(".level-next").first().waitFor(); // erscheint erst mit den Zeichendaten
      assert((await page.locator(".level-next").count()) === 1, `${vp.name}: genau eine Einheit empfohlen`);
      assert(await page.locator(".level-tab.on").innerText().then((t) => t.startsWith("A1")), `${vp.name}: A1 vorausgewählt`);
      await noOverflow("Lernpfad");
      await page.screenshot({ path: `${SHOTS}/${vp.name}-path-a1.png` });
      await page.evaluate(() => window.scrollTo(0, 1200));
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-path-scrolled.png` });

      await page.locator(".level-tab", { hasText: "A2" }).click();
      assert((await page.locator(".level-tab.on").count()) === 1 && (await page.locator(".level-list .roadmap").count()) === 1, `${vp.name}: nur eine Stufe aufgeklappt`);
      const title = await page.locator(".roadmap-step .link").first().innerText();
      await page.locator(".roadmap-step .link").first().click();
      await page.getByRole("heading", { name: new RegExp(title.slice(0, 12).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().waitFor();
      await noOverflow("Einheit");
      await page.screenshot({ path: `${SHOTS}/${vp.name}-unit.png` });
      await page.getByRole("button", { name: /Zurück/ }).first().click();
      assert(await page.locator(".level-tab.on").innerText().then((t) => t.startsWith("A2")), `${vp.name}: Stufe bleibt nach dem Zurückgehen gewählt`);

      await page.getByRole("link", { name: "Lernstand prüfen" }).click();
      await page.getByText("Niveau A1 (geschätzt)").waitFor();
      assert(true, `${vp.name}: Lernstand zeigt die Niveaus`);
      assert(errors.length === 0, `${vp.name}: keine Seitenfehler ${errors.join(" | ")}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
