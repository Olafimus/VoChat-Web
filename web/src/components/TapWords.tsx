import { createContext, Fragment, useContext, useMemo, useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { LANGUAGES, textSpans, wordRuns, type LangCode, type LexemeSummary, type RunPart, type WordRun } from "@vochat/shared";
import { useDisplay } from "../lib/display";
import { t } from "../lib/i18n";
import { prefs } from "../lib/prefs";

export interface PeekWord {
  lang: LangCode;
  word: string;
  parts: RunPart[];
  /** Schon nachgeschlagener Eintrag; sonst wird `word` gesucht. */
  lexeme?: LexemeSummary;
  /** Gleich mit dem Kennenlernen beginnen. */
  meet?: boolean;
  /** Satz, in dem das Wort steht (für die Merkliste). */
  context?: string | null;
  /** Wort in ein Textfeld einfügen; danach schließt sich der Dialog. */
  onInsert?: (text: string) => void;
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

/** Reiner Text ohne Auszeichnungen (Chatnachrichten): `[…]` und `**` bleiben stehen, wie sie getippt wurden. */
function plainRuns(lang: LangCode, raw: string): WordRun[] {
  const text = raw.normalize("NFC");
  const out: WordRun[] = [];
  let pos = 0;
  for (const s of textSpans(lang, text)) {
    if (s.at > pos) out.push({ word: null, parts: [{ text: text.slice(pos, s.at) }] });
    out.push({ word: s.text, parts: [{ text: s.text }] });
    pos = s.at + s.text.length;
  }
  if (pos < text.length) out.push({ word: null, parts: [{ text: text.slice(pos) }] });
  return out;
}

/**
 * Text, dessen Wörter sich einzeln antippen lassen. `text` darf Furigana (`食[た]べる`) und `**fett**` enthalten. Per Tab ist nur ein
 * Wort je Text erreichbar, mit den Pfeiltasten die anderen – sonst wäre jeder Satz eine lange Reihe von Stopps.
 */
export function TapWords({ lang, text, plain = false, context, classFor }: { lang: LangCode; text: string; plain?: boolean; context?: string; /** Zusätzliche Klasse je Wort, z. B. „unbekannt“. */ classFor?: (word: string) => string | undefined }) {
  const runs = useMemo(() => (plain ? plainRuns(lang, text) : wordRuns(lang, text)), [lang, text, plain]);
  const first = runs.findIndex((r) => r.word);
  return runs.map((r, i) =>
    r.word ? (
      <TapWord key={i} lang={lang} word={r.word} parts={r.parts} context={context} tabIndex={i === first ? 0 : -1} className={classFor?.(r.word)}>
        <RunParts parts={r.parts} />
      </TapWord>
    ) : (
      <RunParts key={i} parts={r.parts} />
    ),
  );
}

/** Ein einzelnes antippbares Wort. */
export function TapWord({ lang, word, parts, context, tabIndex = 0, className, children }: PeekWord & { tabIndex?: number; className?: string; children: ReactNode }) {
  const open = useContext(PeekContext);
  /** Was vor dem Antippen den Fokus hatte (z. B. „Weiter“), bekommt ihn nach dem Schließen zurück. */
  const before = useRef<HTMLElement | null>(null);
  if (!open) return children;
  const click = (e: MouseEvent) => {
    e.stopPropagation();
    if (!window.getSelection()?.isCollapsed) return; // Text markiert statt getippt
    const last = before.current;
    // Auf Touch-Geräten nicht zurück in ein Textfeld: Sonst klappt nach dem Schließen die Tastatur auf.
    if (last?.matches("input, textarea") && window.matchMedia("(pointer: coarse)").matches) last.blur();
    else if (last?.isConnected && last !== document.body) last.focus({ preventScroll: true });
    open({ lang, word, parts, context });
  };
  const key = (e: KeyboardEvent<HTMLElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      e.stopPropagation();
      open({ lang, word, parts, context });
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
      className={className ? `tap-word ${className}` : "tap-word"}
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
