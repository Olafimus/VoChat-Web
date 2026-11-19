// Erzeugt geschätzte Niveau-Listen: fa.json (Häufigkeit, offen), de.nc.json (DAFlex), es.nc.json (ELELex B2/C1).
import fs from "node:fs";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

// Quell-Dateien (siehe docs/DICTIONARY_SOURCES.md): LEVEL_SOURCES=<Ordner> mit scouts/fa/kaikki-Persian.jsonl,
// scouts/fa/leipzig_pes_wikipedia_2021_1M-words.txt, scouts/fa/fa_50k.txt, nc/DAFlex.tsv, nc/ELELex.tsv
const SP = process.env.LEVEL_SOURCES ?? "data/cache/levels";
const OUT = fileURLToPath(new URL("../reference/levels", import.meta.url));
const write = (name, obj) => {
  fs.writeFileSync(`${OUT}/${name}`, JSON.stringify(obj, null, 1));
  console.log(name, obj.levels.map((l) => `${l.id}:${l.words.length}`).join(" "));
};
// Wiktionary-Verweise wie „(See the Usage Notes)“ sind keine Bedeutung.
const clean = (s) => s.replace(/\|/g, "/").replace(/\s*\((?:see|cf\.)[^)]*\)/gi, "").trim();
// CEFRLex enthält Tagger-Reste: Platzhalter (@card@), aufgelöste Verschmelzungen (an+die), Satzzeichen, einzelne Buchstaben.
// Mehrwortausdrücke sind mit „_“ verbunden.
const ONE_LETTER_WORDS = new Set(["a", "e", "o", "u", "y"]); // Spanisch
const lexWord = (raw) => {
  const w = raw.replace(/_/g, " ").trim();
  if (!/^\p{L}[\p{L}\p{M}' -]*$/u.test(w)) return null;
  if ([...w].length === 1 && !ONE_LETTER_WORDS.has(w)) return null;
  return w;
};

/* ---------- Persisch: Häufigkeit → Grundform → Stufen ---------- */
const norm = (s) =>
  s.replace(/ي/g, "ی").replace(/ى/g, "ی").replace(/ك/g, "ک").replace(/[\u064B-\u0652\u0670]/g, "").replace(/[\u200c\s]/g, "").trim();
const ARABIC = /^[\u0600-\u06FF\u200c ]+$/;
const KEEP_POS = new Set(["noun", "verb", "adj", "adv", "pron", "prep", "conj", "num", "intj", "particle", "det", "classifier"]);
const lemmas = new Map(); // key -> { word, pos, gloss }
const formToLemma = new Map();
await new Promise((done) => {
  const rl = readline.createInterface({ input: fs.createReadStream(`${SP}/scouts/fa/kaikki-Persian.jsonl`) });
  rl.on("line", (line) => {
    const j = JSON.parse(line);
    if (!KEEP_POS.has(j.pos) || !ARABIC.test(j.word)) return;
    const senses = j.senses ?? [];
    if (senses.length && senses.every((s) => s.form_of || s.alt_of)) return; // nur Form-Einträge
    const cats = JSON.stringify(senses.map((s) => s.categories ?? [])) + JSON.stringify(j.categories ?? []);
    if (/Judeo-Persian|Classical Persian|archaic|obsolete/i.test(cats) && !/Iranian Persian/.test(cats)) return;
    const key = norm(j.word);
    if (!key) return;
    const gloss = senses.flatMap((s) => s.glosses ?? []).slice(0, 2).join("; ");
    if (!lemmas.has(key)) lemmas.set(key, { word: j.word.trim(), pos: j.pos, gloss });
    if (!formToLemma.has(key)) formToLemma.set(key, key);
    for (const f of j.forms ?? []) {
      const tags = f.tags ?? [];
      if (tags.some((t) => ["romanization", "Cyrillic", "table-tags", "inflection-template"].includes(t))) continue;
      for (const variant of String(f.form).replace(/\([^)]*\)/g, "").split("،")) {
        const k = norm(variant.replace(/\^△/g, ""));
        if (k && ARABIC.test(variant.trim()) && !formToLemma.has(k)) formToLemma.set(k, key);
      }
    }
  });
  rl.on("close", done);
});

const score = new Map();
const addList = (counts, weight) => {
  const total = counts.reduce((n, [, c]) => n + c, 0);
  for (const [w, c] of counts) {
    const lemma = formToLemma.get(norm(w));
    if (!lemma) continue;
    score.set(lemma, (score.get(lemma) ?? 0) + (weight * c * 1e6) / total);
  }
};
const leipzig = fs
  .readFileSync(`${SP}/scouts/fa/leipzig_pes_wikipedia_2021_1M-words.txt`, "utf8")
  .split(/\r?\n/)
  .map((l) => l.split("\t"))
  .filter((r) => r.length >= 3)
  .map((r) => [r[1], Number(r[2])]);
const subtitles = fs
  .readFileSync(`${SP}/scouts/fa/fa_50k.txt`, "utf8")
  .split(/\r?\n/)
  .map((l) => l.trim().split(" "))
  .filter((r) => r.length === 2)
  .map((r) => [r[0], Number(r[1])]);
addList(leipzig, 0.4); // geschrieben (Wikipedia)
addList(subtitles, 0.6); // gesprochen (Untertitel) – für Lernende wichtiger
const ranked = [...score.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => lemmas.get(k)).filter(Boolean);
const BANDS = [
  ["cefr-a1", "Niveau A1 (geschätzt)", 500],
  ["cefr-a2", "Niveau A2 (geschätzt)", 700],
  ["cefr-b1", "Niveau B1 (geschätzt)", 1300],
  ["cefr-b2", "Niveau B2 (geschätzt)", 1500],
];
let at = 0;
write("fa.json", {
  source:
    "Geschätzt nach Häufigkeit: Leipzig Corpora Collection pes_wikipedia_2021_1M (CC BY 4.0; Goldhahn, Eckart, Quasthoff 2012) und FrequencyWords fa_50k/OpenSubtitles 2018 (hermitdave, CC BY-SA 4.0); Wortformen über Wiktionary-Daten von kaikki.org/wiktextract (CC BY-SA 4.0) auf Grundformen zurückgeführt. Keine offizielle Einstufung.",
  estimated: true,
  glossLang: "en",
  levels: BANDS.map(([id, label, n]) => {
    const words = ranked.slice(at, at + n).map((l) => `${l.word}||${clean(l.gloss)}`);
    at += n;
    return { id, label, words };
  }),
});

/* ---------- CEFRLex (CC BY-NC-SA 4.0): DAFlex (Deutsch), ELELex (Spanisch) ---------- */
function cefrlex(file, levels, skipTag) {
  const rows = fs.readFileSync(file, "utf8").trim().split(/\r?\n/).map((l) => l.split("\t").map((x) => x.replace(/^"|"$/g, "")));
  const h = rows[0];
  const fi = levels.map((l) => h.indexOf(`level_freq@${l}`));
  const di = levels.map((l) => h.indexOf(`nb_doc@${l}`));
  const best = new Map(); // Wort -> früheste Stufe (über alle Wortarten)
  for (const r of rows.slice(1)) {
    r[0] = lexWord(r[0] ?? "");
    if (skipTag.test(r[1]) || !r[0]) continue;
    // Stufe = erste Stufe, in der das Wort in mindestens 3 Texten vorkommt (CEFRLex-Konvention, gegen Zufallstreffer)
    const i = levels.findIndex((_, k) => Number(r[fi[k]]) > 0 && Number(r[di[k]]) >= 3);
    if (i < 0) continue;
    const prev = best.get(r[0]);
    if (prev === undefined || i < prev) best.set(r[0], i);
  }
  return levels.map((l, i) => ({ level: l, words: [...best].filter(([, x]) => x === i).map(([w]) => w) }));
}
const de = cefrlex(`${SP}/nc/DAFlex.tsv`, ["a1", "a2", "b1", "b2", "c1", "c2"], /^(NE|\$|CARD|XY|FM|ITJ|TRUNC)/);
write("de.nc.json", {
  source:
    "DAFlex (CEFRLex, UCLouvain CENTAL; Pintard & François 2020), CC BY-NC-SA 4.0 – nur nicht-kommerziell. Stufe = erste Stufe, in der das Wort in Lehrmaterialien in mindestens 3 Texten vorkommt.",
  nonCommercial: true,
  levels: de.map(({ level, words }) => ({ id: `cefr-${level}`, label: `Niveau ${level.toUpperCase()}`, words: words.map((w) => `${w}||`) })),
});
const openEs = new Set(JSON.parse(fs.readFileSync(`${OUT}/es.json`, "utf8")).levels.flatMap((l) => l.words.map((w) => w.split("|")[0])));
const es = cefrlex(`${SP}/nc/ELELex.tsv`, ["a1", "a2", "b1", "b2", "c1"], /^(NP|F|Z|W|I)/);
write("es.nc.json", {
  source:
    "ELELex (CEFRLex, UCLouvain CENTAL; François et al. 2016), CC BY-NC-SA 4.0 – nur nicht-kommerziell. Ergänzt B2 und C1; Wörter aus der offenen A1–B1-Liste sind ausgenommen.",
  nonCommercial: true,
  levels: es
    .filter(({ level }) => level === "b2" || level === "c1")
    .map(({ level, words }) => ({ id: `cefr-${level}`, label: `Niveau ${level.toUpperCase()}`, words: words.filter((w) => !openEs.has(w)).map((w) => `${w}||`) })),
});
