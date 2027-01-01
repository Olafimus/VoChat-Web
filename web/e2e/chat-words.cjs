const { chromium } = require("playwright");
// Sprache im Chat: Sprache je Nachricht (gemischte Chats), Wörter antippen und herausziehen, Wortsuche beim Schreiben, Merkliste,
// Korrekturmodus, Auswertung „Wörter im Gebrauch“, Mitteilungen einstellen. Misst Kontrast der Nachrichtenblasen (hell und dunkel).
// Voraussetzung: Backend mit Wörterbuch und Web. BASE_URL z. B. http://localhost:41740; VIEWPORT=mobile|tablet|desktop für eine Breite.
const BASE = process.env.BASE_URL || "http://localhost:41740";
const API = process.env.API_URL || "http://localhost:41787";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const VIEWPORTS = [{ name: "mobile", width: 360, height: 740, hasTouch: true }, { name: "tablet", width: 768, height: 1024 }, { name: "desktop", width: 1280, height: 800 }];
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

async function run(browser, vp, scheme) {
  const n = `${vp.name}/${scheme}`;
  const stamp = `${Date.now()}${vp.name}${scheme}`;
  const mail = `wort-a${stamp}@example.com`;
  const [anna, ben] = await Promise.all([call("/auth/register", null, { email: mail, password: "geheimes-passwort", name: "Anna", nativeLang: "de" }), call("/auth/register", null, { email: `wort-b${stamp}@example.com`, password: "geheimes-passwort", name: "Ben", nativeLang: "de" })]);
  await call("/me", anna.token, { learnLangs: [{ lang: "fa", targetCefr: null }, { lang: "es", targetCefr: null }] }, "PATCH");
  await call(`/social/friends/${ben.user.id}`, anna.token);
  await call(`/social/friends/${anna.user.id}/accept`, ben.token);
  const { id: conv } = await call("/conversations", anna.token, { userId: ben.user.id });
  let k = 0;
  const say = (who, body, extra = {}) => call(`/conversations/${conv}/messages`, who.token, { body, clientId: `w-${stamp}-${k++}`.slice(-60), ...extra });
  const fa = await say(ben, "سلام، کتاب من کجاست؟");
  await say(anna, "Ich habe es heute nicht gesehen, tut mir leid.");
  await say(ben, "No worries, see you tomorrow at the station!");
  const es = await say(anna, "Ayer yo comer paella con mis amigos");
  await say(ben, "Das Wort „کتاب“ musst du dir merken", { replyTo: fa.id });
  await call(`/messages/${es.id}/correction`, ben.token, { body: "Ayer comí paella con mis amigos" });
  await call(`/messages/${es.id}/reactions`, ben.token, { emoji: "👍" });

  const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: vp.width, height: vp.height }, hasTouch: !!vp.hasTouch, colorScheme: scheme, reducedMotion: "reduce" });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message.slice(0, 200)));
  page.on("dialog", (d) => void d.accept());
  const shot = (name) => page.screenshot({ path: `${SHOTS}/words-${vp.name}-${scheme}-${name}.png` });
  const fits = async (where) => check(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth || [...document.querySelectorAll(".modal-body")].some((m) => m.scrollWidth > m.clientWidth + 1))), `${n}: kein Überlauf (${where})`);
  const dialog = () => page.getByRole("dialog").last();
  await page.addInitScript(() => ["fa", "es"].forEach((l) => localStorage.setItem(`vochat.packLater.${l}`, "1")));
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  const konto = page.locator("section.card");
  await konto.getByLabel("E-Mail").fill(mail);
  await konto.getByLabel(/Passwort/).fill("geheimes-passwort");
  await konto.locator("button.primary").click();
  await page.getByText(/Angemeldet als/).waitFor({ timeout: 20000 });

  await page.goto(`${BASE}/chat/${conv}`);
  await page.locator(".msg-correction").waitFor();
  await page.waitForTimeout(500);
  await shot("1-chat");
  await fits("Chat");
  // Die Sprache steht nicht mehr in der Blase, sondern im Detail-Fenster (Rechtsklick bzw. langes Drücken)
  const details = async (msg) => {
    await msg.scrollIntoViewIfNeeded();
    await msg.locator(".bubble").click({ button: "right", position: { x: 6, y: 6 } });
    await page.locator(".msg-details").waitFor();
  };
  const closeDetails = async () => {
    await page.keyboard.press("Escape");
    await page.locator(".msg-details").waitFor({ state: "detached" });
  };
  const langOf = async (msg) => {
    await details(msg);
    const text = await page.locator(".msg-details .msg-facts").innerText();
    await closeDetails();
    return (text.match(/Sprache\s+(\S+)/) ?? [])[1] ?? "";
  };
  const metas = [];
  for (let i = 0; i < 4; i++) metas.push(await langOf(page.locator(".msg").nth(i)));
  check(/Persisch/.test(metas[0]) && /Deutsch/.test(metas[1]) && /Englisch/.test(metas[2]) && /Spanisch/.test(metas[3]), `${n}: Sprache je Nachricht: ${metas.join(" | ")}`);
  check(!(await page.evaluate(() => document.activeElement?.tagName === "TEXTAREA")) || !vp.hasTouch, `${n}: auf Touch-Geräten keine Tastatur beim Öffnen`);

  // Kontrast aller Texte in den Blasen gegen die eigene Fläche
  const contrast = await page.evaluate(() => {
    const cv = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
    const over = (colors) => {
      cv.fillStyle = "#fff";
      cv.fillRect(0, 0, 1, 1);
      for (const c of colors) (cv.fillStyle = c), cv.fillRect(0, 0, 1, 1);
      return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3);
    };
    const lum = (c) => c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const out = [];
    for (const el of document.querySelectorAll(".bubble, .bubble *")) {
      if (![...el.childNodes].some((x) => x.nodeType === 3 && x.data.trim())) continue;
      const back = [];
      for (let p = el; p; p = p.parentElement) back.unshift(getComputedStyle(p).backgroundColor);
      const [a, b] = [lum(over([...back, getComputedStyle(el).color])), lum(over(back))].sort((x, y) => y - x);
      out.push({ r: Math.round(((a + 0.05) / (b + 0.05)) * 10) / 10, c: `${el.tagName.toLowerCase()}.${el.className}`, side: el.closest(".mine") ? "eigene" : "fremde" });
    }
    return out.sort((x, y) => x.r - y.r);
  });
  check(contrast[0].r >= 4.5, `${n}: Kontrast in den Blasen mindestens ${contrast[0].r}:1 (${contrast[0].side}, ${contrast[0].c}), Nachrichtentext ${Math.min(...contrast.filter((x) => /msg-text|tap/.test(x.c)).map((x) => x.r))}:1`);
  if (vp.name === "mobile") {
    const room = await page.evaluate(() => ({ composer: document.querySelector(".composer-bar").getBoundingClientRect().bottom, nav: Math.min(...[...document.querySelectorAll("nav")].map((x) => x.getBoundingClientRect()).filter((r) => r.height && r.top > innerHeight / 2).map((r) => r.top)) }));
    check(room.composer <= room.nav, `${n}: Eingabe frei über der Leiste (${Math.round(room.composer)} ≤ ${Math.round(room.nav)})`);
  }

  // Wort in der Nachricht antippen → Übersetzung, Merkliste
  await page.locator(".msg .tap-word", { hasText: /کتاب/ }).first().click();
  await dialog().locator(".peek-hit").first().waitFor();
  check(/Buch/.test(await dialog().innerText()), `${n}: angetippt: کتاب → Buch`);
  await shot("2-wort");
  await fits("Wort");
  await dialog().getByRole("button", { name: "Merkliste" }).first().click();
  await dialog().getByText("auf deiner Merkliste").first().waitFor();
  await page.keyboard.press("Escape");

  // Wörter des ganzen Chats, Sprache wählbar
  await page.getByRole("button", { name: "Chat-Menü" }).click();
  await dialog().getByRole("button", { name: "Neue Wörter in diesem Chat" }).click();
  await dialog().getByText("Neu für dich").waitFor();
  const langs = await dialog().locator(".lang-chips button").allInnerTexts();
  await shot("3-woerter");
  await fits("Wörter aus dem Chat");
  check(langs.some((x) => /Persisch/.test(x)) && langs.some((x) => /Spanisch/.test(x)) && langs.some((x) => /Englisch/.test(x)) && !langs.some((x) => /Deutsch/.test(x)), `${n}: Sprachen im Chat: ${langs.join(", ")}`);
  await dialog().locator(".lang-chips button", { hasText: "Spanisch" }).click();
  await dialog().getByText("Neu für dich").waitFor();
  await page.waitForTimeout(600);
  const spanish = await dialog().innerText();
  check(/comer/.test(spanish) && /amigo/.test(spanish) && !/کتاب|station/.test(spanish), `${n}: spanische Wörter getrennt vom Rest`);
  await dialog().getByRole("button", { name: /^Alle auf die Merkliste/ }).click();
  await page.keyboard.press("Escape");

  // Wort suchen beim Schreiben, einfügen, gleich lernen; Unbekanntes notieren
  const box = page.getByLabel("Nachricht schreiben");
  await box.fill("من می‌خواهم ");
  await page.getByRole("button", { name: "Wort suchen", exact: true }).last().click();
  const input = dialog().getByRole("searchbox");
  await input.fill("Wasser");
  await dialog().getByRole("button", { name: "„آب“ einfügen" }).first().waitFor().catch(async (e) => { await shot("fehler"); console.log(await dialog().innerText()); throw e; });
  await page.waitForTimeout(500);
  await shot("4-suche");
  await fits("Wortsuche");
  await dialog().getByRole("button", { name: "„آب“ einfügen" }).first().click();
  check(/^من می‌خواهم آب/.test(await box.inputValue()), `${n}: eingefügt: „${await box.inputValue()}“`);
  await page.locator(".composer-picked").waitFor();
  await shot("5-eingefuegt");
  await fits("Eingefügt");
  await page.locator(".composer-picked").getByRole("button", { name: "Kennenlernen" }).click();
  await dialog().locator("[data-intro-step]").waitFor();
  await shot("6-kennenlernen");
  await page.keyboard.press("Escape");
  if (await page.getByRole("dialog").count()) await page.keyboard.press("Escape");
  await page.locator(".composer-picked").waitFor({ state: "detached" }); // beim Kennenlernen kommt das Wort auf die Lernliste
  await page.getByRole("button", { name: "Wort suchen", exact: true }).last().click();
  await dialog().getByRole("searchbox").fill("Brot");
  await dialog().getByRole("button", { name: "„نان“ einfügen" }).first().click();
  await page.locator(".composer-picked").getByRole("button", { name: "Lernliste" }).click();
  check(/^من می‌خواهم آب نان/.test(await box.inputValue()) && (await page.locator(".composer-picked").count()) === 0, `${n}: Entwurf bleibt, Wort ist auf der Lernliste`);
  await page.getByRole("button", { name: "Senden", exact: true }).click();
  await page.locator(".msg.mine", { hasText: "می‌خواهم" }).waitFor();
  await page.getByRole("button", { name: "Wort suchen", exact: true }).last().click();
  await dialog().getByRole("searchbox").fill("Quarkkeulchen");
  await dialog().getByRole("button", { name: /für später notieren/ }).click();
  await page.getByText("„Quarkkeulchen“ steht auf der Merkliste.").waitFor();
  await page.getByRole("link", { name: "Ansehen" }).click(); // öffnet die Merkliste der Sprache, in der gesucht wurde
  await page.getByText("Quarkkeulchen").first().waitFor();
  await page.goto(`${BASE}/chat/${conv}`);
  await page.locator(".msg-correction").waitFor();

  // Korrektur übernehmen, Sprache von Hand
  const mine = page.locator(".msg.mine", { hasText: "Ayer yo comer" });
  const more = async (msg, name) => {
    await details(msg);
    await page.locator(".msg-details").getByRole("button", { name }).click();
  };
  await more(mine, "Korrektur übernehmen");
  await page.locator(".msg.mine", { hasText: "Ayer comí paella" }).waitFor();
  check((await page.locator(".msg-correction").count()) === 0, `${n}: Korrektur übernommen`);
  const german = page.locator(".msg.mine", { hasText: "Ich habe es heute" });
  await more(german, "Ändern");
  await page.locator(".msg-langs").waitFor();
  await shot("7-sprache");
  await fits("Sprache wählen");
  await page.locator(".msg-langs button", { hasText: "Englisch" }).click();
  await page.waitForTimeout(500);
  await closeDetails();
  check(/Englisch/.test(await langOf(german)), `${n}: Sprache von Hand geändert`);
  await more(german, "Ändern");
  await page.locator(".msg-langs button", { hasText: "Automatisch" }).click();
  await closeDetails();

  // Ben korrigiert: kommt live an
  const last = (await call(`/conversations/${conv}/messages?limit=1`, ben.token, undefined, "GET"))[0];
  await call(`/messages/${last.id}/correction`, ben.token, { body: "من آب می‌خواهم" });
  await page.locator(".msg-correction ins").first().waitFor();
  check(true, `${n}: neue Korrektur erscheint live`);

  // Merkliste
  await page.goto(`${BASE}/vocab?tab=todo`);
  await page.getByText("Quarkkeulchen").first().waitFor();
  await page.waitForTimeout(400);
  await shot("8-merkliste");
  await fits("Merkliste");
  const small = await page.evaluate(() => [...document.querySelectorAll(".star-btn, .wr-action button, .dict-toolbar button")].filter((b) => b.offsetWidth && b.getBoundingClientRect().height < 41.5).map((b) => `${b.innerText || b.ariaLabel} ${Math.round(b.getBoundingClientRect().height)}`));
  check(small.length === 0, `${n}: Tippflächen Merkliste ${small.slice(0, 4).join(", ")}`);
  check((await page.locator(".content [role=tab]").count()) === 0, `${n}: Wortschatz ohne Reiter`);

  // Auswertung (nur eigene Nachrichten, je Sprache)
  await page.goto(`${BASE}/usage`);
  await page.getByRole("heading", { name: "Wörter im Gebrauch" }).waitFor();
  await page.waitForTimeout(1500);
  await shot("9-gebrauch");
  await fits("Gebrauch");
  const [esUse, faUse] = await Promise.all(["es", "fa"].map((l) => call(`/usage?lang=${l}&days=0`, anna.token, undefined, "GET")));
  const top = (u) => JSON.stringify(u.top);
  check(esUse.messages === 1 && /comer/.test(top(esUse)) && faUse.messages === 1 && /آب/.test(top(faUse)), `${n}: Auswertung je Sprache: ${esUse.messages}× Spanisch (comí → comer), ${faUse.messages}× Persisch`);

  // Mitteilungen
  await page.goto(`${BASE}/profile#push`);
  await page.locator("#push").waitFor();
  await page.locator("#push").scrollIntoViewIfNeeded();
  await page.waitForTimeout(400);
  await shot("10-mitteilungen");
  await fits("Mitteilungen");
  const boxes = await page.locator("#push input[type=checkbox]").evaluateAll((x) => x.map((i) => [i.closest("label").innerText.split("\n")[0], i.checked]));
  console.log(`       ${n}: Mitteilungen: ${boxes.map(([a, b]) => `${a} ${b ? "an" : "aus"}`).join(", ")}`);
  check(errors.length === 0, `${n}: keine JS-Fehler ${errors.slice(0, 3).join(" | ")}`);
  await ctx.close();
}
(async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  const jobs = VIEWPORTS.filter((v) => !process.env.VIEWPORT || v.name === process.env.VIEWPORT).map((v) => [v, v.name === "tablet" ? "dark" : "light"]);
  if (!process.env.VIEWPORT || process.env.VIEWPORT === "mobile") jobs.push([VIEWPORTS[0], "dark"]);
  await Promise.all(jobs.map(([v, s]) => run(browser, v, s).catch((e) => check(false, `${v.name}/${s}: ${e.message.split("\n").slice(0, 5).join(" / ")}`))));
  await browser.close();
  console.log(bad ? `${bad} Problem(e)` : "alles ok");
  process.exit(bad ? 1 : 0);
})();
