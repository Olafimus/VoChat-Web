const { chromium } = require("playwright");
const { draw } = require("./draw-strokes.cjs");
const introduced = require("./introduced.cjs");
// Lernmodus „Malen“: ein persisches Wort Buchstabe für Buchstabe schreiben, aufgeben, Einstellung bleibt gemerkt.
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const WORD = "آب";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};

async function run(browser, vp) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, reducedMotion: "reduce", colorScheme: vp.name === "tablet" ? "light" : "dark" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (name) => page.screenshot({ path: `${SHOTS}/${vp.name}-malen-${name}.png` });
  await page.addInitScript(() => localStorage.setItem("vochat.onboarded", "1"));
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await page.waitForTimeout(500);
  await page.goto(BASE + "/chat/assistant", { waitUntil: "load" });
  await page.getByLabel("Nachricht", { exact: true }).fill(WORD);
  await page.getByRole("button", { name: "Senden" }).click();
  await page.getByRole("button", { name: "+ Lernen" }).first().click({ timeout: 15000 });
  await page.waitForTimeout(800);
  await introduced(page);

  await page.goto(BASE + "/learn", { waitUntil: "load" });
  await page.locator(".flashcard .primary").waitFor();
  await page.locator(".learn-summary").click();
  await page.getByRole("group", { name: "Antwort" }).getByRole("button", { name: "Malen" }).click();
  assert(/Malen/.test(await page.locator(".learn-summary").innerText()), `${vp.name}: Malen ist gewählt`);
  await shot("einstellung");
  await page.reload({ waitUntil: "load" });
  await page.locator(".word-draw .sb-canvas").waitFor();
  assert((await page.locator(".typing input").count()) === 0, `${vp.name}: Malen bleibt gemerkt, kein Eingabefeld`);
  assert(!(await page.locator(".flashcard").innerText()).includes(WORD), `${vp.name}: die Lösung steht nirgends`);

  assert(await page.evaluate(() => {
    const nav = document.querySelector(".tabs-mobile")?.getBoundingClientRect();
    const bottom = nav && nav.height ? nav.top : innerHeight;
    return [...document.querySelectorAll(".word-draw button")].every((b) => b.getBoundingClientRect().bottom <= bottom);
  }), `${vp.name}: Hinweis und „Weiß ich nicht“ sind ohne Scrollen sichtbar`);

  // Aufgeben: zählt als falsch, die Lösung erscheint, das Wort kommt noch einmal.
  await page.getByRole("button", { name: "Weiß ich nicht" }).click();
  await page.locator(".verdict-wrong").getByText(WORD).waitFor();
  await page.locator("[data-next]").click();

  await page.getByText("Zeichen 1 von 2").first().waitFor();
  await page.locator(".sb-canvas").scrollIntoViewIfNeeded();
  // Anderes Wort im Kopf: falscher erster Strich, Hinweis auf das gesuchte Wort, ohne Punktabzug (am Ende „gut“).
  const box = await page.locator(".sb-canvas").boundingBox();
  await page.mouse.move(box.x + 30, box.y + box.height - 20);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width - 30, box.y + box.height - 22, { steps: 12 });
  await page.mouse.up();
  await page.getByRole("button", { name: "Anderes Wort im Kopf?" }).click();
  await page.getByText(/beginnt mit آ und hat 2 Zeichen/).waitFor();
  assert(!/Fehler/.test(await page.locator(".sb-status").innerText()), `${vp.name}: anderes Wort im Kopf kostet nichts`);
  await page.locator(".sb-canvas").scrollIntoViewIfNeeded();
  await draw(page, "آ");
  await page.getByText("Zeichen 2 von 2").first().waitFor();
  assert((await page.locator(".word-draw-text").innerText()).trim() === "آ", `${vp.name}: der geschriebene Teil wächst mit`);
  await shot("zweiter-buchstabe");
  assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${vp.name}: kein horizontaler Überlauf`);
  await page.locator(".sb-canvas").scrollIntoViewIfNeeded();
  await draw(page, "ب");
  await page.locator(".verdict-correct").waitFor();
  await shot("richtig");
  await page.waitForTimeout(1600);
  const modes = await page.evaluate(() => new Promise((resolve, reject) => {
    const open = indexedDB.open("vochat-device");
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const req = open.result.transaction("rows").objectStore("rows").getAll(IDBKeyRange.bound("data/reviews/", "data/reviews/\uffff"));
      req.onsuccess = () => resolve(req.result.map((r) => `${r.mode}:${r.grade}`).sort());
    };
  }));
  assert(modes.join() === "type:again,type:good", `${vp.name}: beide Antworten sind gespeichert (${modes})`);
  assert(errors.length === 0, `${vp.name}: keine Seitenfehler ${errors.join("; ")}`);
  await ctx.close();
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    for (const vp of [{ name: "mobile", width: 375, height: 812 }, { name: "klein", width: 360, height: 640 }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }]) await run(browser, vp);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
