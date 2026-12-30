import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { IconClose } from "./icons";
import { num, t, uiDir } from "../lib/i18n";
import "./modal.css";

export interface ModalSection {
  id: string;
  label: string;
  icon?: ReactNode;
  /** Anzahl der Einträge, steht auf breiten Bildschirmen neben dem Namen. */
  count?: number;
  /** Abschnitt ohne Inhalt: bleibt an seinem Platz stehen, damit die Navigation nicht springt. */
  disabled?: boolean;
  content: ReactNode;
}

type Props = {
  /** Name für Screenreader, zugleich Überschrift, wenn `title` fehlt. */
  label: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Knöpfe im Kopf links vom Schließen-Knopf. */
  actions?: ReactNode;
  /** Feste Fußzeile, meist die Hauptaktion. */
  footer?: ReactNode;
  /** `sm`: kurze Rückfrage; `lg`: viel Inhalt, auf dem Handy bildschirmfüllend. Mit `sections` immer groß. */
  size?: "sm" | "md" | "lg";
  className?: string;
  onClose: () => void;
} & ({ sections: ModalSection[]; section?: string; onSection?: (id: string) => void; children?: never } | { sections?: never; children: ReactNode });

/** Offene Dialoge, der oberste zuletzt: Nur er reagiert auf Escape. */
const open: symbol[] = [];
const FOCUSABLE = 'a[href], button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"])';

/**
 * Einheitlicher Dialog der App: Kopf mit Titel und Schließen bleibt stehen, nur der Inhalt scrollt. Mit `sections` steht die
 * Navigation auf breiten Bildschirmen links, auf dem Handy als Leiste unter dem Titel.
 */
export function Modal(props: Props) {
  const { label, title, subtitle, actions, footer, size = "md", className = "", onClose, sections } = props;
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;

  const [own, setOwn] = useState(sections?.[0]?.id);
  const wanted = props.sections ? (props.section ?? own) : undefined;
  const usable = sections?.filter((s) => !s.disabled);
  const current = usable?.find((s) => s.id === wanted) ?? usable?.[0];
  const select = (next: string) => {
    setOwn(next);
    if (props.sections) props.onSection?.(next);
  };
  useLayoutEffect(() => {
    if (body.current) body.current.scrollTop = 0;
  }, [current?.id]);

  useLayoutEffect(() => {
    const me = Symbol();
    const before = document.activeElement as HTMLElement | null;
    const root = document.documentElement;
    if (open.length === 0) {
      // Seite dahinter festhalten; der Platz des Scrollbalkens bleibt, damit nichts springt.
      if (window.innerWidth > root.clientWidth) root.style.scrollbarGutter = "stable";
      root.style.overflow = "hidden";
    }
    open.push(me);
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !e.defaultPrevented && open.at(-1) === me && close.current();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      open.splice(open.indexOf(me), 1);
      if (open.length === 0) {
        root.style.overflow = "";
        root.style.scrollbarGutter = "";
      }
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  /** Tab bleibt im Dialog, und Tasten steuern nicht die Seite dahinter (z. B. Ziffern in einer Übung). */
  const trap = (e: ReactKeyboardEvent) => {
    if (e.key !== "Escape") e.stopPropagation();
    if (e.key !== "Tab" || !panel.current) return;
    const all = [...panel.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null && x.tabIndex >= 0);
    const [first, last] = [all[0], all.at(-1)];
    const at = document.activeElement;
    if (e.shiftKey ? at === first || at === panel.current : at === last) {
      e.preventDefault();
      (e.shiftKey ? last : first)?.focus();
    }
  };
  const onTabKey = (e: ReactKeyboardEvent) => {
    // In RTL liegt der nächste Reiter links.
    const side = uiDir() === "rtl" ? -1 : 1;
    const step = { ArrowRight: side, ArrowDown: 1, ArrowLeft: -side, ArrowUp: -1 }[e.key];
    if (!step || !usable || !current) return;
    e.preventDefault();
    const next = usable[(usable.indexOf(current) + step + usable.length) % usable.length];
    select(next.id);
    document.getElementById(`${id}-tab-${next.id}`)?.focus();
  };

  return createPortal(
    <div className="sheet" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={panel}
        className={`modal modal-${sections ? "lg" : size} ${sections ? "has-nav" : ""} ${className}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        onKeyDown={trap}
      >
        <header className="modal-head">
          <div className="modal-title">
            <h2>{title ?? label}</h2>
            {subtitle && <div className="modal-subtitle muted">{subtitle}</div>}
          </div>
          {actions}
          <button type="button" className="icon-btn modal-close" onClick={onClose} aria-label={t("Schließen")}>
            <IconClose size={18} aria-hidden />
          </button>
        </header>
        <div className="modal-main">
          {sections && (
            <div className="modal-nav" role="tablist" aria-label={t("Abschnitte")} onKeyDown={onTabKey}>
              {sections.map((s) => (
                <button
                  key={s.id}
                  id={`${id}-tab-${s.id}`}
                  type="button"
                  role="tab"
                  aria-selected={s === current}
                  aria-controls={`${id}-panel`}
                  tabIndex={s === current ? 0 : -1}
                  disabled={s.disabled}
                  onClick={() => select(s.id)}
                >
                  {s.icon}
                  <span className="modal-nav-label">{s.label}</span>
                  {!!s.count && <span className="modal-nav-count" aria-hidden>{num(s.count)}</span>}
                </button>
              ))}
            </div>
          )}
          <div ref={body} className="modal-body" {...(sections ? { id: `${id}-panel`, role: "tabpanel", "aria-labelledby": `${id}-tab-${current?.id}` } : {})}>
            {sections ? <div key={current?.id} className="stack">{current?.content}</div> : <div className="stack">{props.children}</div>}
          </div>
        </div>
        {footer && <footer className="modal-foot">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
