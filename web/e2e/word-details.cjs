const { chromium } = require("playwright");
// Wortdetails als Dialog mit Abschnitten: Navigation, fester Kopf, Sprung zu einer Form und zurück, Schließen.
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

async function run(browser, vp) {
  const n = vp.name;
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, serviceWorkers: "block", colorScheme: n === "tablet" ? "light" : "dark" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = async (name) => {
    await page.waitForTimeout(400);
    await page.screenshot({ path: `${SHOTS}/${n}-details-${name}.png` });
  };
  await ctx.addInitScript(() => {
    if (localStorage.getItem("vochat.localProfile")) return;
    localStorage.setItem("vochat.onboarded", "1");
    localStorage.setItem("vochat.localProfile", JSON.stringify({ id: "local-e2e", email: "", name: "Ich", bio: "", avatarUrl: null, nativeLang: "de", learnLangs: [{ lang: "fa", targetCefr: "B1", level: null }], profilePublic: true, showProgress: false }));
  });
  try {
    await steps(page, vp, shot);
    assert(errors.length === 0, `${n}: keine Seitenfehler ${errors.join("; ")}`);
  } catch (e) {
    await shot("fehler");
    throw e;
  }
  await ctx.close();
}

async function steps(page, vp, shot) {
  const n = vp.name;
  await page.goto(BASE + "/vocab", { waitUntil: "load" });
  const later = page.getByRole("dialog").getByRole("button", { name: "Später" });
  await later.waitFor({ timeout: 8000 }).then(
    async () => {
      await shot("0-angebot");
      await later.click();
    },
    () => undefined,
  );
  await page.getByRole("tab", { name: "Wörterbuch" }).click();
  await page.locator(".dict .row-card").first().waitFor();
  await page.getByRole("searchbox").fill("داشتن");
  await page.locator(".dict .row-card", { hasText: "dāštan" }).first().locator("button.lemma-link").click();
  const dialog = page.getByRole("dialog", { name: "Details zu داشتن" });
  await dialog.waitFor();
  const body = dialog.locator(".modal-body");
  await body.getByText("besitzen").first().waitFor();
  await shot("1-bedeutung");

  const box = await dialog.boundingBox();
  if (vp.isMobile) assert(box.x === 0 && box.width === vp.width && Math.round(box.height) === vp.height, `${n}: füllt den Bildschirm`);
  else assert(box.width > 700 && box.y > 0 && box.y + box.height < vp.height, `${n}: breit und ganz sichtbar (${Math.round(box.width)} × ${Math.round(box.height)})`);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1), `${n}: Seite ohne Überlauf`);

  // Jeder Abschnitt: gleiche Größe, Kopf und Navigation stehen, kein seitlicher Überlauf.
  await dialog.getByRole("button", { name: "Lernen" }).click();
  await dialog.getByRole("tab", { name: "Lernstand" }).waitFor();
  for (const tab of await dialog.getByRole("tab").all()) {
    if (await tab.isDisabled()) continue;
    const name = (await tab.locator(".modal-nav-label").innerText()).trim();
    await tab.click();
    await body.evaluate((e) => e.scrollTo(0, e.scrollHeight));
    const now = await dialog.boundingBox();
    assert(now.height === box.height && now.y === box.y, `${n}: „${name}“ gleich groß`);
    assert(await body.evaluate((e) => e.scrollWidth <= e.clientWidth + 1 && e.innerText.trim().length > 0), `${n}: „${name}“ hat Inhalt, kein seitlicher Überlauf`);
    assert(await dialog.getByRole("button", { name: "Schließen" }).isVisible(), `${n}: „${name}“ gescrollt, Kopf sichtbar`);
    await body.evaluate((e) => e.scrollTo(0, 0));
    await shot(`2-${name}`);
  }

  // Zu einer Form wechseln und zurück.
  await dialog.getByRole("tab", { name: "Formen" }).click();
  const form = body.locator(".form-lexemes button.link").first();
  await form.waitFor();
  await form.click();
  const other = page.getByRole("dialog");
  await other.getByRole("button", { name: "zurück" }).waitFor();
  await other.getByText(/^(Auch: .*|Form) von/).first().waitFor();
  await shot("3-form");
  await other.getByRole("button", { name: "zurück" }).click();
  await dialog.waitFor();

  await page.keyboard.press("Escape");
  assert((await page.locator(".sheet").count()) === 0, `${n}: Escape schließt sofort`);
  assert(await page.evaluate(() => document.documentElement.style.overflow === ""), `${n}: Seite scrollt wieder`);
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const only = process.env.VIEWPORT;
    await Promise.all(VIEWPORTS.filter((v) => !only || v.name === only).map((vp) => run(browser, vp)));
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
