/**
 * Grammatik-Lektionen prüfen und bauen. Quelle: `backend/content/grammar/<sprache>/<stufe>/<NN>-<id>.json` (eine Lektion je Datei,
 * Schema `lessonSchema` in packages/shared/src/lessons.ts), Ziel: `web/public/grammar/<sprache>/<stufe>.json`.
 *   npx tsx backend/scripts/grammar.ts check [ordner …]
 *   npx tsx backend/scripts/grammar.ts build   (schreibt auch web/public/grammar/index.json)
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lessonSchema, type Lesson, type Prompt } from "@vochat/shared";

const root = fileURLToPath(new URL("../content/grammar", import.meta.url));
const out = fileURLToPath(new URL("../../web/public/grammar", import.meta.url));
const dirs = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((d) => statSync(join(dir, d)).isDirectory()).sort() : []);
const files = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".json")).sort().map((f) => join(dir, f)) : []);

/** Fehlt in Deutsch-Lektionen irgendwo die persische Erklärung? Liefert die Pfade der Lücken. */
function missingFa(value: unknown, path = ""): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => missingFa(v, `${path}[${i}]`));
  if (!value || typeof value !== "object") return [];
  const v = value as Record<string, unknown>;
  if (typeof v.en === "string" && !v.fa) return [path];
  return Object.entries(v).flatMap(([k, x]) => missingFa(x, `${path}.${k}`));
}

/** Alle Sprachfassungen einer Frage. */
const versions = (p: Prompt) => (typeof p === "string" ? [p] : Object.values(p).filter((x): x is string => !!x));
/** Persisch- und Japanisch-Lektionen: Deutsche Wörter in Fragen müssen übersetzbar sein. Kurze Umschrift (bār) bleibt erlaubt. */
const latin = /[A-Za-zÄÖÜäöüß]{2,}/;

function read(file: string, lang: string): { lesson: Lesson | null; problems: string[] } {
  const at = relative(root, file);
  const problems: string[] = [];
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch (e) {
    return { lesson: null, problems: [`${at}: kein gültiges JSON – ${(e as Error).message}`] };
  }
  const parsed = lessonSchema.safeParse(raw);
  if (!parsed.success) return { lesson: null, problems: parsed.error.issues.map((i) => `${at}: ${i.path.join(".")} ${i.message}`) };
  const lesson = parsed.data;
  const err = (msg: string) => problems.push(`${at}: ${msg}`);
  if (basename(file, ".json").replace(/^\d+-/, "") !== lesson.id) err(`Dateiname passt nicht zur ID „${lesson.id}“`);
  lesson.exercises.forEach((x, i) => {
    const n = `Übung ${i + 1}`;
    if (x.type !== "order" && versions(x.q).some((q) => q.split("___").length !== 2)) err(`${n}: genau eine Lücke ___ nötig`);
    if (x.type !== "order" && lang !== "de" && typeof x.q === "string" && latin.test(x.q) && !x.q.includes(" / ")) err(`${n}: Frage enthält Oberflächensprache, als {de, en} schreiben: ${x.q}`);
    if (x.type === "choice") {
      if (x.answer >= x.options.length) err(`${n}: answer außerhalb der Optionen`);
      if (new Set(x.options.map((o) => JSON.stringify(o))).size !== x.options.length) err(`${n}: Optionen doppelt`);
    }
    if (x.type === "order") for (const o of x.also ?? []) if ([...o].sort((a, b) => a - b).join() !== x.parts.map((_, k) => k).join()) err(`${n}: „also“ ist keine Umordnung aller Bausteine`);
  });
  if (lesson.exercises.filter((x) => x.type === "choice" && x.answer === 0).length > lesson.exercises.length * 0.6) err("richtige Antwort steht zu oft an erster Stelle");
  for (const b of lesson.blocks) if (b.type === "table" && b.rows.some((r) => r.length !== b.head.length)) err("Tabelle: Zeilen und Kopf verschieden lang");
  if (lang === "de") for (const p of missingFa(lesson)) err(`persischer Text fehlt: ${p}`);
  return { lesson, problems };
}

const [cmd, ...args] = process.argv.slice(2);
const problems: string[] = [];
let count = 0;
if (cmd === "check" && args.length) {
  for (const dir of args.map((a) => resolve(a))) for (const f of files(dir)) problems.push(...(count++, read(f, relative(root, dir).slice(0, 2)).problems));
} else if (cmd === "check" || cmd === "build") {
  for (const lang of dirs(root)) {
    const ids = new Set<string>();
    for (const level of dirs(join(root, lang))) {
      const lessons = files(join(root, lang, level)).flatMap((f) => {
        const r = read(f, lang);
        problems.push(...r.problems);
        if (r.lesson && ids.has(r.lesson.id)) problems.push(`${lang}: ID „${r.lesson.id}“ doppelt`);
        if (r.lesson) ids.add(r.lesson.id);
        count++;
        return r.lesson ? [r.lesson] : [];
      });
      if (cmd === "build" && lessons.length) {
        mkdirSync(join(out, lang), { recursive: true });
        writeFileSync(join(out, lang, `${level}.json`), `{"lang":"${lang}","level":"${level.toUpperCase()}","lessons":[\n${lessons.map((l) => JSON.stringify(l)).join(",\n")}\n]}\n`);
        console.log(`web/public/grammar/${lang}/${level}.json: ${lessons.length} Lektionen`);
      }
    }
  }
  if (cmd === "build") {
    // Verzeichnis der vorhandenen Stufen je Sprache, damit die App nicht raten muss.
    const index = Object.fromEntries(dirs(out).map((lang) => [lang, files(join(out, lang)).map((f) => basename(f, ".json")).filter((l) => /^[a-c][12]$/.test(l))]));
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, "index.json"), `${JSON.stringify(Object.fromEntries(Object.entries(index).filter(([, l]) => l.length)))}\n`);
  }
} else console.log("Aufruf: grammar.ts check|build");
if (problems.length) {
  console.log(problems.slice(0, 150).join("\n"));
  console.log(`\n${problems.length} Problem(e).`);
  process.exitCode = 1;
} else console.log(`${count} Lektion(en) in Ordnung.`);
