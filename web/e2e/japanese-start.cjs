const { chromium } = require("playwright");
// Japanisch von null: Einführung mit Schriftfrage und Romaji, Lernpfad (erste Wörter → Hiragana → …), Kennenlernen und Abfrage mit
// Romaji-Eingabe, „Wie geht es weiter?“ mit fünf Kacheln, Lektion mit Umschrift, Romaji ausschalten.
// Voraussetzung: Backend mit Wörterbuch. BASE_URL z. B. http://localhost:41730; VIEWPORT=mobile|tablet|desktop für nur eine Breite.
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
const VIEWPORTS = [{ name: "mobile", width: 375, height: 700 }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }];

async function run(browser, vp) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const say = (msg) => `${vp.name}: ${msg}`;
  const shot = (name) => page.screenshot({ path: `${SHOTS}/ja-${vp.name}-${name}.png` });
  const noOverflow = async (where) => assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), say(`kein Überlauf (${where})`));
  const next = () => page.getByRole("button", { name: "Weiter", exact: true }).click();

  // ---- Einführung ----
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.getByRole("button", { name: "Als Gast starten" }).click();
  await page.getByRole("button", { name: /Japanisch/ }).click();
  await next();
  await page.getByRole("radio", { name: /Ganz neu/ }).click();
  await next();
  const romaji = page.getByRole("checkbox", { name: /Romaji/ });
  assert(await romaji.isChecked(), say("ganz neu: Romaji ist an"));
  await page.getByRole("radio", { name: "Ja", exact: true }).click();
  assert(!(await romaji.isChecked()), say("wer Kana liest, braucht kein Romaji"));
  await next();
  await page.locator(".onb-rec").first().waitFor();
  assert(!(await page.locator(".onb-recs, .onb-scroll").innerText()).includes("Hiragana –"), say("Schrift bekannt: keine Kana-Station empfohlen"));
  await page.getByRole("button", { name: "Zurück" }).click();
  await page.getByRole("radio", { name: "Noch nicht" }).click();
  assert(await romaji.isChecked(), say("Schrift noch nicht: Romaji wieder an"));
  await page.waitForTimeout(400); // Farbwechsel der Auswahl
  await shot("1-einstellungen");
  await noOverflow("Einstellungen");
  await next();
  await page.locator(".onb-rec").nth(1).waitFor();
  const recs = await page.locator(".onb-rec b").allInnerTexts();
  assert(/Allererste|erste/i.test(recs[0]) && /Hiragana/.test(recs[1]), say(`Reihenfolge ${recs.join(" → ")}`));
  await shot("2-empfehlung");
  await page.locator(".onb-rec").first().getByRole("button", { name: "Starten" }).click();
  await page.waitForURL(/collections/);

  // ---- Sammlung kennenlernen und abfragen ----
  await page.locator(".romaji").first().waitFor();
  await shot("3-sammlung");
  await noOverflow("Sammlung");
  await page.goto(BASE + "/paths", { waitUntil: "load" });
  const due = page.locator(".level-next");
  await due.waitFor();
  assert((await due.innerText()).includes("Als Nächstes") && (await due.locator("a").first().getAttribute("href")).includes("erste-woerter"), say("Lernpfad: zuerst die ersten Wörter"));
  const order = await page.locator(".roadmap-step a, .roadmap-step button.link").evaluateAll((els) => els.slice(0, 7).map((e) => e.getAttribute("href") ?? "Einheit"));
  assert(/erste-woerter/.test(order[0]) && /hiragana/.test(order[1]) && order[2] === "Einheit" && order[3] === "Einheit" && /katakana$/.test(order[4]) && /katakana-woerter/.test(order[5]) && /kanji&cat=first/.test(order[6]), say(`Stationen ${order.join(" | ")}`));
  await shot("4-lernpfad");
  await noOverflow("Lernpfad");

  await page.goto(BASE + "/collections", { waitUntil: "load" });
  await page.getByRole("button", { name: "Meine" }).click();
  await page.getByRole("button", { name: "+ Neue Sammlung" }).click();
  await page.getByLabel("Titel").fill("Romaji-Test");
  await page.getByLabel(/Wortliste/).fill("食べる\nねこ = Katze");
  await page.getByRole("button", { name: "Speichern" }).click();
  await page.getByRole("button", { name: /Romaji-Test/ }).click();
  await page.getByRole("button", { name: "Jetzt lernen (2)" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Nur kennenlernen/ }).click();
  const intro = page.locator("[data-intro-step]");
  const ROMAJI = { 食べる: "taberu", ねこ: "neko" };
  for (let i = 0; i < 2; i++) {
    await intro.waitFor();
    const word = (await intro.locator(".word-view .lemma").first().innerText()).trim();
    assert((await intro.locator(".word-view .romaji").innerText()) === ROMAJI[word], say(`${word} mit Romaji`));
    if (word === "食べる") assert((await intro.locator(".word-view rt").first().getAttribute("data-ruby")) === "た", say("Furigana über dem Kanji"));
    while ((await intro.getAttribute("data-intro-step")) !== "write") {
      const step = await intro.getAttribute("data-intro-step");
      if (word === "食べる") await shot(`5-${step}`);
      if (step === "examples" && word === "食べる") assert((await intro.locator(".intro-examples .romaji").count()) > 0, say("Beispielsätze mit Romaji"));
      if (step === "examples" && word === "食べる") assert((await intro.locator(".intro-examples rt").count()) > 1, say("Beispielsätze mit Furigana"));
      if (step === "forms" && word === "食べる") assert(/tabemasu|tabeta|tabete/.test(await intro.innerText()), say("Formen mit Romaji"));
      await noOverflow(`Kennenlernen ${step}`);
      await intro.getByRole("button", { name: "Weiter", exact: true }).click();
    }
    assert(/Romaji/.test(await intro.getByLabel("Antwort").getAttribute("placeholder")), say("Hinweis auf Romaji im Eingabefeld"));
    await intro.getByLabel("Antwort").fill(ROMAJI[word]);
    await intro.getByLabel("Antwort").press("Enter");
    await intro.locator(".verdict-correct").waitFor();
    await intro.getByRole("button", { name: "Weiter", exact: true }).click();
  }
  assert(true, say("Romaji zählt beim Schreiben"));
  await page.waitForTimeout(500); // Gespeichert wird gebündelt

  // ---- Abfragen: Bedeutung sehen, Romaji tippen ----
  await page.evaluate(() => localStorage.setItem("vochat.learning", JSON.stringify({ typing: true, typingDefault: true, direction: "produce", autoAdvanceMs: 0 })));
  await page.goto(BASE + "/learn", { waitUntil: "load" });
  for (let i = 0; i < 8; i++) {
    const answer = page.getByLabel("Antwort", { exact: true }).and(page.locator("input"));
    await answer.or(page.locator(".next-steps")).first().waitFor();
    if (await page.locator(".next-steps").count()) break;
    assert(/Romaji/.test(await answer.getAttribute("placeholder")), say("Abfrage: Hinweis auf Romaji"));
    await answer.fill(/Katze/.test(await page.locator(".flashcard .answer").first().innerText()) ? "neko" : "taberu");
    await answer.press("Enter");
    await page.locator(".verdict-correct").waitFor();
    if (i === 0) await shot("6-abfrage");
    await page.getByRole("button", { name: "Weiter", exact: true }).click();
  }

  // ---- Wie geht es weiter? ----
  await page.locator(".next-steps").waitFor();
  const tiles = await page.locator(".next-step").evaluateAll((els) => els.map((e) => ({ to: e.getAttribute("href"), text: e.innerText.replace(/\s+/g, " "), cut: e.scrollWidth > e.clientWidth + 1 })));
  assert(tiles.length === 5 && new Set(tiles.map((x) => x.to)).size === 5 && tiles.every((x) => !x.cut), say(`fünf verschiedene Kacheln ${JSON.stringify(tiles.map((x) => x.text))}`));
  assert(!tiles.some((x) => /Katakana/.test(x.text)), say("keine Katakana-Wörter vor den Katakana"));
  await page.locator(".next-steps").scrollIntoViewIfNeeded();
  await shot("7-weiter");
  await noOverflow("Weiter");

  // ---- Grammatik ----
  await page.goto(BASE + "/grammar", { waitUntil: "load" });
  await page.locator('a[href^="/grammar/"][href*="lang=ja"]:not([href*="trainer"])').first().click();
  await page.locator(".gr-examples .romaji").first().waitFor();
  assert((await page.locator(".gr-examples rt").count()) > 0, say("Lektion mit Umschrift und Furigana"));
  await noOverflow("Lektion");
  await shot("8-lektion");

  // ---- Ausschalten ----
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  await page.getByRole("checkbox", { name: /Romaji/ }).uncheck();
  await page.getByRole("checkbox", { name: /Furigana/ }).uncheck();
  await page.goto(BASE + "/vocab", { waitUntil: "load" });
  await page.getByText("食べる").first().waitFor();
  assert((await page.locator(".romaji").count()) === 0 && (await page.locator("rt").count()) === 0, say("ausgeschaltet: weder Romaji noch Furigana"));
  assert(errors.length === 0, say(`keine Seitenfehler ${errors.join("; ")}`));
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  for (const vp of VIEWPORTS.filter((v) => !process.env.VIEWPORT || v.name === process.env.VIEWPORT)) {
    await run(browser, vp).catch(async (e) => {
      // Letztes Bild zur Fehlersuche
      await browser.contexts()[0]?.pages()[0]?.screenshot({ path: `${SHOTS}/ja-${vp.name}-fehler.png` });
      throw e;
    });
  }
  await browser.close();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
