import type { FormTag } from "../grammar.js";
import { msg } from "../i18n.js";
import { lemmaKey } from "../keys.js";
import type { GrammarCatalog, GrammarSlot } from "./types.js";
import { collector, PERSONS, slot } from "./util.js";

/** Spanisch: regelmäßige Endungen, Stammwechsel, die häufigsten Unregelmäßigkeiten und angehängte Pronomen. */

const persons = (prefix: string, tags: FormTag[], label: string, hint: string, stage: number, cefr: "A1" | "A2" | "B1" | "B2") =>
  PERSONS.map(([id, personTags, who]) => slot(`${prefix}.${id}`, "verb", stage, cefr, [...tags, ...personTags], `${label}, ${who}`, hint));

const SLOTS: GrammarSlot[] = [
  ...persons("present", ["present"], msg("Presente"), msg("Stamm + o, as/es, a/e, amos/emos/imos, áis/éis/ís, an/en."), 1, "A1"),
  slot("plural", "noun", 2, "A1", ["plural"], msg("Plural"), msg("Nach Vokal s, nach Konsonant es.")),
  slot("feminine", "adjective", 2, "A1", ["feminine"], msg("Femininum"), msg("Aus o wird a.")),
  slot("gerund", "verb", 3, "A1", ["gerund"], msg("Gerundio"), msg("ar → ando, er/ir → iendo.")),
  slot("participle", "verb", 3, "A2", ["participle", "past"], msg("Participio"), msg("ar → ado, er/ir → ido.")),
  ...persons("past", ["past"], msg("Indefinido"), msg("Abgeschlossene Vergangenheit: é, aste, ó … / í, iste, ió …"), 4, "A2"),
  ...persons("imperfect", ["imperfect"], msg("Imperfecto"), msg("Dauer und Gewohnheit: aba … / ía …"), 5, "A2"),
  ...persons("future", ["future"], msg("Futuro"), msg("Infinitiv + é, ás, á, emos, éis, án."), 6, "A2"),
  slot("imperative.2s", "verb", 6, "A2", ["imperative", "second-person", "singular"], msg("Imperativo, du"), msg("Meist wie die 3. Person Präsens (¡habla!).")),
  slot("imperative.2p", "verb", 7, "B1", ["imperative", "second-person", "plural"], msg("Imperativo, ihr"), msg("Infinitiv mit d statt r (¡hablad!).")),
  ...persons("conditional", ["conditional"], msg("Condicional"), msg("Infinitiv + ía, ías, ía …"), 7, "B1"),
  ...persons("subjunctive", ["present", "subjunctive"], msg("Subjuntivo"), msg("Vertauschte Vokale: ar → e, er/ir → a."), 8, "B1"),
  slot("comparative", "adjective", 8, "B1", ["comparative"], msg("Komparativ"), msg("más + Adjektiv; unregelmäßig mejor, peor."), false),
  slot("superlative", "adjective", 9, "B2", ["superlative"], msg("Superlativ (-ísimo)"), msg("Stamm + ísimo.")),
];

type Ending = [ending: string, infinitives: string[], tags: FormTag[], cost?: number];
const P = (i: number) => PERSONS[i]![1];
const group = (endings: string[], infinitives: string[], tags: FormTag[], cost = 0): Ending[] => endings.map((e, i): Ending => [e, infinitives, [...tags, ...P(i)], cost]);

const ENDINGS: Ending[] = [
  ...group(["o", "as", "a", "amos", "áis", "an"], ["ar"], ["present"]),
  ...group(["o", "es", "e", "emos", "éis", "en"], ["er"], ["present"]),
  ...group(["o", "es", "e", "imos", "ís", "en"], ["ir"], ["present"], 0.1),
  ...group(["é", "aste", "ó", "amos", "asteis", "aron"], ["ar"], ["past"], 0.05),
  ...group(["í", "iste", "ió", "imos", "isteis", "ieron"], ["er", "ir"], ["past"]),
  ...group(["aba", "abas", "aba", "ábamos", "abais", "aban"], ["ar"], ["imperfect"]),
  ...group(["ía", "ías", "ía", "íamos", "íais", "ían"], ["er", "ir"], ["imperfect"]),
  ...group(["e", "es", "e", "emos", "éis", "en"], ["ar"], ["present", "subjunctive"], 0.4),
  ...group(["a", "as", "a", "amos", "áis", "an"], ["er", "ir"], ["present", "subjunctive"], 0.4),
  ["ando", ["ar"], ["gerund"]],
  ["iendo", ["er", "ir"], ["gerund"]],
  ["yendo", ["er", "ir"], ["gerund"]],
  ...["ado", "ada", "ados", "adas"].map((e): Ending => [e, ["ar"], ["participle", "past"]]),
  ...["ido", "ida", "idos", "idas"].map((e): Ending => [e, ["er", "ir"], ["participle", "past"]]),
  ["a", ["ar"], ["imperative", ...P(1)], 0.3],
  ["e", ["er", "ir"], ["imperative", ...P(1)], 0.3],
  ["ad", ["ar"], ["imperative", ...P(4)]],
  ["ed", ["er"], ["imperative", ...P(4)]],
  ["id", ["ir"], ["imperative", ...P(4)]],
];
const FUTURE = ["é", "ás", "á", "emos", "éis", "án"];
const CONDITIONAL = ["ía", "ías", "ía", "íamos", "íais", "ían"];
const FUTURE_STEMS: Record<string, string> = { tendr: "tener", har: "hacer", dir: "decir", podr: "poder", pondr: "poner", vendr: "venir", sabr: "saber", querr: "querer", saldr: "salir", habr: "haber", cabr: "caber", valdr: "valer" };
const PRETERITE_STEMS: Record<string, string> = { tuv: "tener", hic: "hacer", hiz: "hacer", dij: "decir", pud: "poder", pus: "poner", vin: "venir", sup: "saber", quis: "querer", estuv: "estar", anduv: "andar", hub: "haber", traj: "traer", conduj: "conducir" };

