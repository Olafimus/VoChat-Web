#!/usr/bin/env node
/**
 * Inhalte prüfen und bauen (Format: backend/content/README.md).
 *   node backend/scripts/content.mjs plan <lang> [stufe]   Plan prüfen (doppelte, fehlende, zu große Einheiten)
 *   node backend/scripts/content.mjs unit <lang> <stufe> <id>   Wörter einer Einheit aus dem Plan zeigen
 *   node backend/scripts/content.mjs units <lang> <stufe> <von> <bis>
 *   node backend/scripts/content.mjs check [pfad …]        alles oder einzelne Dateien/Ordner prüfen
 *   node backend/scripts/content.mjs build                 reference/paths/<lang>/<stufe>.json und data/seeds/themes.json schreiben
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const backend = fileURLToPath(new URL("..", import.meta.url));
const content = join(backend, "content");
export const LEVELS = { de: ["a1", "a2", "b1", "b2", "c1", "c2"], ja: ["n5", "n4", "n3", "n2", "n1"] };
const CEFR_OF = { n5: "A1", n4: "A2", n3: "B1", n2: "B2", n1: "C1" };
const POS = {
  m: "noun", f: "noun", n: "noun", pl: "noun", noun: "noun", verb: "verb", adj: "adjective", adv: "adverb", pron: "pronoun", det: "determiner",
  prep: "preposition", conj: "conjunction", part: "particle", num: "numeral", intj: "interjection", aux: "auxiliary", expr: "expression",
  name: "proper noun", suffix: "suffix", prefix: "prefix", counter: "counter",
};
const GENDER = { m: "m", f: "f", n: "n" };
const GROUPS = ["grundlagen", "haushalt", "essen", "reisen", "hobbys", "alltag", "arbeit", "gesundheit", "gesellschaft", "natur", "kultur", "gefuehle"];
const FA = /[\u0600-\u06ff]/;
const JA = /[\u3040-\u30ff\u3400-\u9fff々ー]/;
const KANA = /^[\u3040-\u30ffー・〜~\s、]+$/;
const read = (file) => readFileSync(file, "utf8").replace(/^\ufeff/, "").replace(/\r/g, "");
const split = (line) => line.split("|").map((f) => f.trim());
const blank = (v) => (v === "-" || v === "" ? undefined : v);
const key = (lemma) => lemma.trim().toLowerCase();

export function readPlan(lang, level) {
  const file = join(content, lang, "plan", `${level}.txt`);
  if (!existsSync(file)) return [];
  const units = [];
  for (const line of read(file).split("\n")) {
    const head = /^##\s*([^|]+)\|\s*(.+)$/.exec(line);
    if (head) units.push({ id: head[1].trim(), title: head[2].trim(), words: [] });
    else if (line.trim() && !line.startsWith("#") && units.length) units.at(-1).words.push(...line.split(/[;；]/).map((w) => w.trim()).filter(Boolean));
  }
  return units;
}

function checkPlan(lang, only) {
  const problems = [];
  const seen = new Map();
  for (const level of LEVELS[lang]) {
    const units = readPlan(lang, level);
    if (!units.length) continue;
    const ids = new Set();
    let count = 0;
    for (const u of units) {
      const at = `${level}/${u.id}`;
      if (!/^[a-z0-9-]+$/.test(u.id)) problems.push(`${at}: ID nur a–z, 0–9, Bindestrich`);
      if (ids.has(u.id)) problems.push(`${at}: ID doppelt`);
      ids.add(u.id);
      if (u.words.length < 25 || u.words.length > 55) problems.push(`${at}: ${u.words.length} Wörter (25–55)`);
      count += u.words.length;
      for (const w of u.words) {
        // Groß- und Kleinschreibung unterscheidet im Deutschen Wörter (Essen/essen).
        const k = lang === "de" ? w : key(w);
        if (seen.has(k) && (!only || at.startsWith(only) || seen.get(k).startsWith(only))) problems.push(`„${w}“ doppelt: ${seen.get(k)} und ${at}`);
        else if (!seen.has(k)) seen.set(k, at);
      }
    }
    if (lang === "ja" && (!only || only === level)) {
      const list = JSON.parse(read(join(backend, "reference/levels/ja.json"))).levels.find((l) => l.id === `jlpt-${level}`);
      // Veraltete Schreibungen der Liste ersetzt der Kurs (content/ja/schreibung.json).
      const { ersatz } = JSON.parse(read(join(content, "ja/schreibung.json")));
      const want = new Set(list.words.map((w) => w.split("|")[0]).map((w) => (w in ersatz ? ersatz[w] : w)).filter(Boolean).map(key));
      const have = new Set(units.flatMap((u) => u.words.map(key)));
      const missing = [...want].filter((w) => !have.has(w) && !seen.has(w));
      const extra = [...have].filter((w) => !want.has(w));
      // Die N1-Liste ist lang und unsauber; dort wählt der Plan den brauchbaren Kern aus.
      if (missing.length && level !== "n1") problems.push(`${level}: ${missing.length} Wörter der Niveauliste fehlen: ${missing.join("; ")}`);
      if (extra.length) console.log(`Hinweis ${level}: nicht in der Niveauliste: ${extra.join("; ")}`);
    }
    if (!only || only === level) console.log(`${lang} ${level}: ${units.length} Einheiten, ${count} Wörter`);
  }
  return problems;
}

function parse(file) {
  const out = { meta: {}, sections: {} };
  let section = null;
  read(file).split("\n").forEach((line, i) => {
    if (!line.trim() || line.startsWith("#")) return;
    const s = /^==\s*(\w+)/.exec(line);
    if (s) return void (out.sections[(section = s[1])] = []);
    if (section) return void out.sections[section].push({ n: i + 1, f: split(line) });
    const m = /^(\w+):\s*(.*)$/.exec(line);
    if (m) out.meta[m[1]] = m[2].trim();
  });
  return out;
}

/** Mehrere Bedeutungen trennt überall „, “ – auch im Persischen, damit Abgleich und Antwortprüfung sie finden. Klammern bleiben. */
const glosses = (fa) => fa.replace(/،(?![^()]*\))/g, ",");

