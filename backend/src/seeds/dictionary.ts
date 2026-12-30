/**
 * Wörterbuch-Import als Bibliothek: von der Kommandozeile (scripts/import-dictionary.ts) und
 * vom Admin-Bereich (seeds/jobs.ts) gemeinsam genutzt. Ausgaben gehen über einen `log`-Callback.
 */
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, gunzipSync } from "node:zlib";
import { dirname, join, resolve, basename } from "node:path";
import { fileURLToPath } from "node:url";
import { isLangCode } from "@vochat/shared";
import type { Db } from "../db/index.js";
import { importFrequency } from "../importers/frequency.js";
import { importWordhoard } from "../importers/wordhoard.js";
import { importKaikki } from "../importers/kaikki.js";
import { importCommonsAudio } from "../importers/commons.js";
import { importFreedict } from "../importers/freedict.js";
import { importJmdict } from "../importers/jmdict.js";
import { importLegacyFaDe } from "../importers/legacy-fa-de.js";
import { mergeBareEntries } from "../importers/merge-bare.js";
import { linkBaseFormsParts } from "../importers/forms.js";
import { importSupplement } from "../importers/supplement.js";
import { curateDictionary, readCorrections } from "../importers/curate.js";
import { importWiktionaryDe } from "../importers/wiktionary-de.js";
import { courseLemmas, importCourse, readCourseFiles } from "../importers/course.js";
import { importRomaji } from "../importers/romaji.js";

export type Log = (line: string) => void;

const here = dirname(fileURLToPath(import.meta.url));
export const backendDir = resolve(here, "..", "..");
export const cacheDir = join(backendDir, "data", "cache");
export const sourcesDir = join(backendDir, "data", "sources");
/** Kursinhalte: Lernpfade/Niveaulisten und die gebauten Themen (scripts/content.mjs build). */
export const referenceDir = join(backendDir, "reference");
export const themesFile = join(backendDir, "data", "seeds", "themes.json");

export const FREQ_BASE = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018";
export const FREEDICT_BASE = "https://raw.githubusercontent.com/freedict/fd-dictionaries/master";

type Step = { run: string; args: string[] };

/** Für Japanisch gibt es die 50k-Liste nur im Jahrgang 2016 (OpenSubtitles 2016). */
export const frequencyUrl = (lang: string) => `${lang === "ja" ? FREQ_BASE.replace("/2018", "/2016") : FREQ_BASE}/${lang}/${lang}_50k.txt`;

/** Wörterbuch-Grundstock aus dem Repo und kleinen Downloads (ohne Häufigkeiten). */
export const BASE_STEPS: Step[] = [
  ...["de", "en", "es"].map((lang) => ({ run: "wordhoard", args: ["--lang", lang, "--file", join(sourcesDir, `wordhoard-${lang}-top2000.csv`)] })),
  { run: "freedict", args: ["--from", "es", "--to", "en", "--url", `${FREEDICT_BASE}/spa-eng/spa-eng.tei`] },
  { run: "legacy-fa-de", args: ["--file", join(sourcesDir, "legacy-fa-de.json")] },
];

/** Häufigkeiten: ordnen nur vorhandenen Lexemen Ränge zu – deshalb immer nach allen Wörterbüchern. */
export const FREQUENCY_STEPS: Step[] = ["de", "en", "es", "fa", "ja"].map((lang) => ({
  run: "frequency",
  args: ["--lang", lang, "--url", frequencyUrl(lang)],
}));

/** Sprachen mit Ergänzungsdatei (`data/sources/supplement-<sprache>.jsonl`), siehe importers/supplement.ts. */
export const SUPPLEMENT_LANGS = ["fa", "ja"] as const;
export const supplementFile = (lang: string) => join(sourcesDir, `supplement-${lang}.jsonl`);

/** Ergänzungen: füllen Lücken, die nach allen Wörterbuch-Importen bleiben – deshalb danach, aber vor den Häufigkeiten. */
export const correctionsFile = (lang: string) => join(sourcesDir, `corrections-${lang}.jsonl`);
export const SUPPLEMENT_STEPS: Step[] = [
  ...SUPPLEMENT_LANGS.map((lang) => ({ run: "supplement", args: ["--lang", lang, "--file", supplementFile(lang)] })),
  // Persisch zuletzt: geprüfte Lernpfad-Wörter und Korrekturen gehen vor (siehe importers/curate.ts).
  { run: "curate", args: ["--lang", "fa", "--file", correctionsFile("fa")] },
];

