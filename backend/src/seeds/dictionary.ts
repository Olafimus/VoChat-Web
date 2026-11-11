/**
 * Wörterbuch-Import als Bibliothek: von der Kommandozeile (scripts/import-dictionary.ts) und
 * vom Admin-Bereich (seeds/jobs.ts) gemeinsam genutzt. Ausgaben gehen über einen `log`-Callback.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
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

export type Log = (line: string) => void;

const here = dirname(fileURLToPath(import.meta.url));
export const backendDir = resolve(here, "..", "..");
export const cacheDir = join(backendDir, "data", "cache");
export const sourcesDir = join(backendDir, "data", "sources");

export const FREQ_BASE = "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018";
export const FREEDICT_BASE = "https://raw.githubusercontent.com/freedict/fd-dictionaries/master";

/** Was `starter` lädt: alles, was aus dem Repo / lokalen Quellen ohne Riesen-Downloads erreichbar ist. */
export const STARTER: { run: string; args: string[] }[] = [
  ...["de", "en", "es"].map((lang) => ({ run: "wordhoard", args: ["--lang", lang, "--file", join(sourcesDir, `wordhoard-${lang}-top2000.csv`)] })),
  { run: "freedict", args: ["--from", "es", "--to", "en", "--url", `${FREEDICT_BASE}/spa-eng/spa-eng.tei`] },
  { run: "legacy-fa-de", args: ["--file", join(sourcesDir, "legacy-fa-de.json")] },
  // Häufigkeiten zuletzt: sie ordnen vorhandenen Lemmata nur Ränge zu.
  ...["de", "en", "es", "fa"].map((lang) => ({ run: "frequency", args: ["--lang", lang, "--url", `${FREQ_BASE}/${lang}/${lang}_50k.txt`] })),
];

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
  const src = command === "legacy-fa-de" || command === "commons-audio" ? null : await readSource(flags, log, cache);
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
      const n = await importKaikki(db, { lang: flags.lang, glossLang: flags["gloss-lang"] ?? "en", file: src!.path, text: src!.text });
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

/** Das Preset `starter`: alle Schritte nacheinander. */
export async function runStarter(db: Db, log: Log, cache = cacheDir): Promise<void> {
  for (const step of STARTER) {
    log(`→ ${step.run} ${step.args.join(" ")}`);
    await runOne(db, step.run, parseArgs([step.run, ...step.args]).flags, log, cache);
  }
}
