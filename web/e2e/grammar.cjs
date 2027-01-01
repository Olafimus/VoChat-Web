const { chromium } = require("playwright");
// Grammatik: Übersicht, Lektion mit Übungen, Artikel- und Lückentrainer, auch persisch (RTL). Die Inhalte unter
// /grammar/ werden durch Musterdaten ersetzt. Voraussetzung: Web läuft. BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
];
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};

const text = (de) => ({ de, en: de, fa: "متن آزمایشی" });
const LESSON = {
  id: "artikel-test",
  topic: "article",
  title: text("Der unbestimmte Artikel und seine sehr lange Überschrift zum Umbrechen"),
  summary: text("Du kannst ein und eine richtig verwenden."),
  blocks: [
    { type: "text", text: text("Vor **zählbaren** Nomen steht ein Artikel.") },
    { type: "table", head: [text("Fall"), text("maskulin"), text("feminin"), text("neutral")], rows: [[text("Nominativ"), "ein Tisch", "eine Lampe", "ein Haus"], [text("Akkusativ"), "einen Tisch", "eine Lampe", "ein Haus"]] },
    { type: "examples", items: [{ text: "Das ist **ein** Tisch.", en: "This is a table.", fa: "این یک میز است." }] },
    { type: "tip", text: text("Im Persischen fehlt der Artikel oft – im Deutschen nicht.") },
  ],
  exercises: [
    ...Array.from({ length: 6 }, (_, i) => ({ type: "choice", q: `Satz ${i + 1}: Das ist ___ Tisch.`, options: ["ein", "eine", "einen"], answer: 0, why: text("Tisch ist maskulin.") })),
    { type: "type", q: "Ich sehe ___ Tisch.", answers: ["einen"] },
    { type: "order", parts: ["Das", "ist", "ein Haus"], tr: text("Haus") },
  ],
};
const NOUNS = ["Tisch:m", "Lampe:f", "Haus:n", "Zeitung:f", "Mädchen:n", "Stuhl:m"].map((x) => {
  const [l, g] = x.split(":");
  return { l, g, v: "A1", en: l, fa: "واژه", pl: l, gen: g === "f" ? l : `${l}es` };
});

async function run(browser, vp, ui) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, reducedMotion: "reduce", serviceWorkers: "block" });
  await ctx.addInitScript((ui) => {
    localStorage.setItem("vochat.onboarded", "1");
    localStorage.setItem("vochat.uiLang", ui);
    localStorage.setItem("vochat.packLater.de", "1");
    localStorage.setItem(
      "vochat.localProfile",
      JSON.stringify({ id: "local-e2e", email: "", name: "Ich", bio: "", avatarUrl: null, nativeLang: "fa", learnLangs: [{ lang: "de", targetCefr: null }], profilePublic: true, showProgress: false }),
    );
  }, ui);
  await ctx.route("**/grammar/**/*.json", (route) => {
    const path = new URL(route.request().url()).pathname;
    const body = path.endsWith("/index.json") ? { de: ["a1"] } : path.endsWith("/de/a1.json") ? { lang: "de", level: "A1", lessons: [LESSON] } : path.endsWith("/de/nouns.json") ? { nouns: NOUNS } : null;
    return body ? route.fulfill({ json: body }) : route.fulfill({ status: 404, body: "" });
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name) => page.screenshot({ path: `${SHOTS}/grammar-${ui}-${vp.name}-${name}.png`, fullPage: true });
  const noOverflow = async (where) =>
    assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)), `${ui}/${vp.name}: ${where} ohne horizontalen Überlauf`);

  await page.goto(BASE + "/grammar", { waitUntil: "load" });
  await page.locator(".gr-lesson").first().waitFor();
  assert((await page.locator(".gr-trainer").count()) === 3, `${vp.name}: drei Übungskarten`);
  await noOverflow("Übersicht");
  await shot("1-uebersicht");

  await page.locator(".gr-lesson").first().click();
  await page.locator(".gr-table").waitFor();
  await noOverflow("Lektion");
  await shot("2-lektion");
  await page.locator(".gr-article-page .action-bar button.primary").click();
  const card = page.locator("[data-exercise]");
  const heights = [];
  // Alles richtig beantworten (falsche kämen am Ende noch einmal).
  for (let i = 0; i < 20 && (await card.count()); i++) {
    const kind = await card.getAttribute("data-exercise");
    heights.push((await card.boundingBox()).height);
    if (kind === "choice") await card.locator("button.choice", { hasText: /ein$/ }).click();
    else if (kind === "type") {
      await card.locator("input").fill("einen");
      await card.locator("input").press("Enter");
    } else {
      // Die Übersetzung steht schon vor der Antwort da, aber nie in der Lernsprache.
      assert((await card.locator(".gr-translation").innerText()) === "متن آزمایشی", `${ui}/${vp.name}: Übersetzung vorab`);
      for (const part of ["Das", "ist", "ein Haus"]) await card.locator(".gr-bank").getByRole("button", { name: part, exact: true }).click();
      await card.locator(".gr-foot button").click();
    }
    await card.locator(".verdict-correct").waitFor();
    heights.push((await card.boundingBox()).height);
    await card.locator(".gr-foot button").click();
  }
  await page.locator("[data-grammar-result]").waitFor();
  assert((await page.locator(".gr-score").innerText()).length > 0, `${vp.name}: Ergebnis angezeigt`);
  console.log(`Kartenhöhen ${vp.name}:`, Math.min(...heights), "–", Math.max(...heights));
  await shot("3-ergebnis");
  await page.goto(BASE + "/grammar", { waitUntil: "load" });
  await page.locator(".gr-status.is-done").waitFor();
  assert(true, `${vp.name}: Lektion als geschafft gemerkt (auch nach Neuladen)`);

  for (const trainer of ["artikel", "formen"]) {
    await page.goto(`${BASE}/grammar/trainer/${trainer}?lang=de`, { waitUntil: "load" });
    await page.locator(".gr-setup button.primary").click();
    const task = page.locator("[data-choice-task]");
    await task.waitFor();
    await noOverflow(`Trainer ${trainer}`);
    const before = (await task.boundingBox()).height;
    await page.keyboard.press("1");
    await task.locator(".verdict").waitFor();
    const after = (await task.boundingBox()).height;
    assert(Math.abs(after - before) < 2, `${vp.name}: ${trainer} springt nicht (${before} → ${after})`);
    await shot(`4-${trainer}`);
  }
  assert(errors.length === 0, `${ui}/${vp.name}: keine Seitenfehler ${errors.join(" | ")}`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  for (const ui of ["de", "fa"]) for (const vp of VIEWPORTS) await run(browser, vp, ui);
  await browser.close();
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
