const { chromium } = require("playwright");
// Verlauf, Rückfrage vor dem Lernen, einmal übernehmen, Fortschritt in der Liste und angefangene Runden fortsetzen.
const BASE = process.env.BASE_URL || "http://localhost:41740";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
let bad = 0;
const ok = (x, text) => {
  console.log(`${x ? "ok    " : "FEHLER"} ${text}`);
  if (!x) bad++;
};

async function run(browser, vp) {
  const n = vp.name;
  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, reducedMotion: "reduce" });
  await ctx.addInitScript(() => {
    localStorage.setItem("vochat.onboarded", "1");
    localStorage.setItem("vochat.packLater.fa", "1");
    localStorage.setItem("vochat.activeLang", "fa");
    if (!localStorage.getItem("vochat.learning")) localStorage.setItem("vochat.learning", JSON.stringify({ intro: false, typing: false, typingDefault: true, direction: "recognize", autoAdvanceMs: 0 }));
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const shot = (x) => page.screenshot({ path: `${SHOTS}/${n}-${x}.png` });
  const fits = async (x) => ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${n}: kein Überlauf (${x})`);
  const left = () => page.locator(".pack-numbers span").first().innerText();
  const choice = (x) => page.getByRole("dialog").getByRole("button", { name: new RegExp(`^${x}`) });
  const answer = async (grade) => {
    await page.getByRole("button", { name: "Bedeutung zeigen" }).click();
    await page.locator(`.grade-${grade}`).click();
  };

  await page.goto(BASE + "/profile", { waitUntil: "load" });
  await page.getByRole("checkbox", { name: "Persisch", exact: true }).check();
  await page.getByRole("button", { name: "Speichern" }).first().click();
  await page.waitForTimeout(400);

  // Geteilte Sammlung genau einmal übernehmen
  await page.goto(BASE + "/collections", { waitUntil: "load" });
  await page.locator(".collection-title").first().waitFor();
  const title = (await page.locator(".collection-title").first().innerText()).trim();
  await page.locator(".collection-title").first().click();
  await page.getByRole("button", { name: "Als eigene Sammlung übernehmen" }).click();
  await page.locator(".toast").getByText("Übernommen", { exact: true }).waitFor();
  const box = await page.locator(".toast").boundingBox();
  ok(box.y > vp.height / 2 && box.y + box.height <= vp.height - 50, `${n}: Einblendung unten (${Math.round(box.y)}–${Math.round(box.y + box.height)} von ${vp.height})`);
  await shot("1-uebernommen");
  await page.getByRole("link", { name: "Übernommen – ansehen" }).waitFor();
  ok((await page.getByRole("button", { name: "Als eigene Sammlung übernehmen" }).count()) === 0, `${n}: kein zweites Übernehmen`);
  const detail = page.url();

  // Rückfrage: alles neu, nichts unsicher
  await page.getByRole("button", { name: /^Jetzt lernen/ }).click();
  ok(await choice("Nur unsichere").isDisabled(), `${n}: ohne Gelerntes keine unsicheren`);
  await fits("Rückfrage");
  await shot("2-rueckfrage");
  await choice("Nur neue").click();
  await page.getByText(/^Nur aus:/).waitFor();
  const size = Number((await left()).match(/noch (\d+)/)[1]);
  await answer("good");
  await answer("again");
  await answer("good");
  ok((await left()).startsWith(`noch ${size - 2} von`), `${n}: ${await left()} nach drei Antworten`);
  const word = (await page.locator(".flashcard .lemma").first().innerText()).trim();

  // Weggehen und weitermachen: Startseite, dann Neustart der App
  await page.goto(BASE + "/", { waitUntil: "load" });
  const resume = page.locator(".resume-bar");
  await resume.waitFor();
  ok((await resume.innerText()).includes(`noch ${size - 2}`), `${n}: Startseite bietet die Runde an`);
  await fits("Startseite");
  await shot("3-weiterlernen");
  await resume.getByRole("link").click();
  await page.getByText(/^Nur aus:/).waitFor();
  ok((await left()).startsWith(`noch ${size - 2} von`) && (await page.locator(".flashcard .lemma").first().innerText()).trim() === word, `${n}: gleiche Karte, gleicher Stand (${await left()})`);
  ok(/67/.test(await page.locator(".pack-numbers").innerText()), `${n}: Quote der Runde bleibt`);

  // Normales Lernen daneben: eigene Runde, die andere bleibt erreichbar
  await page.goto(BASE + "/learn", { waitUntil: "load" });
  await resume.waitFor();
  ok(true, `${n}: „Lernen“ bietet die angefangene Liste an`);

  // Verlauf
  await page.goto(BASE + "/history", { waitUntil: "load" });
  const row = page.locator(".hist-row").first();
  await row.waitFor();
  ok((await row.innerText()).includes(title) && (await row.innerText()).includes("67"), `${n}: Verlauf: ${(await row.innerText()).replace(/\n+/g, " | ")}`);
  await row.click();
  ok((await page.locator(".hist-words li").count()) === 3 && (await page.locator(".hist-words li").first().innerText()).includes("0 von 1"), `${n}: Wörter der Runde, schwierige zuerst`);
  await fits("Verlauf");
  ok(await page.evaluate(() => { const r = document.querySelector(".hist-list").getBoundingClientRect(); return [...document.querySelectorAll(".hist-more *")].every((e) => e.getBoundingClientRect().right <= r.right && e.getBoundingClientRect().left >= r.left); }), `${n}: nichts abgeschnitten`);
  await shot("4-verlauf");

  // Sammlung: Statistik und Auswahl der unsicheren; Liste zeigt „übernommen“ und Fortschritt
  await page.goto(detail.includes("open=") ? detail : BASE + "/collections", { waitUntil: "load" });
  await page.locator(".collection-taken").first().waitFor();
  const card = page.locator(".row-card", { hasText: title }).first();
  ok((await card.locator(".collection-taken").count()) === 1 && (await card.locator(".collection-progress").count()) === 1, `${n}: Liste: ${(await card.innerText()).replace(/\n+/g, " | ")}`);
  await fits("Sammlungen");
  await shot("5-liste");
  await page.locator(".collection-title").first().click();
  await page.locator(".list-stats").waitFor();
  ok(/Heute/.test(await page.locator(".list-stats").innerText()) && /67/.test(await page.locator(".list-stats").innerText()), `${n}: Statistik: ${(await page.locator(".list-stats").innerText()).replace(/\n+/g, " | ")}`);
  await shot("6-statistik");
  await page.getByRole("button", { name: /^Jetzt lernen/ }).click();
  const shaky = Number((await choice("Nur unsichere").innerText()).match(/(\d+)\s*$/)[1]);
  await choice("Nur unsichere").click();
  await page.getByText(/^Nur aus:/).waitFor();
  ok(shaky > 0 && (await left()) === `noch ${shaky} von ${shaky}`, `${n}: nur unsichere: ${await left()}`);
  // Vorschläge: Ein schon gelerntes Lied oder Thema steht unter „Wiederholen“, nicht mehr als Neues
  await page.goto(BASE + "/lang/fa", { waitUntil: "load" });
  const tile = page.locator(".next-steps a[href*='collections?open']").last();
  await tile.waitFor();
  const song = await tile.getAttribute("href");
  const name = (await tile.locator("b").innerText()).replace(/^[^:]+: /, "");
  await tile.click();
  await page.getByRole("button", { name: /^Jetzt lernen/ }).click();
  await page.getByRole("button", { name: "Alle auf einmal" }).click({ timeout: 1500 }).catch(() => undefined);
  await choice("Nur neue").click();
  await page.getByText(/^Nur aus:/).waitFor();
  const count = Number((await left()).match(/noch (\d+)/)[1]);
  for (let i = 0; i < Math.ceil(count * 0.6); i++) await answer("good");
  await page.waitForTimeout(300);
  await page.goto(BASE + "/lang/fa", { waitUntil: "load" });
  await page.locator(".next-repeat").waitFor();
  const links = await page.locator(".next-steps a[href*='collections?open']").evaluateAll((l) => l.map((a) => [a.getAttribute("href"), a.querySelector("b").innerText]));
  ok(links.filter(([h]) => h === song).length === 1 && links[0][0] === song && links[0][1].startsWith("Wiederholen") && links.length >= 2, `${n}: „${name}“ nach ${Math.ceil(count * 0.6)} Antworten: ${links.map((l) => l[1]).join(" | ")}`);
  await page.locator(".next-steps").scrollIntoViewIfNeeded();
  await shot("7-naechstes");
  ok(errors.length === 0, `${n}: keine Seitenfehler ${errors.join("; ")}`);
  await ctx.close();
}

(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  await Promise.all([{ name: "mobile", width: 375, height: 740 }, { name: "desktop", width: 1280, height: 800 }].map((vp) => run(browser, vp).catch((e) => ok(false, `${vp.name}: ${e.message.split("\n").slice(0, 5).join(" / ")}`))));
  await browser.close();
  process.exit(bad ? 1 : 0);
})();
