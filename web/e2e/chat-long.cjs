const { chromium } = require("playwright");
const { execFileSync } = require("node:child_process");
const path = require("node:path");
// Sehr langer Chat (COUNT Nachrichten, Vorgabe 30000) auf zwei Geräten eines Kontos: Öffnen, Scrollen mit dem Mausrad (Bildrate,
// Ruckler, leere Flächen), bis zum Anfang und zurück, alles auf dem Gerät gespeichert, offline, verpasste Änderungen, Sprung zu alten Zitaten.
// Braucht den Produktions-Build (Service Worker): npm run build -w web && npx vite preview --port 41740 (im Ordner web)
const BASE = process.env.BASE_URL || "http://localhost:41740";
const API = process.env.API_URL || "http://localhost:41787";
const SHOTS = process.env.SHOTS_DIR || "e2e-shots";
const COUNT = Number(process.env.COUNT || 30000);
const root = path.resolve(__dirname, "../..");
const problems = [];
const check = (ok, text) => {
  console.log(`${ok ? "ok    " : "FEHLER"} ${text}`);
  if (!ok) problems.push(text);
};
const call = async (p, token, body, method = "POST") => {
  const r = await fetch(API + p, { method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${method} ${p}: ${r.status} ${await r.text()}`);
  return r.json();
};
const register = (email, name) => call("/auth/register", null, { email, password: "geheimes-passwort", name, nativeLang: "de" });
async function login(page, email) {
  await page.goto(BASE + "/profile", { waitUntil: "load" });
  const konto = page.locator("section.card");
  await konto.getByLabel("E-Mail").fill(email);
  await konto.getByLabel(/Passwort/).fill("geheimes-passwort");
  await konto.locator("button.primary").click();
  await page.getByText(/Angemeldet als/).waitFor({ timeout: 20000 });
}
/** Stand im Gerätespeicher: Anzahl, Lücken gegenüber dem Server, vollständig bis zum Anfang? */
const stored = (page, conv) =>
  page.evaluate(
    (id) =>
      new Promise((yes, no) => {
        const r = indexedDB.open("vochat-chat-history");
        r.onerror = () => no(r.error);
        r.onsuccess = () => {
          const tx = r.result.transaction(["messages", "sync"]);
          const n = tx.objectStore("messages").index("order").count(IDBKeyRange.bound([id, 0], [id, Infinity]));
          const s = tx.objectStore("sync").get(id);
          tx.oncomplete = () => (r.result.close(), yes({ count: n.result, complete: !!s.result?.complete }));
        };
      }),
    conv,
  );
async function until(fn, ms, step = 250) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v || Date.now() > end) return v;
    await new Promise((r) => setTimeout(r, step));
  }
}
/** Je Bild: Zeit, Verschiebung der sichtbaren Nachrichten, Größe unbedeckter Flächen. */
const record = (page) =>
  page.evaluate(() => {
    const el = document.querySelector(".chat-scroll");
    const box = el.getBoundingClientRect();
    const log = (window.__log = { frames: [], back: [], gaps: 0, moved: 0, rows: 0, run: true });
    let last = performance.now();
    let before = new Map();
    const tick = (now) => {
      log.frames.push(now - last);
      last = now;
      const tops = new Map();
      let from = Infinity;
      let to = -Infinity;
      const rows = el.querySelectorAll(".chat-row");
      log.rows = Math.max(log.rows, rows.length);
      for (const row of rows) {
        const r = row.getBoundingClientRect();
        if (r.bottom < box.top || r.top > box.bottom) continue;
        from = Math.min(from, r.top);
        to = Math.max(to, r.bottom);
        const id = row.querySelector("[data-id]")?.dataset.id;
        if (id) tops.set(id, r.top);
      }
      if (from > box.top + 60 || to < box.bottom - 60) log.gaps++;
      const deltas = [...tops].filter(([k]) => before.has(k)).map(([k, v]) => v - before.get(k)).sort((a, b) => a - b);
      if (deltas.length) {
        const d = deltas[deltas.length >> 1];
        log.moved += d;
        if (d < -4) log.back.push(Math.round(d)); // hochscrollen: Inhalt darf nie nach oben springen (3 px: Abstand ändert sich, wenn die Vorgängerin dazukommt)
      }
      before = tops;
      if (log.run) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
const result = (page) =>
  page.evaluate(() => {
    const { frames, ...l } = window.__log;
    l.run = window.__log.run = false;
    const s = frames.slice(2).sort((a, b) => a - b);
    return { ...l, fps: Math.round((1000 * s.length) / s.reduce((a, b) => a + b, 0)), p95: Math.round(s[Math.floor(s.length * 0.95)]), long: s.filter((f) => f > 50).length, n: s.length, max: Math.round(s[s.length - 1]) };
  });
const heap = async (page) => {
  const c = await page.context().newCDPSession(page);
  await c.send("HeapProfiler.collectGarbage");
  const { usedSize } = await c.send("Runtime.getHeapUsage");
  return Math.round(usedSize / 1e6);
};

(async () => {
  const stamp = Date.now();
  const anna = await register(`lang-a${stamp}@example.com`, "Anna");
  const ben = await register(`lang-b${stamp}@example.com`, "Ben");
  const mail = `lang-a${stamp}@example.com`;
  const { conversationId: conv } = JSON.parse(execFileSync("npm", ["run", "-s", "seed:chat", "-w", "backend", "--", "--a", mail, "--b", `lang-b${stamp}@example.com`, "--count", String(COUNT)], { cwd: root, shell: true }).toString().trim().split("\n").pop());
  const [oldest] = await call(`/conversations/${conv}/messages?after=0&limit=1`, anna.token, undefined, "GET");
  const browser = await chromium.launch({ channel: "chrome" });
  const errors = [];
  const device = async (name, opts, slow) => {
    const ctx = await browser.newContext({ locale: "de-DE", ...opts });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(`${name}: ${e.message.slice(0, 200)}`));
    if (slow) await (await ctx.newCDPSession(p)).send("Emulation.setCPUThrottlingRate", { rate: slow });
    await login(p, mail);
    return { name, ctx, p };
  };
  const laptop = await device("Laptop", { viewport: { width: 1280, height: 800 } });
  const handy = await device("Handy (4x gebremst)", { viewport: { width: 375, height: 812 }, hasTouch: true }, 4);

  const open = async ({ name, p }, label) => {
    const at = Date.now();
    await p.goto(`${BASE}/chat/${conv}`, { waitUntil: "commit" });
    await p.locator(".msg .bubble").last().waitFor({ timeout: 20000 });
    const ms = Date.now() - at;
    await p.waitForTimeout(500);
    const s = await p.evaluate(() => {
      const el = document.querySelector(".chat-scroll");
      return { rows: document.querySelectorAll(".chat-row").length, end: el.scrollHeight - el.scrollTop - el.clientHeight };
    });
    check(ms < 6000 && s.rows < 60 && Math.abs(s.end) < 4, `${name}: ${label} in ${ms} ms, ${s.rows} Zeilen im DOM, ${Math.round(s.end)} px vom Ende`);
  };

  // Handy mit Finger: keine Tastatur beim Öffnen, Ende direkt über der Eingabe, nur durch Wischen bis zum ersten Eintrag
  {
    const mailC = `lang-c${stamp}@example.com`;
    const cara = await register(mailC, "Cara");
    const dan = await register(`lang-d${stamp}@example.com`, "Dan");
    const { conversationId: small } = JSON.parse(execFileSync("npm", ["run", "-s", "seed:chat", "-w", "backend", "--", "--a", mailC, "--b", `lang-d${stamp}@example.com`, "--count", "400"], { cwd: root, shell: true }).toString().trim().split("\n").pop());
    const long = Array.from({ length: 12 }, (_, i) => `Ayer yo comer paella con mis amigos en la playa ${i}.`).join(" ");
    const sent = await call(`/conversations/${small}/messages`, cara.token, { body: long, clientId: `lang-${stamp}` });
    await call(`/messages/${sent.id}/correction`, dan.token, { body: long.replaceAll("yo comer", "comí") });
    const ctx = await browser.newContext({ locale: "de-DE", viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errors.push(`Finger: ${e.message.slice(0, 200)}`));
    const cdp = await ctx.newCDPSession(p);
    await login(p, mailC);
    await p.goto(`${BASE}/chat/${small}`);
    await p.locator(".msg-correction").waitFor({ timeout: 20000 });
    await p.waitForTimeout(800);
    check(await p.evaluate(() => document.activeElement?.tagName !== "TEXTAREA"), "Finger: beim Öffnen hat die Eingabe keinen Fokus (keine Tastatur)");
    const gap = () =>
      p.evaluate(() => Math.round(document.querySelector(".composer-wrap").getBoundingClientRect().top - [...document.querySelectorAll(".msg")].at(-1).getBoundingClientRect().bottom));
    const toStart = async (label) => {
      const box = await p.locator(".chat-scroll").boundingBox();
      const end = Date.now() + 60000;
      let reached = false;
      while (!reached && Date.now() < end) {
        // Oben auf dem Hinweis ansetzen: Auch dort muss der Verlauf mitgehen. (synthesizeScrollGesture bewegt hier nichts.)
        const x = Math.round(box.x + box.width / 3);
        const touch = (type, y) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x, y: Math.round(box.y + y) }] });
        await touch("touchStart", 20);
        for (let y = 60; y < box.height - 20; y += 60) await touch("touchMove", y);
        await touch("touchEnd");
        reached = await p.evaluate(() => !!document.querySelector(".chat-start") && document.querySelector(".chat-scroll").scrollTop < 4);
      }
      check(reached, `Finger: ${label} nur durch Wischen bis „Anfang des Chats“`);
      await p.locator(".jump-latest").click();
      await p.waitForTimeout(800);
    };
    const near = async (label) => {
      const d = await gap();
      check(d >= -2 && d < 30, `Finger: ${label}: ${d} px zwischen letzter Nachricht und Eingabe`);
    };
    await near("geöffnet, lange korrigierte Nachricht");
    await toStart("nach dem Öffnen");
    await p.setViewportSize({ width: 375, height: 430 }); // wie mit offener Tastatur
    await p.waitForTimeout(600);
    await near("kleines Fenster");
    await toStart("im kleinen Fenster");
    await p.setViewportSize({ width: 375, height: 740 });
    await p.getByLabel("Nachricht schreiben").fill("Hasta luego");
    await p.getByRole("button", { name: "Senden", exact: true }).click();
    await p.getByText("Hasta luego").waitFor();
    await p.waitForTimeout(600);
    await near("direkt nach dem Senden");
    await toStart("nach dem Senden");
    await ctx.close();
  }
  for (const d of [laptop, handy]) await open(d, "geöffnet");

  // Mausrad nach oben, während im Hintergrund der Verlauf geladen wird
  for (const { name, p } of [laptop, handy]) {
    const box = await p.locator(".chat-scroll").boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    const number = () => p.locator(".msg-text").first().innerText().then((x) => Number(x.match(/#(\d+)/)?.[1]));
    const from = await number();
    await record(p);
    const end = Date.now() + 7000;
    while (Date.now() < end) {
      await p.mouse.wheel(0, -700);
      await p.waitForTimeout(60);
    }
    await p.waitForTimeout(400);
    const r = await result(p);
    check(r.back.length === 0 && r.gaps <= 2 && r.rows < 70, `${name}: ${from - (await number())} Nachrichten hoch, ${r.fps} Bilder/s, p95 ${r.p95} ms, ${r.long}/${r.n} über 50 ms (max ${r.max}), Sprünge ${JSON.stringify(r.back.slice(0, 6))}, leere Bilder ${r.gaps}, höchstens ${r.rows} Zeilen`);
  }
  await laptop.p.screenshot({ path: `${SHOTS}/long-laptop.png` });
  await handy.p.screenshot({ path: `${SHOTS}/long-handy.png` });

  // Der ganze Verlauf kommt aufs Gerät
  for (const { name, p } of [laptop, handy]) {
    const at = Date.now();
    const s = await until(async () => ((x) => x.complete && x)(await stored(p, conv)), 90000);
    check(s && s.count === COUNT, `${name}: ganzer Verlauf gespeichert (${s ? s.count : JSON.stringify(await stored(p, conv))} von ${COUNT}, nach weiteren ${Date.now() - at} ms)`);
  }

  // Laptop: bis zum Anfang, alles aus dem Gerätespeicher, und per Knopf zurück
  const top = await laptop.p.evaluate(async () => {
    const el = document.querySelector(".chat-scroll");
    const at = performance.now();
    while (!document.querySelector(".chat-start") && performance.now() - at < 60000) {
      el.scrollTop = 0;
      await new Promise((r) => requestAnimationFrame(r));
    }
    el.scrollTop = 0;
    await new Promise((r) => setTimeout(r, 300));
    return { ok: !!document.querySelector(".chat-start"), ms: Math.round(performance.now() - at), rows: document.querySelectorAll(".chat-row").length, first: document.querySelector(".msg-text")?.textContent.trim().slice(-4) };
  });
  check(top.ok && / ?#0$/.test(top.first), `Anfang erreicht in ${top.ms} ms, erste Nachricht „${top.first}“, ${top.rows} Zeilen im DOM, ${await heap(laptop.p)} MB Speicher`);
  await record(laptop.p);
  for (let i = 0; i < 90; i++) {
    await laptop.p.mouse.wheel(0, 700);
    await laptop.p.waitForTimeout(50);
  }
  const numbers = (await laptop.p.locator(".msg-text").allInnerTexts()).map((x) => Number(x.match(/#(\d+)/)?.[1]));
  const down = await result(laptop.p);
  check(down.gaps <= 2 && numbers[0] > 400 && numbers.every((n, i) => i === 0 || n === numbers[i - 1] + 1), `vom Anfang nach unten bis Nachricht ${numbers[0]}, lückenlos: ${down.fps} Bilder/s, p95 ${down.p95} ms, ${down.long}/${down.n} über 50 ms, leere Bilder ${down.gaps}`);
  await laptop.p.getByRole("button", { name: "Zum Ende des Chats" }).click();
  await laptop.p.waitForTimeout(700);
  const last = await laptop.p.locator(".msg-text").last().innerText();
  const gap = await laptop.p.evaluate(() => ((el) => el.scrollHeight - el.scrollTop - el.clientHeight)(document.querySelector(".chat-scroll")));
  check(last.trim().endsWith(`#${COUNT - 1}`) && Math.abs(gap) < 4, `Knopf „Zum Ende“: letzte Nachricht „…${last.trim().slice(-7)}“, ${Math.round(gap)} px vom Ende`);
  const sent = Date.now();
  await laptop.p.getByLabel("Nachricht schreiben").fill("Hola desde el portátil");
  await laptop.p.keyboard.press("Enter");
  await laptop.p.getByText("Hola desde el portátil").waitFor();
  console.log(`       eigene Nachricht im voll geladenen Chat sichtbar nach ${Date.now() - sent} ms`);
  check(await until(async () => (await handy.p.locator(".jump-latest").count()) > 0, 5000), "Handy, weiter oben im Verlauf: Hinweis auf Neues statt Sprung");

  // Handy offline: inzwischen schreibt Ben, korrigiert und löscht Altes
  await handy.ctx.setOffline(true);
  await open(handy, "offline geöffnet");
  const at = oldest.id + 101 + ((oldest.id + 101) % 2 === oldest.id % 2 ? 1 : 0); // eine alte Nachricht von Anna
  const old = (await call(`/conversations/${conv}/messages?ids=${at},${at + 1}`, ben.token, undefined, "GET")).map((m) => m);
  const annas = old.find((m) => m.authorId === anna.user.id);
  const bens = old.find((m) => m.authorId === ben.user.id);
  await call(`/messages/${annas.id}/correction`, ben.token, { body: "Texto corregido mientras estabas sin conexión" });
  await call(`/messages/${bens.id}`, ben.token, undefined, "DELETE");
  for (let i = 0; i < 25; i++) await call(`/conversations/${conv}/messages`, ben.token, { body: `Nachgeholt ${i}`, clientId: `nachgeholt-${stamp}-${i}` });
  await call(`/conversations/${conv}/messages`, ben.token, { body: "¿Te acuerdas?", replyTo: annas.id, clientId: `zitat-${stamp}` });
  await handy.ctx.setOffline(false);
  await handy.p.getByText("¿Te acuerdas?").waitFor({ timeout: 20000 });
  const one = (id) =>
    handy.p.evaluate(
      (x) =>
        new Promise((yes) => {
          const r = indexedDB.open("vochat-chat-history");
          r.onsuccess = () => {
            const q = r.result.transaction("messages").objectStore("messages").get(x);
            q.onsuccess = () => (r.result.close(), yes(q.result && { deleted: q.result.deleted, correction: q.result.correction?.body, body: q.result.body }));
          };
        }),
      `m${id}`,
    );
  check(await until(async () => (await one(annas.id))?.correction?.startsWith("Texto corregido") && (await one(bens.id))?.deleted, 10000), "wieder online: Korrektur und Löschung alter Nachrichten nachgeholt");
  const total = COUNT + 1 + 26;
  check(await until(async () => (await stored(handy.p, conv)).count === total, 5000), `Handy hat alle ${total} Nachrichten (${(await stored(handy.p, conv)).count})`);
  await until(async () => (await handy.p.evaluate(() => ((el) => el.scrollHeight - el.scrollTop - el.clientHeight)(document.querySelector(".chat-scroll")))) < 4, 3000);
  const quote = handy.p.locator(".reply-quote").last();
  const jumpAt = Date.now();
  await quote.click();
  const target = handy.p.locator(`[data-id="${annas.id}"]`);
  await target.waitFor({ timeout: 20000 });
  await handy.p.waitForTimeout(700);
  const seen = await target.boundingBox();
  check(seen && seen.y > 40 && seen.y < 760, `Sprung zur zitierten Nachricht vom Anfang des Chats nach ${Date.now() - jumpAt - 700} ms, bei y=${seen && Math.round(seen.y)}`);
  await handy.p.screenshot({ path: `${SHOTS}/long-handy-zitat.png` });
  check(errors.length === 0, `keine JS-Fehler ${errors.slice(0, 3).join(" | ")}`);
  await browser.close();
  console.log(problems.length ? `${problems.length} Problem(e)` : "alles ok");
  process.exit(problems.length ? 1 : 0);
})().catch((e) => {
  console.error("FEHLER", e.message.split("\n").slice(0, 6).join(" / "));
  process.exit(1);
});
