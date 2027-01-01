const { chromium } = require("playwright");
// Wörter in Beispielsätzen antippen: Übersetzung, merken, gleich kennenlernen – ohne dass die Runde dahinter verloren geht. Deutsch
// (Grammatik), Japanisch und Persisch (Kennenlernen); Tastatur, verschachtelt, unbekanntes Wort, ohne Verbindung.
// Voraussetzung: Backend mit Wörterbuch. BASE_URL z. B. http://localhost:41730; VIEWPORT=mobile|tablet|desktop für nur eine Breite.
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
const VIEWPORTS = [{ name: "mobile", width: 375, height: 700, hasTouch: true }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }];

async function open(browser, vp, lang) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.hasTouch, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  page.errors = [];
  page.on("pageerror", (e) => page.errors.push(e.message));
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.getByRole("button", { name: "Als Gast starten" }).click();
  await page.getByRole("button", { name: lang }).click();
  // Die Lernsprache gilt erst nach der ganzen Einführung.
  const next = page.getByRole("button", { name: "Weiter", exact: true });
  const recs = page.locator(".onb-rec").first();
  while (!(await recs.isVisible())) {
    if (await next.isVisible()) await next.click();
    await page.waitForTimeout(300);
  }
  await recs.getByRole("button", { name: "Starten" }).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/welcome"));
  await page.waitForTimeout(500);
  return page;
}

async function intro(page, words) {
  await page.goto(BASE + "/collections", { waitUntil: "load" });
  await page.getByRole("button", { name: "Meine" }).click();
  await page.getByRole("button", { name: "+ Neue Sammlung" }).click();
  await page.getByLabel("Titel").fill("Tipp-Test");
  await page.getByLabel(/Wortliste/).fill(words);
  await page.getByRole("button", { name: "Speichern" }).click();
  await page.getByRole("button", { name: /Tipp-Test/ }).click();
  await page.getByRole("button", { name: /^Jetzt lernen/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Nur kennenlernen/ }).click();
  const card = page.locator("[data-intro-step]");
  await card.waitFor();
  // Eigene Wortlisten werden kurz danach mit dem Wörterbuch verknüpft; erst dann gibt es Beispiele.
  await page.waitForFunction(() => /essen|Buch/.test(document.querySelector(".intro-body .answer")?.textContent ?? ""));
  await page.waitForTimeout(500);
  while ((await card.getAttribute("data-intro-step")) !== "examples") await card.getByRole("button", { name: "Weiter", exact: true }).click();
  return card;
}

