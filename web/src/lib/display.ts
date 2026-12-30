import { useEffect, useState } from "react";
import { msg, t, uiLang } from "./i18n";
import { prefs } from "./prefs";
import type { VoiceMode } from "./audio";

/** Bausteine der grammatischen Beschriftungen („Nominativ Plural“, „3. Person Singular Präteritum“). */
const GRAMMAR_TERMS = [
  msg("Präsens"), msg("Präteritum"), msg("Imperfekt"), msg("Perfekt"), msg("Plusquamperfekt"), msg("Futur"), msg("Futur II"),
  msg("Konjunktiv"), msg("Imperativ"), msg("Konditional"), msg("Indikativ"), msg("Infinitiv"), msg("Partizip"), msg("Gerundium"),
  msg("Nominativ"), msg("Genitiv"), msg("Dativ"), msg("Akkusativ"), msg("Komparativ"), msg("Superlativ"), msg("Singular"), msg("Plural"),
  msg("maskulin"), msg("feminin"), msg("neutral"), msg("bestimmt"), msg("unbestimmt"), msg("förmlich"), msg("vertraut"), msg("höflich"),
  msg("verneint"), msg("umgangssprachlich"), msg("Ezafe"), msg("Possessiv"), msg("Objekt"), msg("Verlaufsform"), msg("Passiv"),
  msg("Kausativ"), msg("Potential"), msg("Volitional"), msg("Wunschform"), msg("て-Form"), msg("Bedingung"), msg("Bedingungsform (ば)"),
  msg("Infinite Formen"), msg("Deklination"), msg("Steigerung"), msg("Formen"), msg("Weitere Formen"),
];
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Längste zuerst („Futur II“ vor „Futur“); in einem Durchgang, damit Übersetztes nicht erneut ersetzt wird.
const GRAMMAR = new RegExp(
  `(\\d)\\. (Person(?: Plural| Singular)?|Sg\\.|Pl\\.)|(?<!\\p{L})(${[...GRAMMAR_TERMS].sort((a, b) => b.length - a.length).map(escape).join("|")})(?!\\p{L})`,
  "gu",
);

/** Beschriftung einer Wortform in der Oberflächensprache; Pronomen und Formen der Lernsprache bleiben. */
export function grammarText(label: string): string {
  if (uiLang() === "de") return label;
  return label.replace(GRAMMAR, (_all, person: string | undefined, kind: string | undefined, term: string | undefined) => {
    if (term) return t(term);
    const n = Number(person);
    if (kind === "Sg.") return t("{n}. Sg.", { n });
    if (kind === "Pl.") return t("{n}. Pl.", { n });
    if (kind === "Person Plural") return t("{n}. Person Plural", { n });
    if (kind === "Person Singular") return t("{n}. Person Singular", { n });
    return t("{n}. Person", { n });
  });
}

/** Anzeige-Einstellungen für Wörter. Gerätebezogen, werden im Profil gesetzt. */
export interface DisplayPrefs {
  pronunciation: boolean;
  /** Aussprache neben (true) oder unter dem Wort (false). */
  pronunciationInline: boolean;
  /** Japanisch auch in lateinischer Umschrift (Romaji), für die erste Zeit. */
  romaji: boolean;
  /** Japanisch: Lesung in kleinen Hiragana über den Kanji (Furigana). */
  furigana: boolean;
  gloss: boolean;
  cefr: boolean;
  pos: boolean;
  gender: boolean;
  size: "normal" | "large";
  /** Lautsprecher-Knopf neben Wörtern. */
  audio: boolean;
  /** Woher die Aussprache kommt, wenn keine Aufnahme existiert. */
  voice: VoiceMode;
  /** Beim Lernen automatisch vorlesen. */
  autoplay: boolean;
}

export const DEFAULT_DISPLAY: DisplayPrefs = {
  pronunciation: true,
  pronunciationInline: true,
  romaji: true,
  furigana: true,
  gloss: true,
  cefr: true,
  pos: false,
  gender: true,
  size: "normal",
  audio: true,
  voice: "auto",
  autoplay: false,
};

const KEY = "vochat.display";
const listeners = new Set<() => void>();

export function readDisplay(): DisplayPrefs {
  try {
    const raw = prefs.get(KEY);
    return raw ? { ...DEFAULT_DISPLAY, ...(JSON.parse(raw) as Partial<DisplayPrefs>) } : DEFAULT_DISPLAY;
  } catch {
    return DEFAULT_DISPLAY;
  }
}

export function writeDisplay(next: DisplayPrefs): void {
  prefs.set(KEY, JSON.stringify(next));
  listeners.forEach((fn) => fn());
}

/** Liefert die aktuellen Anzeige-Einstellungen und aktualisiert sich bei Änderungen. */
export function useDisplay(): DisplayPrefs {
  const [value, setValue] = useState<DisplayPrefs>(() => readDisplay());
  useEffect(() => {
    const fn = () => setValue(readDisplay());
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return value;
}
