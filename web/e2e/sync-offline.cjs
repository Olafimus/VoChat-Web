const { chromium } = require("playwright");
// Offline lernen auf zwei Geräten desselben Kontos und danach wieder verbinden: gleicher Lernstand überall, nichts verloren.
// Braucht den Produktions-Build (App startet offline aus dem Service Worker): BASE_URL=http://localhost:41740
const BASE = process.env.BASE_URL || "http://localhost:41740";
const API = process.env.API_URL || "http://localhost:41787";
const DAY = 86_400_000;
let bad = 0;
const check = (ok, text) => {
  console.log(`${ok ? "ok    " : "FEHLER"} ${text}`);
  if (!ok) bad++;
};
const call = async (p, token, body, method = "POST") => {
  const r = await fetch(API + p, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${await r.text()}`);
  return r.json();
};
const until = async (fn, ms = 15000) => {
  for (const end = Date.now() + ms; ; ) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, 200));
  }
};
const rows = (page, prefix) =>
  page.evaluate(
    (prefix) =>
      new Promise((yes, no) => {
        const open = indexedDB.open("vochat-device");
        open.onerror = () => no(open.error);
        open.onsuccess = () => {
          const q = open.result.transaction("rows").objectStore("rows").getAll(IDBKeyRange.bound(prefix, prefix + "\uffff"));
          q.onsuccess = () => (open.result.close(), yes(q.result));
        };
      }),
    prefix,
  );
const WORDS = [["کتاب", "Buch"], ["آب", "Wasser"], ["نان", "Brot"], ["خانه", "Haus"]];

(async () => {
  const stamp = Date.now();
  const mail = `sync${stamp}@example.com`;
  const { token } = await call("/auth/register", null, { email: mail, password: "geheimes-passwort", name: "Sina", nativeLang: "de" });
  await call("/me", token, { learnLangs: [{ lang: "fa", targetCefr: null }] }, "PATCH");
  const now = Date.now();
  const card = (id, lemma, gloss, over = {}) => ({ entity: "cards", row: { id, lang: "fa", lemma, lexemeId: null, gloss, glossLang: "de", pronunciation: "x", custom: ["gloss"], note: "", glosses: [], examples: [], cefr: null, status: "learning", ease: 2.5, intervalDays: 3, dueAt: now - DAY, reps: 1, lapses: 0, stability: 3.17, difficulty: 5, lastReviewAt: now - 5 * DAY, introducedAt: now - 5 * DAY, createdAt: now - 40 * DAY, updatedAt: now - DAY, deleted: false, ...over } });
  const review = (id, cardId, lemma, at) => ({ entity: "reviews", row: { id, cardId, lang: "fa", lemma, outcome: "right", grade: "good", responseMs: 2000, mode: "type_meaning", typed: null, at, updatedAt: at, deleted: false } });
  await call("/sync/push", token, { ops: WORDS.flatMap(([l, g], i) => [card(`sync-card-${i}`, l, g), review(`sync-rev-${i}`, `sync-card-${i}`, l, now - 5 * DAY)]) });

  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const device = async (name, viewport) => {
    const ctx = await browser.newContext({ locale: "de-DE", viewport, reducedMotion: "reduce" });
    const p = await ctx.newPage();
    p.setDefaultTimeout(12000);
    p.on("pageerror", (e) => errors.push(`${name}: ${e.message.slice(0, 200)}`));
    await p.addInitScript(() => {
      localStorage.setItem("vochat.onboarded", "1");
      localStorage.setItem("vochat.packLater.fa", "1");
      if (!localStorage.getItem("vochat.learning")) localStorage.setItem("vochat.learning", JSON.stringify({ direction: "produce", typing: true, scope: "all", autoAdvanceMs: 0 }));
    });
    await p.goto(BASE + "/profile", { waitUntil: "load" });
    const konto = p.locator("section.card");
    await konto.getByLabel("E-Mail").fill(mail);
    await konto.getByLabel(/Passwort/).fill("geheimes-passwort");
    await konto.locator("button.primary").click();
    await p.getByText(/Angemeldet als/).waitFor({ timeout: 20000 });
    await until(async () => (await rows(p, "data/cards/")).length === 4);
    await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
    return { name, ctx, p };
  };
  const [phone, laptop] = await Promise.all([device("Handy", { width: 375, height: 812 }), device("Laptop", { width: 1280, height: 800 })]);

  /** So viele fällige Wörter richtig beantworten. */
  const learn = async ({ p }, count) => {
    await p.goto(BASE + "/learn", { waitUntil: "load" });
    const box = p.getByLabel("Antwort");
    for (let i = 0; i < count; i++) {
      await box.waitFor();
      const text = await p.locator(".flashcard").innerText();
      const word = WORDS.find(([, g]) => text.includes(g));
      await box.fill(word[0]);
      await box.press("Enter");
      await p.getByText("Richtig!").waitFor();
      await p.getByRole("button", { name: "Weiter" }).click();
    }
    await p.waitForTimeout(300);
  };

  // Beide ohne Netz; die App wird dabei auf beiden neu gestartet
  await Promise.all([phone.ctx.setOffline(true), laptop.ctx.setOffline(true)]);
  await learn(phone, 4);
  await phone.p.goto(BASE + "/", { waitUntil: "load" }); // App ohne Netz erneut geöffnet
  const phonePending = (await rows(phone.p, "outbox/")).length;
  check((await rows(phone.p, "data/reviews/")).length === 8 && phonePending >= 8, `Handy offline: 4 Antworten gespeichert, ${phonePending} Änderungen warten auch nach einem Neustart`);
  await learn(laptop, 2);
  // Laptop, später: Stern für ein Wort, das nur auf dem Handy beantwortet wurde
  const answered = new Set((await rows(laptop.p, "data/reviews/")).filter((r) => r.at > now).map((r) => r.cardId));
  const starred = (await rows(laptop.p, "data/cards/")).find((c) => !answered.has(c.id));
  await laptop.p.goto(BASE + "/vocab", { waitUntil: "load" });
  await laptop.p.locator("li, .word-row", { hasText: starred.lemma }).first().locator(".star-btn").first().click();
  await until(async () => (await rows(laptop.p, `data/cards/${starred.id}`))[0].starred);

  // Handy zuerst wieder online, dann der Laptop
  await phone.ctx.setOffline(false);
  const back = Date.now();
  check(await until(async () => (await rows(phone.p, "outbox/")).length === 0), `Handy sendet nach dem Verbinden von selbst (${Date.now() - back} ms)`);
  await laptop.ctx.setOffline(false);
  const state = async (d) => JSON.stringify([...(await rows(d.p, "data/cards/")), ...(await rows(d.p, "data/reviews/"))].map((r) => Object.fromEntries(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)))));
  const equal = async () => (await rows(laptop.p, "outbox/")).length === 0 && (await rows(phone.p, "outbox/")).length === 0 && (await state(phone)) === (await state(laptop));
  const joined = Date.now();
  check(await until(equal), `beide Geräte haben denselben Stand (${Date.now() - joined} ms nach dem Verbinden, ohne Neuladen)`);
  const cards = await rows(laptop.p, "data/cards/");
  const history = await rows(laptop.p, "data/reviews/");
  check(history.length === 10, `alle Antworten da: 4 alte + 4 Handy + 2 Laptop = ${history.length}`);
  check(cards.every((c) => c.reps === history.filter((r) => r.cardId === c.id).length), `Lernstand je Wort aus allen Antworten: ${cards.map((c) => c.reps).join(", ")}`);
  const both = cards.find((c) => c.id === starred.id);
  check(both.starred && both.reps === 2, `„${both.lemma}“: Stern vom Laptop und Antwort vom Handy sind beide da`);

  // Dasselbe Wort auf zwei Geräten hinzugefügt (zwei Karten): eine bleibt, mit allen Antworten
  await call("/sync/push", token, { ops: [card("doppelt-a", "سیب", "Apfel", { note: "rot", createdAt: now - 1000 }), review("doppelt-ra", "doppelt-a", "سیب", now - 900)] });
  await call("/sync/push", token, { ops: [card("doppelt-b", "سیب", "Apfel", { starred: true, createdAt: now - 500 }), review("doppelt-rb", "doppelt-b", "سیب", now - 400)] });
  const merged = async (d) => {
    const all = (await rows(d.p, "data/cards/")).filter((c) => c.lemma === "سیب" && !c.deleted);
    return all.length === 1 && all[0].id === "doppelt-a" && all[0].starred && all[0].note === "rot" && all[0].reps === 2;
  };
  check(await until(async () => (await merged(phone)) && (await merged(laptop)) && (await equal())), "doppelt hinzugefügtes Wort zusammengelegt, auf beiden Geräten gleich");

  // Gelernt ohne Wörterbuch-Verknüpfung, später noch einmal aus dem Wörterbuch angelegt: gilt als dasselbe, gelernte Wort
  const items = await call("/dictionary/search?lang=fa&q=" + encodeURIComponent("دوست"), token, undefined, "GET");
  const lexeme = items.find((x) => x.lemma === "دوست");
  await call("/sync/push", token, { ops: [card("einzeln-a", "دوست", "Kumpel", { createdAt: now - 1000 }), review("einzeln-ra", "einzeln-a", "دوست", now - 900)] });
  await call("/sync/push", token, { ops: [card("einzeln-b", "دوست", "Freund", { lexemeId: lexeme.id, custom: [], status: "new", reps: 0, stability: 0, lastReviewAt: null, introducedAt: null, createdAt: now - 500 })] });
  const linked = async (d) => {
    const all = (await rows(d.p, "data/cards/")).filter((c) => c.lemma === "دوست" && !c.deleted);
    return all.length === 1 && all[0].id === "einzeln-a" && all[0].lexemeId === lexeme.id && all[0].gloss === "Kumpel" && all[0].reps === 1 && all[0].introducedAt > 0;
  };
  check(await until(async () => (await linked(phone)) && (await linked(laptop)) && (await equal())), "unverknüpfte und verknüpfte Karte zusammengelegt, Lernstand und eigene Übersetzung bleiben");

  // Online: Änderung erscheint gleich auf dem anderen Gerät
  const live = Date.now();
  await laptop.p.locator("li, .word-row", { hasText: "سیب" }).first().locator(".star-btn").first().click();
  check(await until(async () => (await rows(phone.p, "data/cards/doppelt-a"))[0].starred === false, 8000), `online geändert, auf dem anderen Gerät nach ${Date.now() - live} ms`);

  // Neues Gerät bekommt denselben Stand
  await until(equal);
  const ctx = await browser.newContext({ locale: "de-DE" });
  const p = await ctx.newPage();
  await p.goto(BASE + "/profile", { waitUntil: "load" });
  const konto = p.locator("section.card");
  await konto.getByLabel("E-Mail").fill(mail);
  await konto.getByLabel(/Passwort/).fill("geheimes-passwort");
  await konto.locator("button.primary").click();
  await p.getByText(/Angemeldet als/).waitFor({ timeout: 20000 });
  check(await until(async () => (await state({ p })) === (await state(laptop))), "neues Gerät: derselbe Stand nach der Anmeldung");
  check(errors.length === 0, `keine JS-Fehler ${errors.slice(0, 3).join(" | ")}`);
  await browser.close();
  console.log(bad ? `${bad} Problem(e)` : "alles ok");
  process.exit(bad ? 1 : 0);
})().catch((e) => {
  console.error("FEHLER", e.message.split("\n").slice(0, 6).join(" / "));
  process.exit(1);
});
