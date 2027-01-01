import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { type LangCode, type LexemeSummary } from "@vochat/shared";
import { useSession } from "../session";
import { langName, t, uiLocale } from "../lib/i18n";
import { scanMessages } from "../lib/chatStore";
import { addCardFromLexeme, allGlosses, findCard } from "../lib/cards";
import type { CardRow, MessageRow } from "../local/collections";
import { CardExtras } from "./CardExtras";
import { CardLearning } from "./CardLearning";
import { DictForms, FormOf, groupSenses, hasDictForms, Relations, useLexemeDetail } from "./LexemeInfo";
import { hasForms } from "../lib/forms";
import { FormStatus } from "./forms/FormStatus";
import { Modal, type ModalSection } from "./Modal";
import { Recordings } from "./Recordings";
import { StarButton } from "./StarButton";
import { TapHint } from "./TapWords";
import { CefrBadge, Sentence, Translation } from "./ui";
import { WordView } from "./WordView";
import { IconBack, IconChats, IconInfo, IconLink, IconNotes, IconPlus, IconStats, IconVocab } from "./icons";

const MAX_CHAT_HITS = 6;

type Props = { onClose: () => void } & ({ card: CardRow } | { lexeme: LexemeSummary });

/**
 * Alles zu einem Wort an einer Stelle (z. B. beim Lernen nach der Antwort), in Abschnitten: Bedeutung, Beispiele, Formen,
 * verwandte Wörter, Lernverlauf und Fundstellen in Chats. Mit `lexeme` statt `card` für Wörterbuch-Einträge; gibt es dazu
 * schon eine Karte, wird sie gezeigt. Tippt man auf Grundwort oder Form, wechselt der ganze Dialog dorthin („zurück“ geht den
 * Weg rückwärts).
 */
