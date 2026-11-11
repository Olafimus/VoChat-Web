/**
 * Aufgaben für Wörterbuch-Import und Seeds, die der Admin im Verwaltungsbereich startet.
 * Jobs laufen im Server-Prozess (immer nur einer); der dauerhafte Verlauf steht in `import_runs`.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { randomUUID } from "node:crypto";
import type { ImportRun, SeedJob, SeedOverview, SeedTaskInfo } from "@vochat/shared";
import type { Db } from "../db/index.js";
import { languageStats } from "../dictionary.js";
import { importJmdict } from "../importers/jmdict.js";
import { backendDir, cacheDir as defaultCacheDir, FREEDICT_BASE, FREQ_BASE, runStarter, sourcesDir } from "./dictionary.js";
import { SEED_DIR, seedPublicCollections } from "./publicCollections.js";

export type { SeedJob };

export interface SeedTask {
  id: string;
  title: string;
  description: string;
  group: "dictionary" | "content";
  /** Aufgaben, die vorher gelaufen sein sollten (nur Hinweis). */
  needs?: string[];
  sources: { label: string; path?: string; url?: string }[];
  available(): { ok: boolean; missing: string[] };
  run(db: Db, log: (line: string) => void, opts: { force?: boolean }): Promise<void>;
}

/** Verzeichnisse; für Tests überschreibbar. */
const dirs = { cacheDir: defaultCacheDir, seedDir: SEED_DIR };
export function configureSeeds(o: { cacheDir?: string; seedDir?: string }): void {
  if (o.cacheDir) dirs.cacheDir = o.cacheDir;
  if (o.seedDir) dirs.seedDir = o.seedDir;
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
  { key: "eng", label: "JMdict englisch", pattern: /^jmdict-eng-.+\.json$/, glob: "jmdict-eng-*.json" },
  { key: "ger", label: "JMdict deutsch", pattern: /^jmdict-ger-.+\.json$/, glob: "jmdict-ger-*.json" },
  { key: "examples", label: "JMdict Beispielsätze", pattern: /^jmdict-examples-eng-.+\.json$/, glob: "jmdict-examples-eng-*.json" },
] as const;

const jmdictFile = (f: (typeof JMDICT_FILES)[number]) => newestFile(dirs.cacheDir, f.pattern);

const STARTER_FILES = [
  ...["de", "en", "es"].map((l) => ({ label: `wordhoard ${l}`, path: join(sourcesDir, `wordhoard-${l}-top2000.csv`) })),
  { label: "Legacy Persisch-Deutsch", path: join(sourcesDir, "legacy-fa-de.json") },
];

function builtinTasks(): SeedTask[] {
  return [
    {
      id: "starter",
      title: "Grundausstattung",
      description: "Wortlisten für Deutsch, Englisch und Spanisch, FreeDict Spanisch-Englisch, Persisch-Deutsch und Häufigkeitslisten. Braucht Internet.",
      group: "dictionary",
      sources: [
        ...STARTER_FILES.map((f) => ({ label: f.label, path: shown(f.path) })),
        { label: "FreeDict Spanisch-Englisch", url: `${FREEDICT_BASE}/spa-eng/spa-eng.tei` },
        { label: "Häufigkeitslisten (de, en, es, fa)", url: `${FREQ_BASE}/<sprache>/<sprache>_50k.txt` },
      ],
      available: () => {
        const missing = STARTER_FILES.filter((f) => !existsSync(f.path)).map((f) => shown(f.path));
        return { ok: missing.length === 0, missing };
      },
      run: (db, log) => runStarter(db, log, dirs.cacheDir),
    },
    {
      id: "jmdict",
      title: "Japanisch (JMdict)",
      description: "Japanisches Wörterbuch aus jmdict-simplified: erst englische, dann deutsche Bedeutungen, danach Beispielsätze.",
      group: "dictionary",
      sources: JMDICT_FILES.map((f) => ({ label: f.label, path: `${shown(dirs.cacheDir)}/${f.glob}` })),
      available: () => {
        const missing = JMDICT_FILES.filter((f) => !jmdictFile(f)).map((f) => `${shown(dirs.cacheDir)}/${f.glob}`);
        return { ok: missing.length === 0, missing };
      },
      async run(db, log, opts) {
        // Reihenfolge ist wichtig: die deutsche Datei wird dem englischen Lexem zugeordnet.
        for (const [f, kind] of [[JMDICT_FILES[0], "glosses"], [JMDICT_FILES[1], "glosses"], [JMDICT_FILES[2], "examples"]] as const) {
          const file = jmdictFile(f);
          if (!file) throw new Error(`Datei fehlt: ${f.glob}`);
          log(`→ ${f.label}: ${file.split(/[\\/]/).pop()}`);
          const r = await importJmdict(db, { json: readFileSync(file, "utf8"), kind, force: !!opts.force, log });
          log(
            r.skipped
              ? `  übersprungen – Version ${r.installedDate} ist bereits importiert (Datei: ${r.dictDate})`
              : `  ${r.rows} Einträge (JMdict ${r.dictDate}${r.installedDate ? `, vorher ${r.installedDate}` : ""})`,
          );
        }
      },
    },
    {
      id: "public-collections",
      title: "Lieder und Themen",
      description: "Öffentliche Sammlungen (Lieder, Themenlisten) aus den Seed-Dateien; Wörter werden mit dem Wörterbuch verknüpft.",
      group: "content",
      needs: ["starter", "jmdict"],
      sources: [{ label: "Seed-Dateien", path: `${shown(dirs.seedDir)}/public-(songs|themes)-<sprache>.json` }],
      available: () => (existsSync(dirs.seedDir) ? { ok: true, missing: [] } : { ok: false, missing: [shown(dirs.seedDir)] }),
      async run(db, log) {
        await seedPublicCollections(db, { seedDir: dirs.seedDir, log });
      },
    },
  ];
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
      await task.run(db, log, opts);
      job.status = "done";
      log(`fertig in ${((Date.now() - job.startedAt) / 1000).toFixed(1)}s`);
    } catch (err) {
      job.status = "failed";
      job.error = err instanceof Error ? err.message : String(err);
      log(`Fehler: ${job.error}`);
    } finally {
      job.finishedAt = Date.now();
      running = null;
    }
  })();
  return { ...job, log: [...job.log] };
}

export function seedTaskInfos(): SeedTaskInfo[] {
  return SEED_TASKS.map((t) => {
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
