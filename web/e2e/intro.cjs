const { chromium } = require("playwright");
// Kennenlernen: neue Wörter erst vorgestellt und selbst geschrieben (ohne Lernpunkte), „Schon bekannt“,
// danach genau diese Wörter abfragen; Einstieg über die Startseite. BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
const rows = async (page, prefix) => {
  await page.waitForTimeout(300); // Gespeichert wird gebündelt nach 50 ms
  return page.evaluate(
    (prefix) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("vochat-device");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("rows", "readonly");
          const all = tx.objectStore("rows").getAll(IDBKeyRange.bound(prefix, prefix + "￿"));
          tx.oncomplete = () => {
            open.result.close();
            resolve(all.result);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    prefix,
  );
};

async function run(browser, vp) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const noOverflow = async (where) => assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${vp.name}: kein horizontaler Überlauf (${where})`);
  const intro = page.locator("[data-intro-step]");
  const button = (name) => intro.getByRole("button", { name, exact: true });
  /** Bis zum Schreibschritt durchklicken; liefert das Wort und die Kartenhöhen. */
  const toWrite = async () => {
    await intro.waitFor();
    const word = (await intro.locator(".word-view .lemma").first().innerText()).trim();
    const heights = [];
    while ((await intro.getAttribute("data-intro-step")) !== "write") {
      heights.push((await intro.boundingBox()).height);
      await button("Weiter").click();
    }
    heights.push((await intro.boundingBox()).height);
    return { word, heights };
  };

  await page.addInitScript(() => { localStorage.setItem("vochat.onboarded", "1"); localStorage.setItem("vochat.packLater.fa", "1"); });
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await page.waitForTimeout(500);
  await page.goto(BASE + "/collections", { waitUntil: "load" });
  await page.getByRole("button", { name: "Meine" }).click();
  await page.getByRole("button", { name: "+ Neue Sammlung" }).click();
  await page.getByLabel("Titel").fill("Kennenlern-Test");
  await page.getByLabel(/Wortliste/).fill("ببب = eins\nپپپ = zwei\nتتت = drei");
  await page.getByRole("button", { name: "Speichern" }).click();
  await page.getByRole("button", { name: /Kennenlern-Test/ }).click();
  await page.getByRole("button", { name: "Jetzt lernen (3)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Nur kennenlernen/ }).click();

  // Erstes Wort: falsch, dann richtig schreiben
  const first = await toWrite();
  assert(Math.max(...first.heights) - Math.min(...first.heights) < 2, `${vp.name}: Kartenhöhe bleibt`);
  assert(!(await intro.innerText()).includes(first.word), `${vp.name}: beim Schreiben ist das Wort verdeckt`);
  await intro.getByLabel("Antwort").fill("ززز");
  await intro.getByLabel("Antwort").press("Enter");
  assert((await intro.locator(".verdict-wrong").innerText()).includes(first.word), `${vp.name}: falsch zeigt das Wort`);
  await button("Noch einmal schreiben").click();
  assert(!(await intro.innerText()).includes(first.word), `${vp.name}: danach wieder verdeckt`);
  await intro.getByLabel("Antwort").fill(first.word);
  await intro.getByLabel("Antwort").press("Enter");
  await intro.getByText("Richtig!").waitFor();
  await page.screenshot({ path: `${SHOTS}/${vp.name}-intro-schreiben.png` });
  await noOverflow("Schreiben");
  await page.keyboard.press("Enter");

  // Zweites Wort schon bekannt, drittes kennenlernen
  await page.getByText("noch 2 von 3").waitFor();
  await button("Schon bekannt").click();
  await page.getByText("noch 1 von 3").waitFor();
  const third = await toWrite();
  await intro.getByLabel("Antwort").fill(third.word);
  await button("Prüfen").click();
  await button("Weiter").click();
  await page.getByRole("heading", { name: "2 Wörter kennengelernt" }).waitFor();
  await noOverflow("Ende");
  const reviews = await rows(page, "data/reviews/");
  assert(reviews.length === 1 && reviews[0].mode === "manual", `${vp.name}: Kennenlernen gibt keine Lernantwort`);
  assert((await rows(page, "data/cards/")).filter((c) => c.introducedAt).length === 3, `${vp.name}: introducedAt gespeichert, auch bei „Schon bekannt“`);

  await page.getByRole("button", { name: "Jetzt abfragen" }).click();
  await page.getByText("noch 2 von 2").waitFor();
  assert((await intro.count()) === 0, `${vp.name}: die kennengelernten Wörter werden direkt abgefragt`);

  // Startseite: noch unbekannte Wörter im normalen Plan kennenlernen
  await page.goto(BASE + "/collections", { waitUntil: "load" });
  await page.getByRole("button", { name: "Meine" }).click();
  await page.getByRole("button", { name: "+ Neue Sammlung" }).click();
  await page.getByLabel("Titel").fill("Zweite Liste");
  await page.getByLabel(/Wortliste/).fill("ثثث = vier");
  await page.getByRole("button", { name: "Speichern" }).click();
  await page.getByRole("button", { name: /Zweite Liste/ }).click();
  await page.getByRole("button", { name: /Zur Lernliste \(/ }).click();
  await page.waitForTimeout(400); // Gespeichert wird gebündelt nach 50 ms
  // Nur Kennengelernte (nie abgefragt) gezielt abfragen
  await page.goto(BASE + "/learn", { waitUntil: "load" });
  const skip = page.getByRole("button", { name: "Überspringen" });
  for (const n of [3, 2, 1]) {
    await page.getByText(`noch ${n} von 3`).waitFor(); // zwei kennengelernte und das neue
    await skip.click();
  }
  await page.getByRole("heading", { name: "Alles übersprungen" }).waitFor();
  assert((await rows(page, "data/reviews/")).length === 1, `${vp.name}: Überspringen wertet nicht`);
  await page.getByRole("button", { name: "Kennengelernte abfragen (2)" }).click();
  await page.getByText("Nur aus: Kennengelernte Wörter").waitFor();
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.getByRole("button", { name: "Neue Wörter kennenlernen (1)" }).click();
  await page.waitForURL(/\/learn\?mode=intro$/);
  await intro.waitFor();
  await noOverflow("Kennenlernen");
  await page.screenshot({ path: `${SHOTS}/${vp.name}-intro-wort.png` });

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
