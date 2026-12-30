import { createContext, Fragment, useContext, useMemo, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { LANGUAGES, wordRuns, type LangCode, type RunPart } from "@vochat/shared";
import { useDisplay } from "../lib/display";
import { t } from "../lib/i18n";
import { prefs } from "../lib/prefs";

export interface PeekWord {
  lang: LangCode;
  word: string;
  parts: RunPart[];
}

/** Öffnet die Übersetzung eines angetippten Worts (siehe WordPeek.tsx). */
export const PeekContext = createContext<((word: PeekWord) => void) | null>(null);

export const TAPPED_KEY = "vochat.wordTapped";

/** Teile eines Worts: Lesung über den Kanji (wenn eingeschaltet), Fettes fett. */
export function RunParts({ parts }: { parts: RunPart[] }) {
  const { furigana } = useDisplay();
  return parts.map((p, i) => {
    const text = p.ruby && furigana ? <ruby>{p.text}<rt data-ruby={p.ruby} /></ruby> : p.text;
    return p.bold ? <strong key={i}>{text}</strong> : <Fragment key={i}>{text}</Fragment>;
  });
}

/**
 * Text, dessen Wörter sich einzeln antippen lassen. `text` darf Furigana (`食[た]べる`) und `**fett**` enthalten. Per Tab ist nur ein
 * Wort je Text erreichbar, mit den Pfeiltasten die anderen – sonst wäre jeder Satz eine lange Reihe von Stopps.
 */
export function TapWords({ lang, text }: { lang: LangCode; text: string }) {
  const runs = useMemo(() => wordRuns(lang, text), [lang, text]);
  const first = runs.findIndex((r) => r.word);
  return runs.map((r, i) =>
    r.word ? (
      <TapWord key={i} lang={lang} word={r.word} parts={r.parts} tabIndex={i === first ? 0 : -1}>
        <RunParts parts={r.parts} />
      </TapWord>
    ) : (
      <RunParts key={i} parts={r.parts} />
    ),
  );
}

/** Ein einzelnes antippbares Wort. */
export function TapWord({ lang, word, parts, tabIndex = 0, children }: PeekWord & { tabIndex?: number; children: ReactNode }) {
  const open = useContext(PeekContext);
  /** Was vor dem Antippen den Fokus hatte (z. B. „Weiter“), bekommt ihn nach dem Schließen zurück. */
  const before = useRef<HTMLElement | null>(null);
  if (!open) return children;
  const click = (e: MouseEvent) => {
    e.stopPropagation();
    if (!window.getSelection()?.isCollapsed) return; // Text markiert statt getippt
    if (before.current?.isConnected && before.current !== document.body) before.current.focus({ preventScroll: true });
    open({ lang, word, parts });
  };
  const key = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      open({ lang, word, parts });
      return;
    }
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...(e.currentTarget.closest("[lang]")?.querySelectorAll<HTMLElement>(".tap-word") ?? [])];
    all[all.indexOf(e.currentTarget) + (LANGUAGES[lang].dir === "rtl" ? -step : step)]?.focus();
  };
  return (
    <span
      className="tap-word"
      role="button"
      tabIndex={tabIndex}
      aria-haspopup="dialog"
      onPointerDown={() => void (before.current = document.activeElement as HTMLElement | null)}
      onClick={click}
      onKeyDown={key}
    >
      {children}
    </span>
  );
}

/** Kurzer Hinweis unter Beispielen, bis zum ersten Mal ein Wort angetippt wurde. */
export function TapHint() {
  const open = useContext(PeekContext);
  const show = useMemo(() => !prefs.get(TAPPED_KEY), []);
  return open && show ? <p className="tap-hint muted small">{t("Tipp: Jedes Wort lässt sich antippen und übersetzen.")}</p> : null;
}
