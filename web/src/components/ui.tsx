import type { ReactNode } from "react";
import { LANGUAGES, levelLabel, type LangCode } from "@vochat/shared";

export function LangBadge({ lang }: { lang: LangCode }) {
  return <span className="badge">{LANGUAGES[lang].name}</span>;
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

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty muted">{children}</div>;
}