const local = (value) => {
  const [de, en, fa] = split(value ?? "");
  return { de, en, fa };
};

function checkLocal(meta, name, err) {
  const { de, en, fa } = local(meta[name]);
  if (!de || !en || !fa) err(`${name}: Deutsch | Englisch | Persisch nötig`);
  else if (!FA.test(fa)) err(`${name}: drittes Feld ist nicht persisch`);
}

function parseUnit(file, lang) {
  const problems = [];
  const at = relative(content, file);
  const { meta, sections } = parse(file);
  const err = (msg, n) => problems.push(`${at}${n ? `:${n}` : ""} ${msg}`);
  checkLocal(meta, "title", err);
  checkLocal(meta, "description", err);
  const cols = lang === "de" ? 7 : 9;
  const sentences = (sections.sentences ?? []).map(({ n, f }) => {
    if (f.length !== 3 || f.some((x) => !blank(x))) err(`Satz braucht 3 Felder, hat ${f.length}`, n);
    if (lang === "de" ? !FA.test(f[2] ?? "") : !JA.test(f[0] ?? "")) err("Sprache der Felder stimmt nicht", n);
    return lang === "de" ? { text: f[0], en: f[1], fa: f[2] } : { text: f[0], de: f[1], en: f[2] };
  });
  if (sentences.length < 4) err(`nur ${sentences.length} Sätze`);
  const words = (sections.words ?? []).map(({ n, f }) => {
    if (f.length !== cols) return void err(`${f.length} statt ${cols} Felder: ${f[0]}`, n);
    if (f.some((x) => x === "")) err(`leeres Feld (statt „-“): ${f[0]}`, n);
    const kind = lang === "de" ? f[1] : f[2];
    if (!POS[kind]) err(`unbekannte Art „${kind}“: ${f[0]}`, n);
    if (lang === "de") {
      const [lemma, , en, fa, text, xen, xfa] = f;
      if (kind === "noun") err(`Nomen braucht m/f/n/pl: ${lemma}`, n);
      if (/^(der|die|das) /.test(lemma) && POS[kind] === "noun") err(`Lemma ohne Artikel: ${lemma}`, n);
      if (POS[kind] === "noun" && !/^[A-ZÄÖÜ0-9]/.test(lemma)) err(`Nomen klein geschrieben: ${lemma}`, n);
      if (!FA.test(fa) || !FA.test(xfa) || FA.test(en + text + xen)) err(`Sprache der Felder stimmt nicht: ${lemma}`, n);
      if (/[\u064a\u0643]/.test(fa + xfa)) err(`arabisches ي/ك statt ی/ک: ${lemma}`, n);
      return { lemma, pos: POS[kind], ...(GENDER[kind] ? { gender: GENDER[kind] } : {}), gloss: { en, fa: glosses(fa) }, example: { text, en: xen, fa: xfa } };
    }
    const [lemma, reading, , de, en, fa, text, xde, xen] = f;
    if (!KANA.test(reading)) err(`Lesung nicht in Kana: ${lemma} | ${reading}`, n);
    if (!JA.test(lemma) || !JA.test(text) || !FA.test(fa) || JA.test(de + en + xde + xen)) err(`Sprache der Felder stimmt nicht: ${lemma}`, n);
    return { lemma, reading, pos: POS[kind], gloss: { de, en, fa: glosses(fa) }, example: { text, de: xde, en: xen } };
  }).filter(Boolean);
  const seen = new Set();
  for (const w of words) {
    const k = lang === "de" ? w.lemma : `${w.lemma}|${w.reading}`;
    if (seen.has(k)) err(`doppelt in der Einheit: ${w.lemma}`);
    seen.add(k);
  }
  const id = basename(file, ".txt").replace(/^\d+-/, "");
  const grammar = (meta.grammar ?? "").split(",").map((g) => g.trim()).filter((g) => g && g !== "-");
  const planned = readPlan(lang, basename(dirname(file))).find((u) => u.id === id);
  if (!planned) err(`keine Einheit „${id}“ im Plan`);
  else {
    const have = new Set(words.map((w) => key(w.lemma)));
    const missing = planned.words.filter((w) => !have.has(key(w)));
    const want = new Set(planned.words.map(key));
    const extra = words.filter((w) => !want.has(key(w.lemma))).map((w) => w.lemma);
    if (missing.length) err(`fehlt laut Plan: ${missing.join("; ")}`);
    if (extra.length) err(`steht nicht im Plan: ${extra.join("; ")}`);
  }
  return { problems, unit: { id, title: local(meta.title), description: local(meta.description), ...(grammar.length ? { grammar } : {}), sentences, words } };
}

