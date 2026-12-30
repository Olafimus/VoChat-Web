/**
 * Aufgaben für Wörterbuch-Import und Seeds, die der Admin im Verwaltungsbereich startet.
 * Jobs laufen im Server-Prozess (immer nur einer); der dauerhafte Verlauf steht in `import_runs`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { randomUUID } from "node:crypto";
import { msg, type ImportRun, type SeedJob, type SeedOverview, type SeedTaskInfo } from "@vochat/shared";
import type { Db } from "../db/index.js";
import { languageStats } from "../dictionary.js";
import { importJmdict } from "../importers/jmdict.js";
import { importKaikki } from "../importers/kaikki.js";
import { importLegacyFaDe } from "../importers/legacy-fa-de.js";
import { mergeBareEntries } from "../importers/merge-bare.js";
import { importWiktionaryTranslations } from "../importers/wiktionary-translations.js";
import {
  BASE_STEPS,
  backendDir,
  cacheDir as defaultCacheDir,
  downloadJmdict,
  downloadToCache,
  fetchJmdictRelease,
  FREEDICT_BASE,
  JMDICT_RELEASES,
  type JmdictRelease,
  FREQ_BASE,
  FREQUENCY_STEPS,
  frequencyUrl,
  jsonlLines,
  kaikkiUrl,
  LINK_FORMS_STEPS,
  runSteps,
  sourcesDir,
  SUPPLEMENT_LANGS,
  SUPPLEMENT_STEPS,
  supplementFile,
  themesFile,
  referenceDir,
  runOne,
  WIKTIONARY_TRANSLATION_SOURCES,
} from "./dictionary.js";
import { SEED_DIR, seedPublicCollections } from "./publicCollections.js";
import { recordRun } from "../importers/common.js";
import { dictionaryIsEmpty, importSnapshot, installedSnapshot } from "../snapshot.js";
import { updateFromSnapshot } from "../snapshot-update.js";
import { markPending, publishAndLog } from "../packs.js";

export type { SeedJob };

export interface SeedTask {
  id: string;
  title: string;
  description: string;
  group: "dictionary" | "content";
  /** Aufgaben, die vorher gelaufen sein sollten (nur Hinweis). */
  needs?: string[];
  /** Baustein von „initial“: nicht im Admin-Bereich gelistet, per API (Tests, Fehlersuche) aber startbar. */
  internal?: boolean;
  sources: { label: string; path?: string; url?: string }[];
  available(): { ok: boolean; missing: string[] };
  run(db: Db, log: (line: string) => void, opts: { force?: boolean }): Promise<void>;
}

/** Inhalts-Snapshot („Initial-Datenbank“): Datei oder https-URL; Standard liegt neben den Seeds. */
const defaultSnapshot = () => process.env.CONTENT_SNAPSHOT || join(backendDir, "data", "snapshot", "vochat-content.jsonl.gz");

/** Verzeichnisse; für Tests überschreibbar. */
const dirs = { cacheDir: defaultCacheDir, seedDir: SEED_DIR, snapshot: defaultSnapshot() };
export function configureSeeds(o: { cacheDir?: string; seedDir?: string; snapshot?: string }): void {
  if (o.cacheDir) dirs.cacheDir = o.cacheDir;
  if (o.seedDir) dirs.seedDir = o.seedDir;
  if (o.snapshot) dirs.snapshot = o.snapshot;
  SEED_TASKS.splice(0, SEED_TASKS.length, ...builtinTasks()); // Quellenpfade neu berechnen
}

const shown = (path: string) => relative(backendDir, path).replace(/\\/g, "/");

/** Neueste Datei, die zum Muster passt (Versionsnummern im Namen zählen numerisch). */
function newestFile(dir: string, pattern: RegExp): string | null {
  if (!existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => pattern.test(f));
  files.sort((a, b) => b.localeCompare(a, "en", { numeric: true }));
  return files[0] ? join(dir, files[0]) : null;
}

