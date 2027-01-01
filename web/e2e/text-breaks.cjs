const { chromium } = require("playwright");
const introduced = require("./introduced.cjs");
// Sucht auf allen Seiten in drei Breiten und drei Oberflächensprachen nach Wörtern, die mitten im Wort umbrechen,
// nach abgeschnittenen Knopf-, Reiter- und Tabellentexten und nach seitlichem Überlauf.
// UI=de,en,fa wählt Sprachen aus, WIDTHS=360,768,1280 die Breiten, LESSONS=99 die Zahl der Lektionen.
// GRAMMAR=Persisch|Japanisch|Deutsch prüft nur die Grammatik dieser Lernsprache.
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const UIS = (process.env.UI || "de,en,fa").split(",");
const ONLY = process.env.GRAMMAR;
const WIDTHS = (process.env.WIDTHS || "360,768,1280").split(",").map(Number);

/** Läuft in der Seite. */
function audit() {
  const out = [];
  const vw = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > vw + 1) out.push(`Überlauf ${document.documentElement.scrollWidth}>${vw}`);
  const where = (el) => { const p = el.closest("[class]"); return `<${el.tagName.toLowerCase()}> in .${String(p?.getAttribute("class") ?? "").split(" ")[0]}`; };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const el = node.parentElement;
    if (!el || !node.data.trim() || !el.checkVisibility({ checkVisibilityCSS: true }) || el.closest("svg, script, style")) continue;
    // Wörter ohne Bindestrich, Schrägstrich usw.; Japanisch und Chinesisch brechen überall um.
    for (const m of node.data.matchAll(/[\p{L}\p{M}\p{N}\u200c]+/gu)) {
      // Überschriften trennen sehr lange Wörter mit Trennstrich, das ist gewollt.
      if (m[0].length >= 14 && getComputedStyle(el).hyphens === "auto") continue;
      if (m[0].length < 3 || /[\u3000-\u30ff\u3400-\u9fff]/u.test(m[0])) continue;
      range.setStart(node, m.index);
      range.setEnd(node, m.index + m[0].length);
      const rects = [...range.getClientRects()].filter((r) => r.width > 0.5);
      if (rects.length > 1 && Math.max(...rects.map((r) => r.top)) - Math.min(...rects.map((r) => r.top)) > rects[0].height * 0.6) out.push(`getrennt „${m[0]}“ ${where(el)}`);
    }
  }
  for (const el of document.querySelectorAll("button, .button, a, th, td, .chip, .badge, h1, h2, h3, summary, label")) {
    if (!el.checkVisibility({ checkVisibilityCSS: true }) || !el.textContent.trim()) continue;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width < 2) continue;
    if (cs.textOverflow !== "ellipsis" && cs.overflowX !== "visible" && !["auto", "scroll"].includes(cs.overflowX) && el.scrollWidth > el.clientWidth + 1) out.push(`abgeschnitten „${el.textContent.trim().slice(0, 40)}“ ${where(el)}`);
    // Text ragt aus dem Knopf heraus
    range.selectNodeContents(el);
    const t = range.getBoundingClientRect();
    if (cs.overflowX === "visible" && cs.display !== "inline" && el.matches("button, .button, .chip, th, td") && (t.right > r.right + 2 || t.left < r.left - 2)) out.push(`ragt heraus „${el.textContent.trim().slice(0, 40)}“ ${where(el)}`);
  }
  return [...new Set(out)];
}

async function run(browser, ui) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: 1280, height: 900 }, reducedMotion: "reduce", colorScheme: "light" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  await page.addInitScript(() => localStorage.setItem("vochat.onboarded", "1"));
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
  await page.getByRole("checkbox", { name: "Japanisch", exact: true }).check();
  if (ONLY === "Deutsch") {
    // Deutsch lernen geht nur mit anderer Muttersprache.
    await page.getByLabel("Muttersprache").first().selectOption({ label: "English" });
    await page.getByRole("checkbox", { name: "Deutsch", exact: true }).check();
  }
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await page.waitForTimeout(400);
  await page.goto(BASE + "/chat/assistant", { waitUntil: "load" });
  await page.getByRole("button", { name: /Fokussprache/ }).first().click();
  await page.getByRole("menuitemradio", { name: ONLY ?? "Persisch" }).click();
  if (!ONLY) {
  await page.getByLabel("Nachricht", { exact: true }).fill("آب");
  await page.getByRole("button", { name: "Senden" }).click();
  await page.getByRole("button", { name: "+ Lernen" }).first().click({ timeout: 15000 });
  await page.waitForTimeout(800);
  await introduced(page);
  }
  await page.evaluate((ui) => localStorage.setItem("vochat.uiLang", ui), ui);

  const found = new Map();
  const check = async (name) => {
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(120);
      const issues = await page.evaluate(audit);
      if (issues.length) await page.screenshot({ path: `${SHOTS}/umbruch-${ui}-${width}-${name.replace(/\W+/g, "-")}.png`, fullPage: true });
      for (const i of issues) found.set(`${i}`, [...(found.get(i) ?? []), `${name}@${width}`]);
    }
  };
  const visit = async (route, ready) => {
    await page.goto(BASE + route, { waitUntil: "load" });
    if (ready) await page.locator(ready).first().waitFor();
    await page.waitForTimeout(350);
    await check(route);
  };
  if (!ONLY) {
  for (const r of ["/", "/lang/fa", "/chat", "/chat/assistant", "/vocab", "/paths", "/collections", "/community", "/stats", "/history", "/goals", "/notes", "/review", "/scan", "/profile", "/about", "/welcome"]) await visit(r);
  for (const s of ["farsi", "farsi_forms", "farsi_digits", "hiragana", "katakana", "kanji"]) await visit(`/glyphs?script=${s}`, ".glyph-grid button");
  await visit("/learn", ".flashcard");
  await page.locator(".learn-summary").click();
  await check("/learn Einstellungen");
  }
  await page.goto(BASE + "/grammar", { waitUntil: "load" });
  await page.waitForTimeout(500);
  await check("/grammar");
  const lessons = await page.evaluate(() => [...new Set([...document.querySelectorAll('a[href^="/grammar/"]')].map((a) => a.getAttribute("href")))]);
  const limit = Number(process.env.LESSONS || 14);
  for (const l of lessons.slice(0, limit)) await visit(l);
  await ctx.close();
  console.log(`${ui}: ${lessons.length} Lektionen gefunden, ${Math.min(limit, lessons.length)} geprüft, ${found.size} Funde`);
  for (const [issue, places] of found) console.log(`  ${issue}: ${places.slice(0, 4).join(", ")}${places.length > 4 ? ` +${places.length - 4}` : ""}`);
  return found.size;
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    let total = 0;
    for (const ui of UIS) total += await run(browser, ui);
    if (total) process.exitCode = 1;
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