/** Unregelmäßige Formen: Infinitiv → Zeit → sechs Personen (leer = regelmäßig). */
const IRREGULAR: [string, FormTag[], string][] = [
  ["ser", ["present"], "soy eres es somos sois son"], ["ser", ["past"], "fui fuiste fue fuimos fuisteis fueron"], ["ser", ["imperfect"], "era eras era éramos erais eran"], ["ser", ["present", "subjunctive"], "sea seas sea seamos seáis sean"],
  ["ir", ["present"], "voy vas va vamos vais van"], ["ir", ["past"], "fui fuiste fue fuimos fuisteis fueron"], ["ir", ["imperfect"], "iba ibas iba íbamos ibais iban"], ["ir", ["present", "subjunctive"], "vaya vayas vaya vayamos vayáis vayan"],
  ["estar", ["present"], "estoy estás está estamos estáis están"], ["estar", ["present", "subjunctive"], "esté estés esté estemos estéis estén"],
  ["haber", ["present"], "he has ha hemos habéis han"], ["haber", ["present", "subjunctive"], "haya hayas haya hayamos hayáis hayan"],
  ["dar", ["present"], "doy - - - - -"], ["dar", ["past"], "di diste dio dimos disteis dieron"], ["ver", ["present"], "veo - - - - -"], ["ver", ["past"], "vi viste vio vimos visteis vieron"], ["ver", ["imperfect"], "veía veías veía veíamos veíais veían"],
  ["saber", ["present"], "sé - - - - -"], ["tener", ["present"], "tengo - - - - -"], ["hacer", ["present"], "hago - - - - -"], ["decir", ["present"], "digo - - - - -"], ["poner", ["present"], "pongo - - - - -"],
  ["venir", ["present"], "vengo - - - - -"], ["salir", ["present"], "salgo - - - - -"], ["traer", ["present"], "traigo - - - - -"], ["oír", ["present"], "oigo oyes oye oímos oís oyen"], ["conocer", ["present"], "conozco - - - - -"],
];
const IMPERATIVE: Record<string, string> = { da: "dar", di: "decir", haz: "hacer", ve: "ir", pon: "poner", sal: "salir", sé: "ser", ten: "tener", ven: "venir" };
const PARTICIPLES: Record<string, string> = { hecho: "hacer", dicho: "decir", visto: "ver", puesto: "poner", vuelto: "volver", escrito: "escribir", abierto: "abrir", muerto: "morir", roto: "romper", cubierto: "cubrir" };

const plain = (s: string) => s.replace(/[áéíóú]/g, (c) => "aeiou"["áéíóú".indexOf(c)]!);
const replaceLast = (stem: string, from: string, to: string) => {
  const i = stem.lastIndexOf(from);
  return i < 0 ? null : stem.slice(0, i) + to + stem.slice(i + from.length);
};
/** Stammwechsel (ie, ue, i, u) und Schreibwechsel (qu, gu, c, j, zc) rückgängig machen. */
function stems(stem: string, ending: string): [string, number][] {
  const out: [string, number][] = [[stem, 0]];
  for (const [from, to] of [["ie", "e"], ["ue", "o"], ["i", "e"], ["u", "o"]] as const) {
    const s = replaceLast(stem, from, to);
    if (s) out.push([s, 0.4]);
  }
  if (/^[eé]/.test(ending)) {
    if (stem.endsWith("qu")) out.push([`${stem.slice(0, -2)}c`, 0.2]);
    if (stem.endsWith("gu")) out.push([`${stem.slice(0, -2)}g`, 0.2]);
    if (stem.endsWith("c")) out.push([`${stem.slice(0, -1)}z`, 0.2]);
  }
  if (/^[oaá]/.test(ending)) {
    if (stem.endsWith("j")) out.push([`${stem.slice(0, -1)}g`, 0.3]);
    if (stem.endsWith("zc")) out.push([`${stem.slice(0, -2)}c`, 0.2]);
  }
  return out;
}

