const { chromium } = require("playwright");
// Favoriten: Stern in Wortlisten, Lupe, Details und auf der Lernkarte; Filter „Nur Favoriten“ und gezielt lernen; strengerer Lernstand.
// Voraussetzung: Backend mit Wörterbuch. BASE_URL; VIEWPORT=mobile|tablet|desktop.
const BASE = process.env.BASE_URL || "http://localhost:41730";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const assert = (cond, msg) => {
  if (!cond) throw new Error("FEHLER: " + msg);
  console.log("ok:", msg);
};

async function run(browser, vp) {
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, serviceWorkers: "block" });
  await ctx.addInitScript(() => {
    if (localStorage.getItem("vochat.localProfile")) return;
    localStorage.setItem("vochat.onboarded", "1");
    localStorage.setItem("vochat.packLater.es", "1");
    localStorage.setItem("vochat.localProfile", JSON.stringify({ id: "local-e2e", email: "", name: "Ich", bio: "", avatarUrl: null, nativeLang: "de", learnLangs: [{ lang: "es", targetCefr: "B1", level: null }], profilePublic: true, showProgress: false }));
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const n = vp.name;
  const shot = (name) => page.screenshot({ path: `${SHOTS}/fav-${n}-${name}.png` });
  const noOverflow = async (where) => assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n}: ${where} ohne Überlauf`);
  /** Sterne in allen Zeilen an derselben Stelle, groß genug, und nichts aus der Zeile liegt darüber (feste Leisten der Seite dürfen). */
  const stars = async (where) => {
    const r = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".word-row")].filter((e) => e.offsetParent);
      const spread = (xs) => Math.max(...xs) - Math.min(...xs);
      const b = rows.map((r) => r.querySelector(".star-btn").getBoundingClientRect());
      const levels = rows.map((r) => r.querySelector(".wr-level .badge")?.getBoundingClientRect().right).filter(Boolean);
      const covered = rows.filter((r, i) => {
        const hit = document.elementFromPoint(b[i].x + 22, b[i].y + 22);
        return !!hit && r.contains(hit) && !r.querySelector(".star-btn").contains(hit);
      }).length;
      // Die Tippfläche des Sterns darf nicht in den Knopf darunter ragen.
      const into = Math.max(...rows.map((r, i) => b[i].bottom - r.querySelector(".wr-action > *").getBoundingClientRect().top));
      const clipped = rows.filter((r) => { const e = r.querySelector(".wr-note"); return e.scrollWidth > e.clientWidth + 1; }).length;
      return { n: rows.length, x: spread(b.map((x) => x.x)), level: levels.length ? spread(levels) : 0, w: Math.min(...b.map((x) => x.width)), h: Math.min(...b.map((x) => x.height)), covered, into: Math.round(into), clipped };
    });
    assert(r.x < 1 && r.level < 1 && r.w >= 44 && r.h >= 44 && r.covered === 0 && r.into <= 0 && r.clipped === 0, `${n}: ${where}: Sterne an gleicher Stelle ${JSON.stringify(r)}`);
  };

  // Wörterbuch: Stern legt das Wort an und merkt es
  await page.goto(BASE + "/vocab", { waitUntil: "load" });
  const rows = page.locator(".word-row");
  await rows.first().waitFor();
  await stars("Wörterbuch");
  const word = (await rows.nth(1).locator(".lemma").innerText()).trim();
  const height = (await rows.nth(1).boundingBox()).height;
  await rows.nth(1).locator(".star-btn").click();
  await rows.nth(1).locator(".star-btn[aria-pressed=true]").waitFor();
  await rows.nth(1).locator(".wr-state").waitFor();
  assert(Math.abs((await rows.nth(1).boundingBox()).height - height) < 1, `${n}: Zeile springt beim Merken nicht`);
  await rows.nth(3).locator(".wr-action button").click();
  await rows.nth(4).locator(".wr-action button").click();
  await stars("Wörterbuch mit eigenen Wörtern");
  await noOverflow("Wörterbuch");
  await shot("woerterbuch");

  // Details: derselbe Stern
  await rows.nth(1).locator(".lemma-link").click();
  const modal = page.locator(".word-modal");
  assert((await modal.locator(".modal-head .star-btn").getAttribute("aria-pressed")) === "true", `${n}: Details zeigen den Favoriten`);
  await modal.getByRole("tab", { name: "Lernstand" }).click();
  await modal.getByText(/^Favorit: kommt öfter dran/).waitFor();
  assert((await modal.locator("select option").first().innerText()).includes("95"), `${n}: Zielquote 95 % für Favoriten`);
  await shot("details");
  await modal.locator(".modal-head .star-btn").click();
  await modal.getByRole("button", { name: "Als Favorit merken" }).waitFor();
  await modal.locator(".modal-head .star-btn").click();
  await modal.getByText(/^Favorit: kommt öfter dran/).waitFor();
  await page.keyboard.press("Escape");
  await modal.waitFor({ state: "detached" });

  // Eigene Wörter: Filter und gezielt lernen
  await page.getByRole("button", { name: "Meine Wörter" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".word-row").length === 3);
  await stars("eigene Wörter");
  await page.getByRole("button", { name: /^Filter & Ansicht/ }).click();
  await page.getByLabel("Nur Favoriten").check();
  await page.getByRole("button", { name: "Fertig" }).click();
  await page.waitForFunction(() => document.querySelectorAll(".word-row").length === 1);
  assert((await rows.first().locator(".lemma").innerText()).trim() === word, `${n}: Filter zeigt nur den Favoriten`);
  await page.getByRole("button", { name: "Jetzt lernen (1)" }).waitFor();
  await noOverflow("Favoriten");
  await shot("filter");

  // Lernkarte: Stern oben, ohne die Lösung zu verraten; der Favorit kommt zuerst in den Lernplan
  await page.goto(BASE + "/learn", { waitUntil: "load" });
  const star = page.locator(".flip-scene .learn-star");
  await star.waitFor();
  assert((await star.getAttribute("aria-label")) === "Als Favorit merken", `${n}: Stern verrät das Wort nicht`);
  const clear = await page.evaluate(() => {
    const s = document.querySelector(".learn-star").getBoundingClientRect();
    return [...document.querySelectorAll(".flashcard .badge, .flashcard .intro-steps li, .learn-options")].every((e) => {
      const b = e.getBoundingClientRect();
      return b.right <= s.left || b.left >= s.right || b.bottom <= s.top || b.top >= s.bottom;
    });
  });
  assert(clear, `${n}: Stern überdeckt auf der Lernkarte nichts`);
  const before = await star.getAttribute("aria-pressed");
  await star.click();
  await page.waitForFunction((b) => document.querySelector(".learn-star").getAttribute("aria-pressed") !== b, before);
  assert((await page.locator(".flip-scene").count()) === 1, `${n}: Karte bleibt beim Merken stehen`);
  await noOverflow("Lernen");
  await shot("lernen");

  assert(errors.length === 0, `${n}: keine Seitenfehler ${errors.join("; ")}`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const all = [{ name: "mobile", width: 360, height: 740 }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }];
  for (const vp of all.filter((v) => !process.env.VIEWPORT || v.name === process.env.VIEWPORT)) await run(browser, vp);
  await browser.close();
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
