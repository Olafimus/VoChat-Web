import type { ReactNode } from "react";
import type { LangCode, LexemeSummary } from "@vochat/shared";
import { addCardFromLexeme } from "../lib/cards";
import { useDisplay } from "../lib/display";
import { num, t } from "../lib/i18n";
import type { CardRow } from "../local/collections";
import { useSession } from "../session";
import { IconCheck, IconPlus } from "./icons";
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

/** Zeile für einen Wörterbuch-Eintrag; gibt es dazu schon eine Karte, steht dort ihr Lernstand. */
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
        card ? <CardState>{STATUS_LABEL[card.status]}</CardState> : (
          <button type="button" onClick={() => addCardFromLexeme(collections, item, item.lang, "dictionary", user.nativeLang)} aria-label={t("{word} lernen", { word: item.lemma })}>
            <IconPlus size={15} aria-hidden /> {t("Lernen")}
          </button>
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
      meta={action ? STATUS_LABEL[c.status] : null}
      action={action ?? <CardState>{STATUS_LABEL[c.status]}</CardState>}
    >
      {children}
    </WordRow>
  );
}
