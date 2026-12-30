import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useActiveLang } from "../lib/lang";
import { langName, t } from "../lib/i18n";
import { IconLanguages } from "./icons";

/**
 * Globale Anzeige der Fokussprache in der Kopfzeile. Bei mehreren Lernsprachen öffnet sie ein kleines
 * Menü zum Umschalten (plus Link zur Startseite mit allen Sprachen); bei einer Sprache nur ein Label.
 */
export function LangFocus() {
  const [lang, setLang, learning] = useActiveLang();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      root.current?.querySelector<HTMLButtonElement>(".lang-focus-btn")?.focus();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (learning.length === 0) return null;
  const name = langName(lang);

  // Eine Sprache: reines Label (mobil ausgeblendet, damit die Kopfzeile ruhig bleibt).
  if (learning.length === 1) {
    return (
      <span className="lang-focus lang-focus-plain" title={t("Lernsprache")}>
        <IconLanguages size={15} aria-hidden /> {name}
      </span>
    );
  }

  return (
    <div className="lang-focus" ref={root}>
      <button
        type="button"
        className="lang-focus-btn"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("Fokussprache: {name}. Zum Wechseln öffnen", { name })}
        title={t("Fokussprache")}
        onClick={() => setOpen((v) => !v)}
      >
        <IconLanguages size={15} aria-hidden /> <span>{name}</span>
      </button>
      {open && (
        <div className="lang-focus-menu" role="menu" aria-label={t("Fokussprache")}>
          {learning.map((l) => (
            <button
              key={l}
              type="button"
              role="menuitemradio"
              aria-checked={l === lang}
              className={`menu-item ${l === lang ? "on" : ""}`}
              onClick={() => {
                setLang(l);
                setOpen(false);
              }}
            >
              {langName(l)}
            </button>
          ))}
          <Link to="/" role="menuitem" className="menu-item lang-focus-all" onClick={() => setOpen(false)}>
            {t("Alle Sprachen")}
          </Link>
        </div>
      )}
    </div>
  );
}
