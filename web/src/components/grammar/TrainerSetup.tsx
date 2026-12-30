import type { ReactNode } from "react";
import { CEFR_LEVELS, type TrainerNoun } from "@vochat/shared";
import { num, t, tn } from "../../lib/i18n";
import { prefs } from "../../lib/prefs";

export type Scope = "my" | (typeof CEFR_LEVELS)[number];
/** Ab so vielen eigenen Nomen sind sie die Vorauswahl. */
export const MY_MIN = 10;

export function readSettings<T>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...(JSON.parse(prefs.get(key) ?? "{}") as Partial<T>) };
  } catch {
    return fallback;
  }
}

/** Gewählter Umfang; ohne Wahl bzw. wenn er leer ist: eigene Wörter ab 10, sonst A1. */
export function scopedNouns(wanted: Scope | null, nouns: TrainerNoun[], mine: TrainerNoun[]): { scope: Scope; list: TrainerNoun[] } {
  const of = (s: Scope) => (s === "my" ? mine : nouns.filter((n) => n.v === s));
  const scope = wanted && of(wanted).length ? wanted : mine.length >= MY_MIN ? "my" : "A1";
  return { scope, list: of(scope) };
}

/** Umfang und weitere Wahl eines Trainers, darunter der Start. */
export function TrainerSetup({
  nouns,
  mine,
  scope,
  onScope,
  count,
  ready,
  onStart,
  onReset,
  children,
}: {
  nouns: TrainerNoun[];
  mine: TrainerNoun[];
  scope: Scope;
  onScope: (scope: Scope) => void;
  /** Nomen im gewählten Umfang. */
  count: number;
  ready: boolean;
  onStart: () => void;
  onReset: () => void;
  children: ReactNode;
}) {
  const levels = CEFR_LEVELS.filter((l) => nouns.some((n) => n.v === l));
  return (
    <div className="card stack gr-setup">
      <div className="stack-tight">
        <span className="gr-label">{t("Wörter")}</span>
        <div className="chips">
          <button type="button" className={`chip ${scope === "my" ? "on" : ""}`} aria-pressed={scope === "my"} disabled={!mine.length} onClick={() => onScope("my")}>
            {t("Meine Wörter")} ({num(mine.length)})
          </button>
          {levels.map((l) => (
            <button type="button" key={l} className={`chip ${scope === l ? "on" : ""}`} aria-pressed={scope === l} onClick={() => onScope(l)}>
              {l}
            </button>
          ))}
        </div>
        <span className="muted small">{tn(count, "{n} Nomen", "{n} Nomen")}</span>
      </div>
      {children}
      <div className="row">
        <button type="button" className="small-btn" onClick={onReset}>{t("Zurücksetzen")}</button>
        <span className="grow" />
        <button type="button" className="primary" disabled={!ready || !count} onClick={onStart}>{t("Runde starten")}</button>
      </div>
    </div>
  );
}
