import { useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import type { LangCode, LexemeSummary } from "@vochat/shared";
import { useSession } from "../session";
import { chatMessages, type LocalMessage } from "../lib/chatStore";
import { addCardFromLexeme, allGlosses } from "../lib/cards";
import type { CardRow, MessageRow } from "../local/collections";
import { CardExtras } from "./CardExtras";
import { CardLearning } from "./CardLearning";
import { LexemeInfo } from "./LexemeInfo";
import { WordView } from "./WordView";
import { IconChats, IconClose, IconPlus } from "./icons";

const MAX_CHAT_HITS = 6;

type Props = { onClose: () => void } & ({ card: CardRow } | { lexeme: LexemeSummary });

/**
 * Alles zu einem Wort an einer Stelle (z. B. beim Lernen nach der Antwort): Bedeutungen,
 * eigene Beispiele und Notizen, Wörterbuch-Eintrag, Fundstellen in Chats und Lernverlauf.
 * Mit `lexeme` statt `card` für Wörterbuch-Einträge; gibt es dazu schon eine Karte, wird sie gezeigt.
 */
export function WordDetails(props: Props) {
  const { onClose } = props;
  const { collections, user } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const lexeme = "lexeme" in props ? props.lexeme : null;
  const card = "card" in props ? props.card : (cards.find((c) => !c.deleted && c.lexemeId === lexeme?.id) ?? null);
  const word = card
    ? { lemma: card.lemma, lang: card.lang as LangCode, lexemeId: card.lexemeId, pronunciation: card.pronunciation, glosses: allGlosses(card) }
    : { lemma: lexeme!.lemma, lang: lexeme!.lang, lexemeId: lexeme!.id, pronunciation: lexeme!.romanization, glosses: lexeme!.gloss ? [lexeme!.gloss] : [] };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="sheet" onClick={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={`Details zu ${word.lemma}`}>
      <div className="card stack word-details">
        <div className="row nowrap">
          <div className="grow">
            <WordView lexemeId={word.lexemeId} lemma={word.lemma} lang={word.lang} pronunciation={word.pronunciation} large />
          </div>
          {!card && lexeme && (
            <button className="small-btn primary" onClick={() => addCardFromLexeme(collections, lexeme, lexeme.lang, "dictionary", user.nativeLang)}>
              <IconPlus size={15} aria-hidden /> Lernen
            </button>
          )}
          <button className="small-btn" onClick={onClose} aria-label="Schließen" autoFocus>
            <IconClose size={16} aria-hidden />
          </button>
        </div>
        {word.glosses.length > 0 && <div className="answer">{word.glosses.join(" · ")}</div>}
        {card && <CardExtras card={card} />}
        {word.lexemeId && (
          <section className="stack">
            <b>Aus dem Wörterbuch</b>
            <LexemeInfo lexemeId={word.lexemeId} lang={word.lang} />
          </section>
        )}
        <ChatHits lemma={word.lemma} lang={word.lang} />
        {card && <CardLearning card={card} />}
      </div>
    </div>
  );
}

/** Wort als ganzes Wort finden; Schriften ohne Wortgrenzen (Japanisch) per Teilstring. */
function wordMatcher(lemma: string): (text: string) => number {
  const escaped = lemma.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (!escaped) return () => -1;
  const re = /[぀-ヿ一-鿿]/u.test(lemma) ? new RegExp(escaped, "u") : new RegExp(`(?<![\\p{L}\\p{M}])${escaped}(?![\\p{L}\\p{M}])`, "iu");
  return (text) => text.search(re);
}

/** Ausschnitt um die Fundstelle, damit lange Nachrichten lesbar bleiben. */
const snippet = (text: string, at: number) => {
  const start = Math.max(0, at - 40);
  const end = Math.min(text.length, at + 80);
  return `${start > 0 ? "… " : ""}${text.slice(start, end).trim()}${end < text.length ? " …" : ""}`;
};

/** Fundstellen des Wortes in den lokal gespeicherten Chats (Unterhaltungen und Assistent). */
function ChatHits({ lemma, lang }: { lemma: string; lang: LangCode }) {
  const { collections } = useSession();
  const peer = (useLiveQuery(() => chatMessages).data ?? []) as LocalMessage[];
  const assistant = (useLiveQuery(() => collections.messages).data ?? []) as MessageRow[];

  const hits = useMemo(() => {
    const find = wordMatcher(lemma);
    const out: { key: string; to: string; label: string; text: string; at: number }[] = [];
    for (const m of peer) {
      if (m.deleted || m.kind !== "text") continue;
      const i = find(m.body);
      if (i >= 0) out.push({ key: `p${m.key}`, to: `/chat/${m.conversationId}`, label: "Chat", text: snippet(m.body, i), at: m.createdAt });
    }
    for (const m of assistant) {
      if (m.deleted || m.kind !== "text") continue;
      const i = find(m.body);
      if (i >= 0) out.push({ key: `a${m.id}`, to: "/chat/assistant", label: "Assistent", text: snippet(m.body, i), at: m.createdAt });
    }
    return out.sort((a, b) => b.at - a.at).slice(0, MAX_CHAT_HITS);
  }, [peer, assistant, lemma]);

  if (hits.length === 0) return null;
  return (
    <section className="stack">
      <b className="icon-line"><IconChats size={16} aria-hidden /> In deinen Chats</b>
      <ul className="chat-hits">
        {hits.map((h) => (
          <li key={h.key}>
            <Link to={h.to}>
              <span className="badge subtle">{h.label}</span> <span lang={lang}>{h.text}</span>
            </Link>
            <div className="muted small">{new Date(h.at).toLocaleDateString("de-DE")}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
