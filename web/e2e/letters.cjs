const { chromium } = require("playwright");
const { draw } = require("./draw-strokes.cjs");
// Persisches Alphabet (kennenlernen, malen, erkennen, schon bekannt) und Neuigkeiten. BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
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
  const shot = (name) => page.screenshot({ path: `${SHOTS}/${vp.name}-buchstaben-${name}.png` });
  const noOverflow = async (where) => assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${vp.name}: kein horizontaler Überlauf (${where})`);
  await page.addInitScript(() => {
    localStorage.setItem("vochat.onboarded", "1");
    localStorage.setItem("vochat.packLater.fa", "1");
    // Zuletzt benutzte japanische Schrift darf Persisch nicht stören.
    if (!localStorage.getItem("vochat.glyphs.script")) localStorage.setItem("vochat.glyphs.script", "hiragana");
  });
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await page.waitForTimeout(500);

  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.getByRole("button", { name: /^Benachrichtigungen/ }).click();
  const news = page.locator(".news-list");
  await news.getByText("das persische Alphabet").waitFor();
  assert(await news.getByText("Themen-Sammlungen").count(), `${vp.name}: Neuigkeiten nennen Alphabet und Sammlungen, auch ohne Konto`);
  assert((await news.getByText("Lernpfad Deutsch").count()) === 0, `${vp.name}: keine Neuigkeiten zu nicht gelernten Sprachen`);
  await news.scrollIntoViewIfNeeded();
  await shot("neuigkeiten");
  await noOverflow("Start");
  await news.getByText("das persische Alphabet").click();
  await page.waitForURL(/\/glyphs/);
  await page.locator(".glyph-grid button").first().waitFor();
  await shot("seite");
  await noOverflow("Buchstabenseite");

  await page.goto(BASE + "/paths", { waitUntil: "load" });
  await page.locator(".level-next").waitFor();
  assert(/Das persische Alphabet[\s\S]*Als Nächstes/.test(await page.locator(".level-next").innerText()), `${vp.name}: Einsteiger beginnen im Lernpfad mit dem Alphabet`);
  await shot("lernpfad");

  await page.goto(BASE + "/glyphs", { waitUntil: "load" });
  await page.locator(".glyph-grid button").first().waitFor();
  assert((await page.locator(".gt-char").first().innerText()).trim() === "آ", `${vp.name}: ohne Angabe öffnet Persisch die Buchstaben`);

  const cards = page.locator(".mode-card");
  assert((await cards.count()) === 1 && /33 von 33 noch neu/.test(await cards.innerText()), `${vp.name}: am Anfang gibt es nur „Kennenlernen“`);
  await cards.click();
  await page.locator('[data-glyph-step="look"]').waitFor();
  assert(await page.evaluate(() => {
    const box = document.querySelector(".glyph-anim svg").getBoundingClientRect();
    const b = document.querySelector(".ga-replay")?.getBoundingClientRect();
    return !b || b.top >= box.bottom - 1;
  }), `${vp.name}: kein Knopf verdeckt die Striche`);
  const char = (await page.locator(".glyph-intro-look .glyph-big").innerText()).trim();
  await page.waitForTimeout(500);
  await shot("kennenlernen");
  await page.locator("[data-next]").click();
  await page.locator('[data-glyph-step="words"]').waitFor();
  await shot("im-wort");
  await noOverflow("Im Wort");
  await page.locator("[data-next]").click();
  for (const step of ["trace", "write"]) {
    await page.locator(`[data-glyph-step="${step}"]`).waitFor();
    assert(await page.locator("[data-next]").isDisabled(), `${vp.name}: ${step} erst zeichnen, dann weiter`);
    await page.locator(".sb-canvas").scrollIntoViewIfNeeded();
    if (step === "write") await shot("schreiben");
    await draw(page, char);
    await page.locator(".stroke-board.is-complete").waitFor();
    await page.locator("[data-next]").click();
  }
  await page.locator('[data-glyph-step="look"]').waitFor();
  const second = (await page.locator(".glyph-intro-look .glyph-big").innerText()).trim();
  assert(second !== char, `${vp.name}: ${char} kennengelernt, weiter mit ${second}`);
  await page.getByRole("button", { name: "Schon bekannt" }).click();
  await page.waitForFunction((c) => document.querySelector(".glyph-intro-look .glyph-big")?.textContent.trim() !== c, second);
  await page.waitForTimeout(400); // Gespeichert wird gebündelt nach 50 ms

  await page.goto(BASE + "/glyphs?script=farsi", { waitUntil: "load" });
  await page.locator(".glyph-grid button").first().waitFor();
  await page.getByRole("button", { name: /Kennenlernen/ }).click();
  await page.locator('[data-glyph-step="look"]').waitFor();
  const third = (await page.locator(".glyph-intro-look .glyph-big").innerText()).trim();
  assert(third !== char && third !== second, `${vp.name}: Kennengelerntes und Bekanntes kommen nicht wieder (${third})`);

  // Zwei Runden zu fünf, dazwischen „weitere kennenlernen“: danach sind genau zehn dazugekommen.
  const knowFive = async () => {
    for (let i = 0; i < 5; i++) {
      await page.locator('[data-glyph-step="look"]').waitFor();
      const c = await page.locator(".glyph-intro-look .glyph-big").innerText();
      await page.getByRole("button", { name: "Schon bekannt" }).click();
      await page.waitForFunction((c) => document.querySelector(".glyph-intro-look .glyph-big")?.textContent !== c, c.trim());
    }
    await page.locator(".gs-next").waitFor();
  };
  await knowFive();
  await shot("runde-fertig");
  await page.getByRole("button", { name: "5 weitere kennenlernen" }).click();
  await knowFive();
  await page.getByRole("button", { name: "Zur Übersicht" }).click();
  await cards.nth(3).waitFor();
  assert(/21 von 33 noch neu/.test(await cards.first().innerText()), `${vp.name}: nach zwei Fünferrunden sind noch 21 von 33 neu`);
  assert(/12\/33/.test(await page.locator(".glyph-pbar").first().innerText()), `${vp.name}: 12 von 33 kennengelernt`);
  assert(/0 fällig · 1 noch nie geübt/.test(await cards.nth(1).innerText()), `${vp.name}: Erkennen zählt die Kennengelernten (${(await cards.nth(1).innerText()).split("\n").pop()})`);
  await shot("uebersicht");
  await noOverflow("Übersicht");
  await page.getByRole("radio", { name: "10", exact: true }).click();
  await cards.first().click();
  await page.locator(".gs-top").getByText("0/10").waitFor();
  assert(true, `${vp.name}: Rundengröße ist wählbar`);

  await page.goto(BASE + "/glyphs?script=farsi_forms", { waitUntil: "load" });
  await page.locator(".glyph-grid button").first().waitFor();
  assert((await cards.count()) === 1, `${vp.name}: auch bei den Formen zuerst kennenlernen`);
  await page.getByRole("radio", { name: "5", exact: true }).click();
  await cards.click();
  await knowFive();
  await page.getByRole("button", { name: "Zur Übersicht" }).click();
  await page.getByRole("button", { name: /Nachzeichnen/ }).first().click();
  await page.locator(".sb-canvas").waitFor();
  await page.locator(".sb-canvas").scrollIntoViewIfNeeded();
  const form = await page.evaluate(() => fetch("/glyphs/fa/index.json").then((r) => r.json()).then((d) => d.glyphs.find((g) => g.block === "forms").c));
  await draw(page, form);
  await page.locator(".stroke-board.is-complete").waitFor();
  assert(true, `${vp.name}: verbundene Form ${form} nachgezeichnet`);
  await shot("form-schreiben");
  await noOverflow("Form schreiben");
  await page.goto(BASE + "/glyphs?script=farsi_forms", { waitUntil: "load" });
  await page.locator(".glyph-grid button").first().waitFor();
  await page.getByRole("button", { name: /Erkennen/ }).first().click();
  await page.locator(".choice-grid button").first().waitFor();
  await shot("erkennen");
  await noOverflow("Erkennen");
  await page.goto(BASE + "/glyphs?script=farsi", { waitUntil: "load" });
  await page.locator(".glyph-grid button").nth(3).click();
  await page.locator(".glyph-word-forms").waitFor();
  await page.waitForTimeout(400);
  await shot("detail");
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