export function WordDetails(props: Props) {
  const { onClose } = props;
  const { collections, user } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const [section, setSection] = useState("meaning");
  const [trail, setTrail] = useState<number[]>([]);

  const start = "card" in props ? { lang: props.card.lang as LangCode, id: props.card.lexemeId ?? null } : { lang: props.lexeme.lang, id: props.lexeme.id };
  const lang = start.lang;
  const id = trail.at(-1) ?? start.id;
  const { detail, error } = useLexemeDetail(id, lang);
  const lexeme: LexemeSummary | null = trail.length === 0 && "lexeme" in props ? props.lexeme : detail;
  const card = trail.length === 0 && "card" in props ? props.card : ((lexeme && findCard(cards, lang, lexeme.lemma, lexeme.id, true)) ?? null);
  // Übergebene Karten können ein älterer Stand sein; der Stern zeigt immer den aktuellen.
  const liveCard = card && (cards.find((c) => c.id === card.id) ?? card);
  const lemma = card?.lemma ?? lexeme?.lemma ?? "";
  const pronunciation = card?.pronunciation ?? lexeme?.romanization ?? null;
  const glosses = card ? allGlosses(card) : lexeme?.gloss ? [lexeme.gloss] : [];

  /** Nur anlegen, wenn es die Karte noch nicht gibt. */
  const add = (entry: LexemeSummary, starred = false) => {
    if (!findCard(collections.cards.toArray as CardRow[], lang, entry.lemma, entry.id, true)) addCardFromLexeme(collections, entry, lang, "dictionary", user.nativeLang, starred);
  };
  const open = (next: number) => {
    setTrail((prev) => [...prev, next]);
    setSection("meaning");
  };
  const hits = useChatHits(lemma);
  const own = card?.examples ?? [];
  const senses = detail ? groupSenses(detail) : [];
  const status = error ? <div className="muted">{error}</div> : id !== null && !detail ? <div className="muted">{t("Lade Details …")}</div> : null;
  const [native, others] = [senses.filter(([l]) => l === user.nativeLang), senses.filter(([l]) => l !== user.nativeLang)];
  const examples = detail?.examples ?? [];
  const relations = detail?.relations ?? [];

  const senseBlock = ([glossLang, list]: (typeof senses)[number]) => (
    <section key={glossLang} className={`wm-block ${glossLang === user.nativeLang ? "wm-main" : ""}`}>
      <h3>{langName(glossLang)}</h3>
      <ol className="wm-senses">
        {list.slice(0, 12).map((s) => (
          <li key={`${s.position}-${s.gloss}`}><span>{s.gloss}</span></li>
        ))}
      </ol>
    </section>
  );

  const sections: ModalSection[] = [
    {
      id: "meaning",
      label: t("Bedeutung"),
      icon: <IconInfo size={18} aria-hidden />,
      content: (
        <div className="wm-grid">
          <div className="stack">
            {detail && <FormOf detail={detail} lang={lang} onOpen={open} />}
            {native.length > 0 ? native.map(senseBlock) : glosses.length > 0 && (
              <section className="wm-block wm-main">
                <h3>{id === null ? t("Deine Bedeutung") : user.nativeLang ? langName(user.nativeLang) : t("Bedeutung")}</h3>
                <ol className="wm-senses">{glosses.map((g) => <li key={g}><span>{g}</span></li>)}</ol>
              </section>
            )}
            {card && <CardExtras card={card} showExamples={false} />}
            {others.map(senseBlock)}
            {status}
            {detail?.offline && <div className="muted small">{t("Offline aus den Daten auf diesem Gerät – ohne Beispielsätze.")}</div>}
          </div>
          <div className="stack">
            {id !== null && (
              <section className="wm-block">
                <h3>{t("Aussprache")}</h3>
                {(pronunciation || detail?.ipa) && (
                  <div>{[pronunciation, detail?.ipa ? `IPA ${detail.ipa}` : null].filter(Boolean).join(" · ")}</div>
                )}
                <Recordings lexemeId={id} lemma={lemma} />
              </section>
            )}
            {detail && (detail.cefr || detail.categories.length > 0) && (
              <section className="wm-block">
                <h3>{t("Einordnung")}</h3>
                <div className="chips">
                  <CefrBadge level={detail.cefr} lang={lang} />
                  {detail.categories.slice(0, 12).map((c) => <span key={c.name} className="chip">{c.name}</span>)}
                </div>
              </section>
            )}
          </div>
        </div>
      ),
    },
    {
      id: "examples",
      label: t("Beispiele"),
      icon: <IconVocab size={18} aria-hidden />,
      count: own.length + examples.length,
      disabled: own.length + examples.length === 0,
      content: (
        <>
          {own.length > 0 && <ExampleBlock title={t("Eigene Sätze")} list={own} lang={lang} />}
          {examples.length > 0 && <ExampleBlock title={own.length > 0 ? t("Aus dem Wörterbuch") : t("Beispielsätze")} list={examples.slice(0, 12)} lang={lang} />}
        </>
      ),
    },
  ];
  if (id !== null) {
    const forms = !!detail && hasDictForms(detail);
    sections.push(
      {
        id: "forms",
        label: t("Formen"),
        icon: <IconNotes size={18} aria-hidden />,
        disabled: !forms && !(card && hasForms(card)),
        content: (
          <>
            {card && <FormStatus card={card} title={t("Dein Lernstand")} />}
            {detail && <DictForms detail={detail} collapsed={false} lang={lang} onOpen={open} />}
            <div className="muted wm-empty">{t("Für dieses Wort sind noch keine Formen hinterlegt.")}</div>
          </>
        ),
      },
      {
        id: "related",
        label: t("Verwandt"),
        icon: <IconLink size={18} aria-hidden />,
        count: relations.length,
        disabled: relations.length === 0,
        content: <Relations relations={relations} lang={lang} />,
      },
    );
  }
  if (card) sections.push({ id: "learning", label: t("Lernstand"), icon: <IconStats size={18} aria-hidden />, content: <CardLearning card={liveCard ?? card} /> });
  if (hits.length > 0) sections.push({ id: "chats", label: t("Chats"), icon: <IconChats size={18} aria-hidden />, count: hits.length, content: <ChatHits hits={hits} lang={lang} /> });

  return (
    <Modal
      label={t("Details zu {word}", { word: lemma })}
      className="word-modal"
      title={
        <>
          {trail.length > 0 && (
            <button type="button" className="link small icon-line word-back" onClick={() => setTrail((prev) => prev.slice(0, -1))}><IconBack size={15} className="flip-rtl" aria-hidden /> {t("zurück")}</button>
          )}
          {lemma ? <div><WordView lexemeId={id} lemma={lemma} lang={lang} pronunciation={pronunciation} gender={lexeme?.gender} pos={lexeme?.pos} large /></div> : <div className="muted">{t("Lade …")}</div>}
        </>
      }
      subtitle={glosses.join(" · ")}
      actions={
        <>
          {!card && lexeme && (
            <button type="button" className="primary" onClick={() => add(lexeme)}>
              <IconPlus size={16} aria-hidden /> {t("Lernen")}
            </button>
          )}
          {(card || lexeme) && <StarButton card={liveCard} word={lemma} onAdd={() => lexeme && add(lexeme, true)} />}
        </>
      }
      sections={sections}
      section={section}
      onSection={setSection}
      onClose={onClose}
    />
  );
}