function parseTheme(file) {
  const problems = [];
  const at = relative(content, file);
  const { meta, sections } = parse(file);
  const err = (msg, n) => problems.push(`${at}${n ? `:${n}` : ""} ${msg}`);
  checkLocal(meta, "title", err);
  checkLocal(meta, "description", err);
  if (!GROUPS.includes(meta.group)) err(`group muss eine von ${GROUPS.join(", ")} sein`);
  const langs = (meta.langs ?? "").split(",").map((l) => l.trim()).filter(Boolean);
  if (!langs.length || langs.some((l) => !["de", "en", "fa", "ja"].includes(l))) err("langs: de, en, fa, ja");
  const cefr = (v, n) => {
    if (blank(v) && !/^(A1|A2|B1|B2|C1|C2)$/.test(v)) err(`Niveau „${v}“`, n);
    return blank(v);
  };
  const words = (sections.words ?? []).map(({ n, f }) => {
    if (f.length !== 11) return void err(`${f.length} statt 11 Felder: ${f[0]}`, n);
    const [de, kind, deL, en, enL, fa, rom, faL, ja, reading, jaL] = f;
    if (!POS[kind] || kind === "noun") err(`Art „${kind}“ (Nomen: m/f/n/pl)`, n);
    if (blank(fa) && (!FA.test(fa) || !blank(rom) || FA.test(rom))) err(`persisches Wort und Umschrift prüfen: ${de}`, n);
    if (/[\u064a\u0643]/.test(fa)) err(`arabisches ي/ك: ${de}`, n);
    if (blank(ja) && (!JA.test(ja) || !KANA.test(reading))) err(`japanisches Wort und Kana-Lesung prüfen: ${de}`, n);
    if (blank(jaL) && !/^N[1-5]$/.test(jaL)) err(`JLPT-Niveau „${jaL}“`, n);
    return {
      pos: POS[kind],
      ...(blank(de) ? { de: { lemma: de, ...(GENDER[kind] ? { gender: GENDER[kind] } : {}), cefr: cefr(deL, n) ?? null } } : {}),
      ...(blank(en) ? { en: { lemma: en, cefr: cefr(enL, n) ?? null } } : {}),
      ...(blank(fa) ? { fa: { lemma: fa, reading: rom, cefr: cefr(faL, n) ?? null } } : {}),
      ...(blank(ja) ? { ja: { lemma: ja, reading, cefr: CEFR_OF[jaL.toLowerCase()] ?? null } } : {}),
    };
  }).filter(Boolean);
  if (words.length < 20 || words.length > 70) err(`${words.length} Wörter (20–70)`);
  for (const l of langs) {
    const seen = new Set();
    for (const w of words) {
      if (!w[l]) continue;
      if (seen.has(w[l].lemma)) err(`doppelt (${l}): ${w[l].lemma}`);
      seen.add(w[l].lemma);
    }
  }
  return { problems, theme: { id: basename(file, ".txt"), group: meta.group, title: local(meta.title), description: local(meta.description), langs, words } };
}