const JMDICT_FILES = [
  { key: "eng", label: msg("JMdict englisch"), pattern: /^jmdict-eng-.+\.json$/, glob: "jmdict-eng-*.json" },
  { key: "ger", label: msg("JMdict deutsch"), pattern: /^jmdict-ger-.+\.json$/, glob: "jmdict-ger-*.json" },
  { key: "examples-eng", label: msg("JMdict Beispielsätze"), pattern: /^jmdict-examples-eng-.+\.json$/, glob: "jmdict-examples-eng-*.json" },
] as const;

const jmdictFile = (f: (typeof JMDICT_FILES)[number]) => newestFile(dirs.cacheDir, f.pattern);

/**
 * kaikki.org-Extrakte (Wiktionary, englische Bedeutungen). Persisch (~100 MB) wird automatisch geladen –
 * dort gibt es sonst kaum Bedeutungen. Spanisch/Deutsch/Englisch sind 1–3,5 GB groß und haben schon andere
 * Quellen; sie werden nur importiert, wenn die Datei von Hand in den Cache gelegt wurde.
 */
const KAIKKI_FILES = [
  { lang: "fa", name: "Persian", auto: true },
  { lang: "es", name: "Spanish", auto: false },
  { lang: "de", name: "German", auto: false },
  { lang: "en", name: "English", auto: false },
] as const;
const kaikkiPath = (name: string) => join(dirs.cacheDir, `kaikki.org-dictionary-${name}.jsonl`);

const LEGACY_FA_DE = join(sourcesDir, "legacy-fa-de.json");
const STARTER_FILES = [
  ...["de", "en", "es"].map((l) => ({ label: `wordhoard ${l}`, path: join(sourcesDir, `wordhoard-${l}-top2000.csv`) })),
  { label: msg("Legacy Persisch-Deutsch"), path: LEGACY_FA_DE },
];

