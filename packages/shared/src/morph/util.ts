import type { Cefr } from "../languages.js";
import type { FormTag } from "../grammar.js";
import { msg, t } from "../i18n.js";
import { lemmaKey } from "../keys.js";
import type { Analysis, GrammarSlot } from "./types.js";

/** Kurzschreibweise für einen Katalog-Slot. */
export function slot(
  id: string,
  pos: GrammarSlot["pos"],
  stage: number,
  cefr: Cefr,
  tags: FormTag[],
  label: string,
  hint: string,
  learn = true,
): GrammarSlot {
  return { id, label, hint, pos, tags, stage, cefr, learn };
}

/** Sammelt Zerlegungen: je (Schlüssel, Tags, Wortart, Notizen) die billigste, am Ende nach Kosten sortiert. */
export function collector(word: string) {
  const map = new Map<string, Analysis>();
  const add = (key: string, tags: readonly FormTag[], notes: readonly string[], cost: number, pos?: Analysis["pos"]) => {
    if (!key) return;
    const id = `${key}|${[...tags].sort().join(" ")}|${pos ?? ""}|${notes.join("+")}`;
    const old = map.get(id);
    if (!old || cost < old.cost) map.set(id, { key, tags: [...tags], notes: [...notes], cost, ...(pos ? { pos } : {}) });
  };
  add(lemmaKey(word), [], [], 0);
  return { add, done: (): Analysis[] => [...map.values()].sort((a, b) => a.cost - b.cost) };
}

export type Person = [id: string, tags: FormTag[], label: string];
export const PERSONS: Person[] = [
  ["1s", ["first-person", "singular"], "ich"],
  ["2s", ["second-person", "singular"], "du"],
  ["3s", ["third-person", "singular"], "er/sie"],
  ["1p", ["first-person", "plural"], "wir"],
  ["2p", ["second-person", "plural"], "ihr"],
  ["3p", ["third-person", "plural"], "sie (Mehrzahl)"],
];

/** Bezeichnungen mit Person („Präsens, ich“) als ganzer Satz je Person, damit Wortstellung und Personenname passen. */
const WITH_PERSON: Record<string, string> = {
  ich: msg("{tense}, ich"),
  du: msg("{tense}, du"),
  "er/sie": msg("{tense}, er/sie"),
  wir: msg("{tense}, wir"),
  ihr: msg("{tense}, ihr"),
  "sie (Mehrzahl)": msg("{tense}, sie (Mehrzahl)"),
};

/** Bezeichnung eines Katalog-Slots in der Oberflächensprache. */
export function slotLabel(label: string): string {
  const [, tense, who] = /^(.+), (.+)$/.exec(label) ?? [];
  const pattern = who ? WITH_PERSON[who] : undefined;
  return pattern ? t(pattern, { tense: t(tense!) }) : t(label);
}
