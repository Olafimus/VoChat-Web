const { chromium } = require("playwright");
// Foto → Vokabeln: verlesene Wörter mit Satz zeigen, durch Vorschlag oder eigene Eingabe ersetzen, behalten.
// Der Text wird eingefügt statt fotografiert (frei erfunden). BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
const TEXT = "امروز هوا خوب است. مادرم کتاب را سرجایش گذاشت و به\nآشپزخانه رفت. برادرم در مدزسه درس می‌خواند و زقنبوطک را ندید. وگزارش هوا را خواند.";
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const vp of [{ name: "mobile", width: 375, height: 812 }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }]) {
      const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, colorScheme: "dark" });
      const page = await ctx.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      await page.addInitScript(() => { localStorage.setItem("vochat.onboarded", "1"); localStorage.setItem("vochat.packLater.fa", "1"); });
      await page.goto(BASE + "/profile", { waitUntil: "load" });
      await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
      await page.getByRole("button", { name: "Speichern" }).first().click();
      await page.waitForTimeout(500);
      await page.goto(BASE + "/scan", { waitUntil: "load" });
      const area = page.locator("textarea");
      await area.fill(TEXT);
      await page.getByRole("button", { name: "Wörter auswerten" }).click();
      const section = (title) => page.locator("section.card").filter({ has: page.getByRole("heading", { name: title }) });
      const guesses = section(/Gemeint war vielleicht/);
      await guesses.waitFor();
      const row = (word) => page.locator(".read-word").filter({ has: page.locator(".read-head").getByText(word, { exact: true }) });
      const words = () => page.locator(".read-word .read-head .lemma").allInnerTexts();
      console.log("   Liste:", (await words()).join(" | "));
      assert((await words()).includes("سرجایش"), `${vp.name}: verlesenes Wort steht in der Liste`);

      const shown = await row("وگزارش").locator(".read-meaning").innerText();
      assert(shown === "vermutlich: und + Bericht", `${vp.name}: Übersetzung steht neben dem Wort (${shown})`);
      const cut = await page.locator(".read-actions .chip-gloss").evaluateAll((l) => l.filter((x) => x.scrollWidth > x.clientWidth + 1).length);
      assert(cut === 0, `${vp.name}: keine abgeschnittene Übersetzung`);
      const context = await row("سرجایش").locator(".read-context").innerText();
      assert(context.includes("مادرم کتاب را سرجایش گذاشت و به آشپزخانه رفت.") && !context.includes("امروز"), `${vp.name}: genau der Satz wird gezeigt`);
      assert((await row("سرجایش").locator("mark").innerText()) === "سرجایش", `${vp.name}: Wort im Satz hervorgehoben`);
      await guesses.scrollIntoViewIfNeeded();
      await guesses.screenshot({ path: `${SHOTS}/${vp.name}-liste.png` });

      // Abbrechen ändert nichts.
      await row("سرجایش").getByRole("button", { name: "Anders schreiben" }).click();
      const input = page.getByLabel("Richtig ist");
      assert((await input.inputValue()) === "سرجایش" && (await input.evaluate((el) => el === document.activeElement)), `${vp.name}: Eingabe ist vorbelegt und aktiv`);
      await guesses.screenshot({ path: `${SHOTS}/${vp.name}-eingabe.png` });
      const small = await page.locator(".read-word button, .read-word input:not([type=checkbox])").evaluateAll((list) => list.filter((b) => b.getBoundingClientRect().height < 43.5).length);
      assert(small === 0, `${vp.name}: Tippflächen mindestens 44 px`);
      assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${vp.name}: kein horizontaler Überlauf`);
      await input.fill("   ");
      assert(await page.getByRole("button", { name: "Ersetzen", exact: true }).isDisabled(), `${vp.name}: leere Eingabe geht nicht`);
      await input.press("Escape");
      assert((await area.inputValue()) === TEXT, `${vp.name}: Abbrechen lässt den Text unverändert`);

      // Eine abgewählte neue Vokabel muss abgewählt bleiben.
      const fresh = section(/Neu für dich/);
      const firstBox = fresh.getByRole("checkbox").first();
      const firstName = await firstBox.getAttribute("aria-label");
      await firstBox.uncheck();

      // Selbst eingeben, Enter übernimmt.
      await row("سرجایش").getByRole("button", { name: "Anders schreiben" }).click();
      await input.fill("روی میز");
      await input.press("Enter");
      await input.waitFor({ state: "detached" });
      assert((await area.inputValue()) === TEXT.replace("سرجایش", "روی میز"), `${vp.name}: Text überschrieben`);
      assert(!(await words()).includes("سرجایش"), `${vp.name}: Wort ist erledigt`);
      assert(await fresh.getByRole("checkbox", { name: "میز auswählen", exact: true }).isChecked(), `${vp.name}: eingegebenes Wort nachgeschlagen und ausgewählt`);
      assert(!(await fresh.getByRole("checkbox", { name: firstName, exact: true }).isChecked()), `${vp.name}: andere Auswahl bleibt`);

      // Vorschlag übernehmen, falls angeboten; sonst behalten.
      const second = row("مدزسه");
      const option = second.locator(".read-actions .chip").filter({ has: page.getByText("مدرسه", { exact: true }) });
      await option.first().click();
      assert((await area.inputValue()).includes("در مدرسه درس"), `${vp.name}: Vorschlag ersetzt das Wort im Text`);

      // Wort ohne Eintrag: berichtigen auf ein weiteres unbekanntes Wort → eigenes Wort, ausgewählt.
      const keep = row("زقنبوطک").getByRole("button", { name: /behalten/ });
      if (await keep.count()) await keep.click();
      await row("زقنبوطک").getByRole("button", { name: "Anders schreiben" }).click();
      await input.fill("زقنبوطکک");
      await page.getByRole("button", { name: "Ersetzen", exact: true }).click();
      const own = page.getByRole("checkbox", { name: "زقنبوطکک auswählen", exact: true });
      await own.waitFor();
      assert(await own.isChecked(), `${vp.name}: unbekannte Eingabe wird eigenes Wort`);
      // Name mit Übersetzung: wählt aus, landet in Sammlung und Wortschatz und ist auf der nächsten Seite schon da.
      await own.uncheck();
      await page.getByLabel("Übersetzung für زقنبوطکک").fill("Sagnbutak (Name)");
      assert(await own.isChecked(), `${vp.name}: Übersetzung eintippen wählt das Wort aus`);
      await section(/Nicht im Wörterbuch/).screenshot({ path: `${SHOTS}/${vp.name}-ohne-eintrag.png` });
      const save = section("Als Sammlung speichern");
      await save.getByLabel("Titel", { exact: true }).fill("Namen");
      await save.getByRole("button", { name: "Speichern" }).click();
      await save.getByRole("link", { name: "Ansehen" }).click();
      const line = page.locator(".card-line").filter({ has: page.getByText("زقنبوطکک", { exact: true }) });
      assert((await line.innerText()).includes("Sagnbutak (Name)"), `${vp.name}: Sammlung zeigt die eigene Übersetzung`);
      await page.goto(BASE + "/scan", { waitUntil: "load" });
      await area.fill("زقنبوطکک آمد.");
      await page.getByRole("button", { name: "Wörter auswerten" }).click();
      const again = page.getByLabel("Übersetzung für زقنبوطکک");
      await again.waitFor();
      assert((await again.inputValue()) === "Sagnbutak (Name)", `${vp.name}: nächste Seite kennt den Namen`);
      await own.check();
      await page.getByRole("button", { name: /Zur Lernliste \(/ }).click();
      await page.getByText(/Kennst du schon \(/).click();
      assert(await page.locator("details").getByText("Sagnbutak (Name)").isVisible(), `${vp.name}: gelernter Name steht unter „Kennst du schon“`);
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
