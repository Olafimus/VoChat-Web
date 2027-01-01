import type { ReactNode } from "react";
import { wordStage, type LangCode, type LexemeSummary, type WordStage } from "@vochat/shared";
import { addCardFromLexeme } from "../lib/cards";
import { useDisplay } from "../lib/display";
import { num, t } from "../lib/i18n";
import type { CardRow } from "../local/collections";
import { useSession } from "../session";
import { IconCheck, IconIgnore, IconPlus, IconReset, IconSparkles, IconVocab } from "./icons";
import { StarButton } from "./StarButton";
import { CefrBadge } from "./ui";
import { WordView } from "./WordView";
import "./wordrow.css";

export const STATUS_LABEL: Record<CardRow["status"], string> = {
  new: t("neu"),
  learning: t("lernend"),
  review: t("wiederholen"),
  mastered: t("gemeistert"),
};

/** Lernstufe eines Worts, überall gleich beschriftet. */
export const STAGE_LABEL: Record<WordStage, string> = {
  new: t("neu"),
  met: t("kennengelernt"),
  learning: t("in Arbeit"),
  known: t("bekannt"),
  ignored: t("ignoriert"),
};

const STAGE_ICON = { new: IconSparkles, met: IconVocab, learning: IconReset, known: IconCheck, ignored: IconIgnore };

/**
 * Lernstufe als Marke: je Stufe eigenes Symbol, eigene Umrandung und Farbe. `listed`: Bei neuen Wörtern dazusagen, dass sie
 * schon auf der Lernliste stehen. `inline`: schmal im Fließtext statt über die ganze Spalte.
 */
export function StageMark({ stage, listed = false, inline = false }: { stage: WordStage; listed?: boolean; inline?: boolean }) {
  const Icon = STAGE_ICON[stage];
  return (
    <span className={`stage stage-${stage} ${inline ? "inline" : ""}`}>
      <Icon size={14} aria-hidden />
      <span className="stage-text">
        {STAGE_LABEL[stage]}
        {listed && stage === "new" && <small>{t("auf der Lernliste")}</small>}
      </span>
    </span>
  );
}

/** Knopf für ein Wort ohne Karte: sagt, dass es neu ist, und nimmt es auf die Lernliste. */
export function AddButton({ onClick, label, name, title }: { onClick: () => void; label: string; name?: string; title?: string }) {
  return (
    <button type="button" className="wr-new" onClick={onClick} aria-label={name} title={title}>
      <span className="wr-new-stage"><IconSparkles size={12} aria-hidden /> {STAGE_LABEL.new}</span>
      <span className="wr-new-add"><IconPlus size={14} aria-hidden /> {label}</span>
    </button>
  );
}

/**
 * Eine Zeile in jeder Wortliste: links das Wort, darunter die Bedeutung; rechts eine Spalte mit fester Breite – oben Zusatz
 * (Rang, Status), Niveau und Stern, darunter der Knopf. So stehen Marken und Knöpfe bei jedem Wort an derselben Stelle.
 */
export function WordRow({ meta, action, star, tags, onOpen, children, ...word }: {
  lemma: string;
  lang: LangCode;
  lexemeId?: number | null;
  pronunciation?: string | null;
  gloss?: string | null;
  glossLang?: string | null;
  cefr?: string | null;
  pos?: string | null;
  gender?: string | null;
  /** Kurzer Zusatz oben rechts, z. B. der Häufigkeitsrang. */
  meta?: ReactNode;
  /** Knopf oder Stand unten rechts. */
  action: ReactNode;
  /** Favoriten-Stern oben rechts. */
  star: ReactNode;
  /** Marken unter der Bedeutung, z. B. Teile einer Sammlung. */
  tags?: ReactNode;
  onOpen?: () => void;
  /** Aufgeklappter Inhalt unter der Zeile. */
  children?: ReactNode;
}) {
  const { cefr } = useDisplay();
  return (
    <div className="card row-card word-row">
      <div className="wr-main">
        <WordView {...word} cefr={null} onOpen={onOpen} />
        {tags}
      </div>
      <div className="wr-side">
        <span className="wr-meta">
          <span className="wr-note muted small">{meta}</span>
          <span className="wr-level">{cefr && <CefrBadge level={word.cefr} lang={word.lang} />}</span>
          {star}
        </span>
        <span className="wr-action">{action}</span>
      </div>
      {children && <div className="wr-more stack">{children}</div>}
    </div>
  );
}

/** Stand einer Karte, wo sonst der Knopf „Lernen“ steht. */
export const CardState = ({ children }: { children: ReactNode }) => (
  <span className="wr-state"><IconCheck size={14} aria-hidden /> {children}</span>
);

/** Zeile für einen Wörterbuch-Eintrag; gibt es dazu schon eine Karte, steht dort ihre Lernstufe. */
export function DictRow({ item, card, meta, onOpen }: { item: LexemeSummary; card?: CardRow; /** Zusatz statt des Häufigkeitsrangs. */ meta?: ReactNode; onOpen: () => void }) {
  const { collections, user } = useSession();
  return (
    <WordRow
      lemma={item.lemma}
      lang={item.lang}
      lexemeId={item.id}
      pronunciation={item.romanization}
      gloss={item.gloss}
      glossLang={item.glossLang}
      cefr={item.cefr}
      pos={item.pos}
      gender={item.gender}
      onOpen={onOpen}
      star={<StarButton card={card} word={item.lemma} onAdd={() => addCardFromLexeme(collections, item, item.lang, "dictionary", user.nativeLang, true)} />}
      meta={meta ?? (item.frequencyRank ? <span title={t("Häufigkeitsrang")}>#{num(item.frequencyRank)}</span> : null)}
      action={
        card ? <StageMark stage={wordStage(card)} listed /> : (
          <AddButton onClick={() => addCardFromLexeme(collections, item, item.lang, "dictionary", user.nativeLang)} label={t("Lernen")} name={t("{word} lernen", { word: item.lemma })} />
        )
      }
    />
  );
}

/** Zeile für ein Wort aus dem eigenen Wortschatz. */
export function OwnRow({ card: c, onOpen, action, children }: { card: CardRow; onOpen: () => void; action?: ReactNode; children?: ReactNode }) {
  return (
    <WordRow
      lemma={c.lemma}
      lang={c.lang as LangCode}
      lexemeId={c.lexemeId}
      pronunciation={c.pronunciation}
      gloss={c.gloss}
      glossLang={c.glossLang}
      cefr={c.cefr}
      onOpen={onOpen}
      star={<StarButton card={c} word={c.lemma} />}
      action={<><StageMark stage={wordStage(c)} listed />{action}</>}
    >
      {children}
    </WordRow>
  );
}
