import { Fragment, type ReactNode } from "react";
import { LANGUAGES, type LangCode, type LocalText } from "@vochat/shared";
import { localText, num, t, uiLang } from "../../lib/i18n";
import { useLessonReading } from "../../lib/grammar";
import { IconBack } from "../icons";
import { TapWords } from "../TapWords";
import { Furigana, Romaji } from "../ui";

/** Text in der Lernsprache: richtige Schreibrichtung, auch innerhalb einer persischen Oberfläche. */
export function Target({ lang, children, className }: { lang: LangCode; children: ReactNode; className?: string }) {
  return (
    <bdi className={className} lang={lang} dir={LANGUAGES[lang].dir}>
      {children}
    </bdi>
  );
}

/** `**fett**` als Elemente, ohne HTML einzufügen. Mit `lang` stehen japanische Lesungen über den Kanji, mit `tap` ist jedes Wort antippbar. */
export function Rich({ text, lang, tap }: { text: string; lang?: LangCode; /** Text ist ganz in der Lernsprache. */ tap?: boolean }) {
  const { furigana } = useLessonReading(lang, text);
  if (tap && lang) return <TapWords lang={lang} text={furigana} />;
  return (
    <>
      {furigana.split(/\*\*(.+?)\*\*/).map((part, i) => (i % 2 ? <strong key={i}><bdi><Furigana text={part} /></bdi></strong> : <Fragment key={i}><Furigana text={part} /></Fragment>))}
    </>
  );
}

/** Umschrift eines japanischen Lektionstexts in eigener Zeile. */
export function LessonRomaji({ lang, text }: { lang: LangCode; text: string }) {
  return <Romaji text={useLessonReading(lang, text).romaji} block />;
}

/** Satz mit Lücke `___`; `filled` steht in der Lücke. */
export function Gap({ text, filled, state }: { text: string; filled?: string | null; state?: "right" | "wrong" }) {
  const [before, ...after] = text.split("___");
  return (
    <>
      <Furigana text={before!} />
      {after.length > 0 && <span className={`gr-gap ${state ? `is-${state}` : ""}`}>{filled ? <Furigana text={filled} /> : " "}</span>}
      <Furigana text={after.join("___")} />
    </>
  );
}

/**
 * Übersetzung eines Beispiels oder einer Aufgabe: in der Muttersprache, sonst in der Oberflächensprache,
 * sonst Englisch – nie in der Lernsprache selbst.
 */
export function translationFor(text: Partial<LocalText>, lang: string, native: string): { text: string; lang: LangCode } | null {
  for (const to of [native, uiLang(), "en", "de"] as const) {
    if (to === lang || (to !== "de" && to !== "en" && to !== "fa")) continue;
    const found = text[to];
    if (found) return { text: found, lang: to };
  }
  return null;
}

export const explain = (text: LocalText): string => localText(text);

/** Kopf einer Übungsrunde: zurück, Name, Stand und Balken. */
export function SessionTop({ label, done, total, right, onExit }: { label: string; done: number; total: number; right: number; onExit: () => void }) {
  return (
    <>
      <div className="row gr-top">
        <button type="button" className="small-btn" onClick={onExit}>
          <IconBack size={15} className="gr-flip" aria-hidden /> {t("Übersicht")}
        </button>
        <span className="badge">{label}</span>
        <span className="muted small grow">
          {num(Math.min(done, total))}/{num(total)}
          {done > 0 && <> · {t("{n} richtig", { n: right })}</>}
        </span>
      </div>
      <div className="pack-bar" aria-hidden>
        <span style={{ width: `${total ? Math.round((done / total) * 100) : 0}%` }} />
      </div>
    </>
  );
}
