const { readFileSync } = require("node:fs");
const { join } = require("node:path");
// Hilfe für letters.cjs und draw-words.cjs: malt Zeichen mit der Maus nach den hinterlegten Strichen.
const files = { fa: ["letters", "forms", "digits"], ja: ["kana"] };
const load = (lang, f) => { try { return JSON.parse(readFileSync(join(__dirname, `../public/glyphs/${lang}/strokes/${f}.json`), "utf8")); } catch { return {}; } };
const strokes = Object.assign({}, ...Object.entries(files).flatMap(([lang, list]) => list.map((f) => load(lang, f))));

/** Malt ein Zeichen mit der Maus nach den hinterlegten Strichen. */
async function draw(page, char) {
  for (const d of strokes[char]) {
    const pts = await page.evaluate((d) => {
      const svg = document.querySelector(".sb-canvas");
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      path.setAttribute("d", d);
      svg.append(path);
      const m = svg.getScreenCTM();
      const len = path.getTotalLength();
      const out = Array.from({ length: 25 }, (_, i) => {
        const p = path.getPointAtLength((len * i) / 24).matrixTransform(m);
        return [p.x, p.y];
      });
      path.remove();
      return out;
    }, d);
    await page.mouse.move(...pts[0]);
    await page.mouse.down();
    for (const p of pts.slice(1)) await page.mouse.move(...p);
    await page.mouse.up();
    await page.waitForTimeout(60);
  }
}
module.exports = { strokes, draw };
