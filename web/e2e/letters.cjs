const { chromium } = require("playwright");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
// Persisches Alphabet (kennenlernen, malen, erkennen, schon bekannt) und Neuigkeiten. BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const strokes = Object.assign({}, ...["letters", "forms"].map((f) => JSON.parse(readFileSync(join(__dirname, `../public/glyphs/fa/strokes/${f}.json`), "utf8"))));
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};

/** Malt ein Zeichen mit der Maus nach den hinterlegten Strichen. */
async function draw(page, char) {
  for (const d of strokes[char]) {
    const pts = await page.evaluate((d) => {
      const svg = document.querySelector(".sb-canvas");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      svg.append(path);
      const m = svg.getScreenCTM();
      const len = path.getTotalLength();
      const out = Array.from({ length: 25 }, (_, i) => {
        const p = path.getPointAtLength((len * i) / 24).matrixTransform(m);
        return [p.x, p.y];
      });
      path.remove();
      return out;
    }, d);
    await page.mouse.move(...pts[0]);
    await page.mouse.down();
    for (const p of pts.slice(1)) await page.mouse.move(...p);
    await page.mouse.up();
    await page.waitForTimeout(60);
  }
}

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
  const news = page.locator(".news-list");
  await news.getByText("das persische Alphabet").waitFor();
  assert(await news.getByText("Themen-Sammlungen").isVisible(), `${vp.name}: Neuigkeiten nennen Alphabet und Sammlungen, auch ohne Konto`);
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

  await page.getByRole("button", { name: /Kennenlernen/ }).click();
  await page.locator('[data-glyph-step="look"]').waitFor();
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

  await page.goto(BASE + "/glyphs?script=farsi_forms", { waitUntil: "load" });
  await page.locator(".glyph-grid button").first().waitFor();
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