function ExampleBlock({ title, list, lang }: { title: string; list: { text: string; romanization?: string | null; furigana?: string | null; translation?: string | null; translationLang?: string | null }[]; lang: LangCode }) {
  return (
    <section className="wm-block">
      <h3>{title}</h3>
      <ul className="wm-examples">
        {list.map((e, i) => (
          <li key={i}>
            <Sentence lang={lang} text={e.text} furigana={e.furigana} romaji={e.romanization} />
            {e.translation && <div className="muted small"><Translation text={e.translation} lang={e.translationLang} /></div>}
          </li>
        ))}
      </ul>
      <TapHint />
    </section>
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

interface Hit { key: string; to: string; label: string; text: string; at: number }

/** Fundstellen des Wortes in den lokal gespeicherten Chats (Unterhaltungen und Assistent). */
function useChatHits(lemma: string): Hit[] {
  const { collections } = useSession();
  const [peer, setPeer] = useState<Hit[]>([]);
  const assistant = (useLiveQuery(() => collections.messages).data ?? []) as MessageRow[];

  // Der ganze gespeicherte Verlauf, nicht nur, was gerade geladen ist.
  useEffect(() => {
    const find = wordMatcher(lemma);
    const out: Hit[] = [];
    let stop = false;
    void scanMessages((m) => {
      if (m.deleted || m.kind !== "text") return;
      const i = find(m.body);
      if (i >= 0) out.push({ key: `p${m.key}`, to: `/chat/${m.conversationId}`, label: t("Chat"), text: snippet(m.body, i), at: m.createdAt });
    }, () => stop)
      .catch(() => undefined)
      .then(() => !stop && setPeer(out.sort((a, b) => b.at - a.at).slice(0, MAX_CHAT_HITS)));
    return () => { stop = true; };
  }, [lemma]);

  return useMemo(() => {
    const find = wordMatcher(lemma);
    const out: Hit[] = [...peer];
    for (const m of assistant) {
      if (m.deleted || m.kind !== "text") continue;
      const i = find(m.body);
      if (i >= 0) out.push({ key: `a${m.id}`, to: "/chat/assistant", label: t("Assistent"), text: snippet(m.body, i), at: m.createdAt });
    }
    return out.sort((a, b) => b.at - a.at).slice(0, MAX_CHAT_HITS);
  }, [peer, assistant, lemma]);

}

function ChatHits({ hits, lang }: { hits: Hit[]; lang: LangCode }) {
  return (
    <section className="wm-block">
      <h3>{t("In deinen Chats")}</h3>
      <ul className="chat-hits">
        {hits.map((h) => (
          <li key={h.key}>
            <Link to={h.to}>
              <span className="badge subtle">{h.label}</span> <span lang={lang}>{h.text}</span>
            </Link>
            <div className="muted small">{new Date(h.at).toLocaleDateString(uiLocale())}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}