type Add = ReturnType<typeof collector>["add"];

function verbForms(add: Add, key: string, notes: string[], extra: number) {
  for (const [inf, tags, forms] of IRREGULAR) forms.split(" ").forEach((f, i) => f === key && add(inf, [...tags, ...P(i)], notes, 1.6 + extra, "verb"));
  if (IMPERATIVE[key]) add(IMPERATIVE[key], ["imperative", ...P(1)], notes, 1.7 + extra, "verb");
  const participle = PARTICIPLES[key.replace(/(a|os|as)$/, "o")];
  if (participle) add(participle, ["participle", "past"], notes, 1.6 + extra, "verb");
  for (const [stem, inf] of Object.entries(PRETERITE_STEMS)) {
    ["e", "iste", "o", "imos", "isteis", "ieron"].forEach((e, i) => {
      if (key === stem + e || (i === 5 && key === `${stem}eron`)) add(inf, ["past", ...P(i)], notes, 1.6 + extra, "verb");
    });
  }
  for (const [ends, tense] of [[FUTURE, "future"], [CONDITIONAL, "conditional"]] as const) {
    ends.forEach((e, i) => {
      if (!key.endsWith(e)) return;
      const stem = key.slice(0, -e.length);
      if (/(ar|er|ir|ír)$/.test(stem)) add(stem, [tense, ...P(i)], notes, 2 + extra, "verb");
      else if (FUTURE_STEMS[stem]) add(FUTURE_STEMS[stem], [tense, ...P(i)], notes, 1.7 + extra, "verb");
    });
  }
  for (const [ending, infinitives, tags, cost = 0] of ENDINGS) {
    if (!key.endsWith(ending) || key.length <= ending.length) continue;
    for (const [stem, more] of stems(key.slice(0, -ending.length), ending)) {
      for (const inf of infinitives) add(stem + inf, tags, notes, 2.2 + cost + more + extra, "verb");
    }
  }
}

const CLITIC = /(me|te|se|lo|la|le|nos|os|los|las|les)$/;

function analyze(word: string) {
  const key = lemmaKey(word);
  const { add, done } = collector(word);
  verbForms(add, key, [], 0);

  // Angehängte Pronomen: dámelo, verlo, diciéndole.
  let rest = key;
  const pronouns: string[] = [];
  for (let n = 0; n < 2; n++) {
    const m = CLITIC.exec(rest);
    if (!m || rest.length - m[1]!.length < 2) break;
    pronouns.unshift(m[1]!);
    rest = rest.slice(0, -m[1]!.length);
    const base = plain(rest);
    const notes = [`mit ${pronouns.join(" + ")}`]; // i18n-ok
    if (/(ar|er|ir)$/.test(base)) add(base, ["infinitive"], notes, 2.1, "verb");
    else if (/(ando|iendo|yendo)$/.test(base)) {
      const { add: sub, done: found } = collector(base);
      verbForms(sub, base, notes, 0);
      for (const a of found()) if (a.tags.includes("gerund")) add(a.key, a.tags, notes, a.cost, "verb");
    } else {
      for (const form of new Set([rest, base])) {
        const { add: sub, done: found } = collector(form);
        verbForms(sub, form, notes, 0.2);
        for (const a of found()) if (a.tags.includes("imperative")) add(a.key, a.tags, notes, a.cost, "verb");
      }
    }
  }

  // Plural, Femininum, Superlativ.
  const nominal = (stem: string, tags: FormTag[], cost: number) => {
    add(stem, tags, [], cost, "noun");
    if (stem.endsWith("a")) add(`${stem.slice(0, -1)}o`, [...tags, "feminine"], [], cost + 0.3, "noun");
  };
  if (key.endsWith("s")) nominal(key.slice(0, -1), ["plural"], 2);
  if (key.endsWith("es")) {
    const stem = key.slice(0, -2);
    nominal(stem.endsWith("c") ? `${stem.slice(0, -1)}z` : stem, ["plural"], 2.3);
    // Akzent entfällt im Plural (canción → canciones).
    nominal(stem.replace(/([aeiou])([ns])$/, (_m, v: string, c: string) => "áéíóú"["aeiou".indexOf(v)]! + c), ["plural"], 2.4);
  }
  if (key.endsWith("a")) add(`${key.slice(0, -1)}o`, ["feminine"], [], 2.2, "noun");
  if (key.endsWith("a")) add(key.slice(0, -1), ["feminine"], [], 2.8, "noun");
  const sup = /^(.+?)(?:qu)?ísim(o|a|os|as)$/.exec(key);
  if (sup) add(`${sup[1]}o`, ["superlative"], [], 2, "adjective");
  return done();
}

export const es: GrammarCatalog = { lang: "es", slots: SLOTS, analyze };
