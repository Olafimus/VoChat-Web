import { useEffect, useRef, useState, type ReactNode } from "react";
import { num, t } from "../../lib/i18n";
import { SessionTop } from "./parts";

export interface ChoiceOption {
  value: string;
  /** Feste Farbe (Genus) beim Artikel-Trainer. */
  tone?: "m" | "f" | "n";
}

export interface ChoiceItem {
  id: string;
  prompt: (answered: boolean, right: boolean) => ReactNode;
  options: ChoiceOption[];
  answer: string;
  /** Erklärung nach der Antwort. */
  feedback: ReactNode;
  /** Zeile in der Fehlerliste. */
  summary: ReactNode;
  record: (right: boolean) => void;
}

/** Runde der Artikel- und Formentrainer: wählen (Tasten 1–4), Rückmeldung, am Ende die Fehler. */
export function ChoiceRound({ label, items, onExit, onAgain }: { label: string; items: ChoiceItem[]; onExit: () => void; onAgain: () => void }) {
  const [at, setAt] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [wrong, setWrong] = useState<ChoiceItem[]>([]);
  const nextButton = useRef<HTMLButtonElement>(null);
  const item = items[at];
  const right = !!item && picked === item.answer;
  const done = at + (picked !== null ? 1 : 0);

  const choose = (value: string) => {
    if (!item || picked !== null) return;
    setPicked(value);
    item.record(value === item.answer);
    if (value !== item.answer) setWrong((w) => [...w, item]);
  };
  const next = () => {
    setPicked(null);
    setAt((i) => i + 1);
  };

  useEffect(() => {
    if (picked !== null) nextButton.current?.focus({ preventScroll: true });
  }, [picked]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const option = item?.options[Number(e.key) - 1];
      if (option && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey) choose(option.value);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="gr-session">
      <SessionTop label={label} done={done} total={items.length} right={done - wrong.length} onExit={onExit} />
      {item ? (
        <div key={item.id} className={`card gr-card ${picked === null ? "" : right ? "fb-right" : "fb-wrong"}`} data-choice-task>
          <div className="gr-prompt">{item.prompt(picked !== null, right)}</div>
          <div className={`gr-options ${item.options.some((o) => o.tone) ? "gr-articles" : ""}`}>
            {item.options.map((o, i) => {
              const isRight = picked !== null && o.value === item.answer;
              const isWrong = picked === o.value && !isRight;
              return (
                <button
                  type="button"
                  key={o.value}
                  className={`${o.tone ? `gr-article g-${o.tone}` : "choice"} ${isRight ? "is-right" : ""} ${isWrong ? "is-wrong" : ""}`}
                  disabled={picked !== null}
                  onClick={() => choose(o.value)}
                >
                  <span className="choice-key small" aria-hidden>{num(i + 1)}</span>
                  <bdi lang="de" dir="ltr">{o.value}</bdi>
                </button>
              );
            })}
          </div>
          <div className="gr-feedback" role="status">
            {picked !== null && (
              <div className={`verdict verdict-${right ? "correct" : "wrong"}`}>
                <b>{right ? t("Richtig!") : t("Leider falsch.")}</b>
                {item.feedback}
              </div>
            )}
          </div>
          <div className="gr-foot">
            <button type="button" ref={nextButton} className="primary wide" disabled={picked === null} onClick={next}>{t("Weiter")}</button>
          </div>
        </div>
      ) : (
        <div className="card center-card stack" data-grammar-result>
          <h2>{t("Geschafft!")}</h2>
          <p className="gr-score">{t("{right} von {total} richtig", { right: items.length - wrong.length, total: items.length })}</p>
          {wrong.length > 0 && (
            <>
              <h3>{t("Deine Fehler")}</h3>
              <ul className="gr-mistakes">
                {wrong.map((w) => (
                  <li key={w.id}>{w.summary}</li>
                ))}
              </ul>
            </>
          )}
          <div className="row center-row">
            <button type="button" onClick={onAgain}>{t("Noch einmal")}</button>
            <button type="button" className="primary" onClick={onExit} autoFocus>{t("Zur Übersicht")}</button>
          </div>
        </div>
      )}
    </div>
  );
}