function builtinTasks(): SeedTask[] {
  const tasks: SeedTask[] = [
    {
      id: "starter",
      title: msg("Grundausstattung"),
      description: msg("Wortlisten für Deutsch, Englisch und Spanisch, FreeDict Spanisch-Englisch und Persisch-Deutsch. Braucht Internet."),
      group: "dictionary",
      internal: true,
      sources: [
        ...STARTER_FILES.map((f) => ({ label: f.label, path: shown(f.path) })),
        { label: msg("FreeDict Spanisch-Englisch"), url: `${FREEDICT_BASE}/spa-eng/spa-eng.tei` },
      ],
      available: () => {
        const missing = STARTER_FILES.filter((f) => !existsSync(f.path)).map((f) => shown(f.path));
        return { ok: missing.length === 0, missing };
      },
      run: (db, log) => runSteps(db, BASE_STEPS, log, dirs.cacheDir),
    },
    {
      id: "jmdict",
      title: msg("Japanisch (JMdict)"),
      description:
        msg("Japanisches Wörterbuch aus jmdict-simplified: erst englische, dann deutsche Bedeutungen, danach Beispielsätze. Fehlende Dateien werden aus dem neuesten Release geladen (~35 MB)."),
      group: "dictionary",
      internal: true,
      sources: JMDICT_FILES.map((f) => ({ label: f.label, url: `${JMDICT_RELEASES} (${f.glob}.tgz)` })),
      // Liegen die Dateien nicht im Cache, lädt run() sie herunter.
      available: () => ({ ok: true, missing: [] }),
      async run(db, log, opts) {
        let release: JmdictRelease | null = null;
        // Reihenfolge ist wichtig: die deutsche Datei wird dem englischen Lexem zugeordnet.
        for (const [f, kind] of [[JMDICT_FILES[0], "glosses"], [JMDICT_FILES[1], "glosses"], [JMDICT_FILES[2], "examples"]] as const) {
          let file = jmdictFile(f);
          if (!file) {
            release ??= await fetchJmdictRelease();
            log(`→ ${f.label}: nicht im Cache, lade Release ${release.tag}`); // i18n-ok: Protokoll
            file = await downloadJmdict(f.key, release, log, dirs.cacheDir);
          }
          log(`→ ${f.label}: ${file.split(/[\\/]/).pop()}`);
          const r = await importJmdict(db, { json: readFileSync(file, "utf8"), kind, force: !!opts.force, log });
          log(
            r.skipped
              ? `  übersprungen – Version ${r.installedDate} ist bereits importiert (Datei: ${r.dictDate})` // i18n-ok: Protokoll
              : `  ${r.rows} Einträge (JMdict ${r.dictDate}${r.installedDate ? `, vorher ${r.installedDate}` : ""})`, // i18n-ok: Protokoll
          );
        }
      },
    },
    {
      id: "kaikki",
      title: msg("Wiktionary (kaikki.org)"),
      description:
        msg("Bedeutungen (englisch), Beispielsätze, Formen und Beziehungen aus Wiktionary. Persisch wird automatisch geladen (~100 MB); große Sprachen nur, wenn ihre Datei im Cache liegt."),
      group: "dictionary",
      internal: true,
      needs: ["starter"],
      sources: KAIKKI_FILES.map((f) => (f.auto ? { label: `kaikki ${f.name}`, url: kaikkiUrl(f.name) } : { label: `kaikki ${f.name} (optional)`, path: shown(kaikkiPath(f.name)) })),
      available: () => ({ ok: true, missing: [] }),
      async run(db, log) {
        for (const f of KAIKKI_FILES) {
          if (!f.auto && !existsSync(kaikkiPath(f.name))) continue;
          log(`→ kaikki ${f.name}`);
          const path = f.auto ? await downloadToCache(kaikkiUrl(f.name), log, dirs.cacheDir) : kaikkiPath(f.name);
          const n = await importKaikki(db, { lang: f.lang, glossLang: "en", file: path, lines: jsonlLines(path) });
          log(`  ${n} Einträge`); // i18n-ok: Protokoll
          if (f.lang === "fa" && existsSync(LEGACY_FA_DE)) {
            // Die Legacy-Liste kennt keine Wortart: Vor Wiktionary landet ihre Bedeutung beim ersten gleich geschriebenen
            // Eintrag („Druck“ beim Verbstamm فشار statt beim Substantiv). Jetzt, wo die Wortarten da sind, neu zuordnen.
            log("→ Legacy Persisch-Deutsch den passenden Wortarten zuordnen");
            const rows = await importLegacyFaDe(db, LEGACY_FA_DE, readFileSync(LEGACY_FA_DE, "utf8"));
            log(`  ${rows} Vokabeln`);
          }
        }
      },
    },
    {
      id: "translations",
      title: msg("Deutsche Bedeutungen für Persisch (Wiktionary-Übersetzungen)"),
      description:
        msg("Persisch-Deutsch-Paare aus den Übersetzungstabellen des englischen und deutschen Wiktionary – nur innerhalb derselben Bedeutung, ohne Raten über Englisch. Lädt einmalig ~850 MB."),
      group: "dictionary",
      internal: true,
      needs: ["starter", "kaikki"],
      sources: WIKTIONARY_TRANSLATION_SOURCES.map((s) => ({ label: s.label, url: s.url })),
      available: () => ({ ok: true, missing: [] }),
      async run(db, log) {
        for (const s of WIKTIONARY_TRANSLATION_SOURCES) {
          log(`→ ${s.label}`);
          const path = await downloadToCache(s.url, log, dirs.cacheDir);
          const r = await importWiktionaryTranslations(db, {
            target: "fa",
            glossLang: "de",
            source: `${s.source}:fa-de`,
            file: path,
            lines: jsonlLines(path),
            glossesInGlossLang: s.glossesInGlossLang,
            log,
          });
          log(`  ${r.entries} Einträge, ${r.pairs} deutsche Bedeutungen, ${r.created} Wörter neu`); // i18n-ok: Protokoll
        }
      },
    },
    {
      id: "wiktionary-de",
      title: msg("Deutsche Wörter (Wiktionary)"),
      description:
        msg("Deutsche Grundwörter aus dem deutschen Wiktionary: Genus, Formen und Bedeutungen auf Englisch und Persisch. Nur Wörter aus der Häufigkeitsliste und den Kursinhalten. Nutzt dieselbe Datei wie die Übersetzungen."),
      group: "dictionary",
      internal: true,
      needs: ["starter", "translations"],
      sources: [
        { label: msg("deutsches Wiktionary"), url: WIKTIONARY_TRANSLATION_SOURCES[1].url },
        { label: msg("Häufigkeitsliste Deutsch"), url: frequencyUrl("de") },
      ],
      available: () => ({ ok: true, missing: [] }),
      run: (db, log) => runOne(db, "wiktionary-de", { themes: join(dirs.seedDir, "themes.json") }, log, dirs.cacheDir),
    },
    {
      id: "supplement",
      title: msg("Ergänzungen (Persisch, Japanisch)"),
      description:
        msg("Füllt Lücken, die nach den Importen bleiben: fehlende deutsche Bedeutungen und einzelne fehlende Wörter (maschinell erzeugt, Quelle „ai:…“, nur wo sonst nichts steht), deutsche Verweise wie „Plural von …“ und persische Schreibvarianten."),
      group: "dictionary",
      internal: true,
      needs: ["starter", "jmdict", "kaikki", "translations"],
      sources: SUPPLEMENT_LANGS.map((lang) => ({ label: msg("Ergänzungen {lang}").replace("{lang}", lang), path: shown(supplementFile(lang)) })),
      available: () => {
        const missing = SUPPLEMENT_LANGS.map(supplementFile).filter((f) => !existsSync(f)).map(shown);
        return { ok: missing.length === 0, missing };
      },
      run: (db, log) => runSteps(db, SUPPLEMENT_STEPS, log, dirs.cacheDir),
    },
    {
      id: "course",
      title: msg("Kursinhalte"),
      description:
        msg("Wörter der Lernpfade und Themen ins Wörterbuch: Bedeutungen an erster Stelle, Beispielsätze, Genus und Niveau (maschinell erzeugt, Quelle „ai:course“). Von Menschen geprüfte Einträge bleiben unberührt."),
      group: "dictionary",
      internal: true,
      needs: ["starter", "jmdict", "kaikki", "wiktionary-de", "supplement"],
      sources: [
        { label: msg("Lernpfade"), path: `${shown(referenceDir)}/paths/<sprache>/<stufe>.json` },
        { label: msg("Themen"), path: shown(themesFile) },
      ],
      available: () => ({ ok: true, missing: [] }),
      run: async (db, log) => {
        await runOne(db, "course", { themes: join(dirs.seedDir, "themes.json") }, log, dirs.cacheDir);
        // Danach, weil der Kurs seine Sätze neu anlegt.
        await runOne(db, "romaji", {}, log, dirs.cacheDir);
      },
    },
    {
      id: "frequency",
      title: msg("Häufigkeiten"),
      description: msg("Häufigkeitsränge aus Untertiteln (de, en, es, fa, ja) für vorhandene Einträge. Braucht Internet."),
      group: "dictionary",
      internal: true,
      needs: ["starter", "jmdict", "kaikki", "supplement"],
      sources: [{ label: msg("Häufigkeitslisten (de, en, es, fa, ja)"), url: `${FREQ_BASE}/<sprache>/<sprache>_50k.txt` }],
      available: () => ({ ok: true, missing: [] }),
      run: (db, log) => runSteps(db, FREQUENCY_STEPS, log, dirs.cacheDir),
    },
    {
      id: "link-forms",
      title: msg("Wortformen zuordnen"),
      description:
        msg("Fasst Wortformen (z. B. کنم, کردم) unter ihrem Grundwort (کردن) zusammen: Im Wörterbuch und in der Suche erscheint nur das Grundwort, die Formen stehen in dessen Detailansicht. Arbeitet auf vorhandenen Daten, ohne Download; erneut ausführen ist unbedenklich."),
      group: "dictionary",
      needs: ["supplement", "frequency"],
      sources: [],
      available: () => ({ ok: true, missing: [] }),
      run: (db, log) => runSteps(db, LINK_FORMS_STEPS, log, dirs.cacheDir),
    },
    {
      id: "public-collections",
      title: msg("Lieder und Themen"),
      description: msg("Öffentliche Sammlungen (Lieder, Themenlisten) aus den Seed-Dateien; Wörter werden mit dem Wörterbuch verknüpft."),
      group: "content",
      internal: true,
      needs: ["starter", "jmdict"],
      sources: [{ label: msg("Seed-Dateien"), path: `${shown(dirs.seedDir)}/public-(songs|themes)-<sprache>.json` }],
      available: () => (existsSync(dirs.seedDir) ? { ok: true, missing: [] } : { ok: false, missing: [shown(dirs.seedDir)] }),
      async run(db, log) {
        await seedPublicCollections(db, { seedDir: dirs.seedDir, log });
      },
    },
  ];
  // Alles in der richtigen Reihenfolge: erst die Wörterbücher, dann die Häufigkeiten (nur für vorhandene Einträge),
  // zuletzt die Sammlungen (die mit dem Wörterbuch verknüpft werden). Optionale Quellen ohne Dateien werden übersprungen.
  // Jeder Schritt ersetzt nur seine eigenen Daten – erneutes Ausführen ist unbedenklich.
  const initial: SeedTask = {
    id: "initial",
    title: msg("Wörterbuch und Inhalte aufbauen"),
    description:
      msg("Importiert alles in der richtigen Reihenfolge: Grundausstattung (de, en, es, Persisch-Deutsch), Japanisch (JMdict), Wiktionary Persisch (kaikki.org), deutsche Bedeutungen für Persisch aus Wiktionary-Übersetzungen, deutsche Wörter aus dem deutschen Wiktionary, Ergänzungen für Persisch und Japanisch, Kursinhalte, Häufigkeiten, Lieder und Themen. Lädt beim ersten Mal rund 1 GB. Braucht Internet; fehlende optionale Dateien werden übersprungen. Erneut ausführen ist unbedenklich."),
    group: "dictionary",
    sources: tasks.flatMap((t) => t.sources),
    available: () => tasks[0].available(),
    async run(db, log, opts) {
      for (const task of tasks) {
        const a = task.available();
        if (!a.ok) {
          if (task.id === "starter") throw new Error(msg("Grundausstattung nicht verfügbar: {files}").replace("{files}", () => a.missing.join(", ")));
          log(`⏭ ${task.title}: übersprungen (fehlt: ${a.missing.join(", ")})`); // i18n-ok: Protokoll
          continue;
        }
        log(`▶ ${task.title}`);
        await task.run(db, log, opts);
      }
    },
  };
  const snapshot: SeedTask = {
    id: "snapshot",
    title: msg("Initial-Datenbank einspielen"),
    description:
      msg("Spielt einen exportierten Inhalts-Snapshot ein (Wörterbuch, Experten-Bewertungen, Lieder und Themen – ohne Nutzer) – statt aller Einzel-Importe. Ist das Wörterbuch schon aus einer Initial-Datenbank entstanden, wird es damit aktualisiert: neue Wörter kommen dazu, Lernstände und von Hand geprüfte Einträge bleiben."),
    group: "dictionary",
    sources: [isUrl(dirs.snapshot) ? { label: "Snapshot", url: dirs.snapshot } : { label: "Snapshot", path: shown(dirs.snapshot) }],
    available: () => (isUrl(dirs.snapshot) || existsSync(dirs.snapshot) ? { ok: true, missing: [] } : { ok: false, missing: [shown(dirs.snapshot)] }),
    async run(db, log) {
      const path = isUrl(dirs.snapshot) ? await downloadToCache(dirs.snapshot, log, dirs.cacheDir) : dirs.snapshot;
      log(`→ ${path.split(/[\\/]/).pop()}`);
      if ((await installedSnapshot(db)) !== null && !(await dictionaryIsEmpty(db))) {
        const u = await updateFromSnapshot(db, jsonlLines(path), log);
        await recordRun(db, "snapshot", null, `${path.split(/[\\/]/).pop()}@${new Date(u.createdAt).toISOString().slice(0, 10)}`, u.added + u.changed);
        return;
      }
      const r = await importSnapshot(db, jsonlLines(path), log);
      // Ältere Snapshots enthalten persische Wörter noch doppelt (mit und ohne Wortart).
      const merged = await db.tx((t) => mergeBareEntries(t, "fa"));
      if (merged.merged.length) log(`${merged.merged.length} doppelte persische Einträge zusammengeführt`); // i18n-ok: Protokoll
      const rows = Object.values(r.tables).reduce((a, b) => a + b, 0);
      await recordRun(db, "snapshot", null, `${path.split(/[\\/]/).pop()}@${new Date(r.createdAt).toISOString().slice(0, 10)}`, rows);
    },
  };
  return [initial, snapshot, ...tasks];
}

