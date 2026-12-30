/**
 * Themen-Sammlungen aus `data/seeds/themes.json` (gebaut von `scripts/content.mjs`): ein Begriff je Zeile in
 * mehreren Sprachen. Daraus entsteht je Lernsprache eine Sammlung `theme-<sprache>-<slug>`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { CEFR_LEVELS, type Cefr, type LangCode, type LocalText } from "@vochat/shared";

export const THEMES_DIR = fileURLToPath(new URL("../data/seeds/", import.meta.url));

export type ThemeLang = "de" | "en" | "fa" | "ja";
export type ThemeWord = { pos?: string } & Partial<Record<ThemeLang, { lemma: string; reading?: string; gender?: string; cefr?: Cefr | null }>>;
export interface Theme {
  id: string;
  group: string;
  title: LocalText;
  description: LocalText;
  langs: ThemeLang[];
  words: ThemeWord[];
}

/** Fehlt die Datei, gibt es keine Themen. */
export function loadThemes(dir = THEMES_DIR): Theme[] {
  const file = join(dir, "themes.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Theme[]) : [];
}

export const themeId = (theme: Theme, lang: LangCode): string => `theme-${lang}-${theme.id}`;

/** Häufigstes Niveau der Wörter einer Sprache; bei Gleichstand das leichtere. */
export function themeLevel(theme: Theme, lang: LangCode): Cefr | null {
  const count = new Map<Cefr, number>();
  for (const w of theme.words) {
    const cefr = w[lang as ThemeLang]?.cefr;
    if (cefr) count.set(cefr, (count.get(cefr) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1] || CEFR_LEVELS.indexOf(a[0]) - CEFR_LEVELS.indexOf(b[0]))[0]?.[0] ?? null;
}
