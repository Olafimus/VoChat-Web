import type { ReactNode } from "react";
import { LANGUAGES, levelLabel, UI_LANGS, type LangCode, type UiLang } from "@vochat/shared";
import { langName, switchUiLang, t, uiLang } from "../lib/i18n";

export function LangBadge({ lang }: { lang: LangCode }) {
  return <span className="badge">{langName(lang)}</span>;
}

/** Kleines Sprachkürzel vor einer Bedeutung, die nicht in der Muttersprache vorliegt (z. B. englischer Rückfall). */
export function GlossLangTag({ lang }: { lang: string }) {
  return <span className="badge subtle gloss-lang" title={langName(lang)}>{lang.toUpperCase()}</span>;
}

/** Niveau-Badge; mit `lang` in der Skala der Sprache (Japanisch: JLPT N5–N1). */
export function CefrBadge({ level, lang }: { level: string | null | undefined; lang?: string | null }) {
  if (!level) return null;
  return <span className={`badge cefr cefr-${level[0]}`}>{levelLabel(lang, level)}</span>;
}

/** Text in der Sprache der Lemma: Persisch wird rechts-nach-links dargestellt. */
export function Lemma({ lang, children }: { lang: LangCode; children: ReactNode }) {
  return (
    <span className="lemma" lang={lang} dir={LANGUAGES[lang].dir}>
      {children}
    </span>
  );
}

/**
 * Umschalter der Oberflächensprache, jede in eigener Schrift. Die App lädt dabei neu: `beforeSwitch` sichert vorher
 * ungespeicherte Angaben (false = nicht wechseln).
 */
export function UiLangSwitch({ beforeSwitch, compact = false }: { beforeSwitch?: () => boolean | Promise<boolean>; compact?: boolean }) {
  const pick = async (next: UiLang) => {
    if (next === uiLang()) return;
    // Angefangene Anmeldedaten werden bewusst nirgends zwischengespeichert: lieber nachfragen.
    const typed = [...document.querySelectorAll<HTMLInputElement>('input[type="email"], input[type="password"]')].some((i) => i.value);
    if (typed && !window.confirm(t("Deine Eingaben im Anmeldeformular gehen beim Sprachwechsel verloren. Trotzdem wechseln?"))) return;
    if (beforeSwitch && !(await beforeSwitch())) return;
    switchUiLang(next);
  };
  return (
    <div className={`segmented three ui-lang ${compact ? "compact" : ""}`} role="radiogroup" aria-label={t("Sprache der Oberfläche")}>
      {UI_LANGS.map((l) => (
        <button key={l} type="button" role="radio" aria-checked={l === uiLang()} className={l === uiLang() ? "on" : ""} lang={l} dir={LANGUAGES[l].dir} onClick={() => void pick(l)}>
          {LANGUAGES[l].nativeName}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty muted">{children}</div>;
}
