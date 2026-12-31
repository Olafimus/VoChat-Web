import { useState, type ReactNode } from "react";
import { num, t } from "../lib/i18n";
import { IconFilter } from "./icons";
import { Modal } from "./Modal";

/**
 * Alle Filter und Ansichtsoptionen einer Liste hinter einem Knopf, der überall ganz rechts neben der Suche steht.
 * `active`: Anzahl der gesetzten Filter, steht als Zahl am Knopf.
 */
export function FilterMenu({ active, onReset, children }: { active: number; onReset: () => void; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const label = active > 0 ? t("Filter & Ansicht ({n} aktiv)", { n: active }) : t("Filter & Ansicht");
  return (
    <>
      <button type="button" className={`filter-btn ${active > 0 ? "on" : ""}`} aria-haspopup="dialog" aria-label={label} title={label} onClick={() => setOpen(true)}>
        <IconFilter size={18} aria-hidden />
        {active > 0 && <span className="filter-count" aria-hidden>{num(active)}</span>}
      </button>
      {open && (
        <Modal
          size="sm"
          className="filter-menu"
          label={t("Filter & Ansicht")}
          onClose={() => setOpen(false)}
          footer={
            <>
              <button type="button" disabled={active === 0} onClick={onReset}>{t("Zurücksetzen")}</button>
              <button type="button" className="primary" onClick={() => setOpen(false)}>{t("Fertig")}</button>
            </>
          }
        >
          {children}
        </Modal>
      )}
    </>
  );
}