const isUrl = (s: string) => /^https?:\/\//.test(s);

/** `createdAt` aus der Kopfzeile; 0, wenn die Datei nicht lesbar ist. */
async function snapshotDate(path: string): Promise<number> {
  try {
    for await (const line of jsonlLines(path)) return Number((JSON.parse(line) as { createdAt?: number }).createdAt) || 0;
  } catch {
    /* unlesbar: nichts einspielen, der Job meldet Einzelheiten nur auf Anforderung */
  }
  return 0;
}

/**
 * Beim Serverstart: Liegt ein Snapshot vor (CONTENT_SNAPSHOT oder data/snapshot/vochat-content.jsonl.gz, z. B. ins
 * Image gebacken) und ist das Wörterbuch leer, wird er im Hintergrund eingespielt – eine frische Installation ist
 * dann ohne Seeds und Downloads startklar. Bringt ein neues Image einen neueren Snapshot mit, wird das daraus entstandene
 * Wörterbuch aktualisiert (snapshot-update.ts). Anders entstandene Wörterbücher (Entwicklung) bleiben unberührt.
 * AUTO_SNAPSHOT=off schaltet beides ab.
 */
export async function autoImportSnapshot(db: Db, log: (line: string) => void = console.log): Promise<SeedJob | null> {
  if (process.env.AUTO_SNAPSHOT === "off") return null;
  const task = SEED_TASKS.find((t) => t.id === "snapshot")!;
  if (!task.available().ok) {
    if (process.env.CONTENT_SNAPSHOT) log(`[snapshot] CONTENT_SNAPSHOT=${process.env.CONTENT_SNAPSHOT} nicht gefunden – nichts eingespielt.`); // i18n-ok: Protokoll
    return null;
  }
  if (!(await dictionaryIsEmpty(db))) {
    const installed = await installedSnapshot(db);
    if (installed === null || isUrl(dirs.snapshot) || (await snapshotDate(dirs.snapshot)) <= installed) return null;
    log("[snapshot] Neuere Initial-Datenbank gefunden – aktualisiere das Wörterbuch im Hintergrund (Fortschritt: Verwaltung → Daten)."); // i18n-ok: Protokoll
    return startSeedJob(db, "snapshot", {}, "server");
  }
  log(`[snapshot] Wörterbuch leer – spiele ${dirs.snapshot} im Hintergrund ein (Fortschritt: Verwaltung → Daten).`); // i18n-ok: Protokoll
  return startSeedJob(db, "snapshot", {}, "server");
}

