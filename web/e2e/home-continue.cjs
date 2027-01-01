const { chromium } = require("playwright");
// Startseite: Die ganze Karte führt zur Seite der Sprache; von dort geht es zum Lernen, auch wenn für heute alles erledigt ist (dann mit Auswahl).
// BASE_URL z. B. http://localhost:41730, VIEWPORT=mobile für eine Breite
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const vp of [{ name: "mobile", width: 375, height: 812 }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }].filter((v) => !process.env.VIEWPORT || v.name === process.env.VIEWPORT)) {
      const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, colorScheme: "dark" });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(() => { localStorage.setItem("vochat.onboarded", "1"); localStorage.setItem("vochat.packLater.fa", "1"); });
      await page.goto(BASE + "/profile", { waitUntil: "load" });
      await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
      await page.getByRole("button", { name: "Speichern" }).first().click();
      await page.waitForTimeout(500);
      const put = (due) => page.evaluate((due) => new Promise((resolve, reject) => {
        const open = indexedDB.open("vochat-device");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const now = Date.now();
          const DAY = 86_400_000;
          const tx = open.result.transaction("rows", "readwrite");
          ["کتاب", "آب", "نان"].forEach((lemma, i) => {
            const id = `e2e-home-card-${i}`;
            tx.objectStore("rows").put({ id, lang: "fa", lemma, lexemeId: null, gloss: "Wort " + i, glossLang: "de", pronunciation: "x", custom: [], note: "", glosses: [], examples: [], cefr: null, status: "review", ease: 2.5, intervalDays: 30, dueAt: now + due * DAY, reps: 5, lapses: 0, stability: due > 0 ? 30 : 2, difficulty: 4, lastReviewAt: now - (due > 0 ? 1 : 9) * DAY, createdAt: now - 40 * DAY, updatedAt: now, deleted: false }, `data/cards/${id}`);
          });
          tx.oncomplete = () => { open.result.close(); resolve(); };
          tx.onerror = () => reject(tx.error);
        };
      }), due);
      /** Die fünf Gruppen zählen zusammen jedes Wort genau einmal. */
      const groups = async (where) => {
        const read = (name) => page.locator(".tile").filter({ has: page.locator(".tile-label").getByText(name, { exact: true }) }).locator(".tile-value").innerText();
        const values = [];
        for (const name of ["Neu", "Kennengelernt", "Im Aufbau", "Sitzt sicher", "Gefährdet"]) values.push(Number(await read(name)));
        assert(values.reduce((a, b) => a + b, 0) === 3, `${vp.name}: ${where} zeigt alle 3 Wörter (${values.join(" + ")})`);
      };
      /** Echter Mausklick in die linke obere Ecke der Karte, weit weg vom Knopf. */
      const clickCorner = async () => {
        const later = page.getByRole("dialog").getByRole("button", { name: "Später" });
        await later.waitFor({ timeout: 2500 }).then(() => later.click(), () => undefined);
        const card = page.locator(".block-card");
        await card.scrollIntoViewIfNeeded();
        const box = await card.boundingBox();
        await page.mouse.move(box.x + 14, box.y + 14);
        await page.mouse.down();
        await page.waitForTimeout(60);
        await page.mouse.up();
      };

      await put(20);
      await page.goto(BASE + "/", { waitUntil: "load" });
      await page.getByText("Alles erledigt").waitFor();
      await page.screenshot({ path: `${SHOTS}/${vp.name}-home.png` });
      await clickCorner();
      await page.waitForURL(/\/lang\/fa$/, { timeout: 5000 });
      await page.getByRole("heading", { name: "Nächste Schritte" }).waitFor();
      assert((await page.locator(".next-step").count()) >= 9, `${vp.name}: Sprachseite zeigt nächste Schritte und alle Bereiche`);
      await page.waitForTimeout(500);
      assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${vp.name}: Sprachseite ohne horizontalen Überlauf`);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-lang.png`, fullPage: true });
      await groups("Sprachseite");
      await page.getByRole("button", { name: "Weiter lernen" }).click();
      await page.waitForURL(/\/learn$/, { timeout: 5000 });
      const ahead = page.getByRole("button", { name: "Wiederholungen vorziehen" });
      await ahead.waitFor();
      assert(true, `${vp.name}: „Weiter lernen“ öffnet die Auswahl`);
      assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${vp.name}: kein horizontaler Überlauf`);
      await page.waitForTimeout(400);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-choice.png` });
      await ahead.click();
      await page.locator(".flashcard").waitFor();
      await page.getByText(/noch 3 von 3/).waitFor();
      assert(true, `${vp.name}: vorgezogene Wörter kommen dran`);

      await put(-3);
      await page.goto(BASE + "/", { waitUntil: "load" });
      await page.getByRole("button", { name: /Lernblock starten/ }).waitFor();
      await clickCorner();
      await page.waitForURL(/\/lang\/fa$/, { timeout: 5000 });
      await page.getByRole("button", { name: /Lernblock starten/ }).click();
      await page.waitForURL(/\/learn$/, { timeout: 5000 });
      await page.locator(".flashcard").waitFor();
      assert((await ahead.count()) === 0, `${vp.name}: ist etwas fällig, geht es ohne Auswahl los`);

      // Auf der Lernseite umgestellt: bleibt nach dem Neuladen und steht so in den Einstellungen.
      await page.locator(".learn-summary").click();
      for (const name of ["FA → DE", "Tippen", "Alles für heute"]) await page.locator(".learn-controls").getByRole("button", { name, exact: true }).click();
      await page.goto(BASE + "/learn", { waitUntil: "load" });
      const summary = await page.locator(".learn-summary").innerText();
      assert(/FA → DE · Tippen · alles für heute/.test(summary), `${vp.name}: Einstellungen gemerkt (${summary.trim()})`);
      await page.goto(BASE + "/stats", { waitUntil: "load" });
      await page.locator("select").first().waitFor();
      await groups("Statistik");
      await page.screenshot({ path: `${SHOTS}/${vp.name}-stats.png` });
      const values = await page.locator("select").evaluateAll((list) => list.map((s) => s.value));
      assert(["recognize", "type", "all"].every((v) => values.includes(v)), `${vp.name}: gleiche Werte unter Statistik`);
      assert(errors.length === 0, `${vp.name}: keine Seitenfehler ${errors.join("; ")}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
