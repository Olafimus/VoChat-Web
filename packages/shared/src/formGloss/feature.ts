import type { FormTag } from "../grammar.js";
import type { GrammarSlot } from "../morph/types.js";

/** Was ein Slot für die Übersetzung verlangt, unabhängig von der gelernten Sprache. */
export interface Feature {
  pos: "verb" | "noun" | "adjective";
  kind:
    | "present" | "past" | "imperfect" | "perfect" | "pluperfect" | "future" | "subjunctive" | "subjunctive2" | "conditional"
    | "imperative" | "participle" | "gerund" | "infinitive" | "wish" | "can" | "lets" | "plural" | "indefinite" | "comparative" | "superlative";
  negative: boolean;
  /** 0–5 = ich, du, er/sie, wir, ihr, sie; null = die Form hat keine Person (Japanisch, Englisch). */
  person: number | null;
}

/** Formen, für die es keine verlässliche Entsprechung gibt. */
const UNSUPPORTED: FormTag[] = ["passive", "causative", "progressive", "provisional", "conjunctive", "object", "possessive", "ezafe", "genitive", "dative", "accusative", "nominative", "feminine", "future-perfect"];

export function featureOf(slot: GrammarSlot): Feature | null {
  const has = (t: FormTag) => slot.tags.includes(t);
  if (slot.pos === "other" || UNSUPPORTED.some(has)) return null;
  const number = has("singular") ? 0 : has("plural") ? 3 : null;
  const ordinal = has("first-person") ? 0 : has("second-person") ? 1 : has("third-person") ? 2 : null;
  const person = number === null || ordinal === null ? null : number + ordinal;
  const make = (kind: Feature["kind"] | null): Feature | null => (kind ? { pos: slot.pos as Feature["pos"], kind, negative: has("negative"), person } : null);

  if (slot.pos === "noun") return make(slot.tags.length === 1 ? (has("plural") ? "plural" : has("indefinite") ? "indefinite" : null) : null);
  if (slot.pos === "adjective") return make(has("comparative") ? "comparative" : has("superlative") ? "superlative" : has("past") ? "past" : has("present") ? "present" : null);

  if (has("desiderative")) return make("wish");
  if (has("potential")) return make("can");
  if (has("volitional")) return make("lets");
  // Ohne Person ist „conditional“ das japanische たら (wenn …), mit Person der Konditional (ich würde …).
  if (has("conditional")) return make(person === null ? null : "conditional");
  if (has("imperative")) return make("imperative");
  if (has("gerund")) return make("gerund");
  if (has("participle")) return make(has("past") ? "participle" : "gerund");
  if (has("infinitive")) return make(has("negative") ? "infinitive" : null);
  if (has("subjunctive")) return make(has("past") ? "subjunctive2" : "subjunctive");
  for (const kind of ["perfect", "pluperfect", "future", "imperfect", "past", "present"] as const) if (has(kind)) return make(kind);
  return null;
}
