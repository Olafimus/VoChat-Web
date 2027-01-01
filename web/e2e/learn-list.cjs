const { chromium } = require("playwright");
const introduced = require("./introduced.cjs");
// Eine Sammlung gezielt lernen: Rückfrage zu Blöcken, kein Tageslimit, nächster Block, Neuladen, zurück zur Liste.
// Überspringen ohne Wertung, keine Formen in Listen-Runden, verlorene Liste wird gesagt.
// BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const WORDS = 23; // Lernblock: 20, Tageslimit: 10
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
async function run(browser, vp) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, colorScheme: "dark", reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (n) => page.screenshot({ path: `${SHOTS}/${vp.name}-liste-${n}.png` });
  const noOverflow = async (where) => assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${vp.name}: kein horizontaler Überlauf (${where})`);
  const left = async () => (await page.locator(".pack-numbers span").first().innerText()).trim();
  const answer = async (n) => {
    for (let i = 0; i < n; i++) {
      await page.locator(".flashcard [data-next]").click(); // aufdecken
      await page.locator(".grade-good").click();
    }
  };
  await page.addInitScript(() => { localStorage.setItem("vochat.onboarded", "1"); localStorage.setItem("vochat.packLater.fa", "1"); });
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await page.waitForTimeout(500);

  await page.goto(BASE + "/collections", { waitUntil: "load" });
  await page.getByRole("button", { name: "Meine" }).click();
  await page.getByRole("button", { name: "+ Neue Sammlung" }).click();
  await page.getByLabel("Titel").fill("Testbuch mit einem ziemlich langen Titel, Seite 1");
  const letters = "ابپتثجچحخدذرزژسشصضطظعغف";
  await page.getByLabel(/Wortliste/).fill([...letters].map((l, i) => `${l}${l}${l} = Wort ${i + 1}`).join("\n"));
  await page.getByRole("button", { name: "Speichern" }).click();
  await page.getByRole("button", { name: /Testbuch mit/ }).click();

  await page.getByRole("button", { name: `Jetzt lernen (${WORDS})` }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Alles/ }).waitFor();
  await noOverflow("Rückfrage");
  await shot("frage");
  await page.getByRole("dialog").getByRole("button", { name: /^Alles/ }).click();
  await page.getByText("Nur aus: Testbuch mit").waitFor();
  await introduced(page);
  await page.getByText("Nur aus: Testbuch mit").waitFor();
  assert((await left()) === "noch 20 von 20", `${vp.name}: Block mit 20 neuen Wörtern trotz Tageslimit 10`);
  await noOverflow("Lernkarte");
  await shot("karte");
  assert((await page.locator("[data-form-task]").count()) === 0, `${vp.name}: nur Wörter der Liste, keine Formen`);

  await answer(5);
  await page.waitForTimeout(400);
  await page.reload({ waitUntil: "load" });
  await page.getByText("Nur aus: Testbuch mit").waitFor();
  assert((await left()) === "noch 15 von 20", `${vp.name}: nach dem Neuladen geht dieselbe Runde weiter`);
  await answer(14);
  assert((await left()) === "noch 1 von 20", `${vp.name}: Zähler stimmt`);
  await answer(1);
  await page.getByRole("button", { name: "Nächster Block (3)" }).click();
  await introduced(page);
  await answer(3);
  await page.getByRole("heading", { name: "Alle Wörter geübt!" }).waitFor();
  await noOverflow("Ende");
  await shot("ende");

  await page.getByRole("link", { name: "Zurück zur Liste" }).click();
  await page.getByRole("heading", { name: /Testbuch mit/ }).waitFor();
  assert(await page.getByText("0 neu", { exact: true }).first().isVisible(), `${vp.name}: kein Wort der Liste ist mehr neu`);
  // Schon Gelerntes lässt sich jederzeit wieder lernen.
  await page.getByRole("button", { name: `Jetzt lernen (${WORDS})` }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Alles/ }).click();
  await page.getByText("Nur aus: Testbuch mit").waitFor();
  assert((await left()) === "noch 20 von 20", `${vp.name}: gelernte Liste lässt sich erneut lernen`);
  await answer(20);
  await page.getByRole("heading", { name: "Block geschafft!" }).waitFor();
  assert(await page.getByText("Noch 3 Wörter aus").isVisible(), `${vp.name}: Rest wird genannt`);
  await shot("block");
  await page.getByRole("button", { name: "Nächster Block (3)" }).click();
  await page.waitForFunction(() => document.querySelector(".pack-numbers span")?.textContent.includes("noch 3 von 3"));
  // Überspringen: nicht gewertet, in dieser Runde weg, im nächsten Block wieder da.
  await page.getByRole("button", { name: "Überspringen" }).click();
  await page.waitForFunction(() => document.querySelector(".pack-numbers span")?.textContent.includes("noch 2 von 3"));
  await answer(2);
  await page.getByText("1 übersprungen").waitFor();
  await noOverflow("Übersprungen");
  await page.getByRole("button", { name: "Nächster Block (1)" }).click();
  await page.waitForFunction(() => document.querySelector(".pack-numbers span")?.textContent.includes("noch 1 von 1"));
  await page.getByRole("link", { name: "Zurück" }).click();
  await page.getByRole("button", { name: `Jetzt lernen (${WORDS})` }).click();
  await page.getByRole("button", { name: "Alle auf einmal" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /^Alles/ }).click();
  await page.getByText("Nur aus: Testbuch mit").waitFor();
  assert((await left()) === `noch ${WORDS} von ${WORDS}`, `${vp.name}: alle auf einmal`);
  // Der Menüpunkt „Lernen“ führt weiter zum automatischen Plan.
  await page.goto(BASE + "/learn", { waitUntil: "load" });
  await page.getByText("Gerade nichts dran").waitFor();
  assert((await page.getByText("Nur aus:").count()) === 0, `${vp.name}: „Lernen“ zeigt den normalen Lernplan`);
  // Eine Liste, die es nicht mehr gibt: sagen, statt still den Plan zu zeigen.
  await page.goto(BASE + "/learn?list=gibt-es-nicht", { waitUntil: "load" });
  await page.getByRole("heading", { name: "Diese Liste ist nicht mehr da" }).waitFor();
  assert((await page.locator(".flashcard").count()) === 0, `${vp.name}: verlorene Liste zeigt keine Lernkarte`);
  await noOverflow("Liste weg");
  assert(errors.length === 0, `${vp.name}: keine Seitenfehler ${errors.join("; ")}`);
  await ctx.close();
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    await Promise.all([{ name: "mobile", width: 375, height: 812 }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }].map((vp) => run(browser, vp)));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
