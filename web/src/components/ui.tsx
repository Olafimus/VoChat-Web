import { Fragment, type ReactNode } from "react";
import { furiganaParts, LANGUAGES, levelLabel, UI_LANGS, wordRomaji, type LangCode, type UiLang } from "@vochat/shared";
import { useDisplay } from "../lib/display";
import { TapWords } from "./TapWords";
import { useSession } from "../session";
import { langName, switchUiLang, t, uiLang } from "../lib/i18n";

export function LangBadge({ lang }: { lang: LangCode }) {
  return <span className="badge">{langName(lang)}</span>;
}

/** Kleines Sprachkürzel vor einer Bedeutung, die nicht in der Muttersprache vorliegt (z. B. englischer Rückfall). */
export function GlossLangTag({ lang }: { lang: string }) {
  return <span className="badge subtle gloss-lang" title={langName(lang)}>{lang.toUpperCase()}</span>;
}

/** Niveau-Badge; mit `lang` in der Skala der Sprache (Japanisch: JLPT N5–N1). */
/** Übersetzung eines Beispielsatzes; ist sie nicht in der Muttersprache, steht ein Sprachkürzel davor. */
export function Translation({ text, lang }: { text: string; lang?: string | null }) {
  const { user } = useSession();
  return <>{lang && lang !== user.nativeLang && <><GlossLangTag lang={lang} />{" "}</>}{text}</>;
}

export function CefrBadge({ level, lang }: { level: string | null | undefined; lang?: string | null }) {
  if (!level) return null;
  return <span className={`badge cefr cefr-${level[0]}`}>{levelLabel(lang, level)}</span>;
}

/** Umschrift eines japanischen Texts; leer, wenn es keine gibt oder sie ausgeschaltet ist. */
export function Romaji({ text, block }: { text: string | null | undefined; /** Eigene Zeile (Sätze) statt neben dem Wort. */ block?: boolean }) {
  const { romaji } = useDisplay();
  if (!romaji || !text) return null;
  return <span className={`romaji ${block ? "is-block" : ""}`} lang="ja-Latn" dir="ltr">{text}</span>;
}

/**
 * Text mit Furigana (`食[た]べる`): die Lesung klein über den Kanji, wenn eingeschaltet. Sie entsteht per CSS, damit Kopieren
 * und Suchen den reinen Text sehen.
 */
export function Furigana({ text }: { text: string }) {
  const { furigana } = useDisplay();
  return (
    <>
      {furiganaParts(text).map((p, i) =>
        p.ruby && furigana ? <ruby key={i}>{p.text}<rt data-ruby={p.ruby} /></ruby> : <Fragment key={i}>{p.text}</Fragment>,
      )}
    </>
  );
}

/**
 * Text in der Sprache der Lemma: Persisch wird rechts-nach-links dargestellt. Japanisch in Kana bekommt seine Umschrift dazu;
 * `romaji` gibt sie für Sätze und Kanji vor, `false` lässt sie weg. `furigana` ist derselbe Text mit Lesungen über den Kanji.
 */
export function Lemma({ lang, children, romaji, furigana }: { lang: LangCode; children: ReactNode; romaji?: string | false | null; furigana?: string | null }) {
  const word = (
    <span className="lemma" lang={lang} dir={LANGUAGES[lang].dir}>
      {furigana ? <Furigana text={furigana} /> : children}
    </span>
  );
  if (lang !== "ja" || romaji === false) return word;
  const text = romaji ?? (typeof children === "string" ? wordRomaji(children) : null);
  return text ? <span className="with-romaji">{word} <Romaji text={text} /></span> : word;
}

/** Beispielsatz mit antippbaren Wörtern, die Umschrift in eigener Zeile darunter. */
export function Sentence({ lang, text, romaji, furigana }: { lang: LangCode; text: string; romaji?: string | null; furigana?: string | null }) {
  return (
    <span className="sentence">
      <Lemma lang={lang} romaji={false}><TapWords lang={lang} text={furigana || text} /></Lemma>
      {lang === "ja" && <Romaji text={romaji} block />}
    </span>
  );
}

/**
 * Umschalter der Oberflächensprache, jede in eigener Schrift. Die App lädt dabei neu: `beforeSwitch` sichert vorher
 * ungespeicherte Angaben (false = nicht wechseln).
 */
export function UiLangSwitch({ beforeSwitch, compact = false }: { beforeSwitch?: () => boolean | Promise<boolean>; compact?: boolean }) {
  const pick = async (next: UiLang) => {
    if (next === uiLang()) return;
    // Angefangene Anmeldedaten werden bewusst nirgends zwischengespeichert: lieber nachfragen.
    const typed = [...document.querySelectorAll<HTMLInputElement>('input[type="email"], input[type="password"]')].some((i) => i.value);
    if (typed && !window.confirm(t("Deine Eingaben im Anmeldeformular gehen beim Sprachwechsel verloren. Trotzdem wechseln?"))) return;
    if (beforeSwitch && !(await beforeSwitch())) return;
    switchUiLang(next);
  };
  return (
    <div className={`segmented three ui-lang ${compact ? "compact" : ""}`} role="radiogroup" aria-label={t("Sprache der Oberfläche")}>
      {UI_LANGS.map((l) => (
        <button key={l} type="button" role="radio" aria-checked={l === uiLang()} className={l === uiLang() ? "on" : ""} lang={l} dir={LANGUAGES[l].dir} onClick={() => void pick(l)}>
          {LANGUAGES[l].nativeName}
        </button>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty muted">{children}</div>;
}
