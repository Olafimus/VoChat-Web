import type { FormTag } from "../grammar.js";
import { msg, t } from "../i18n.js";

const TENSE: [FormTag, string][] = [
  ["present", msg("Präsens")],
  ["past", msg("Präteritum")],
  ["imperfect", msg("Imperfekt")],
  ["perfect", msg("Perfekt")],
  ["pluperfect", msg("Plusquamperfekt")],
  ["future", msg("Futur")],
  ["future-perfect", msg("Futur II")],
];
const MOOD: [FormTag, string][] = [
  ["subjunctive", msg("Konjunktiv")],
  ["imperative", msg("Imperativ")],
  ["conditional", msg("Konditional")],
  ["provisional", msg("Bedingungsform (ば)")],
  ["volitional", msg("Volitional")],
  ["potential", msg("Potential")],
  ["passive", msg("Passiv")],
  ["causative", msg("Kausativ")],
  ["desiderative", msg("Wunschform")],
  ["progressive", msg("Verlaufsform")],
  ["conjunctive", msg("て-Form")],
];
const NOMINAL: [FormTag, string][] = [
  ["plural", msg("Plural")],
  ["feminine", msg("feminin")],
  ["comparative", msg("Komparativ")],
  ["superlative", msg("Superlativ")],
  ["nominative", msg("Nominativ")],
  ["genitive", msg("Genitiv")],
  ["dative", msg("Dativ")],
  ["accusative", msg("Akkusativ")],
  ["indefinite", msg("unbestimmt")],
  ["ezafe", msg("Ezafe")],
  ["possessive", msg("Possessiv")],
  ["object", msg("Objekt")],
];
/** Angehängte Teile, die eine Notiz genauer beschreibt („sein/ihr“ statt „Possessiv“). */
const NOTED: FormTag[] = ["possessive", "object"];

const PERSON_NAMES: Record<string, string> = {
  "1": msg("1. Person"), "1s": msg("1. Person Singular"), "1p": msg("1. Person Plural"),
  "2": msg("2. Person"), "2s": msg("2. Person Singular"), "2p": msg("2. Person Plural"),
  "3": msg("3. Person"), "3s": msg("3. Person Singular"), "3p": msg("3. Person Plural"),
};

/**
 * Beschreibung einer Form (in der Oberflächensprache), z. B. „3. Person Plural Präteritum“, „Plural + Ezafe“, „Plural + sein/ihr“.
 * `notes` beschreiben Teile, die die Tags nicht (genau) ausdrücken. null = Grundform.
 */
export function formLabel(_lang: string, tags: readonly string[], notes: readonly string[] = []): string | null {
  const set = new Set(tags);
  const has = (list: [FormTag, string][]) => list.filter(([tag]) => set.has(tag)).map(([, label]) => t(label));
  const person = set.has("first-person") ? "1" : set.has("second-person") ? "2" : set.has("third-person") ? "3" : null;
  const verbal = !!person || set.has("participle") || set.has("infinitive") || set.has("gerund") || has(TENSE).length > 0 || has(MOOD).length > 0;

  const parts: string[] = [];
  const extra: string[] = [];
  if (verbal) {
    const words: string[] = [];
    if (person) words.push(t(PERSON_NAMES[`${person}${set.has("plural") ? "p" : set.has("singular") ? "s" : ""}`]!));
    if (set.has("polite")) words.push(t("höflich"));
    if (set.has("participle")) words.push(set.has("present") ? t("Partizip Präsens") : t("Partizip Perfekt"));
    else if (set.has("gerund")) words.push(t("Gerundium"));
    else if (set.has("infinitive")) words.push(t("Infinitiv"));
    else words.push(...has(TENSE));
    words.push(...has(MOOD));
    if (!person && set.has("plural")) words.push(t("Plural"));
    if (set.has("feminine")) words.push(t("feminin"));
    let main = words.join(" ");
    if (set.has("negative")) main = main ? t("{form}, verneint", { form: main }) : t("verneint");
    if (main) parts.push(main);
  } else {
    for (const [tag, label] of NOMINAL) if (set.has(tag) && !(notes.length > 0 && NOTED.includes(tag))) parts.push(t(label));
    if (set.has("negative")) extra.push(t("verneint"));
    if (set.has("polite")) extra.push(t("höflich"));
  }
  parts.push(...notes, ...extra);
  if (set.has("informal")) {
    if (parts.length === 0) return t("umgangssprachlich");
    return t("{form} (umgangssprachlich)", { form: parts.join(" + ") });
  }
  return parts.length > 0 ? parts.join(" + ") : null;
}