/** Wortformen unter ihrem Grundwort zusammenfassen (alle Sprachen, ohne Neuimport). */
export const LINK_FORMS_STEPS: Step[] = ["de", "en", "es", "fa", "ja"].map((lang) => ({ run: "link-forms", args: ["--lang", lang] }));

/** Was `starter` (Kommandozeile) lädt: Grundstock, dann Häufigkeiten. */
export const STARTER: Step[] = [...BASE_STEPS, ...FREQUENCY_STEPS];

export function parseArgs(argv: string[]) {
  const [command, ...rest] = argv;
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    if (!rest[i].startsWith("--")) continue;
    const next = rest[i + 1];
    if (next === undefined || next.startsWith("--")) flags[rest[i].slice(2)] = "";
    else flags[rest[i++].slice(2)] = next;
  }
  return { command, flags };
}

/** kaikki.org-Extrakt einer Sprache (Wiktionary, englische Bedeutungen). */
export const kaikkiUrl = (name: string) => `https://kaikki.org/dictionary/${name}/kaikki.org-dictionary-${name}.jsonl`;

/** Datei in den Cache laden (gestreamt, auch für große Dateien) – vorhandene Dateien werden wiederverwendet. */
export async function downloadToCache(url: string, log: Log, cache = cacheDir): Promise<string> {
  mkdirSync(cache, { recursive: true });
  const target = join(cache, basename(new URL(url).pathname) || "download");
  if (existsSync(target)) {
    log(`  nutze Cache ${target}`);
    return target;
  }
  log(`  lade ${url}`);
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`Download fehlgeschlagen (${res.status}): ${url}`);
  // Erst vollständig unter Zwischennamen schreiben, damit ein Abbruch keine halbe Datei im Cache hinterlässt.
  const partial = `${target}.part`;
  await pipeline(Readable.fromWeb(res.body as import("node:stream/web").ReadableStream), createWriteStream(partial));
  renameSync(partial, target);
  return target;
}

/** jmdict-simplified: Dateinamen enthalten Version und Build-Datum, deshalb über die Release-API auflösen. */
export const JMDICT_RELEASES = "https://github.com/scriptin/jmdict-simplified/releases/latest";
const JMDICT_RELEASE_API = "https://api.github.com/repos/scriptin/jmdict-simplified/releases/latest";

export type JmdictRelease = { tag: string; assets: { name: string; url: string }[] };

export async function fetchJmdictRelease(): Promise<JmdictRelease> {
  const res = await fetch(JMDICT_RELEASE_API, { headers: { accept: "application/vnd.github+json", "user-agent": "vochat-seed" } });
  if (!res.ok) throw new Error(`JMdict-Release nicht abrufbar (${res.status}): ${JMDICT_RELEASE_API}`);
  const body = (await res.json()) as { tag_name: string; assets: { name: string; browser_download_url: string }[] };
  return { tag: body.tag_name, assets: body.assets.map((a) => ({ name: a.name, url: a.browser_download_url })) };
}

/** Erste reguläre Datei mit passender Endung aus einem (entpackten) tar-Archiv. */
export function untarFile(tar: Buffer, ext: string): { name: string; data: Buffer } | null {
  const text = (b: Buffer) => b.toString("utf8").replace(/\0[\s\S]*$/, "");
  let off = 0;
  let longName: string | null = null;
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const prefix = text(h.subarray(345, 500));
    const name = longName ?? (prefix ? `${prefix}/${text(h.subarray(0, 100))}` : text(h.subarray(0, 100)));
    const size = parseInt(text(h.subarray(124, 136)).trim() || "0", 8);
    const type = h[156];
    const start = off + 512;
    longName = null;
    if (type === 0x4c /* L: GNU langer Name für den nächsten Eintrag */) longName = text(tar.subarray(start, start + size));
    else if ((type === 0x30 || type === 0) && name.endsWith(ext)) return { name, data: tar.subarray(start, start + size) };
    off = start + Math.ceil(size / 512) * 512;
  }
  return null;
}

/**
 * Lädt eine JMdict-Datei (`eng`, `ger`, `examples-eng`) aus dem neuesten jmdict-simplified-Release und legt das
 * entpackte JSON (z. B. jmdict-eng-3.6.2.json) in den Cache. Gibt den Pfad zurück.
 */
