import { useContext, useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { findTodo, LANG_CODES, type ExtractResult, type LangCode, type LexemeSummary } from "@vochat/shared";
import { extract, type ChatMessage } from "../../api/client";
import { addCardFromLexeme, addOwnWord, findCard } from "../../lib/cards";
import { foreignLangs, messageSegments } from "../../lib/chatLang";
import { createFocus } from "../../lib/focus";
import { langName, num, t, tn } from "../../lib/i18n";
import { setActiveLang } from "../../lib/lang";
import { addTodo, useTodos } from "../../lib/todos";
import type { CardRow } from "../../local/collections";
import { useSession } from "../../session";
import { IconPlus } from "../icons";
import { LearnLangHint } from "../LearnLangHint";
import { Modal } from "../Modal";
import { StarButton } from "../StarButton";
import { PeekContext } from "../TapWords";
import { TodoButton } from "../TodoButton";
import { Empty } from "../ui";
import { STATUS_LABEL, CardState, WordRow } from "../WordRow";

const MAX_UNKNOWN = 20;

/**
 * Wörter aus einer Nachricht oder einem ganzen Chat: zuerst die, die noch nicht im Wortschatz stehen. Ausgewertet wird je
 * Sprache nur, was wirklich in ihr geschrieben ist, damit gemischte Chats nichts durcheinanderbringen.
 */
export function MessageWords({ messages, whole = false, onClose }: { messages: Pick<ChatMessage, "body" | "lang">[]; whole?: boolean; onClose: () => void }) {
  const { collections, user } = useSession();
  const native = user.nativeLang;
  const navigate = useNavigate();
  const location = useLocation();
  const peek = useContext(PeekContext);
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const prefer = useMemo(() => [...user.learnLangs.map((l) => l.lang), native], [user.learnLangs, native]);
  const spoken = useMemo(() => foreignLangs(messages, prefer, native), [messages, prefer, native]);
  const learning = user.learnLangs.map((l) => l.lang);
  // Eine Lernsprache geht vor, auch wenn eine andere Sprache im Chat häufiger ist.
  const [lang, setLang] = useState<LangCode>(() => spoken.find((l) => learning.includes(l)) ?? spoken[0] ?? learning[0] ?? LANG_CODES.find((l) => l !== native)!);
  const choices = whole && spoken.length > 0 ? spoken : [...new Set([...spoken, ...learning, ...LANG_CODES.filter((l) => l !== native)])];
  const todos = useTodos(lang);

  const text = useMemo(() => {
    const own = messages.flatMap((m) => messageSegments(m, prefer).filter((s) => s.lang === lang).map((s) => s.text));
    // Sprache von Hand gewählt, obwohl nichts darin erkannt wurde: dann den ganzen Text nehmen.
    return (own.length > 0 || whole ? own : messages.map((m) => m.body)).join("\n").slice(-60_000);
  }, [messages, prefer, lang, whole]);

  const [result, setResult] = useState<ExtractResult | null>(null);
  const [error, setError] = useState(false);
  const [round, setRound] = useState(0);
  // Einordnung „neu“ oder „bekannt“ gilt für den Moment des Öffnens: Beim Hinzufügen bleibt jede Zeile an ihrem Platz.
  const [known, setKnown] = useState<ReadonlySet<number>>(new Set());
  useEffect(() => {
    let live = true;
    setResult(null);
    setError(false);
    if (!text.trim()) return setResult({ matches: [], unknown: [] });
    extract(lang, text, native)
      .then((r) => {
        if (!live) return;
        const now = collections.cards.toArray as CardRow[];
        setKnown(new Set(r.matches.filter((m) => findCard(now, lang, m.lemma, m.id)).map((m) => m.id)));
        setResult(whole ? { ...r, matches: [...r.matches].sort((a, b) => (a.frequencyRank || 1e9) - (b.frequencyRank || 1e9)) } : r);
      })
      .catch(() => live && setError(true));
    return () => {
      live = false;
    };
  }, [lang, text, native, whole, round, collections]);

  const fresh = result?.matches.filter((m) => !known.has(m.id)) ?? [];
  const familiar = result?.matches.filter((m) => known.has(m.id)) ?? [];
  const unknown = (result?.unknown ?? []).slice(0, MAX_UNKNOWN);
  const open = fresh.filter((m) => !findCard(cards, lang, m.lemma, m.id));
  const notNoted = open.filter((m) => !findTodo(todos, lang, { lemma: m.lemma, lexemeId: m.id }));
  const contextOf = (m: LexemeSummary) => {
    const form = result?.forms?.[m.id]?.[0]?.form ?? m.lemma;
    return messages.find((x) => x.body.includes(form))?.body;
  };

  const meetAll = () => {
    const focus = createFocus({
      title: whole ? t("Wörter aus dem Chat") : t("Wörter aus der Nachricht"),
      lang,
      items: open.map((m) => ({ lang, lemma: m.lemma, lexemeId: m.id, gloss: m.gloss, glossLang: m.glossLang, pronunciation: m.romanization, cefr: m.cefr, rank: m.frequencyRank })),
      block: 5,
      origin: "chat",
      mode: "intro",
      back: location.pathname,
    });
    setActiveLang(lang);
    navigate(`/learn?list=${focus.id}`);
  };

  const row = (m: LexemeSummary) => {
    const card = findCard(cards, lang, m.lemma, m.id);
    return (
      <li key={m.id}>
        <WordRow
          lemma={m.lemma} lang={lang} lexemeId={m.id} pronunciation={m.romanization} gloss={m.gloss} glossLang={m.glossLang} cefr={m.cefr} pos={m.pos} gender={m.gender}
          onOpen={() => peek?.({ lang, word: m.lemma, parts: [{ text: m.lemma }], lexeme: m, context: contextOf(m) })}
          star={
            <>
              {!card && <TodoButton lexeme={m} lang={lang} context={contextOf(m)} />}
              <StarButton card={card} word={m.lemma} onAdd={() => addCardFromLexeme(collections, m, lang, "chat", native, true)} />
            </>
          }
          action={
            card ? <CardState>{STATUS_LABEL[card.status]}</CardState> : (
              <button type="button" aria-label={t("{word} lernen", { word: m.lemma })} onClick={() => addCardFromLexeme(collections, m, lang, "chat", native)}><IconPlus size={15} aria-hidden /> {t("Lernliste")}</button>
            )
          }
        />
      </li>
    );
  };

  return (
    <Modal
      size="lg"
      label={whole ? t("Neue Wörter in diesem Chat") : t("Wörter aus Nachricht lernen")}
      title={whole ? t("Neue Wörter in diesem Chat") : t("Wörter lernen")}
      className="message-words"
      onClose={onClose}
      footer={
        <>
          <button type="button" disabled={notNoted.length === 0} onClick={() => notNoted.forEach((m) => addTodo(collections, lang, m, native, contextOf(m)))}>{t("Alle auf die Merkliste ({n})", { n: notNoted.length })}</button>
          <button type="button" className="primary" disabled={open.length === 0} onClick={meetAll}>{t("Kennenlernen ({n})", { n: open.length })}</button>
        </>
      }
    >
      <div className="chips lang-chips" role="group" aria-label={t("Sprache der Nachricht")}>
        {choices.map((l) => <button key={l} type="button" className={`chip ${l === lang ? "on" : ""}`} aria-pressed={l === lang} onClick={() => setLang(l)}>{langName(l)}</button>)}
      </div>
      <LearnLangHint lang={lang} />
      {error && (
        <div className="warn-box small lang-hint" role="alert">
          <span>{t("Auswertung braucht eine Verbindung.")}</span>
          <button type="button" className="small-btn" onClick={() => setRound((n) => n + 1)}>{t("Erneut versuchen")}</button>
        </div>
      )}
      {!result && !error && <div className="muted small" role="status">{t("Werte aus …")}</div>}
      {result && (
        <>
          {whole && messages.length > 0 && <div className="muted small">{tn(messages.length, "Aus der letzten Nachricht, häufige Wörter zuerst.", "Aus den letzten {n} Nachrichten, häufige Wörter zuerst.")}</div>}
          {fresh.length > 0 && (
            <section className="stack">
              <div className="word-section"><h2>{t("Neu für dich")} <span className="muted small">{num(fresh.length)}</span></h2></div>
              <ul className="list">{fresh.map(row)}</ul>
            </section>
          )}
          {fresh.length === 0 && <Empty>{familiar.length > 0 ? t("Alle Wörter stehen schon in deinem Wortschatz.") : t("Keine Wörter auf {lang} gefunden.", { lang: langName(lang) })}</Empty>}
          {familiar.length > 0 && (
            <details open={fresh.length === 0}>
              <summary>{t("Schon in deinem Wortschatz ({n})", { n: familiar.length })}</summary>
              <ul className="list">{familiar.map(row)}</ul>
            </details>
          )}
          {unknown.length > 0 && (
            <details>
              <summary>{t("Nicht im Wörterbuch ({n})", { n: unknown.length })}</summary>
              <ul className="list">
                {unknown.map((w) => {
                  const card = findCard(cards, lang, w);
                  return (
                    <li key={w}>
                      <WordRow
                        lemma={w} lang={lang} star={<StarButton card={card} word={w} onAdd={() => addOwnWord(collections, { lang, lemma: w, origin: "chat", native })} />}
                        onOpen={() => peek?.({ lang, word: w, parts: [{ text: w }] })}
                        action={card ? <CardState>{STATUS_LABEL[card.status]}</CardState> : <button type="button" onClick={() => peek?.({ lang, word: w, parts: [{ text: w }] })}>{t("Eintragen")}</button>}
                      />
                    </li>
                  );
                })}
              </ul>
            </details>
          )}
        </>
      )}
    </Modal>
  );
}
