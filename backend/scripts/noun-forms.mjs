#!/usr/bin/env node
/**
 * Deklinationsformen deutscher Nomen für die Grammatik-Trainer, kompakt aus einem Wiktionary-Auszug (JSONL:
 * { word, pos, rank, level, tags, forms: [{ form, tags, raw_tags }] } je Zeile):
 *   node backend/scripts/noun-forms.mjs <de-wikt.jsonl>   →  backend/data/sources/noun-forms-de.json
 * Ins Ergebnis kommen Nomen mit rank <= 30000 oder Niveau. Weggelassen (unter `skip`) werden Nomen mit mehreren
 * Genera (der/die See) und substantivierte Adjektive (der/ein Angestellte/r).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const source = process.argv[2];
if (!source) throw new Error("Aufruf: noun-forms.mjs <de-wikt.jsonl>");
const target = fileURLToPath(new URL("../data/sources/noun-forms-de.json", import.meta.url));
const GENDER = { masculine: "m", feminine: "f", neuter: "n" };

const words = new Map();
for (const line of readFileSync(source, "utf8").split("\n")) {
  if (!line.trim()) continue;
  const d = JSON.parse(line);
  if (d.pos !== "noun" || !((d.rank ?? Infinity) <= 30000 || d.level)) continue;
  if (!words.has(d.word)) words.set(d.word, []);
  words.get(d.word).push(d);
}

/** Formen eines Falls in der Einzahl/Mehrzahl ohne Artikel und Varianten mit Sonderzeichen. */
const forms = (entries, kase, number) => [
  ...new Set(
    entries.flatMap((e) => e.forms ?? []).filter((f) => f.tags?.includes(kase) && f.tags.includes(number) && /^\p{L}[\p{L}-]*$/u.test(f.form)).map((f) => f.form),
  ),
];
const syllables = (word) => word.match(/[aeiouyäöü]+/gi)?.length ?? 0;

function genitive(lemma, list) {
  const weak = list.find((f) => f === `${lemma}ns` || f === `${lemma}ens`) ?? list.find((f) => f === `${lemma}n` || f === `${lemma}en`);
  if (weak) return weak;
  const long = list.find((f) => f === `${lemma}es`);
  const short = list.find((f) => f === `${lemma}s`);
  return (syllables(lemma) < 2 ? (long ?? short) : (short ?? long)) ?? list[0];
}

const nouns = {};
const skip = [];
for (const [word, entries] of [...words].sort((a, b) => a[0].localeCompare(b[0], "de"))) {
  const genders = new Set(entries.flatMap((e) => (e.tags ?? []).map((t) => GENDER[t]).filter(Boolean)));
  if (!genders.size) continue;
  const adjectival = entries.some((e) => (e.forms ?? []).some((f) => (f.raw_tags ?? []).some((t) => t.includes("Deklination"))));
  if (genders.size > 1 || adjectival) {
    skip.push(word);
    continue;
  }
  const out = { g: [...genders][0] };
  // Die Grundform gewinnt, wenn mehrere erlaubt sind („dem Tisch“ statt „dem Tische“).
  for (const [key, kase] of [["akk", "accusative"], ["dat", "dative"]]) {
    const list = forms(entries, kase, "singular");
    if (list.length && !list.includes(word)) out[key] = list[0];
  }
  const gen = forms(entries, "genitive", "singular");
  if (gen.length) out.gen = genitive(word, gen);
  const plural = forms(entries, "nominative", "plural");
  if (plural.length) out.pl = plural[0];
  nouns[word] = out;
}

const rows = Object.entries(nouns).map(([w, v]) => `${JSON.stringify(w)}:${JSON.stringify(v)}`);
writeFileSync(
  target,
  `{"source":"Deutsches Wiktionary (https://de.wiktionary.org)","license":"CC BY-SA 4.0","skip":${JSON.stringify(skip)},\n"nouns":{\n${rows.join(",\n")}\n}}\n`,
);
console.log(`${target}: ${rows.length} Nomen, ${skip.length} ausgelassen`);
