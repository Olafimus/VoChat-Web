import type { Gender } from "./genderRules.js";
import { shuffled } from "./practice.js";

/**
 * Aufgaben für den Lückentrainer und den Artikel-Trainer (Deutsch). Die Rahmensätze sind so gewählt, dass sie
 * mit jedem Nomen grammatisch richtig und unverfänglich sind.
 */

/** Ein Nomen aus web/public/grammar/de/nouns.json (erzeugt von backend/scripts/nouns.mjs). */
export interface TrainerNoun {
  l: string;
  g: Gender;
  /** Niveau (CEFR), falls bekannt. */
  v?: string | null;
  en?: string;
  fa?: string;
  pl?: string;
  /** Sonderformen; fehlen sie, gleicht die Form dem Grundwort (Genitiv: unbekannt). */
  akk?: string;
  dat?: string;
  gen?: string;
  /** 1 = Deklination unsicher (vermutlich n-Deklination ohne Angaben): nur Nominativ verwenden. */
  x?: number;
}

export type Kase = "nom" | "akk" | "dat" | "gen";
export const FILL_AREAS = ["indef", "pronoun", "kein", "possessive", "definite", "adjective", "preposition"] as const;
export type FillArea = (typeof FILL_AREAS)[number];

type Table = Record<Kase, Record<Gender, string>>;
export const DEFINITE: Table = {
  nom: { m: "der", f: "die", n: "das" },
  akk: { m: "den", f: "die", n: "das" },
  dat: { m: "dem", f: "der", n: "dem" },
  gen: { m: "des", f: "der", n: "des" },
};
/** Endungen von ein, kein, mein … */
const EIN: Table = {
  nom: { m: "", f: "e", n: "" },
  akk: { m: "en", f: "e", n: "" },
  dat: { m: "em", f: "er", n: "em" },
  gen: { m: "es", f: "er", n: "es" },
};
/** Adjektivendungen nach der-Wörtern (schwach), ein-Wörtern (gemischt) und ohne Artikel (stark). */
export const ADJECTIVE: Record<"definite" | "indefinite" | "none", Table> = {
  definite: {
    nom: { m: "e", f: "e", n: "e" },
    akk: { m: "en", f: "e", n: "e" },
    dat: { m: "en", f: "en", n: "en" },
    gen: { m: "en", f: "en", n: "en" },
  },
  indefinite: {
    nom: { m: "er", f: "e", n: "es" },
    akk: { m: "en", f: "e", n: "es" },
    dat: { m: "en", f: "en", n: "en" },
    gen: { m: "en", f: "en", n: "en" },
  },
  none: {
    nom: { m: "er", f: "e", n: "es" },
    akk: { m: "en", f: "e", n: "es" },
    dat: { m: "em", f: "er", n: "em" },
    gen: { m: "en", f: "er", n: "en" },
  },
};
export type AdjectiveMode = keyof typeof ADJECTIVE;

/** Form des Nomens im Fall; null = nicht sicher bekannt. */
export function nounForm(noun: TrainerNoun, kase: Kase): string | null {
  if (kase === "nom") return noun.l;
  if (noun.x) return null;
  if (kase === "gen") return noun.gen ?? null;
  return (kase === "akk" ? noun.akk : noun.dat) ?? noun.l;
}

const FRAMES: Record<Kase, string[]> = {
  nom: ["Das ist ___ {n}."],
  akk: ["Ich sehe ___ {n}.", "Ich denke an ___ {n}.", "Es geht um ___ {n}."],
  dat: ["Wir sprechen von ___ {n}.", "Es hat mit ___ {n} zu tun."],
  gen: ["Alles nur wegen ___ {n}!", "Trotz ___ {n} geht es weiter."],
};

export interface Preposition {
  id: string;
  prep: string;
  kase: "akk" | "dat" | "gen";
  frame: string;
  /** Richtige Antwort je Genus. */
  answer: Record<Gender, string>;
  options: string[];
}