export async function downloadJmdict(kind: string, release: JmdictRelease, log: Log, cache = cacheDir): Promise<string> {
  const pattern = new RegExp(`^jmdict-${kind}-\\d[\\d.]*\\+\\d+\\.json\\.tgz$`);
  const asset = release.assets.find((a) => pattern.test(a.name));
  if (!asset) throw new Error(`jmdict-${kind}-*.json.tgz fehlt im Release ${release.tag}`);
  log(`  lade ${asset.url}`);
  const res = await fetch(asset.url);
  if (!res.ok) throw new Error(`Download fehlgeschlagen (${res.status}): ${asset.url}`);
  const tar = gunzipSync(Buffer.from(await res.arrayBuffer()));
  const file = untarFile(tar, ".json");
  if (!file) throw new Error(`Keine JSON-Datei in ${asset.name}`);
  mkdirSync(cache, { recursive: true });
  const target = join(cache, basename(file.name));
  writeFileSync(`${target}.part`, file.data);
  renameSync(`${target}.part`, target);
  log(`  entpackt nach ${target}`);
  return target;
}

/**
 * JSONL zeilenweise lesen, ohne die ganze Datei in den Speicher zu laden. Als Generator, damit die Datei
 * erst beim ersten Lesen geöffnet wird: readline liest sofort los, und Zeilen vor Beginn der Schleife
 * (z. B. während der Importer noch alte Daten löscht) gingen sonst verloren.
 */
export async function* jsonlLines(path: string): AsyncGenerator<string> {
  const file = createReadStream(path);
  const input = path.endsWith(".gz") ? file.pipe(createGunzip()) : file;
  input.setEncoding("utf8");
  yield* createInterface({ input, crlfDelay: Infinity });
}

/** Wiktionary-Gesamtextrakte mit Übersetzungstabellen (gepackt): englisches und deutsches Wiktionary. */
export const WIKTIONARY_TRANSLATION_SOURCES = [
  { label: "englisches Wiktionary", source: "wiktionary-en", url: "https://kaikki.org/dictionary/English/kaikki.org-dictionary-English.jsonl.gz", glossesInGlossLang: false },
  { label: "deutsches Wiktionary", source: "wiktionary-de", url: "https://kaikki.org/dewiktionary/raw-wiktextract-data.jsonl.gz", glossesInGlossLang: true },
] as const;

export async function readSource(flags: Record<string, string>, log: Log, cache = cacheDir): Promise<{ path: string; text: string }> {
  const location = flags.url ?? flags.file;
  if (!location) throw new Error("--file oder --url fehlt");
  if (/^https?:\/\//.test(location)) {
    mkdirSync(cache, { recursive: true });
    const target = join(cache, basename(new URL(location).pathname) || "download");
    if (!existsSync(target)) {
      log(`  lade ${location}`);
      const res = await fetch(location);
      if (!res.ok) throw new Error(`Download fehlgeschlagen (${res.status}): ${location}`);
      writeFileSync(target, Buffer.from(await res.arrayBuffer()));
    } else log(`  nutze Cache ${target}`);
    return { path: target, text: readFileSync(target, "utf8") };
  }
  return { path: location, text: readFileSync(location, "utf8") };
}

