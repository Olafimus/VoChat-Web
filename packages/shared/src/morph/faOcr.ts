import { lemmaKey } from "../keys.js";

/**
 * Typische Lesefehler der Texterkennung bei persischer Schrift. Persische Buchstaben unterscheiden sich oft nur durch
 * Punkte oder einen Strich, und nach nicht verbundenen Buchstaben ist die Wortgrenze im Bild kaum zu sehen. Die Lesarten
 * sind nur Vorschläge: gültig wird eine erst, wenn das Wörterbuch sie kennt und der Nutzer zustimmt.
 */
export interface OcrReading {
  /** Ein Wort, oder zwei, wenn sie in der Erkennung zusammengeklebt sind. */
  parts: string[];
  /** Je unwahrscheinlicher der Lesefehler, desto höher. */
  cost: number;
}

/** Gleicher Grundstrich, nur die Punkte unterscheiden sich. */
const SAME_SHAPE = ["بپتثنی", "جچحخ", "دذ", "رزژ", "سش", "صض", "طظ", "عغ", "فق", "کگ", "اآأإ", "وؤ", "یئ"];
/** Das Zeichen über dem Alef geht am leichtesten verloren. */
const ALEF = /^[اآأإ]$/;
/** Ähnliche Form, seltener verwechselt. */
const SIMILAR = ["رو", "دن", "در", "غف", "هة"];

/** Nach diesen Buchstaben hängt der nächste nicht an; nur hier übersieht die Erkennung ein Leerzeichen leicht. */
const OPEN_END = /[اآأدذرزژوؤ]$/;

/** Mögliche Lesarten eines nicht gefundenen Worts, ohne Wiederholungen. Das Wort selbst ist nicht dabei. */
export function persianReadings(word: string): OcrReading[] {
  const chars = [...word.normalize("NFC")];
  const out = new Map<string, OcrReading>();
  const own = lemmaKey(word);
  const add = (parts: string[], cost: number) => {
    const id = parts.map(lemmaKey).join(" ");
    if (id === own || parts.some((p) => !lemmaKey(p))) return;
    const old = out.get(id);
    if (!old || cost < old.cost) out.set(id, { parts, cost });
  };
  const letters = [...own].length;
  if (letters < 3 || letters > 20) return [];

  for (const [i, c] of chars.entries()) {
    const swap = (list: string[], cost: number) => {
      for (const group of list) if (group.includes(c)) for (const other of group) if (other !== c) add([[...chars.slice(0, i), other, ...chars.slice(i + 1)].join("")], ALEF.test(c) ? 0.6 : cost);
    };
    swap(SAME_SHAPE, 1);
    if (letters >= 4) swap(SIMILAR, 1.6);
    // Ein Fleck oder Strich als zusätzlicher Buchstabe gelesen.
    if (letters >= 6 && /\p{L}/u.test(c)) add([[...chars.slice(0, i), ...chars.slice(i + 1)].join("")], 2);

    const head = chars.slice(0, i).join("");
    const tail = chars.slice(i + (c === "‌" ? 1 : 0)).join("");
    if (i > 0 && tail && (c === "‌" || OPEN_END.test(head))) add([head, tail], 0.8);
  }
  return [...out.values()];
}
