/**
 * Antwortprüfung für das Tippen. Tippfehler werden toleriert: erlaubt ist
 * höchstens ein Fehler je 10 Zeichen (floor(len/10)). Kurze Wörter müssen exakt stimmen.
 */

import { HARAKAT } from "./keys.js";

export function normalizeAnswer(input: string): string {
  return input
    .normalize("NFC")
    .replace(HARAKAT, "")
    .replace(/ي/g, "ی")
    .replace(/ك/g, "ک")
    .replace(/[‌‍]/g, "") // Null-Breite-Zeichen (ZWNJ) ignorieren
    .replace(/[.,;:!?¡¿"'“”„‚‘’()[\]{}<>/\\|*_~`]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("de");
}

/** Damerau-Levenshtein (optimal string alignment) über Codepunkte. */
export function editDistance(a: string, b: string): number {
  const A = [...a];
  const B = [...b];
  const d: number[][] = Array.from({ length: A.length + 1 }, () => new Array<number>(B.length + 1).fill(0));
  for (let i = 0; i <= A.length; i++) d[i][0] = i;
  for (let j = 0; j <= B.length; j++) d[0][j] = j;
  for (let i = 1; i <= A.length; i++) {
    for (let j = 1; j <= B.length; j++) {
      const cost = A[i - 1] === B[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && A[i - 1] === B[j - 2] && A[i - 2] === B[j - 1]) {
        d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
  }
  return d[A.length][B.length];
}

export type Verdict = "correct" | "typo" | "wrong";

export interface Judgement {
  verdict: Verdict;
  /** Die Lösung, gegen die bewertet wurde (bei Tippfehlern für die Anzeige der Korrektur). */
  expected: string;
  distance: number;
}

/**
 * Splittet Bedeutungsangaben wie "Haus; Gebäude, Heim" in einzelne Antwortmöglichkeiten.
 * Getrennt wird bei ";", "," und " / " – aber nur auf oberster Ebene, nie innerhalb von
 * (), [] oder Anführungszeichen („…“, "…").
 */
export function splitAnswers(gloss: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null; // schließendes Zeichen des offenen Zitats
  let current = "";
  for (let i = 0; i < gloss.length; i++) {
    const ch = gloss[i];
    if (quote) {
      if (ch === quote) quote = null;
    } else if (ch === "(" || ch === "[") {
      depth++;
    } else if ((ch === ")" || ch === "]") && depth > 0) {
      depth--;
    } else if (depth === 0 && (ch === "„" || ch === "“" || ch === '"')) {
      quote = ch === "„" ? "“" : ch === "“" ? "”" : '"';
    } else if (depth === 0 && (ch === ";" || ch === ",")) {
      parts.push(current);
      current = "";
      continue;
    } else if (depth === 0 && ch === "/" && /\s/.test(gloss[i - 1] ?? "") && /\s/.test(gloss[i + 1] ?? "")) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts.map((s) => s.trim()).filter(Boolean);
}

/** Schrägstrich ohne Leerzeichen trennt Alternativen ("er/sie/es", "Kleiner/Kleine"), aber nicht "welche/r". */
function splitSlashAlternatives(alt: string): string[] {
  if (!alt.includes("/") || /[\s()[\]]/.test(alt)) return [alt];
  const pieces = alt.split("/");
  const letters = pieces.map((p) => [...p].length);
  const wordLike = pieces.every((p) => /^\p{L}[\p{L}-]*$/u.test(p));
  // Alle Teile mindestens 3 Buchstaben – oder lauter kurze Wörter (Pronomen wie "er/sie/es").
  const ok = wordLike && (letters.every((n) => n >= 3) || letters.every((n) => n >= 2 && n <= 3));
  return ok ? pieces : [alt];
}

/** Führender Artikel bzw. Partikel, der optional ist (nur wenn noch mindestens ein Wort folgt). */
const OPTIONAL_LEAD = /^(?:der|die|das|ein|eine|einen|sich|the|a|an|to)\s+(\S.*)$/iu;

/**
 * Akzeptierte Antworten zu einer Bedeutungsangabe (Glosse). Die einzige Stelle, an der daraus
 * Antwortmöglichkeiten abgeleitet werden. Konvention: Klammern kennzeichnen Optionales oder Erklärendes.
 *
 * - Alternativen: getrennt bei ";", "," und " / " (nur auf oberster Ebene, nie in Klammern oder
 *   Anführungszeichen) sowie bei "/" ohne Leerzeichen zwischen Wörtern ("er/sie/es").
 * - Klammer mit Leerraum zum Rest = Erklärung: wird weggelassen ("Objektmarker (bestimmtes Objekt)"
 *   → "Objektmarker") oder als normale Wörter mitgetippt ("Objektmarker bestimmtes Objekt").
 * - Klammer direkt am Wort = optionaler Wortteil: "Student(in)" → "Student", "Studentin";
 *   "(Luft-)Temperatur" → "Temperatur", "Lufttemperatur" (Bindestrich am Ende des Präfixes entfällt).
 * - Führender Artikel/Partikel (der/die/das/ein/eine/einen/sich, the/a/an/to) ist optional.
 *
 * Das erste Element ist die schönste Anzeigeform: erste Alternative ohne Erklärungen und in
 * der kurzen Form der optionalen Wortteile. Ohne Inhalt: leere Liste.
 */
export function answerVariants(gloss: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const add = (value: string) => {
    const text = value.replace(/\s+/g, " ").trim();
    const key = normalizeAnswer(text);
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(text);
  };

  for (const alt of splitAnswers(gloss).flatMap(splitSlashAlternatives)) {
    // In Text- und Klammerstücke zerlegen.
    type Piece = { text: string; group: false } | { text: string; group: true; attached: boolean; prefix: boolean };
    const pieces: Piece[] = [];
    let last = 0;
    for (const m of alt.matchAll(/\(([^()]*)\)/g)) {
      const start = m.index ?? 0;
      const end = start + m[0].length;
      if (start > last) pieces.push({ text: alt.slice(last, start), group: false });
      const before = alt[start - 1];
      const after = alt[end];
      const attached = (before !== undefined && !/\s/.test(before)) || (after !== undefined && !/\s/.test(after));
      pieces.push({ text: m[1].trim(), group: true, attached, prefix: attached && (before === undefined || /\s/.test(before)) });
      last = end;
    }
    if (last < alt.length) pieces.push({ text: alt.slice(last), group: false });

    const explanations = pieces.filter((p) => p.group && !p.attached).length > 0;
    const optionalIdx = pieces.flatMap((p, i) => (p.group && p.attached ? [i] : []));
    // Bei sehr vielen optionalen Teilen nur "alle weg" und "alle drin" (Kombinationen wären zu viele).
    const masks = optionalIdx.length <= 3 ? Array.from({ length: 1 << optionalIdx.length }, (_, m) => m) : [0, (1 << optionalIdx.length) - 1];

    const build = (keepExplanations: boolean, mask: number): string => {
      let result = "";
      let lowerNext = false;
      pieces.forEach((p, i) => {
        if (!p.group) {
          let t = p.text;
          if (lowerNext && t) {
            t = t[0].toLocaleLowerCase("de") + t.slice(1);
            lowerNext = false;
          }
          result += t;
          return;
        }
        if (!p.attached) {
          if (keepExplanations) result += ` ${p.text} `;
          return;
        }
        const bit = optionalIdx.indexOf(i);
        const included = optionalIdx.length <= 3 ? (mask >> bit) & 1 : mask !== 0;
        if (!included) return;
        let t = p.text;
        if (p.prefix && t.endsWith("-")) {
          t = t.slice(0, -1);
          lowerNext = true;
        } else if (!p.prefix && t.startsWith("-")) {
          t = t.slice(1);
        }
        result += t;
      });
      return result;
    };

    const forms: string[] = [];
    for (const keep of explanations ? [false, true] : [false]) {
      for (const mask of masks) forms.push(build(keep, mask));
    }
    for (const form of forms) {
      add(form);
      const lead = form.replace(/\s+/g, " ").trim().match(OPTIONAL_LEAD);
      if (lead) add(lead[1]);
    }
  }
  return out;
}

/**
 * Erlaubte Tippfehler (Damerau-Levenshtein, Vertauschung = 1): kurze Wörter bis 4 Zeichen exakt
 * („Haus“/„Hous“ sind verschiedene Wörter), ab 5 Zeichen einer („seiben“ → „sieben“), ab 12 Zeichen zwei.
 */
export function allowedErrors(normalized: string): number {
  const n = [...normalized].length;
  return n < 5 ? 0 : n < 12 ? 1 : 2;
}

/**
 * Gemeinsame Bedeutung zweier Wörter („danke“ bei mersi und mamnun): die erste Antwortmöglichkeit aus `shown`,
 * die auch in `other` steht. Damit ist das andere Wort zur gezeigten Bedeutung eine richtige Antwort.
 */
export function sharedMeaning(shown: string[], other: string[]): string | null {
  const keys = new Set(other.flatMap(answerVariants).map(normalizeAnswer));
  return shown.flatMap(answerVariants).find((v) => keys.has(normalizeAnswer(v))) ?? null;
}

/** Bewertet eine getippte Antwort gegen eine oder mehrere akzeptierte Lösungen. */
export function judgeAnswer(accepted: string[], typed: string): Judgement {
  const input = normalizeAnswer(typed);
  let best: Judgement = { verdict: "wrong", expected: accepted[0] ?? "", distance: Number.POSITIVE_INFINITY };
  if (!input) return best;
  for (const candidate of accepted) {
    const expected = normalizeAnswer(candidate);
    if (!expected) continue;
    const distance = editDistance(expected, input);
    if (distance === 0) return { verdict: "correct", expected: candidate, distance: 0 };
    if (distance <= allowedErrors(expected) && distance < best.distance) {
      best = { verdict: "typo", expected: candidate, distance };
    }
  }
  return best;
}