export async function runOne(db: Db, command: string, flags: Record<string, string>, log: Log, cache = cacheDir): Promise<void> {
  const src = command === "legacy-fa-de" || command === "commons-audio" || command === "kaikki" || command === "supplement" || command === "curate" || command === "link-forms" || command === "wiktionary-de" || command === "course" || command === "romaji" ? null : await readSource(flags, log, cache);
  switch (command) {
    case "frequency": {
      const n = await importFrequency(db, flags.lang, src!.text, src!.path, Number(flags.limit ?? 50000));
      log(`  frequency ${flags.lang}: ${n} Wörter`);
      return;
    }
    case "wordhoard": {
      const n = await importWordhoard(db, flags.lang, src!.text, src!.path);
      log(`  wordhoard ${flags.lang}: ${n} Zeilen`);
      return;
    }
    case "kaikki": {
      // Große Dateien (Deutsch/Englisch mehrere GB): gestreamt laden und zeilenweise lesen.
      const location = flags.url ?? flags.file;
      if (!location) throw new Error("--file oder --url fehlt");
      const path = /^https?:\/\//.test(location) ? await downloadToCache(location, log, cache) : location;
      const n = await importKaikki(db, { lang: flags.lang, glossLang: flags["gloss-lang"] ?? "en", file: path, lines: jsonlLines(path) });
      log(`  kaikki ${flags.lang}: ${n} Einträge`);
      return;
    }
    case "freedict": {
      const n = await importFreedict(db, { from: flags.from, to: flags.to, file: src!.path, xml: src!.text });
      log(`  freedict ${flags.from}-${flags.to}: ${n} Einträge`);
      return;
    }
    case "jmdict":
    case "jmdict-examples": {
      const r = await importJmdict(db, { json: src!.text, kind: command === "jmdict" ? "glosses" : "examples", force: "force" in flags, log });
      log(r.skipped ? `  ${command}: übersprungen – Version ${r.installedDate} ist bereits importiert (Datei: ${r.dictDate}); --force erzwingt` : `  ${command}: ${r.rows} Einträge (JMdict ${r.dictDate}${r.installedDate ? `, vorher ${r.installedDate}` : ""})`);
      return;
    }
    case "legacy-fa-de": {
      const path = flags.file ?? join(sourcesDir, "legacy-fa-de.json");
      const n = await importLegacyFaDe(db, path, readFileSync(path, "utf8"));
      log(`  legacy fa-de: ${n} Vokabeln`);
      return;
    }
    case "supplement": {
      if (!isLangCode(flags.lang)) throw new Error("--lang fehlt oder unbekannt");
      const path = flags.file ?? supplementFile(flags.lang);
      await importSupplement(db, { lang: flags.lang, file: path, text: readFileSync(path, "utf8"), log });
      return;
    }
    case "curate": {
      if (!isLangCode(flags.lang)) throw new Error("--lang fehlt oder unbekannt");
      const path = flags.file ?? correctionsFile(flags.lang);
      await curateDictionary(db, { lang: flags.lang, corrections: readCorrections(path), file: path, log });
      return;
    }
    case "wiktionary-de": {
      const location = flags.url ?? flags.file ?? WIKTIONARY_TRANSLATION_SOURCES[1].url;
      const path = /^https?:\/\//.test(location) ? await downloadToCache(location, log, cache) : location;
      const list = flags.frequency ?? frequencyUrl("de");
      const frequency = readFileSync(/^https?:\/\//.test(list) ? await downloadToCache(list, log, cache) : list, "utf8");
      const files = readCourseFiles(flags.reference ?? referenceDir, flags.themes ?? themesFile);
      const r = await importWiktionaryDe(db, { file: path, lines: jsonlLines(path), frequency, required: courseLemmas(files, "de"), log });
      log(`  wiktionary-de: ${r.words} Wörter (${r.created} neu), ${r.senses} Bedeutungen, ${r.forms} Formen`);
      return;
    }
    case "course": {
      const reference = flags.reference ?? referenceDir;
      await importCourse(db, { files: readCourseFiles(reference, flags.themes ?? themesFile), file: reference, log });
      return;
    }
    case "romaji": {
      const path = flags.file ?? join(sourcesDir, "ja-romaji.jsonl.gz");
      const n = await importRomaji(db, jsonlLines(path));
      log(`  romaji: ${n} Beispielsätze mit Umschrift`);
      return;
    }
    case "link-forms": {
      if (!isLangCode(flags.lang)) throw new Error("--lang fehlt oder unbekannt");
      // Persisch: zuerst Einträge ohne Wortart mit dem passenden zusammenführen.
      const merged = flags.lang === "fa" ? await db.tx((t) => mergeBareEntries(t, flags.lang)) : null;
      if (merged) log(`  ${merged.merged.length} von ${merged.pairs} Einträgen ohne Wortart zusammengeführt`);
      const r = await db.tx((t) => linkBaseFormsParts(t, flags.lang));
      log(`  link-forms ${flags.lang}: ${r.byGloss + r.byForm} Wortformen zugeordnet (${r.byGloss} über Verweise, ${r.byForm} über Beugungstabellen, davon ${r.own} mit eigener Bedeutung)`);
      return;
    }
    case "commons-audio": {
      if (!isLangCode(flags.lang)) throw new Error("--lang fehlt oder unbekannt");
      const n = await importCommonsAudio(db, { lang: flags.lang, maxFiles: flags.max ? Number(flags.max) : undefined, log });
      log(`  commons-audio ${flags.lang}: ${n} Aufnahmen verknüpft`);
      return;
    }
    default:
      throw new Error(`Unbekannter Befehl: ${command}`);
  }
}

/** Schritte nacheinander ausführen. */
export async function runSteps(db: Db, steps: Step[], log: Log, cache = cacheDir): Promise<void> {
  for (const step of steps) {
    log(`→ ${step.run} ${step.args.join(" ")}`);
    await runOne(db, step.run, parseArgs([step.run, ...step.args]).flags, log, cache);
  }
}

/** Das Preset `starter`: alle Schritte nacheinander. */
export const runStarter = (db: Db, log: Log, cache = cacheDir): Promise<void> => runSteps(db, STARTER, log, cache);
