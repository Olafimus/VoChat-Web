import type { ReactNode } from "react";
import { useGoBack } from "../lib/detail";
import { t } from "../lib/i18n";
import { IconBack } from "./icons";

/** Runder Zurück-Pfeil, auf allen Detailseiten derselbe. */
export function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className="back-btn" onClick={onClick} aria-label={t("Zurück")} title={t("Zurück")}>
      <IconBack size={20} className="flip-rtl" aria-hidden />
    </button>
  );
}

/**
 * Seitenkopf: farbiges Symbol, Titel, Unterzeile und optionale Aktionen rechts. Mit `back` steht ganz links der Zurück-Pfeil
 * (Ziel als Adresse oder eigene Aktion), und der Kopf bleibt auf dem Handy beim Scrollen stehen.
 */
export function PageHeader({ icon, title, subtitle, tone = "qt-violet", actions, back }: { icon: ReactNode; title: ReactNode; subtitle?: string; tone?: string; actions?: ReactNode; back?: string | (() => void) }) {
  const goBack = useGoBack(typeof back === "string" ? back : "/");
  return (
    <header className={`page-header ${back ? "has-back" : ""}`}>
      {back && <BackButton onClick={typeof back === "string" ? goBack : back} />}
      <span className={`ph-icon ${tone}`} aria-hidden>{icon}</span>
      <div className="ph-text">
        <h1>{title}</h1>
        {subtitle && <p className="muted small">{subtitle}</p>}
      </div>
      {actions && <div className="ph-actions">{actions}</div>}
    </header>
  );
}