const files = (dir) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".txt")).sort().map((f) => join(dir, f)) : []);
const levelDirs = () => Object.entries(LEVELS).flatMap(([lang, levels]) => levels.map((level) => ({ lang, level, dir: join(content, lang, level) })));

function checkFile(file) {
  const [area, sub] = relative(content, file).split(/[\\/]/);
  if (area === "themes") return parseTheme(file).problems;
  return sub === "plan" || !LEVELS[area] ? [] : parseUnit(file, area).problems;
}

function finish(problems, ok) {
  if (problems.length) {
    console.log(problems.slice(0, 200).join("\n"));
    console.log(`\n${problems.length} Problem(e).`);
    process.exitCode = 1;
  } else console.log(ok);
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "plan") finish(checkPlan(args[0], args[1]), "Plan in Ordnung.");
else if (cmd === "unit") {
  const units = readPlan(args[0], args[1]);
  const i = units.findIndex((u) => u.id === args[2]);
  if (i < 0) throw new Error("Einheit nicht im Plan");
  console.log(`${String(i + 1).padStart(2, "0")}-${units[i].id}.txt · ${units[i].title}\n${units[i].words.join("; ")}`);
} else if (cmd === "units") {
  // Mehrere Einheiten nach Position: units de a1 1 9
  readPlan(args[0], args[1]).forEach((u, i) => {
    if (i + 1 >= Number(args[2]) && i + 1 <= Number(args[3])) console.log(`${String(i + 1).padStart(2, "0")}-${u.id}.txt · ${u.title}\n${u.words.join("; ")}\n`);
  });
} else if (cmd === "check") {
  const roots = args.length ? args.map((a) => resolve(a)) : [join(content, "themes"), ...levelDirs().map((d) => d.dir)];
  const all = roots.flatMap((r) => (existsSync(r) && statSync(r).isDirectory() ? files(r) : [r]).filter(existsSync));
  finish(all.flatMap(checkFile), `${all.length} Datei(en) in Ordnung.`);
} else if (cmd === "build") {
  const problems = [];
  for (const { lang, level, dir } of levelDirs()) {
    const units = files(dir).map((f) => parseUnit(f, lang)).map((r) => (problems.push(...r.problems), r.unit));
    if (!units.length) continue;
    const target = join(backend, "reference/paths", lang, `${(CEFR_OF[level] ?? level).toLowerCase()}.json`);
    mkdirSync(dirname(target), { recursive: true });
    // Eine Zeile je Wort: lesbare Diffs bei moderater Größe.
    const body = units.map((u) => {
      const { words, sentences, ...head } = u;
      const lines = (list) => list.map((x) => `    ${JSON.stringify(x)}`).join(",\n");
      return `  ${JSON.stringify(head).slice(0, -1)},"sentences":[\n${lines(sentences)}\n  ],"words":[\n${lines(words)}\n  ]}`;
    });
    writeFileSync(target, `{"level":"${CEFR_OF[level] ?? level.toUpperCase()}","units":[\n${body.join(",\n")}\n]}\n`);
    console.log(`${relative(backend, target)}: ${units.length} Einheiten, ${units.reduce((n, u) => n + u.words.length, 0)} Wörter`);
  }
  const themes = files(join(content, "themes")).map(parseTheme).map((r) => (problems.push(...r.problems), r.theme));
  if (themes.length) {
    writeFileSync(join(backend, "data/seeds/themes.json"), `[\n${themes.map((t) => JSON.stringify(t)).join(",\n")}\n]\n`);
    console.log(`data/seeds/themes.json: ${themes.length} Themen, ${themes.reduce((n, t) => n + t.words.length, 0)} Begriffe`);
  }
  finish(problems, "Gebaut.");
} else console.log("Aufruf: content.mjs plan|unit|check|build");
