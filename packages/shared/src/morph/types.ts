import type { LangCode, Cefr } from "../languages.js";
import type { FormTag } from "../grammar.js";

/**
 * Grammatik-Katalog einer Sprache: welche Formen es gibt, wie sie heißen, in welcher Reihenfolge man sie lernt und wie
 * man sie auf das Grundwort zurückführt oder aus ihm bildet. Eine Quelle für Scan, Wörterbuch und Lernen.
 */
export interface GrammarSlot {
  /** Stabil, wird im Lernstand gespeichert, z. B. "present.1s", "plural", "imperative.2s", "te". */
  id: string;
  /** Deutsche Bezeichnung, z. B. „Präsens, ich“, „Imperativ, du“, „Genitiv Plural“. */
  label: string;
  /** Kurze Erklärung mit Bildungsregel (ein Satz), für Lernkarte und Nachschlagen. */
  hint: string;
  pos: "verb" | "noun" | "adjective" | "other";
  /** Genau diese Tags hat eine Form dieses Slots. */
  tags: FormTag[];
  /** Lernstufe: 1 = zuerst. Slots derselben Stufe werden gemeinsam freigeschaltet. */
  stage: number;
  cefr: Cefr;
  /** false: nur erkennen/anzeigen (z. B. seltene oder umgangssprachliche Formen), nicht aktiv abfragen. */
  learn: boolean;
}

/** Eine mögliche Zerlegung eines Textworts. */
export interface Analysis {
  /** Wortschlüssel (lemmaKey) des vermuteten Grundworts bzw. der Zwischenform, die im Wörterbuch nachgeschlagen wird. */
  key: string;
  /** Tags der Form relativ zu diesem Schlüssel. */
  tags: FormTag[];
  /** Deutsche Beschreibung der abgetrennten Teile, z. B. „+ Ezafe“, „+ sein/ihr“, „verneint“. */
  notes: string[];
  /** Nur Grundwörter dieser Wortart zulassen (falls die Regel das weiß). */
  pos?: "verb" | "noun" | "adjective";
  /** Kosten: 0 = unverändert; je unsicherer/aufwendiger, desto höher. */
  cost: number;
}

export interface GrammarCatalog {
  lang: LangCode;
  slots: GrammarSlot[];
  /** Zerlegungen eines Worts, billigste zuerst; das unveränderte Wort ist immer dabei (cost 0). */
  analyze(word: string): Analysis[];
  /** Regelhafte Formen aus dem Grundwort bilden (nur wo verlässlich möglich); `inflection` = Beugungsklasse, z. B. JMdict „v5k“. */
  generate?(lemma: string, info: { pos: string | null; reading: string | null; inflection: string | null }): { form: string; reading: string | null; tags: FormTag[] }[];
}

/** Ergebnis je erkannter Textform. */
export interface FormMatch {
  /** So steht es im Text. */
  form: string;
  /** Beschreibung, z. B. „3. Person Singular Präteritum“ oder „Plural + Ezafe“; null = Grundform. */
  label: string | null;
  tags: FormTag[];
  /** Passender Katalog-Slot, falls eindeutig. */
  slot: string | null;
}