const plain = (prep: string, kase: Preposition["kase"], frame: string): Preposition => ({
  id: prep,
  prep,
  kase,
  frame,
  answer: DEFINITE[kase],
  options: kase === "gen" ? ["des", "der", "dem", "die"] : ["der", "die", "das", "den", "dem"],
});

export const PREPOSITIONS: Preposition[] = [
  plain("mit", "dat", "Es hat mit ___ {n} zu tun."),
  plain("für", "akk", "Das ist für ___ {n}."),
  plain("ohne", "akk", "Es geht auch ohne ___ {n}."),
  plain("nach", "dat", "Nach ___ {n} kommt noch etwas."),
  plain("wegen", "gen", "Alles nur wegen ___ {n}!"),
  { id: "zu", prep: "zu", kase: "dat", frame: "Ich habe eine Frage ___ {n}.", answer: { m: "zum", f: "zur", n: "zum" }, options: ["zum", "zur", "zu den", "zu das"] },
  { id: "von", prep: "von", kase: "dat", frame: "Ich habe gestern ___ {n} geträumt.", answer: { m: "vom", f: "von der", n: "vom" }, options: ["vom", "von der", "von den", "von das"] },
  { id: "bei", prep: "bei", kase: "dat", frame: "Alles beginnt ___ {n}.", answer: { m: "beim", f: "bei der", n: "beim" }, options: ["beim", "bei der", "bei den", "bei das"] },
  { id: "in", prep: "in", kase: "dat", frame: "Der Fehler steckt ___ {n}.", answer: { m: "im", f: "in der", n: "im" }, options: ["im", "in der", "in den", "ins"] },
  { id: "an", prep: "an", kase: "dat", frame: "Das liegt ___ {n}.", answer: { m: "am", f: "an der", n: "am" }, options: ["am", "an der", "an den", "ans"] },
];

const POSSESSIVES = ["mein", "dein", "sein", "ihr"];
const ADJECTIVES = ["neu", "klein", "gut", "schön"];

export interface FillTask {
  /** Muster für den Übungsstand, z. B. „indef.akk.m“. */
  key: string;
  area: FillArea;
  kase: Kase;
  gender: Gender;
  noun: TrainerNoun;
  /** Satz mit genau einer Lücke `___`. */
  q: string;
  answer: string;
  options: string[];
  /** Vorgabe zur Lücke: Stamm („mein“, „neu“) bzw. Präposition. */
  hint?: string;
  adjective?: AdjectiveMode;
}

const pick = <T>(list: readonly T[], rng: () => number): T => list[Math.floor(rng() * list.length)]!;

/** Richtige Antwort plus bis zu drei andere aus dem Vorrat, gemischt. */
const withOptions = (answer: string, pool: readonly string[], rng: () => number): string[] =>
  shuffled([answer, ...shuffled([...new Set(pool)].filter((o) => o !== answer), rng).slice(0, 3)], rng);

