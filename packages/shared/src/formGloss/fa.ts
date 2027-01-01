import type { FormTag } from "../grammar.js";
import { persianVerbForms } from "../morph/faVerbs.js";
import { PERSONS } from "../morph/util.js";
import { answerVariants, splitAnswers } from "../typing.js";
import type { Feature } from "./feature.js";

/** Persische Übersetzungen (für Lernende anderer Sprachen), Schriftsprache. */

const ZWNJ = "\u200c";
const PRONOUNS = [["من"], ["تو"], ["او", "آن"], ["ما"], ["شما"], [`آن${ZWNJ}ها`, "ایشان"]];

/** „sein“ hat in den Beugungstabellen keine Gegenwart. */
const BE_PRESENT = ["هستم", "هستی", "است", "هستیم", "هستید", "هستند"];
const BE_NEGATIVE = ["نیستم", "نیستی", "نیست", "نیستیم", "نیستید", "نیستند"];
const ENDINGS = ["م", "ی", "د", "یم", "ید", "ند"];

function beForms(lemma: string): { form: string; tags: FormTag[] }[] {
  const pre = lemma.slice(0, -"بودن".length);
  const out: { form: string; tags: FormTag[] }[] = [];
  const add = (form: string, tags: FormTag[]) => out.push({ form: pre + form, tags });
  PERSONS.forEach(([, person], i) => {
    add(BE_PRESENT[i]!, ["present", ...person]);
    add(BE_NEGATIVE[i]!, ["present", "negative", ...person]);
    add(`باش${ENDINGS[i]}`, ["present", "subjunctive", ...person]);
    add(`نباش${ENDINGS[i]}`, ["present", "subjunctive", "negative", ...person]);
  });
  add("هست", ["present", "third-person", "singular"]);
  add("باش", ["imperative", "second-person", "singular"]);
  add("باشید", ["imperative", "second-person", "plural"]);
  add("نباش", ["imperative", "negative", "second-person", "singular"]);
  add("نباشید", ["imperative", "negative", "second-person", "plural"]);
  return out;
}

/** Gesuchte Formen in der Reihenfolge ihrer Eignung (je ein Satz Tags). */
function wanted(f: Feature): FormTag[][] {
  const neg: FormTag[] = f.negative ? ["negative"] : [];
  switch (f.kind) {
    case "present": return [["present", ...neg]];
    // Das Präteritum deckt auch Gewohnheit ab (می‌رفتم) und lässt sich mit dem Perfekt wiedergeben.
    case "past": return [["past", ...neg], ...(f.negative ? [] : ([["imperfect"], ["perfect"]] as FormTag[][]))];
    case "imperfect": return [["imperfect", ...neg], ["past", ...neg]];
    case "perfect": case "pluperfect": case "future": return f.negative ? [] : [[f.kind]];
    case "subjunctive": return [["present", "subjunctive", ...neg]];
    case "imperative": return [["imperative", ...neg]];
    case "participle": return f.negative ? [] : [["participle", "past"]];
    default: return [];
  }
}

function verb(lemma: string, f: Feature): string[] {
  const words = lemma.split(" ");
  if (words.length > 3 || !/[دت]ن$/.test(lemma)) return [];
  const made: { form: string; tags: FormTag[] }[] = persianVerbForms(lemma, null);
  if (words[words.length - 1] === "بودن") made.push(...beForms(lemma));
  const persons = f.kind === "participle" ? [null] : f.person !== null ? [f.person] : f.kind === "imperative" ? [1, 4] : [0, 1, 2, 3, 4, 5];
  const out: string[] = [];
  for (const tags of wanted(f)) {
    for (const i of persons) {
      const all = [...tags, ...(i === null ? [] : PERSONS[i]![1])];
      for (const m of made) {
        if (m.tags.length !== all.length || !all.every((t) => m.tags.includes(t))) continue;
        if (i === null || f.kind === "imperative") out.push(m.form);
        else out.push(...PRONOUNS[i]!.map((p) => `${p} ${m.form}`), m.form);
      }
    }
  }
  return out;
}

const COMPARE: Record<string, [string, string]> = { خوب: ["بهتر", "بهترین"], زیاد: ["بیشتر", "بیشترین"], کم: ["کمتر", "کمترین"] };

export function persianGloss(gloss: string, f: Feature): string[] {
  return splitAnswers(gloss).flatMap((part) => {
    const lemma = answerVariants(part)[0] ?? "";
    if (!/^[\u0600-\u06ff\u200c ]+$/.test(lemma)) return [];
    if (f.pos === "verb") return verb(lemma, f);
    // Bei Nomen und Adjektiven nur ein einzelnes Wort: in Wortgruppen sitzt die Endung nicht am Ende.
    if (lemma.includes(" ") || f.negative) return [];
    if (f.pos === "noun") return f.kind === "plural" ? [`${lemma}${ZWNJ}ها`] : [];
    if (f.kind !== "comparative" && f.kind !== "superlative") return [];
    const i = f.kind === "comparative" ? 0 : 1;
    return [COMPARE[lemma]?.[i] ?? `${lemma}${ZWNJ}${i ? "ترین" : "تر"}`];
  });
}