export const SEED_TASKS: SeedTask[] = builtinTasks();

/** Nur für Tests: Aufgabe hinzufügen oder (gleiche ID) ersetzen. */
export function registerSeedTask(task: SeedTask): void {
  const i = SEED_TASKS.findIndex((t) => t.id === task.id);
  if (i >= 0) SEED_TASKS[i] = task;
  else SEED_TASKS.push(task);
}

/** Nur für Tests: Aufgaben und Jobs zurücksetzen. */
export function resetSeeds(): void {
  jobs.length = 0;
  running = null;
  dirs.cacheDir = defaultCacheDir;
  dirs.seedDir = SEED_DIR;
  dirs.snapshot = defaultSnapshot();
  SEED_TASKS.splice(0, SEED_TASKS.length, ...builtinTasks());
}

export class SeedJobError extends Error {
  constructor(
    readonly code: "unknown" | "busy" | "unavailable",
    readonly missing: string[] = [],
  ) {
    super(code);
  }
}

const MAX_LOG = 500;
const MAX_JOBS = 20;
const jobs: SeedJob[] = [];
let running: string | null = null;

export const listSeedJobs = (): SeedJob[] => jobs.map((j) => ({ ...j, log: [...j.log] }));
export const getSeedJob = (id: string): SeedJob | null => {
  const j = jobs.find((x) => x.id === id);
  return j ? { ...j, log: [...j.log] } : null;
};