/** Eine Aufgabe zu Bereich und Nomen; null, wenn das Nomen dafür nicht taugt (Form unbekannt). */
export function makeFillTask(noun: TrainerNoun, area: FillArea, rng: () => number = Math.random): FillTask | null {
  const g = noun.g;
  const task = (kase: Kase, frame: string, form: string, answer: string, pool: readonly string[], extra: Partial<FillTask> = {}): FillTask => ({
    key: `${area}.${kase}.${g}`,
    area,
    kase,
    gender: g,
    noun,
    q: frame.replace("{n}", form),
    answer,
    options: withOptions(answer, pool, rng),
    ...extra,
  });
  const kases = (list: Kase[]): Kase[] => list.filter((k) => nounForm(noun, k) !== null);

  if (area === "preposition") {
    const usable = PREPOSITIONS.filter((p) => nounForm(noun, p.kase) !== null);
    if (!usable.length) return null;
    const p = pick(usable, rng);
    return task(p.kase, p.frame, nounForm(noun, p.kase)!, p.answer[g], p.options, { hint: p.prep, key: `preposition.${p.id}.${g}` });
  }
  if (area === "pronoun") {
    // „eins / einer / eine / eines“ steht allein, ohne Nomen danach.
    const variants = (["nom", "akk", "part"] as const).filter((v) => (v === "part" ? !!noun.pl : v === "nom" || !noun.x));
    const variant = pick(variants, rng);
    const kase: Kase = variant === "akk" ? "akk" : "nom";
    const answer = variant === "part" ? `ein${g === "f" ? "e" : g === "n" ? "es" : "er"}` : `ein${g === "m" ? (kase === "akk" ? "en" : "er") : g === "f" ? "e" : "s"}`;
    const frame = variant === "part" ? "Das ist nur ___ der {n}." : variant === "akk" ? "{n}? Ich habe schon ___." : "{n}? Da drüben steht ___.";
    return task(kase, frame, variant === "part" ? noun.pl! : noun.l, answer, ["einer", "eine", "eins", "einen", "eines", "ein"], { key: `pronoun.${variant}.${g}` });
  }
  if (area === "definite") {
    const kase = pick(kases(["nom", "akk", "dat", "gen"]), rng);
    return task(kase, pick(FRAMES[kase], rng), nounForm(noun, kase)!, DEFINITE[kase][g], ["der", "die", "das", "den", "dem", "des"]);
  }
  if (area === "adjective") {
    const mode = pick(["definite", "indefinite", "none"] as const, rng);
    // Ohne Artikel geht nicht jeder Rahmen: eigene Sätze je Fall.
    const kase = pick(kases(["nom", "akk", "dat"]), rng);
    const stem = pick(ADJECTIVES, rng);
    const answer = stem + ADJECTIVE[mode][kase][g];
    const pool = ["e", "er", "es", "en", "em"].map((e) => stem + e);
    const article = mode === "none" ? "" : `${mode === "definite" ? DEFINITE[kase][g] : `ein${EIN[kase][g]}`} `;
    const frame =
      mode === "none"
        ? { nom: "Typisch: ___ {n}!", akk: "Das ist für ___ {n}.", dat: "Es geht auch mit ___ {n}.", gen: "" }[kase]
        : pick(FRAMES[kase], rng).replace("___ ", `${article}___ `);
    return task(kase, frame, nounForm(noun, kase)!, answer, pool, { hint: stem, adjective: mode });
  }
  const stem = area === "indef" ? "ein" : area === "kein" ? "kein" : pick(POSSESSIVES, rng);
  const kase = pick(kases(area === "indef" ? ["nom", "akk", "dat", "gen"] : ["nom", "akk", "dat"]), rng);
  const answer = stem + EIN[kase][g];
  const pool = ["", "e", "en", "em", "er"].map((e) => stem + e);
  return task(kase, pick(FRAMES[kase], rng), nounForm(noun, kase)!, answer, pool, area === "indef" ? {} : { hint: stem });
}

/** `count` Aufgaben, reihum aus den gewählten Bereichen, möglichst mit verschiedenen Nomen. */
export function fillTasks(nouns: readonly TrainerNoun[], opts: { areas: readonly FillArea[]; count: number; rng?: () => number }): FillTask[] {
  const rng = opts.rng ?? Math.random;
  const areas = shuffled(opts.areas, rng);
  if (!areas.length || !nouns.length) return [];
  const out: FillTask[] = [];
  let queue = shuffled(nouns, rng);
  for (let i = 0; out.length < opts.count && i < opts.count * 3; i++) {
    if (!queue.length) queue = shuffled(nouns, rng);
    const task = makeFillTask(queue.pop()!, areas[i % areas.length]!, rng);
    if (task) out.push(task);
  }
  return shuffled(out, rng);
}