async function run(browser, vp) {
  const say = (msg) => `${vp.name}: ${msg}`;
  const noOverflow = async (page, where) => assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth || [...document.querySelectorAll(".modal-body")].some((m) => m.scrollWidth > m.clientWidth + 1))), say(`kein Überlauf (${where})`));
  const dialog = (page) => page.getByRole("dialog").last();

  // ---- Japanisch: im Kennenlernen antippen, merken, gleich kennenlernen ----
  let page = await open(browser, vp, /Japanisch/);
  let card = await intro(page, "食べる");
  assert((await card.locator(".tap-hint").count()) === 1, say("Hinweis beim ersten Mal"));
  const sentence = card.locator(".sentence").first();
  const plain = (await sentence.locator(".lemma").innerText()).replace(/\s/g, "");
  const words = await sentence.locator(".tap-word").allInnerTexts();
  console.log("   ", plain, "→", words.join(" | "));
  assert(words.length > 2 && words.every((w) => plain.includes(w)), say("Satz in Wörter zerlegt, Text unverändert"));
  await page.screenshot({ path: `${SHOTS}/tap-${vp.name}-1-satz.png` });
  const verb = sentence.locator(".tap-word", { hasText: /食べ/ }).first();
  await verb.click();
  await dialog(page).locator(".peek-hit").waitFor();
  assert(/食べる/.test(await dialog(page).locator(".peek-hit .lemma").first().innerText()) && /essen/i.test(await dialog(page).locator(".peek-gloss").innerText()), say("gebeugte Form → Grundwort mit Übersetzung"));
  assert((await dialog(page).locator(".peek-state .stage").count()) > 0, say("Wort der Runde zeigt seinen Lernstand"));
  await page.keyboard.press("Escape");
  assert((await page.getByRole("dialog").count()) === 0 && (await card.getAttribute("data-intro-step")) === "examples", say("Schließen: Runde unverändert"));
  assert(await page.evaluate(() => document.activeElement?.hasAttribute("data-next")), say("Enter führt danach wieder weiter"));

  const known = /^(は|が|を|に|で|と|も|の|へ|か|です|ます)$/;
  const other = words.findIndex((w) => !known.test(w) && !/食べ/.test(w));
  await sentence.locator(".tap-word").nth(other).click();
  await dialog(page).locator(".peek-hit").first().waitFor();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/tap-${vp.name}-2-blatt.png` });
  await noOverflow(page, "Blatt");
  for (const b of await dialog(page).locator(".peek-actions button").all()) assert((await b.boundingBox()).height >= 43.5, say(`Knopf „${await b.innerText()}“ groß genug`));
  await dialog(page).getByRole("button", { name: "Lernliste", exact: true }).first().click();
  await dialog(page).getByText("auf der Lernliste").first().waitFor();
  assert(true, say("gemerkt"));
  await dialog(page).getByRole("button", { name: "Jetzt kennenlernen" }).first().click();
  const inner = dialog(page).locator("[data-intro-step]");
  await inner.waitFor();
  const lemma = (await inner.locator(".word-view .lemma").first().innerText()).trim();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/tap-${vp.name}-3-kennenlernen.png` });
  while ((await inner.getAttribute("data-intro-step")) !== "write") {
    if ((await inner.getAttribute("data-intro-step")) === "examples" && (await inner.locator(".tap-word").count())) {
      await inner.locator(".tap-word").first().click();
      await page.getByRole("dialog").nth(1).waitFor();
      await page.keyboard.press("Escape");
      assert((await page.getByRole("dialog").count()) === 1, say("im Dialog weiter antippen und nur diesen schließen"));
    }
    await inner.getByRole("button", { name: "Weiter", exact: true }).click();
  }
  await inner.getByLabel("Antwort").fill(lemma);
  await inner.getByRole("button", { name: "Prüfen" }).click();
  await inner.getByText("Richtig!").waitFor();
  await noOverflow(page, "Kennenlernen im Blatt");
  await inner.getByRole("button", { name: "Weiter", exact: true }).click();
  await dialog(page).locator(".peek-hit").first().waitFor();
  assert(!(await dialog(page).getByRole("button", { name: "Jetzt kennenlernen" }).count()), say(`${lemma} kennengelernt`));
  await dialog(page).getByRole("button", { name: "Details" }).first().click();
  await page.getByRole("dialog").nth(1).waitFor();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  assert((await page.getByRole("dialog").count()) === 0 && (await card.getAttribute("data-intro-step")) === "examples", say("zurück in derselben Runde"));

  // Tastatur: Pfeile gehen durch den Satz, Enter öffnet.
  await sentence.locator(".tap-word").first().focus();
  await page.keyboard.press("ArrowRight");
  assert((await page.evaluate(() => document.activeElement.textContent)) === words[1], say("Pfeiltaste zum nächsten Wort"));
  await page.keyboard.press("Enter");
  await dialog(page).waitFor();
  await page.keyboard.press("Escape");
  // Ohne Verbindung und ohne Sprachpaket
  await page.context().setOffline(true);
  await page.route("**/dictionary/**", (r) => r.abort());
  await sentence.locator(".tap-word").last().click();
  await dialog(page).getByText(/Ohne Verbindung|steht nicht|Merken|Lernliste/).first().waitFor();
  console.log("    offline:", (await dialog(page).locator(".modal-body").innerText()).slice(0, 80).replace(/\n/g, " "));
  assert(page.errors.length === 0, say(`keine Fehler ${page.errors.join()}`));
  await page.context().close();

  // ---- Persisch ----
  page = await open(browser, vp, /Persisch/);
  card = await intro(page, "کتاب");
  const fa = card.locator(".sentence").first();
  console.log("   ", (await fa.locator(".tap-word").allInnerTexts()).join(" | "));
  await fa.locator(".tap-word").last().click();
  await dialog(page).locator(".peek-hit").first().waitFor();
  assert((await dialog(page).locator(".peek-word").getAttribute("dir")) === "rtl", say("persisches Wort von rechts nach links"));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/tap-${vp.name}-4-persisch.png` });
  await noOverflow(page, "Persisch");
  assert(page.errors.length === 0, say(`keine Fehler ${page.errors.join()}`));
  await page.context().close();

  // ---- Grammatik: Beispiele einer Lektion ----
  page = await open(browser, vp, /Japanisch/);
  await page.goto(BASE + "/grammar", { waitUntil: "load" });
  await page.locator(".gr-lesson, .gr-lessons a, .gr-lessons button").first().click();
  await page.locator(".gr-example .tap-word").first().click();
  await dialog(page).locator(".peek-hit, form").first().waitFor();
  const [ruby, shown] = await Promise.all([dialog(page).locator(".peek-word").evaluate((e) => [...e.querySelectorAll("rt")].map((r) => r.dataset.ruby).join()), dialog(page).locator(".peek-hit .lemma").first().evaluate((e) => [...e.querySelectorAll("rt")].map((r) => r.dataset.ruby).join())]);
  assert(ruby === shown, say(`Lesung im Satz (${ruby}) bestimmt das Wort (${shown})`));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${SHOTS}/tap-${vp.name}-5-grammatik.png` });
  await page.keyboard.press("Escape");
  await noOverflow(page, "Lektion");
  assert(page.errors.length === 0, say(`keine Fehler ${page.errors.join()}`));
  await page.context().close();
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.CHANNEL || "chrome" });
  try {
    for (const vp of VIEWPORTS.filter((v) => !process.env.VIEWPORT || v.name === process.env.VIEWPORT)) await run(browser, vp);
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
