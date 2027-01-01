import { useLiveQuery } from "@tanstack/react-db";
import type { LangCode, LexemeSummary } from "@vochat/shared";
import { addCardFromLexeme, findCard, setStarred } from "../lib/cards";
import { t } from "../lib/i18n";
import type { CardRow } from "../local/collections";
import { useSession } from "../session";
import { IconStar } from "./icons";
import "./star.css";

/**
 * Stern: Wort als Favorit merken (wichtig oder schwierig; kommt öfter dran und wird strenger gewertet). Ohne Karte legt `onAdd`
 * sie gleich als Favorit an. Auf Lernkarten steht das Wort nicht im Namen des Knopfs (`word` weglassen), sonst verriete er die Lösung.
 */
export function StarButton({ card, word, onAdd, className = "" }: { card?: CardRow | null; word?: string; onAdd?: () => void; className?: string }) {
  const { collections } = useSession();
  const on = !!card?.starred;
  const label = word ? t("{word} als Favorit", { word }) : t("Als Favorit merken");
  return (
    <button
      type="button"
      className={`star-btn ${on ? "on" : ""} ${className}`}
      aria-pressed={on}
      aria-label={label}
      title={on ? t("Favorit entfernen") : t("Als Favorit merken")}
      onClick={() => (card ? setStarred(collections, card, !on) : onAdd?.())}
    >
      <IconStar size={20} aria-hidden />
    </button>
  );
}

/** Stern für einen Wörterbuch-Eintrag; sucht die Karte dazu selbst. Für kurze Listen, z. B. in Chats. */
export function LexemeStar({ lexeme, lang, origin }: { lexeme: LexemeSummary; lang: LangCode; origin: string }) {
  const { collections, user } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  return (
    <StarButton
      card={findCard(cards, lang, lexeme.lemma, lexeme.id, true)}
      word={lexeme.lemma}
      onAdd={() => addCardFromLexeme(collections, lexeme, lang, origin, user.nativeLang, true)}
    />
  );
}
