const { chromium } = require("playwright");
// Sprachdaten auf dem Gerät: Gast wählt Persisch → Angebot → Laden → Wörterliste ohne Netz (Blättern, Suche)
// → neue Version → Hinweis → Aktualisieren. Liefert der Server noch keine Pakete (oder MOCK=1), antworten Attrappen.
// Danach Zeitmessung für Japanisch mit echtem Paket (nur mit Server; JA=0 lässt sie aus).
// BASE_URL z. B. http://localhost:41730, Screenshots nach SHOTS_DIR.
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};

/* ---------- Attrappe ---------- */

const PART = 120;
const word = (id, lemma, roman, gloss, forms = []) => [id, lemma, "noun", null, "A1", id, roman, [gloss], "de", 1, [], forms];
const MOCK_WORDS = [
  word(1, "کتاب", "ketāb", "Buch", [["کتاب‌ها", "plural", null]]),
  [2, "رفتن", "verb", null, "A1", 2, "raftan", ["gehen"], "de", 1, [], [["رفتم", "past first-person singular", null], ["می‌روم", "present first-person singular", null]]],
  word(3, "آب", "āb", "Wasser"),
  word(4, "نان", "nān", "Brot"),
  ...Array.from({ length: 356 }, (_, i) => word(5 + i, `واژه${i}`, `vāže ${i}`, `Beispielwort mit ziemlich langer Bedeutung Nummer ${i}`)),
];
const mock = { version: 1, catalog: "k1", words: MOCK_WORDS };
const collection = { id: "builtin:fa:start1", kind: "path", mediaType: null, title: "Schritt 1: Begrüßen", description: "Die ersten Wörter.", lang: "fa", level: "A1", ownerName: "VoChat", itemCount: 2, rating: { average: null, count: 0 }, step: 1 };
const items = [1, 3].map((id) => ({ lemma: MOCK_WORDS[id - 1][1], lang: "fa", lexemeId: id, gloss: MOCK_WORDS[id - 1][7][0], glossLang: "de", cefr: "A1", pronunciation: MOCK_WORDS[id - 1][6] }));

const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

async function handleMock(route, options) {
  const url = new URL(route.request().url());
  const path = url.pathname.replace(/^\/api/, "");
  const parts = Math.ceil(mock.words.length / PART);
  if (path === "/packs") return json(route, [{ lang: "fa", version: mock.version, updatedAt: Date.now(), words: mock.words.length, parts, bytes: 3_400_000, catalogVersion: mock.catalog }]);
  const part = path.match(/^\/packs\/fa\/parts\/(\d+)$/);
  if (part) {
    if (Number(url.searchParams.get("v")) !== mock.version) return json(route, { version: mock.version }, 409);
    if (options.delay) await new Promise((r) => setTimeout(r, options.delay));
    const n = Number(part[1]);
    return json(route, { format: 1, lang: "fa", version: mock.version, part: n, words: mock.words.slice(n * PART, (n + 1) * PART) });
  }
  if (path === "/packs/fa/changes")
    return json(route, { format: 1, lang: "fa", from: Number(url.searchParams.get("since")), version: mock.version, full: false, words: [word(3, "آب", "āb", "Wasser (neu)"), word(900, "سیب", "sib", "Apfel")], removed: [4] });
  if (path === "/packs/fa/catalog")
    return json(route, { format: 1, lang: "fa", version: mock.version, catalogVersion: mock.catalog, paths: [collection], roadmap: [{ kind: "words", path: collection }], levels: [], collections: [], details: { [collection.id]: { ...collection, items } } });
  return json(route, { error: "nicht gefunden" }, 404);
}

/** Echtes Paket, aber mit simulierter neuer Version (ein geändertes, ein entferntes, ein neues Wort). */
async function handleNewer(route, sim) {
  const url = new URL(route.request().url());
  const path = url.pathname.replace(/^\/api/, "");
  if (path === "/packs") {
    const res = await route.fetch();
    return json(route, (await res.json()).map((i) => (i.lang === "fa" ? { ...i, version: i.version + 1 } : i)));
  }
  if (path === "/packs/fa/changes") {
    const since = Number(url.searchParams.get("since"));
    return json(route, { format: 1, lang: "fa", from: since, version: since + 1, full: false, words: [[sim.first[0], ...sim.first.slice(1, 7), ["Testbedeutung neu"], "de", ...sim.first.slice(9)], word(99999999, "سیبآزمایشی", "sib", "Apfel (Test)")], removed: [] });
  }
  return route.continue();
}

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
const shot = (page, name) => page.screenshot({ path: `${SHOTS}/${name}.png` });