/** Führt etwas aus, das nicht gleichzeitig mit einem Job laufen darf (Zurücksetzen der Datenbank). */
export async function withoutSeedJobs<T>(fn: () => Promise<T>): Promise<T> {
  if (running) throw new SeedJobError("busy");
  running = "exclusive";
  try {
    return await fn();
  } finally {
    running = null;
  }
}

/** Startet eine Aufgabe im Hintergrund. Wirft SeedJobError, wenn sie unbekannt, nicht verfügbar oder schon ein Job aktiv ist. */
export function startSeedJob(db: Db, taskId: string, opts: { force?: boolean }, actorId: string): SeedJob {
  const task = SEED_TASKS.find((t) => t.id === taskId);
  if (!task) throw new SeedJobError("unknown");
  if (running) throw new SeedJobError("busy");
  const avail = task.available();
  if (!avail.ok) throw new SeedJobError("unavailable", avail.missing);

  const job: SeedJob = { id: randomUUID(), taskId, status: "running", startedAt: Date.now(), finishedAt: null, log: [], error: null, startedBy: actorId };
  jobs.unshift(job);
  jobs.length = Math.min(jobs.length, MAX_JOBS);
  running = job.id;

  const log = (line: string) => {
    for (const l of String(line).split("\n")) job.log.push(l);
    if (job.log.length > MAX_LOG) job.log.splice(0, job.log.length - MAX_LOG);
  };
  void (async () => {
    try {
      // Vorab vormerken: Bricht der Job ab (Fehler, Neustart), holt der nächste Serverstart das Veröffentlichen nach.
      await markPending(db, "*");
      await task.run(db, log, opts);
      // Ein Fehler beim Veröffentlichen macht den Import selbst nicht zunichte.
      await publishAndLog(db, log).catch((err) => log(`Offline-Pakete nicht veröffentlicht: ${err instanceof Error ? err.message : err}`)); // i18n-ok: Protokoll
      job.status = "done";
      log(`fertig in ${((Date.now() - job.startedAt) / 1000).toFixed(1)}s`);
    } catch (err) {
      job.status = "failed";
      job.error = err instanceof Error ? err.message : String(err);
      log(`Fehler: ${job.error}`); // i18n-ok: Protokoll
    } finally {
      job.finishedAt = Date.now();
      running = null;
    }
  })();
  return { ...job, log: [...job.log] };
}

export function seedTaskInfos(): SeedTaskInfo[] {
  return SEED_TASKS.filter((t) => !t.internal).map((t) => {
    const a = t.available();
    return { id: t.id, title: t.title, description: t.description, group: t.group, needs: t.needs ?? [], sources: t.sources, available: a.ok, missing: a.missing };
  });
}

export async function seedOverview(db: Db): Promise<SeedOverview> {
  const runs = await db.all<{ source: string; lang: string | null; file: string; rows: number; imported_at: number }>(
    "SELECT source, lang, file, rows, imported_at FROM import_runs ORDER BY imported_at DESC, id DESC LIMIT 100",
  );
  return {
    tasks: seedTaskInfos(),
    runs: runs.map((r): ImportRun => ({ source: r.source, lang: r.lang, file: r.file, rows: Number(r.rows), importedAt: Number(r.imported_at) })),
    languages: await languageStats(db),
    jobs: listSeedJobs(),
  };
}
