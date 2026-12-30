const { chromium } = require("playwright");
// Sammlungen mit Ebenen: Seiten aus dem Scan unter einem Buch zusammenführen, verschieben, löschen.
// Text frei erfunden. BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const vp of [{ name: "mobile", width: 375, height: 812 }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }]) {
      const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, colorScheme: "dark" });
      const page = await ctx.newPage();
      page.setDefaultTimeout(8000);
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      const noOverflow = async (where) => assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${vp.name}: kein horizontaler Überlauf (${where})`);
      await page.addInitScript(() => { localStorage.setItem("vochat.onboarded", "1"); localStorage.setItem("vochat.packLater.fa", "1"); });
      await page.goto(BASE + "/profile", { waitUntil: "load" });
      await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
      await page.getByRole("button", { name: "Speichern" }).first().click();
      await page.waitForTimeout(500);
      await page.goto(BASE + "/scan", { waitUntil: "load" });

      const box = page.locator("section.card").filter({ has: page.getByRole("heading", { name: "Als Sammlung speichern" }) });
      const parent = box.getByLabel("Gehört zu");
      const title = box.getByLabel("Titel", { exact: true });
      const read = async (text) => {
        await page.locator("textarea").fill(text);
        await page.getByRole("button", { name: "Wörter auswerten" }).click();
        await box.waitFor();
      };
      await read("مادرم کتاب را روی میز گذاشت.");
      await parent.selectOption({ label: "+ Neue Sammlung …" });
      await title.fill("Seite 1");
      assert(await box.getByRole("button", { name: "Speichern" }).isDisabled(), `${vp.name}: neue Sammlung braucht einen Namen`);
      await box.getByLabel("Name der neuen Sammlung").fill("Mein Testbuch");
      await box.getByRole("button", { name: "Speichern" }).click();
      await box.getByText(/„Mein Testbuch › Seite 1“ mit \d+ Wörtern gespeichert/).waitFor();
      assert((await title.inputValue()) === "", `${vp.name}: gespeichert, kein versehentliches zweites Speichern`);
      await box.scrollIntoViewIfNeeded();
      await box.screenshot({ path: `${SHOTS}/${vp.name}-speichern.png` });

      // Nächste Seite: Buch gemerkt (auch nach Neuladen), Titel zählt weiter.
      await page.goto(BASE + "/scan", { waitUntil: "load" });
      await read("کتاب خوب است و نان تازه.");
      assert((await parent.locator("option:checked").innerText()) === "Mein Testbuch", `${vp.name}: Buch ist vorausgewählt`);
      assert((await title.inputValue()) === "Seite 2", `${vp.name}: nächste Seite vorgeschlagen`);
      await box.getByRole("button", { name: "Speichern" }).click();
      await box.getByRole("link", { name: "Ansehen" }).click();
      await page.getByRole("heading", { name: "Seite 2", exact: true }).waitFor();
      await page.getByRole("button", { name: "Mein Testbuch" }).first().click();
      await page.getByRole("heading", { name: "Mein Testbuch", exact: true }).waitFor();
      assert(await page.getByRole("heading", { name: "Teile (2)" }).isVisible(), `${vp.name}: Buch zeigt beide Seiten`);
      const line = page.locator(".card-line").filter({ has: page.getByText("کتاب", { exact: true }) });
      assert((await line.count()) === 1, `${vp.name}: gemeinsames Wort steht nur einmal`);
      assert((await line.locator(".word-parts .badge").allInnerTexts()).join() === "Seite 1,Seite 2", `${vp.name}: Wort trägt beide Seiten`);
      await noOverflow("Buch");
      await page.screenshot({ path: `${SHOTS}/${vp.name}-buch.png`, fullPage: true });

      // Weitere Ebene: leerer Band als Teil, Seite dorthin verschieben.
      await page.getByRole("button", { name: "+ Teil hinzufügen" }).click();
      assert((await page.getByLabel("Titel", { exact: true }).inputValue()) === "Seite 3", `${vp.name}: Teil wird vorgeschlagen`);
      await page.getByLabel("Titel", { exact: true }).fill("Band 1");
      await page.getByRole("button", { name: "Speichern" }).click();
      await page.getByRole("button", { name: "Seite 1", exact: true }).click();
      const move = page.getByLabel("Gehört zu");
      const options = await move.locator("option").allInnerTexts();
      assert(options.includes("Mein Testbuch › Band 1") && !options.some((o) => o.endsWith("Seite 1")), `${vp.name}: Ziele ohne sich selbst`);
      await move.selectOption({ label: "Mein Testbuch › Band 1" });
      await page.locator(".crumbs").getByRole("button", { name: "Band 1" }).waitFor();
      await noOverflow("Seite");
      await page.locator(".crumbs").getByRole("button", { name: "Mein Testbuch" }).click();
      assert((await line.locator(".word-parts .badge").allInnerTexts()).join() === "Band 1 › Seite 1,Seite 2", `${vp.name}: Wort nennt Band und Seite`);

      // Band löschen: Seite rückt nach oben, nichts geht verloren.
      await page.getByRole("button", { name: "Band 1", exact: true }).click();
      await page.getByRole("heading", { name: "Band 1", exact: true }).waitFor();
      await page.getByRole("button", { name: "Löschen" }).click();
      await page.getByRole("heading", { name: "Teile (2)" }).waitFor();
      assert(await page.getByRole("button", { name: "Seite 1", exact: true }).isVisible(), `${vp.name}: Seite bleibt nach Löschen des Bands`);
      await page.goto(BASE + "/collections", { waitUntil: "load" });
      await page.getByRole("button", { name: "Meine" }).click();
      assert((await page.locator(".row-card").count()) === 1, `${vp.name}: oberste Ebene zeigt nur das Buch`);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-meine.png` });
      await page.goto(BASE + "/goals", { waitUntil: "load" });
      await noOverflow("Ziele");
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
