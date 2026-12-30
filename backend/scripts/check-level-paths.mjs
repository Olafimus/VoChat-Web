// Prüft die Niveau-Pfade in reference/paths/<sprache>/*.json: Format, Dubletten über alle Stufen, Umfang, Schreibweise.
//   node scripts/check-level-paths.mjs fa
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const lang = process.argv[2] ?? "fa";
const dir = fileURLToPath(new URL(`../reference/paths/${lang}/`, import.meta.url));
const key = (s) => s.normalize("NFC").replace(/\u200c/g, "").replace(/[\u064B-\u0652\u0670]/g, "").trim();
const errors = [];
const seen = new Map();
for (const level of ["a1", "a2", "b1", "b2"]) {
  const file = `${dir}${level}.json`;
  if (!existsSync(file)) { console.log(level, "fehlt noch"); continue; }
  const d = JSON.parse(readFileSync(file, "utf8"));
  const ids = new Set();
  let n = 0;
  for (const u of d.units) {
    const at = `${level}/${u.id}`;
    if (!/^[a-z0-9-]+$/.test(u.id) || ids.has(u.id)) errors.push(`${at}: ID ungültig oder doppelt`);
    ids.add(u.id);
    if (!u.title || !u.description) errors.push(`${at}: Titel/Beschreibung fehlt`);
    if (!Array.isArray(u.grammar)) errors.push(`${at}: grammar fehlt`);
    if (u.words.length < 25 || u.words.length > 60) errors.push(`${at}: ${u.words.length} Wörter (25–60)`);
    if (u.sentences.length < 4) errors.push(`${at}: nur ${u.sentences.length} Sätze`);
    for (const s of u.sentences) {
      if (s.length !== 3 || s.some((x) => !x?.trim())) errors.push(`${at}: Satz unvollständig ${s[0]}`);
      if (/[يك]/.test(s[0]) || /(^|\s)ن?می\s/.test(s[0])) errors.push(`${at}: Schreibweise ${s[0]}`);
    }
    for (const raw of u.words) {
      n++;
      const p = raw.split("|");
      if (p.length !== 3 || p.some((x) => !x.trim())) { errors.push(`${at}: „${raw}“ nicht Lemma|Umschrift|Deutsch`); continue; }
      if (/[يك]/.test(p[0]) || /[؀-ۿ]/.test(p[1]) || /[؀-ۿ]/.test(p[2])) errors.push(`${at}: Schrift ${raw}`);
      if (p[2].length > 60) errors.push(`${at}: Bedeutung zu lang ${raw}`);
      const k = key(p[0]);
      if (seen.has(k)) errors.push(`${at}: ${p[0]} schon in ${seen.get(k)}`);
      seen.set(k, at);
    }
  }
  console.log(level, d.units.length, "Einheiten", n, "Wörter");
}
console.log(errors.length ? `${errors.length} Fehler\n${errors.slice(0, 60).join("\n")}` : "keine Fehler");
process.exit(errors.length ? 1 : 0);
