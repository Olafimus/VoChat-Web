const { chromium } = require("playwright");
// Antworten werten: anderes passendes Wort („danke“: مرسی statt ممنون) ist kein Fehler, einmal erkannt ist noch nicht gekonnt,
// und jede Lernkarte hat einen Optionen-Knopf zum Bearbeiten. BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const DAY = 86_400_000;
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};
const store = async (page, mode, arg) => {
  await page.waitForTimeout(300); // Gespeichert wird gebündelt nach 50 ms
  return page.evaluate(
    ([mode, arg]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("vochat-device");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("rows", mode === "put" ? "readwrite" : "readonly");
          const rows = tx.objectStore("rows");
          const all = mode === "put" ? null : rows.getAll(IDBKeyRange.bound(arg, arg + "￿"));
          if (mode === "put") for (const [key, value] of arg) rows.put(value, key);
          tx.oncomplete = () => {
            open.result.close();
            resolve(all && all.result);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [mode, arg],
  );
};

async function run(browser, vp) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, reducedMotion: "reduce", colorScheme: vp.name === "tablet" ? "light" : "dark" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const noOverflow = async (where) => assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${vp.name}: kein horizontaler Überlauf (${where})`);
  await page.addInitScript(() => {
    localStorage.setItem("vochat.onboarded", "1");
    localStorage.setItem("vochat.packLater.fa", "1");
    if (!localStorage.getItem("vochat.learning")) localStorage.setItem("vochat.learning", JSON.stringify({ direction: "produce", typing: true, scope: "all", autoAdvanceMs: 0 }));
  });
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await page.waitForTimeout(500);

  const now = Date.now();
  const card = (id, lemma, gloss, due) => [
    `data/cards/${id}`,
    { id, lang: "fa", lemma, lexemeId: null, gloss, glossLang: "de", pronunciation: "x", custom: [], note: "", glosses: [], examples: [], cefr: null, status: "review", ease: 2.5, intervalDays: 3, dueAt: now + due * DAY, reps: 1, lapses: 0, stability: 3.17, difficulty: 5, lastReviewAt: now - 4 * DAY, introducedAt: now - 4 * DAY, createdAt: now - 40 * DAY, updatedAt: now, deleted: false },
  ];
  const review = (cardId, lemma) => [
    `data/reviews/r-${cardId}`,
    { id: `r-${cardId}`, cardId, lang: "fa", lemma, outcome: "right", grade: "good", responseMs: 2000, mode: "type_meaning", typed: "danke", at: now - 4 * DAY, updatedAt: now, deleted: false },
  ];
  await store(page, "put", [card("e2e-ans-1", "ممنون", "danke, dankbar", -1), card("e2e-ans-2", "مرسی", "danke", 20), review("e2e-ans-1", "ممنون"), review("e2e-ans-2", "مرسی")]);

  // Einmal erkannt: nicht „sitzt sicher“ und nicht mehr als gekonnt gespeichert.
  await page.goto(BASE + "/stats", { waitUntil: "load" });
  const safe = page.locator(".tile", { hasText: "Sitzt sicher" }).first();
  await safe.waitFor();
  await page.waitForTimeout(2500);
  assert(/\b0\b/.test(await safe.innerText()), `${vp.name}: einmal erkannt sitzt noch nicht sicher (${(await safe.innerText()).replace(/\s+/g, " ")})`);
  assert((await store(page, "get", "data/cards/e2e-ans")).every((c) => c.status === "learning"), `${vp.name}: alte Einstufung „gekonnt“ zurückgenommen`);

  await page.goto(BASE + "/learn", { waitUntil: "load" });
  const answer = page.getByLabel("Antwort");
  await answer.waitFor();
  // Überspringen: nichts gespeichert, Termin bleibt
  const before = await store(page, "get", "data/cards/e2e-ans-1");
  await page.getByRole("button", { name: "Überspringen" }).click();
  await page.getByRole("heading", { name: "Alles übersprungen" }).waitFor();
  assert((await store(page, "get", "data/reviews/")).length === 2, `${vp.name}: Überspringen wertet nicht`);
  assert((await store(page, "get", "data/cards/e2e-ans-1"))[0].dueAt === before[0].dueAt, `${vp.name}: Termin bleibt`);
  await page.reload({ waitUntil: "load" });
  await answer.waitFor();
  // Anderes passendes Wort
  await answer.fill("مرسی");
  await answer.press("Enter");
  await page.locator(".verdict-synonym").waitFor();
  assert(/anderes Wort gesucht/.test(await page.locator(".verdict-synonym").innerText()), `${vp.name}: anderes passendes Wort gilt nicht als falsch`);
  assert((await answer.inputValue()) === "" && (await answer.isEnabled()), `${vp.name}: neuer Versuch möglich`);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-synonym.png` });
  await noOverflow("Synonym");
  assert((await store(page, "get", "data/reviews/")).length === 2, `${vp.name}: keine Wertung gespeichert`);
  // Lösung zeigen, ohne Fehler; das Wort kommt noch einmal
  await page.getByRole("button", { name: "Lösung zeigen" }).click();
  await page.getByText(/zählt das nicht als Fehler/).waitFor();
  await page.screenshot({ path: `${SHOTS}/${vp.name}-synonym-loesung.png` });
  await page.getByRole("button", { name: "Weiter" }).click();
  await answer.waitFor();
  assert((await store(page, "get", "data/reviews/")).length === 2, `${vp.name}: auch die Lösung zählt nicht als Fehler`);

  // Optionen: vor der Antwort geöffnet, Bedeutung ändern
  await page.getByRole("button", { name: "Optionen zum Wort" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.waitFor();
  await page.waitForTimeout(300);
  await page.screenshot({ path: `${SHOTS}/${vp.name}-optionen.png` });
  await dialog.getByLabel("Bedeutung", { exact: true }).fill("danke (förmlich)");
  await dialog.getByRole("button", { name: "Speichern" }).click();
  await dialog.waitFor({ state: "detached" });
  assert((await store(page, "get", "data/cards/e2e-ans-1"))[0].gloss === "danke (förmlich)", `${vp.name}: Bearbeiten beim Lernen speichert`);
  assert(/förmlich/.test(await page.locator(".flashcard").innerText()), `${vp.name}: Karte zeigt die neue Bedeutung`);

  // Wirklich falsch bleibt falsch, richtig bleibt richtig
  await answer.fill("کتاب");
  await answer.press("Enter");
  await page.getByText(/Leider falsch/).waitFor();
  await page.getByRole("button", { name: "Weiter" }).click();
  await answer.fill("ممنون");
  await answer.press("Enter");
  await page.getByText("Richtig!").waitFor();
  await page.getByRole("button", { name: "Weiter" }).click();
  const done = (await store(page, "get", "data/reviews/")).filter((r) => r.cardId === "e2e-ans-1");
  assert(done.length === 3, `${vp.name}: falsch und richtig je einmal gewertet`);
  assert((await store(page, "get", "data/cards/e2e-ans-1"))[0].status === "learning", `${vp.name}: richtig direkt nach dem Fehler macht nicht „gekonnt“`);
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
