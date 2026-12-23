/** Sprachen, die die App kennt. Erweiterbar: neue Sprache = neuer Eintrag + Importdaten. */
export const LANGUAGES = {
  de: { code: "de", name: "Deutsch", nativeName: "Deutsch", dir: "ltr" },
  en: { code: "en", name: "Englisch", nativeName: "English", dir: "ltr" },
  es: { code: "es", name: "Spanisch", nativeName: "Español", dir: "ltr" },
  fa: { code: "fa", name: "Persisch", nativeName: "فارسی", dir: "rtl" },
  ja: { code: "ja", name: "Japanisch", nativeName: "日本語", dir: "ltr" },
} as const;

export type LangCode = keyof typeof LANGUAGES;
export const LANG_CODES = Object.keys(LANGUAGES) as LangCode[];

export const CEFR_LEVELS = ["A1", "A2", "B1", "B2", "C1", "C2"] as const;
export type Cefr = (typeof CEFR_LEVELS)[number];

/**
 * Japanisch wird in JLPT-Stufen angezeigt. Intern bleibt das Niveau CEFR (Planer, Ziele);
 * Zuordnung nach der üblichen groben Entsprechung N5≈A1 … N1≈C1 (C2 gibt es im JLPT nicht).
 */
const JLPT_OF: Partial<Record<Cefr, string>> = { A1: "N5", A2: "N4", B1: "N3", B2: "N2", C1: "N1" };
export const CEFR_OF_JLPT: Record<string, Cefr> = { N5: "A1", N4: "A2", N3: "B1", N2: "B2", N1: "C1" };

/** Anzeige eines Niveaus in der Stufenskala der Sprache (Japanisch: N5–N1). */
export function levelLabel(lang: string | null | undefined, level: string | null | undefined): string {
  if (!level) return "";
  return lang === "ja" ? (JLPT_OF[level as Cefr] ?? level) : level;
}

/** Wählbare Ziel-Niveaus je Sprache (Wert bleibt CEFR). */
export function levelOptions(lang: string): { value: Cefr; label: string }[] {
  return CEFR_LEVELS.filter((c) => lang !== "ja" || JLPT_OF[c]).map((c) => ({ value: c, label: levelLabel(lang, c) }));
}

export const isLangCode = (value: string): value is LangCode =>
  Object.prototype.hasOwnProperty.call(LANGUAGES, value);

export const cefrIndex = (level: string | null | undefined): number =>
  level ? CEFR_LEVELS.indexOf(level as Cefr) : -1;
