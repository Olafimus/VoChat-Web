const { chromium } = require("playwright");
// Formen lernen: reife persische Karte lokal anlegen → Einführung → Abfrage → Lernstand gespeichert → nach
// Reload noch da; Tippen in der Richtung „bilden“, Stand in den Wortdetails, Schalter in den Einstellungen.
// Voraussetzung: Backend (mit persischem Wörterbuch) und Web laufen. BASE_URL z. B. http://localhost:41730
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const VIEWPORTS = [
  { name: "mobile", width: 375, height: 812, isMobile: true, hasTouch: true },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1280, height: 800 },
];
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};

/** Zeilen des lokalen Speichers lesen (`put` schreibt vorher eine). */
const local = (page, prefix, put) =>
  page.evaluate(
    ([prefix, put]) =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open("vochat-device");
        open.onerror = () => reject(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction("rows", "readwrite");
          const store = tx.objectStore("rows");
          if (put) store.put(put.value, put.key);
          const all = store.getAll(IDBKeyRange.bound(prefix, prefix + "￿"));
          tx.oncomplete = () => {
            open.result.close();
            resolve(all.result);
          };
          tx.onerror = () => reject(tx.error);
        };
      }),
    [prefix, put ?? null],
  );

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  for (const vp of VIEWPORTS) {
    const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch });
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const shot = async (name) => {
      await page.waitForTimeout(700);
      await page.screenshot({ path: `${SHOTS}/${vp.name}-${name}.png`, fullPage: true });
    };
    const noOverflow = async (where) =>
      assert(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1)), `${vp.name}: ${where} ohne horizontalen Überlauf`);

    await page.goto(BASE + "/profile", { waitUntil: "load" });
    await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
    await page.getByRole("button", { name: "Speichern" }).first().click();
    // Angebot, die Sprache aufs Gerät zu laden, wegklicken (wird je Sprache gemerkt).
    const offer = page.getByRole("dialog").getByRole("button", { name: "Später" });
    await offer.waitFor({ timeout: 8000 }).then(() => offer.click(), () => undefined);
    await page.evaluate(() => {
      localStorage.setItem("vochat.onboarded", "1");
      localStorage.setItem("vochat.learning", JSON.stringify({ typing: false, typingDefault: true }));
    });
    const hits = await (await page.request.get(`${BASE}/api/dictionary/search?lang=fa&q=${encodeURIComponent("رفتن")}&native=de`)).json();
    const lexeme = hits.find((h) => h.lemma === "رفتن" && h.pos === "verb");
    assert(lexeme, `${vp.name}: Lexem رفتن gefunden`);
    const now = Date.now();
    const DAY = 86_400_000;
    await local(page, "data/cards/", {
      key: "data/cards/e2e-forms-card-1",
      value: {
        id: "e2e-forms-card-1", lang: "fa", lemma: "رفتن", lexemeId: lexeme.id, gloss: "gehen", glossLang: "de", pronunciation: "raftan",
        custom: [], note: "", glosses: [], examples: [], cefr: null, status: "review", ease: 2.5, intervalDays: 30, dueAt: now + 30 * DAY,
        reps: 5, lapses: 0, stability: 30, difficulty: 4, lastReviewAt: now - DAY, createdAt: now - 40 * DAY, updatedAt: now, deleted: false,
      },
    });

    // Einführung
    await page.goto(BASE + "/learn", { waitUntil: "load" });
    const intro = page.locator('[data-form-task="intro"]');
    await intro.waitFor({ timeout: 15000 });
    const introForm = await intro.locator(".form-text").innerText();
    assert(introForm === "می\u200cروم", `${vp.name}: Einführung „${await intro.locator(".form-label").innerText()}“ → ${introForm}`);
    const heightIntro = (await intro.boundingBox()).height;
    await shot("1-intro");
    await noOverflow("Einführung");
    await intro.getByRole("button", { name: /Verstanden/ }).click();

    // Abfrage: neue Form zuerst erkennen
    const recognize = page.locator('[data-form-task="recognize"]');
    await recognize.waitFor();
    await page.waitForTimeout(400);
    assert((await local(page, "data/forms/")).length === 1, `${vp.name}: Form nach der Einführung angelegt`);
    const heightAsk = (await recognize.boundingBox()).height;
    assert(Math.abs(heightAsk - heightIntro) < 2, `${vp.name}: Kartenhöhe bleibt (${Math.round(heightIntro)} → ${Math.round(heightAsk)} px)`);
    await shot("2-recognize");
    await recognize.getByRole("button", { name: "Auflösen" }).click();
    assert((await recognize.locator(".form-solution").innerText()).includes("رفتن"), `${vp.name}: Grundwort und Form nach dem Aufdecken`);
    await shot("3-revealed");
    await noOverflow("Auflösung");
    await recognize.locator(".grade-good").click();
    await page.getByRole("heading", { name: "Geschafft!" }).waitFor();
    await page.waitForTimeout(400);
    let rows = await local(page, "data/forms/");
    assert(rows.length === 1 && rows[0].track?.reps === 1 && rows[0].track.lastGrade === "good", `${vp.name}: Lernstand gespeichert (${rows[0].slot})`);
    assert((await local(page, "data/reviews/")).length === 0, `${vp.name}: Statistik des Grundworts unberührt`);
    await page.reload({ waitUntil: "load" });
    rows = await local(page, "data/forms/");
    assert(rows.length === 1 && rows[0].track?.reps === 1, `${vp.name}: nach Reload noch da`);

    // Fällig und sitzend: Auto fragt jetzt „bilden“; mit Tippen
    const row = rows[0];
    await local(page, "data/forms/", { key: `data/forms/${row.id}`, value: { ...row, track: { ...row.track, dueAt: now - 1000 }, updatedAt: Date.now() } });
    await page.evaluate(() => localStorage.setItem("vochat.learning", JSON.stringify({ typing: true, autoAdvanceMs: 0, newFormsPerDay: 0 })));
    await page.reload({ waitUntil: "load" });
    const produce = page.locator('[data-form-task="produce"]');
    await produce.waitFor({ timeout: 15000 });
    await shot("4-produce");
    const meaning = (await produce.locator(".form-meaning").first().innerText()).trim();
    assert(meaning.length > 0 && !/^(DE )?gehen$/i.test(meaning), `${vp.name}: Übersetzung passt zur Form (${row.slot}: ${meaning})`);
    // Nur das Grundwort: kein Fehler, nichts gespeichert, neuer Versuch
    await produce.getByLabel("Antwort").fill("رفتن");
    await produce.getByRole("button", { name: "Prüfen" }).click();
    await produce.getByText(/Das Grundwort stimmt/).waitFor();
    assert((await produce.getByLabel("Antwort").inputValue()) === "", `${vp.name}: Grundwort statt Form: neuer Versuch`);
    assert((await local(page, "data/forms/"))[0].track.reps === 1, `${vp.name}: Grundwort statt Form wird nicht gewertet`);
    await noOverflow("Hinweis");
    await produce.getByLabel("Antwort").fill(row.form);
    await produce.getByRole("button", { name: "Prüfen" }).click();
    await produce.getByText("Richtig!").waitFor();
    await shot("5-typed");
    await noOverflow("Tippen");

    // Stand der Formen in den Wortdetails; Dialog schließen, danach weiter bedienbar
    await produce.getByRole("button", { name: "Details zum Wort" }).click();
    await page.getByRole("tab", { name: "Formen" }).click();
    const status = page.locator(".form-status");
    await status.waitFor();
    await status.getByText(row.form).waitFor();
    await status.scrollIntoViewIfNeeded();
    await page.waitForTimeout(700);
    await page.screenshot({ path: `${SHOTS}/${vp.name}-6-details.png` });
    await noOverflow("Wortdetails");
    await page.getByRole("button", { name: "Schließen" }).click();
    await produce.getByRole("button", { name: "Weiter" }).click();
    await page.getByRole("heading", { name: "Geschafft!" }).waitFor();
    await page.waitForTimeout(400);
    assert((await local(page, "data/forms/"))[0].track.reps === 2, `${vp.name}: zweite Antwort gespeichert`);

    // Schalter aus: keine Formen mehr
    await page.goto(BASE + "/stats", { waitUntil: "load" });
    const toggle = page.getByRole("checkbox", { name: "Formen mitlernen" });
    await toggle.scrollIntoViewIfNeeded();
    await shot("7-settings");
    await noOverflow("Einstellungen");
    await toggle.uncheck();
    const again = (await local(page, "data/forms/"))[0];
    await local(page, "data/forms/", { key: `data/forms/${again.id}`, value: { ...again, track: { ...again.track, dueAt: now - 1000 }, updatedAt: Date.now() } });
    await page.goto(BASE + "/learn", { waitUntil: "load" });
    await page.getByRole("heading", { name: "Gerade nichts dran" }).waitFor({ timeout: 15000 });
    assert((await page.locator("[data-form-task]").count()) === 0, `${vp.name}: ohne „Formen mitlernen“ keine Formen`);

    // Ausdrücklich Formen lernen: auch dann; Überspringen speichert nichts
    await page.getByRole("button", { name: /^Formen lernen/ }).click();
    await page.waitForURL(/\/learn\?mode=forms$/);
    await page.locator("[data-form-task]").waitFor({ timeout: 15000 });
    await noOverflow("Formen lernen");
    await shot("8-forms-only");
    const reps = (await local(page, "data/forms/"))[0].track.reps;
    await page.getByRole("button", { name: "Überspringen" }).click();
    await page.waitForTimeout(400);
    assert((await local(page, "data/forms/"))[0].track.reps === reps, `${vp.name}: Überspringen wertet keine Form`);

    assert(errors.length === 0, `${vp.name}: keine Seitenfehler ${errors.join("; ")}`);
    await ctx.close();
  }
  await browser.close();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