async function onboard(page, language) {
  await page.goto(BASE + "/", { waitUntil: "load" });
  await page.getByRole("button", { name: "Als Gast starten" }).click();
  await page.getByRole("button", { name: language }).click();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: "Weiter" }).click();
  await page.getByRole("button", { name: "Weiter" }).click();
}

/** Lernsprache setzen, ohne die Einführung durchzuklicken (führt zum Angebots-Dialog). */
const asGuest = (ctx, lang) =>
  ctx.addInitScript((lang) => {
    if (localStorage.getItem("vochat.localProfile")) return;
    localStorage.setItem("vochat.onboarded", "1");
    localStorage.setItem("vochat.localProfile", JSON.stringify({ id: "local-e2e", email: "", name: "Ich", bio: "", avatarUrl: null, nativeLang: "de", learnLangs: [{ lang, targetCefr: "B1", level: null }], profilePublic: true, showProgress: false }));
  }, lang);

const openDictionary = async (page) => {
  await page.locator('a[href="/vocab"]:visible, a[href="/"]:visible').first().waitFor();
  await page.evaluate(() => {
    history.pushState({}, "", "/vocab");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForURL(/tab=dict/); // erst wenn die Navigation fertig ist, sonst leert sie das Suchfeld wieder
  await page.locator(".dict").waitFor(); // ohne eigene Wörter gleich das Wörterbuch
};

async function persian(browser, vp, real) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.mobile, hasTouch: !!vp.mobile, serviceWorkers: "block" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const options = { delay: 700 };
  mock.version = 1;
  mock.catalog = "k1";
  if (!real) await ctx.route("**/api/packs**", (route) => handleMock(route, options));
  const n = vp.name;
  const asked = [];
  page.on("request", (r) => /\/api\/dictionary\/(browse|search)/.test(r.url()) && asked.push(r.url()));

  // Einführung: Angebot als Teil der Seite.
  await onboard(page, /Persisch/);
  await page.locator(".pack-box").getByRole("button", { name: "Jetzt laden" }).waitFor();
  await page.locator(".onb-rec").first().waitFor();
  assert(!(await overflow(page)), `${n}: Einführung ohne Überlauf`);
  await shot(page, `${n}-1-einfuehrung`);
  await page.locator(".pack-box").getByRole("button", { name: "Jetzt laden" }).click();
  await page.locator(".pack-box").getByText(/Wird geladen|Auf diesem Gerät/).waitFor();
  await shot(page, `${n}-2-laedt`);
  await page.getByRole("button", { name: "Später, zur Startseite" }).click();
  await page.locator(".topbar").waitFor();
  if (!real) {
    await page.locator(".pack-chip").click();
    assert(await page.locator(".pack-menu").isVisible(), `${n}: Fortschritt in der Kopfzeile mit Menü`);
    assert(!(await overflow(page)), `${n}: Kopfzeile mit Fortschritt ohne Überlauf`);
    await shot(page, `${n}-3-fortschritt`);
    await page.keyboard.press("Escape");
  }
  assert((await page.locator(".sheet").count()) === 0, `${n}: kein zweites Angebot als Dialog`);
  await openDictionary(page);
  await page.locator(".dict-status").getByText("auf diesem Gerät").waitFor({ timeout: 60000 });
  await page.locator(".dict .row-card").first().waitFor();
  const firstLemma = () => page.locator(".dict .row-card .lemma").first().innerText();

  // Mit Netz, auch nach einem Neuladen: Liste und Suche fragen den Server nicht.
  await page.reload({ waitUntil: "load" });
  await page.locator(".dict").waitFor(); // ohne eigene Wörter gleich das Wörterbuch
  await page.locator(".dict .row-card").first().waitFor();
  asked.length = 0;
  await page.getByRole("searchbox").fill("آب");
  await page.locator(".dict .row-card", { hasText: "Wasser" }).first().waitFor();
  await page.getByRole("searchbox").fill("");
  await page.waitForTimeout(600); // Eingabeverzögerung abwarten, sonst setzt sie die Seite später zurück.
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  await page.getByText(/^Seite 2 von/).waitFor();
  await page.getByRole("button", { name: "Erste Seite" }).click();
  await page.getByText(/^Seite 1 von/).waitFor();
  assert(asked.length === 0, `${n}: Liste und Suche ohne Serveranfragen ${asked.join(" ")}`);

  // Ohne Netz: Blättern, Suche, Details.
  await ctx.setOffline(true);
  const before = await firstLemma();
  await page.getByRole("button", { name: "Weiter", exact: true }).click();
  await page.getByText(/^Seite 2 von/).waitFor();
  await page.waitForFunction((b) => document.querySelector(".dict .row-card .lemma")?.textContent !== b, before);
  assert(true, `${n}: offline blättern`);
  await page.waitForTimeout(800);
  const sticky = await page.evaluate(() => {
    const t = document.querySelector(".dict-toolbar").getBoundingClientRect();
    const p = document.querySelector(".dict-pager").getBoundingClientRect();
    return { top: t.top, bottom: p.bottom, height: innerHeight, toolbar: t.height };
  });
  assert(sticky.top >= 0 && sticky.top < 90 && sticky.bottom <= sticky.height, `${n}: Filter- und Blätterleiste sichtbar (${Math.round(sticky.top)} / ${Math.round(sticky.bottom)} von ${sticky.height})`);
  assert(sticky.toolbar < 70, `${n}: Filterleiste einzeilig`);
  assert((await page.locator(".dict-page").innerText()).startsWith("Seite 2 "), `${n}: Seite 2 bleibt stehen`);
  await shot(page, `${n}-4-offline-seite2`);
  await page.getByRole("searchbox").fill("Wasser");
  await page.locator(".dict .row-card", { hasText: "Wasser" }).first().waitFor();
  assert(true, `${n}: offline nach Bedeutung suchen`);
  await page.getByRole("searchbox").fill("رفتم");
  await page.locator(".dict .row-card", { hasText: "رفتن" }).first().waitFor();
  assert((await firstLemma()) === "رفتن", `${n}: offline findet die Form das Grundwort`);
  await page.locator(".dict button.lemma-link").first().click();
  await page.getByText("Offline aus den Daten auf diesem Gerät").waitFor();
  await shot(page, `${n}-5-details`);
  await page.locator(".sheet").getByRole("button", { name: "Schließen" }).click();
  assert((await page.locator(".sheet").count()) === 0, `${n}: Dialog ist sofort weg`);
  await page.getByRole("button", { name: /^Filter & Ansicht/ }).click();
  await page.locator(".filter-menu label").filter({ hasText: /^Sortierung/ }).locator("select").selectOption("alpha");
  assert(!(await overflow(page)), `${n}: Filtermenü ohne Überlauf`);
  const covered = await page.evaluate(() => {
    const b = document.querySelector(".filter-menu .modal-foot button").getBoundingClientRect();
    return !document.querySelector(".filter-menu").contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
  });
  assert(!covered, `${n}: Filtermenü wird nicht überdeckt`);
  await shot(page, `${n}-6-ansicht`);
  await page.getByRole("button", { name: "Zurücksetzen" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("searchbox").fill("gibtesnicht");
  await page.getByText("Keine Einträge für diese Auswahl.").waitFor();
  await shot(page, `${n}-7-leer`);
  await page.getByRole("searchbox").fill("");
  await ctx.setOffline(false);

  // Neue Version: Hinweis, Aktualisieren.
  let sim = null;
  if (real) {
    sim = {
      first: await page.evaluate(
        () =>
          new Promise((resolve) => {
            const open = indexedDB.open("vochat-dict");
            open.onsuccess = () => {
              const tx = open.result.transaction("packs").objectStore("packs");
              const range = IDBKeyRange.bound("part:fa:de:", "part:fa:de:\uffff");
              tx.openCursor(range).onsuccess = (e) => resolve(e.target.result.value.reduce((a, b) => ((a[5] ?? 1e9) <= (b[5] ?? 1e9) ? a : b)));
            };
          }),
      ),
    };
    await ctx.route("**/api/packs**", (route) => handleNewer(route, sim));
  } else mock.version = 2;
  await page.evaluate(() => localStorage.removeItem("vochat.packCheck"));
  await page.reload({ waitUntil: "load" });
  const banner = page.locator(".pack-banner");
  await banner.getByText(/Aktualisierung für Persisch: \d+ Wörter/).waitFor({ timeout: 20000 });
  assert(!(await overflow(page)), `${n}: Hinweis ohne Überlauf`);
  await shot(page, `${n}-8-hinweis`);
  await banner.getByRole("button", { name: "Aktualisieren" }).click();
  await banner.waitFor({ state: "detached", timeout: 20000 });
  await openDictionary(page);
  await ctx.setOffline(true);
  await page.getByRole("searchbox").fill("Apfel");
  await page.locator(".dict .row-card", { hasText: "Apfel" }).first().waitFor();
  assert(true, `${n}: Änderungen sind eingespielt (neues Wort offline auffindbar)`);
  await ctx.setOffline(false);

  // Nur neue Lernpfade/Sammlungen: eigener Hinweis, es wird nur der Katalog geladen.
  if (!real) {
    mock.catalog = "k2";
    await page.evaluate(() => localStorage.removeItem("vochat.packCheck"));
    await page.reload({ waitUntil: "load" });
    await banner.getByText("Neue Lernpfade/Sammlungen für Persisch").waitFor({ timeout: 20000 });
    assert(!(await overflow(page)), `${n}: Katalog-Hinweis ohne Überlauf`);
    await shot(page, `${n}-8b-katalog`);
    const loaded = [];
    page.on("request", (r) => /\/api\/packs\//.test(r.url()) && loaded.push(new URL(r.url()).pathname));
    await banner.getByRole("button", { name: "Aktualisieren" }).click();
    await banner.waitFor({ state: "detached", timeout: 20000 });
    assert(loaded.length === 1 && loaded[0].endsWith("/packs/fa/catalog"), `${n}: nur der Katalog geladen ${loaded.join(" ")}`);
  }

  // Profil: Stand, Größe, Entfernen.
  await page.evaluate(() => {
    history.pushState({}, "", "/profile");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  const row = page.locator(".pack-row", { hasText: "Persisch" });
  await row.getByText(/Stand .* Wörter · .*MB/).waitFor();
  await row.scrollIntoViewIfNeeded();
  assert(!(await overflow(page)), `${n}: Profil ohne Überlauf`);
  await shot(page, `${n}-9-profil`);
  await row.getByRole("button", { name: "Entfernen" }).click();
  await row.getByText(/Nicht geladen/).waitFor();
  assert(true, `${n}: Sprachdaten entfernt`);
  assert(errors.length === 0, `${n}: keine Seitenfehler ${errors.join("; ")}`);
  await ctx.close();
}

/** Abgebrochenes Laden (Neuladen der Seite, Netz weg) wird fortgesetzt, ohne fertige Teile erneut zu holen. */
async function resume(browser, real) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  mock.version = 1;
  const requested = [];
  ctx.on("request", (r) => {
    const m = r.url().match(/\/packs\/fa\/parts\/(\d+)/);
    if (m) requested.push(Number(m[1]));
  });
  let down = false;
  await ctx.route("**/api/packs**", async (route) => {
    const isPart = route.request().url().includes("/parts/");
    if (isPart) await new Promise((r) => setTimeout(r, 2000));
    if (down) return route.abort("internetdisconnected").catch(() => undefined);
    if (!real) return handleMock(route, {});
    await route.continue().catch(() => undefined);
  });
  await asGuest(ctx, "fa");
  const stored = () =>
    page.evaluate(
      () =>
        new Promise((resolve) => {
          const open = indexedDB.open("vochat-dict");
          open.onsuccess = () => {
            const get = open.result.transaction("packs").objectStore("packs").get("meta:fa:de");
            get.onsuccess = () => resolve(get.result ? { done: get.result.done, total: get.result.total, complete: get.result.complete } : null);
          };
        }),
    );
  const until = async (test) => {
    for (let i = 0; i < 100; i++) {
      const meta = await stored();
      if (meta && test(meta)) return meta;
      await page.waitForTimeout(150);
    }
    throw new Error("FEHLER: Ladestand nicht erreicht");
  };

  // Beim Lernen kein Dialog; auf der nächsten Übersichtsseite schon.
  await page.goto(BASE + "/learn", { waitUntil: "load" });
  await page.waitForTimeout(2000);
  assert((await page.locator(".sheet, .pack-banner").count()) === 0, "beim Lernen weder Dialog noch Hinweis");
  await page.goto(BASE + "/vocab", { waitUntil: "load" });
  await page.getByRole("button", { name: "Jetzt laden" }).click();

  // Abbrechen mitten im Laden räumt auf und fragt nicht sofort wieder.
  await until((m) => m.done.length >= 1);
  await page.locator(".pack-chip").click();
  await page.locator(".pack-menu").getByRole("button", { name: "Abbrechen" }).click();
  await page.waitForTimeout(2500);
  assert((await stored()) === null && (await page.locator(".pack-chip, .sheet").count()) === 0, "Abbrechen: Daten entfernt, kein neues Angebot");
  await page.locator(".dict").waitFor(); // ohne eigene Wörter gleich das Wörterbuch
  await page.locator(".dict-status").getByRole("button", { name: /auf das Gerät laden/ }).click();

  // Netz weg mitten im Laden, wieder da: es geht von selbst weiter.
  const early = await until((m) => m.done.length >= 1);
  down = true;
  await ctx.setOffline(true);
  await page.waitForTimeout(3500);
  const paused = await stored();
  assert(!paused.complete, `ohne Netz angehalten (${paused.done.length} von ${early.total} Teilen)`);
  const notice = (await page.locator(".pack-banner").allInnerTexts()).join(" ").replace(/\n/g, " ");
  assert(/Keine Verbindung/.test(notice), `Hinweis: ${notice}`);
  down = false;
  await ctx.setOffline(false);
  const before = await until((m) => m.done.length >= 2);
  assert(!before.complete, `mitten im Laden (${before.done.length} von ${before.total} Teilen)`);
  requested.length = 0;
  down = true; // Antworten, die noch unterwegs sind, gehören zur alten Seite.
  await page.reload({ waitUntil: "load" });
  console.log("   direkt nach Neuladen:", JSON.stringify(await stored()), "angefragt:", requested.join(","));
  down = false;
  const after = await until((m) => m.complete);
  console.log("   danach:", JSON.stringify(after), "angefragt:", requested.join(","));
  assert(!requested.some((p) => before.done.includes(p)), `nach Neuladen fortgesetzt, fertige Teile nicht erneut geholt (${requested.join(",")})`);

  const done = await until((m) => m.complete);
  assert(done.done.length === done.total, `vollständig nach Unterbrechung (${done.total} Teile)`);
  await ctx.close();
}

/** Dialog beim Fokussieren einer Sprache ohne Paket; „Später“ wird gemerkt, abbrechen räumt auf. */
async function dialog(browser, vp, real) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  mock.version = 1;
  if (!real) await ctx.route("**/api/packs**", (route) => handleMock(route, { delay: 1500 }));
  await asGuest(ctx, "fa");
  await page.goto(BASE + "/vocab", { waitUntil: "load" });
  const sheet = page.getByRole("dialog", { name: /Persisch auf das Gerät laden/ });
  await sheet.waitFor();
  await shot(page, `${vp.name}-0-angebot`);
  await sheet.getByRole("button", { name: "Später" }).click();
  assert((await page.locator(".sheet").count()) === 0, `${vp.name}: Dialog geschlossen`);
  await page.reload({ waitUntil: "load" });
  await page.locator(".dict").waitFor(); // ohne eigene Wörter gleich das Wörterbuch
  const line = page.locator(".dict-status").getByRole("button", { name: /auf das Gerät laden/ });
  await line.waitFor();
  assert((await page.locator(".sheet").count()) === 0, `${vp.name}: „Später“ ist gemerkt`);
  if (!real) {
    await line.click();
    await page.locator(".pack-chip").click();
    await page.locator(".pack-menu").getByRole("button", { name: "Abbrechen" }).click();
    await line.waitFor();
    assert((await page.locator(".pack-chip").count()) === 0, `${vp.name}: Abbrechen entfernt den Download`);
  }
  await ctx.close();
}

async function japanese(browser) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
  const page = await ctx.newPage();
  await asGuest(ctx, "ja");
  // Längste Blockade der Oberfläche mitschreiben.
  await ctx.addInitScript(() => {
    window.__long = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__long = Math.max(window.__long, e.duration)))).observe({ type: "longtask" });
  });
  await page.goto(BASE + "/vocab", { waitUntil: "load" });
  const sheet = page.getByRole("dialog", { name: /Japanisch auf das Gerät laden/ });
  await sheet.waitFor({ timeout: 60000 });
  console.log("Angebot:", (await sheet.innerText()).split("\n").slice(1, 3).join(" | "));
  let t = Date.now();
  await sheet.getByRole("button", { name: "Jetzt laden" }).click();
  await page.locator(".dict").waitFor(); // ohne eigene Wörter gleich das Wörterbuch
  await page.locator(".dict .row-card").first().waitFor({ timeout: 60000 });
  await page.locator(".dict-status").getByText("auf diesem Gerät").waitFor({ timeout: 300000 });
  console.log(`Japanisch laden: ${((Date.now() - t) / 1000).toFixed(1)} s, längste Blockade ${Math.round(await page.evaluate(() => window.__long))} ms`);

  // Neustart: erste Liste aus dem Gerät.
  await page.reload({ waitUntil: "load" });
  t = Date.now();
  await page.locator(".dict").waitFor(); // ohne eigene Wörter gleich das Wörterbuch
  await page.locator(".dict .row-card").first().waitFor({ timeout: 60000 });
  console.log(`Japanisch erste Liste nach Neustart: ${Date.now() - t} ms`);
  await page.waitForTimeout(4000);
  await ctx.setOffline(true);

  /** Zeit von der Eingabe bis zur neuen Liste, gemessen in der Seite. */
  const timed = (action) =>
    page.evaluate(async (action) => {
      const list = { querySelector: (s) => document.querySelector(".dict " + s) }; // wird beim Suchen neu aufgebaut
      const signature = () => list.querySelector(".dict-status")?.textContent + list.querySelector(".list")?.textContent;
      const old = signature();
      const start = performance.now();
      window.__long = 0;
      if (action.type === "search") {
        const input = document.querySelector('.dict-toolbar input[type="search"]');
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, action.value);
        input.dispatchEvent(new Event("input", { bubbles: true }));
      } else list.querySelector('button[aria-label="Weiter"]').click();
      while ((signature() === old || !list.querySelector(".row-card, .empty")) && performance.now() - start < 20000) await new Promise((r) => setTimeout(r, 4));
      return { ms: Math.round(performance.now() - start), long: Math.round(window.__long), status: list.querySelector(".dict-status").textContent, first: list.querySelector(".row-card")?.textContent.slice(0, 80) };
    }, action);
  const next = await timed({ type: "next" });
  console.log(`Japanisch blättern: ${next.ms} ms`);
  const essen = await timed({ type: "search", value: "essen" });
  console.log(`Japanisch Suche „essen“: ${essen.ms} ms (davon 300 ms Eingabeverzögerung), Blockade ${essen.long} ms, ${essen.status} – zuerst: ${essen.first}`);
  const kana = await timed({ type: "search", value: "たべる" });
  console.log(`Japanisch Suche „たべる“: ${kana.ms} ms, ${kana.status} – zuerst: ${kana.first}`);
  await shot(page, "1280-ja-suche");
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const real = process.env.MOCK !== "1" && (await fetch(`${BASE}/api/packs?native=de`).then((r) => r.ok).catch(() => false));
  console.log(real ? "Server liefert Pakete – echte Daten" : "Attrappen statt /packs");
  const viewports = [
    { name: "375", width: 375, height: 740, mobile: true },
    { name: "768", width: 768, height: 1000 },
    { name: "1280", width: 1280, height: 800 },
  ].filter((v) => !process.env.VP || process.env.VP.split(",").includes(v.name));
  if (process.env.ONLY === "resume") await resume(browser, real);
  else if (process.env.ONLY !== "ja")
    for (const vp of viewports) {
      await dialog(browser, vp, real);
      await persian(browser, vp, real);
    }
  if (real && process.env.JA !== "0" && process.env.ONLY !== "resume") await japanese(browser);
  await browser.close();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
