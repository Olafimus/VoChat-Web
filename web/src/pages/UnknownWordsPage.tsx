import { useContext, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { wordStage, type LexemeSummary, type UnknownStage, type UnknownWord, type UnknownWords } from "@vochat/shared";
import { ApiError, unknownWords } from "../api/client";
import { addCardFromLexeme, cardLookup } from "../lib/cards";
import { createFocus } from "../lib/focus";
import { langName, num, t } from "../lib/i18n";
import { setActiveLang, useActiveLang } from "../lib/lang";
import { prefs } from "../lib/prefs";
import type { CardRow } from "../local/collections";
import { useSession } from "../session";
import { IconVocab } from "../components/icons";
import { PageHeader } from "../components/PageHeader";
import { StarButton } from "../components/StarButton";
import { PeekContext } from "../components/TapWords";
import { TodoButton } from "../components/TodoButton";
import { Empty } from "../components/ui";
import { AddButton, StageMark, WordRow } from "../components/WordRow";
import "../components/chat/chat.css";

const PAGE = 30;
/** So viele neue Wörter gehen höchstens auf einmal ins Kennenlernen; gelernt wird in Blöcken. */
const MAX_INTRO = 2000;
const STAGE_KEY = "vochat.unknownStage";
const STAGES: { id: UnknownStage; label: string }[] = [
  { id: "new", label: t("Komplett neu") },
  { id: "met", label: t("Nur kennengelernt") },
  { id: "all", label: t("Alle") },
];

/** Wörter aus allen Chats, die man noch nicht lernt: häufigste zuerst, mit Fundstelle. */
export function UnknownWordsPage() {
  const { collections, token, user } = useSession();
  const native = user.nativeLang;
  const [lang] = useActiveLang();
  const navigate = useNavigate();
  const peek = useContext(PeekContext);
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const lookup = useMemo(() => cardLookup(cards, lang), [cards, lang]);
  const [stage, setStage] = useState<UnknownStage>(() => STAGES.find((s) => s.id === prefs.get(STAGE_KEY))?.id ?? "new");
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState<(UnknownWords & { stage: UnknownStage }) | null>(null);
  const [error, setError] = useState<"offline" | "failed" | null>(null);
  const [round, setRound] = useState(0);
  const [starting, setStarting] = useState(false);

  useEffect(() => {
    if (!token) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setError(null);
    unknownWords(token, lang, native, stage, 0, limit)
      .then((d) => {
        if (!live) return;
        setData({ ...d, stage });
        // Lange Verläufe wertet der Server in Portionen aus.
        if (d.pending > 0) timer = setTimeout(() => setRound((n) => n + 1), 400);
      })
      .catch((e) => live && setError(e instanceof ApiError && e.status === 0 ? "offline" : "failed"));
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [token, lang, native, stage, limit, round]);

  const pick = (s: UnknownStage) => {
    prefs.set(STAGE_KEY, s);
    setStage(s);
    setLimit(PAGE);
  };

  const shown = data?.lang === lang && data.stage === stage ? data : null;
  // Was man hier oder auf einem anderen Weg inzwischen gelernt hat, zählt sofort nicht mehr.
  const now = (i: UnknownWord) => wordStage(lookup(i.lexeme.lemma, i.lexeme.id));
  const items = (shown?.items ?? []).filter((i) => {
    const s = now(i);
    return stage === "all" ? s === "new" || s === "met" : s === stage;
  });
  const counts = { new: data?.lang === lang ? data.counts.new : 0, met: data?.lang === lang ? data.counts.met : 0 };
  for (const i of shown?.items ?? []) {
    const s = now(i);
    if (s === i.stage) continue;
    counts[i.stage]--;
    if (s === "new" || s === "met") counts[s]++;
  }
  const countOf = (s: UnknownStage) => (s === "all" ? counts.new + counts.met : counts[s]);
  const more = shown ? shown.total - shown.items.length : 0;

  const meet = async () => {
    if (!token) return;
    setStarting(true);
    try {
      const all = await unknownWords(token, lang, native, "new", 0, MAX_INTRO);
      const words = all.items.map((i) => i.lexeme).filter((l: LexemeSummary) => wordStage(lookup(l.lemma, l.id)) === "new");
      const focus = createFocus({
        title: t("Unbekannte Wörter aus deinen Chats"),
        lang,
        items: words.map((m) => ({ lang, lemma: m.lemma, lexemeId: m.id, gloss: m.gloss, glossLang: m.glossLang, pronunciation: m.romanization, cefr: m.cefr, rank: m.frequencyRank })),
        block: 5,
        origin: "chat",
        mode: "intro",
        back: "/usage/unknown",
      });
      setActiveLang(lang);
      navigate(`/learn?list=${focus.id}`);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 0 ? "offline" : "failed");
      setStarting(false);
    }
  };

  return (
    <div className="stack action-page">
      <PageHeader icon={<IconVocab size={22} />} title={t("Unbekannte Wörter aus deinen Chats")} subtitle={t("{lang} in deinen Chats", { lang: langName(lang) })} back="/usage" />
      {!token ? (
        <div className="card">{t("Chats brauchen ein Konto.")} <Link to="/profile">{t("Jetzt anlegen")}</Link></div>
      ) : (
        <>
          <div className="segmented three" role="radiogroup" aria-label={t("Welche Wörter")}>
            {STAGES.map((s) => (
              <button key={s.id} type="button" role="radio" aria-checked={s.id === stage} className={s.id === stage ? "on" : ""} onClick={() => pick(s.id)}>
                {s.label}{data?.lang === lang ? ` (${num(countOf(s.id))})` : ""}
              </button>
            ))}
          </div>
          {error && (
            <div className="warn-box lang-hint" role="alert">
              <span>{error === "offline" ? t("Die Auswertung braucht eine Verbindung.") : t("Die Auswertung konnte nicht geladen werden.")}</span>
              <button type="button" className="small-btn" onClick={() => setRound((n) => n + 1)}>{t("Erneut versuchen")}</button>
            </div>
          )}
          {!shown && !error && <div className="muted" role="status">{t("Werte aus …")}</div>}
          {!!shown?.pending && <div className="muted small" role="status">{t("Noch {count} Nachrichten werden ausgewertet …", { count: shown.pending })}</div>}
          {shown && !shown.pending && items.length === 0 && more === 0 && <Empty>{t("Hier gibt es gerade keine Wörter.")}</Empty>}
          <ul className="list">
            {items.map(({ lexeme: m, n, example }) => {
              const card = lookup(m.lemma, m.id);
              return (
                <li key={m.id}>
                  <WordRow
                    lemma={m.lemma} lang={lang} lexemeId={m.id} pronunciation={m.romanization} gloss={m.gloss} glossLang={m.glossLang} cefr={m.cefr} pos={m.pos} gender={m.gender}
                    meta={t("{n}×", { n })}
                    onOpen={() => peek?.({ lang, word: m.lemma, parts: [{ text: m.lemma }], lexeme: m, context: example?.text })}
                    tags={example && (
                      <Link to={`/chat/${example.conversationId}?m=${example.messageId}`} className="unknown-example" aria-label={t("Im Chat ansehen")} title={t("Im Chat ansehen")}>
                        <bdi>{example.text}</bdi>
                      </Link>
                    )}
                    star={
                      <>
                        {!card && <TodoButton lexeme={m} lang={lang} context={example?.text} />}
                        <StarButton card={card} word={m.lemma} onAdd={() => addCardFromLexeme(collections, m, lang, "chat", native, true)} />
                      </>
                    }
                    action={
                      card ? <StageMark stage={wordStage(card)} listed /> : (
                        <AddButton onClick={() => addCardFromLexeme(collections, m, lang, "chat", native)} label={t("Lernliste")} name={t("{word} lernen", { word: m.lemma })} />
                      )
                    }
                  />
                </li>
              );
            })}
          </ul>
          {more > 0 && <button type="button" onClick={() => setLimit(limit + PAGE)}>{t("Weitere zeigen ({n})", { n: more })}</button>}
          <div className="action-bar">
            <button type="button" className="primary" disabled={starting || counts.new === 0} onClick={() => void meet()}>{t("Kennenlernen ({n})", { n: counts.new })}</button>
          </div>
        </>
      )}
    </div>
  );
}
