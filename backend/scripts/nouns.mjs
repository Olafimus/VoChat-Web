#!/usr/bin/env node
/**
 * Nomen für Artikel- und Lückentrainer (Deutsch):
 *   node backend/scripts/nouns.mjs   →  web/public/grammar/de/nouns.json
 * Quellen: reference/paths/de/*.json und data/seeds/themes.json (beide von scripts/content.mjs build), Formen aus
 * data/sources/noun-forms-de.json (Wiktionary, CC BY-SA 4.0, von scripts/noun-forms.mjs).
 * Einträge: { l, g, v, en, fa, pl?, akk?, dat?, gen?, x? } – akk/dat nur bei Abweichung vom Grundwort, gen fehlt, wenn
 * unbekannt; x = 1: Deklination unsicher, nur im Nominativ verwenden.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const backend = fileURLToPath(new URL("..", import.meta.url));
const json = (file) => JSON.parse(readFileSync(file, "utf8").replace(/^\ufeff/, ""));
const { nouns: known, skip } = json(join(backend, "data/sources/noun-forms-de.json"));
/**
 * Nomen, die nur wegen seltener oder veralteter Nebenbedeutungen als mehrdeutig gelten (das Mensch, der Tor): Im Kurs gilt das
 * übliche Genus. Nicht dabei: echte Doppelformen, bei denen zwei Antworten richtig wären (Laptop, See, Gehalt, Steuer, Joghurt).
 */
const USUAL = new Set(
  ("Mensch Alter Kaffee Butter Reis Orange Tee Zwiebel Euro Kilo Tag Morgen Mittag Viertel Flur Teller Messer Radio Foto Bus Post Taxi Mund " +
    "Koch Wetter Monat Grad Neffe Kunde Zelt Tor Stift App Luft Kompromiss Mangel Eimer Zimt Quark Kredit Panne Chor Rolle Link Update Export Lob " +
    "Modul Erkenntnis Drittel Bauteil Monopol Gläubiger Kraut").split(" "),
);
const omit = new Set(skip.filter((l) => !USUAL.has(l)));
/** Endungen maskuliner Nomen, die oft nach der n-Deklination gehen (der Student, den Studenten). */
const MAYBE_WEAK = /(e|ent|ant|ist|at|et|oge|graf|soph|nom|arch|herr|mensch)$/;

const found = new Map();
const dropped = new Set();
function add(lemma, gender, level, en, fa) {
  if (!/^\p{Lu}[\p{L}-]+$/u.test(lemma) || !["m", "f", "n"].includes(gender) || omit.has(lemma)) return;
  const old = found.get(lemma);
  if (!old) found.set(lemma, { l: lemma, g: gender, v: level ?? null, en: en ?? undefined, fa: fa ?? undefined });
  else if (old.g !== gender) dropped.add(lemma);
  else {
    old.v ??= level ?? null;
    old.en ??= en ?? undefined;
    old.fa ??= fa ?? undefined;
  }
}

const paths = join(backend, "reference/paths/de");
for (const file of existsSync(paths) ? readdirSync(paths).filter((f) => f.endsWith(".json")).sort() : []) {
  const { level, units } = json(join(paths, file));
  for (const w of units.flatMap((u) => u.words)) add(w.lemma, w.gender, level, w.gloss?.en, w.gloss?.fa);
}
const themes = join(backend, "data/seeds/themes.json");
for (const w of existsSync(themes) ? json(themes).flatMap((t) => t.words) : []) {
  if (w.de) add(w.de.lemma, w.de.gender, w.de.cefr, w.en?.lemma, w.fa?.lemma);
}

/** Formen eines Worts; bei unbekannten Zusammensetzungen die des längsten bekannten Grundworts („Austauschstudent“). */
function formsOf(lemma, gender) {
  if (Object.hasOwn(known, lemma)) return known[lemma].g === gender ? known[lemma] : null;
  for (let i = 1; i <= lemma.length - 3; i++) {
    const tail = lemma.slice(i);
    const head = tail[0].toUpperCase() + tail.slice(1);
    if (!Object.hasOwn(known, head) || known[head].g !== gender) continue;
    const prefix = lemma.slice(0, i);
    return Object.fromEntries(Object.entries(known[head]).map(([k, v]) => [k, k === "g" ? v : prefix + v.toLowerCase()]));
  }
  return null;
}

const out = [...found.values()]
  .filter((n) => !dropped.has(n.l))
  .sort((a, b) => a.l.localeCompare(b.l, "de"))
  .map((noun) => {
    const forms = USUAL.has(noun.l) ? null : formsOf(noun.l, noun.g);
    if (forms) {
      const { g, ...rest } = forms;
      return { ...noun, ...rest };
    }
    // Ohne Angaben: feminine Nomen bleiben in der Einzahl immer gleich.
    if (noun.g === "f") return { ...noun, gen: noun.l };
    if (noun.g === "m" && MAYBE_WEAK.test(noun.l.toLowerCase())) return { ...noun, x: 1 };
    return noun;
  });

const target = fileURLToPath(new URL("../../web/public/grammar/de/nouns.json", import.meta.url));
mkdirSync(join(target, ".."), { recursive: true });
writeFileSync(target, `{"source":"Formen: Deutsches Wiktionary, CC BY-SA 4.0","nouns":[\n${out.map((n) => JSON.stringify(n)).join(",\n")}\n]}\n`);
console.log(`web/public/grammar/de/nouns.json: ${out.length} Nomen`);
