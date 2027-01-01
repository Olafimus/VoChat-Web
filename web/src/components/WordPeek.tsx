import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { useLocation } from "react-router-dom";
import { findTodo, formLabel, lemmaKey, LANGUAGES, wordStage, type LangCode, type LexemeSummary } from "@vochat/shared";
import { addCardFromLexeme, addOwnWord, allGlosses, cardGlossLang, cardLookup, findCard, markIntroduced, markKnown, uniqueByKey } from "../lib/cards";
import { dict, type WordHit } from "../lib/dict";
import { grammarText } from "../lib/display";
import { t } from "../lib/i18n";
import { prefs } from "../lib/prefs";
import { useSession } from "../session";
import type { CardRow } from "../local/collections";
import { IconCheck, IconInsert, IconPlus, IconTodo, IconVocab } from "./icons";
import { IntroTask } from "./IntroTask";
import { groupSenses, useLexemeDetail } from "./LexemeInfo";
import { Modal } from "./Modal";
import { SpeakButton } from "./SpeakButton";
import { StarButton } from "./StarButton";
import { StageMark } from "./WordRow";
import { addTodo, removeTodo, useTodos } from "../lib/todos";
import { PeekContext, RunParts, TAPPED_KEY, type PeekWord } from "./TapWords";
import { GlossLangTag } from "./ui";
import { WordDetails } from "./WordDetails";
import { WordView } from "./WordView";
import "./peek.css";

const MAX_HITS = 4;
const MAX_SENSES = 6;

/**
 * Wörter in Beispielsätzen und Texten antippen: Übersetzung ansehen, zur Lernliste nehmen oder gleich kennenlernen. Liegt
 * über der ganzen App, damit eine laufende Lernrunde darunter unberührt bleibt. In den Dialogen darf weiter getippt werden.
 */
export function WordPeekHost({ children }: { children: ReactNode }) {
  const [stack, setStack] = useState<PeekWord[]>([]);
  const { key } = useLocation();
  useEffect(() => setStack((s) => (s.length ? [] : s)), [key]);
  const open = useCallback((word: PeekWord) => {
    prefs.set(TAPPED_KEY, "1");
    setStack((s) => [...s, word]);
  }, []);
  const close = useCallback(() => setStack((s) => s.slice(0, -1)), []);
  return (
    <PeekContext value={open}>
      {children}
      {stack.map((w, i) => <WordPeek key={`${i}-${w.word}`} {...w} onClose={close} />)}
    </PeekContext>
  );
}

function WordPeek({ lang, word, parts, lexeme: known, meet: meetNow, context, onInsert, onClose }: PeekWord & { onClose: () => void }) {
  const { collections, user } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const [hits, setHits] = useState<WordHit[] | "offline" | null>(known ? [{ lexeme: known, label: null }] : null);
  const [intro, setIntro] = useState<string | null>(null);
  const [details, setDetails] = useState<LexemeSummary | null>(null);

  /** Lesung im Satz, z. B. わたし über 私. */
  const reading = parts.some((p) => p.ruby) ? parts.map((p) => p.ruby ?? p.text).join("") : null;
  useEffect(() => {
    if (known) return;
    let alive = true;
    dict.words(lang, word, user.nativeLang, reading).then(
      (found) => alive && setHits(found.slice(0, MAX_HITS)),
      () => alive && setHits("offline"),
    );
    return () => {
      alive = false;
    };
  }, [lang, word, reading, known, user.nativeLang]);

  /** Die Karte zum Eintrag, sonst zum angetippten Wort. Aus dem Speicher gelesen: `cards` kann anfangs noch leer sein. */
  const current = (lexeme: LexemeSummary) => {
    const now = cardLookup(collections.cards.toArray as CardRow[], lang);
    return now(lexeme.lemma, lexeme.id) ?? now(word);
  };
  /** Die vorhandene Karte, sonst eine neue. */
  const cardFor = (lexeme: LexemeSummary) => current(lexeme)?.id ?? addCardFromLexeme(collections, lexeme, lang, "sentence", user.nativeLang);
  /** Kennenlernen gleich hier, nur bei neuen Wörtern. */
  const meet = (lexeme: LexemeSummary) => {
    if (wordStage(current(lexeme)) === "new") setIntro(cardFor(lexeme));
  };
  const rememberKnown = (card: string) => {
    const row = collections.cards.get(card) as CardRow | undefined;
    if (row) markKnown(collections, row);
  };
  const started = useRef(false);
  useEffect(() => {
    if (!meetNow || !known || started.current) return;
    started.current = true;
    meet(known);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const insert = onInsert && ((text: string) => { onInsert(text); onClose(); });
  const introCard = intro && cards.find((c) => c.id === intro);
  const lookup = cardLookup(cards, lang);
  /** Karte unter genau der angetippten Schreibung. */
  const own = lookup(word);
  const ownStage = wordStage(own);
  const list = Array.isArray(hits) ? hits : [];
  /** Bei mehreren Treffern (Wortteile) gehört die Karte des angetippten Worts zu keinem einzelnen davon. */
  const shared = list.length > 1 && !!own && !list.some((h) => lemmaKey(h.lexeme.lemma) === lemmaKey(word));

  return (
    <>
      <Modal
        size={introCard ? "md" : "sm"}
        className={introCard ? "" : "peek"}
        label={t("Wort: {word}", { word })}
        title={<span className="peek-word" lang={lang} dir={LANGUAGES[lang].dir}><RunParts parts={parts.map((p) => ({ ...p, bold: false }))} /></span>}
        actions={<SpeakButton lang={lang} text={word} />}
        onClose={onClose}
      >
        {introCard ? (
          <div className="learn peek-intro">
            <IntroTask
              key={introCard.id}
              card={introCard}
              onDone={() => { markIntroduced(collections, introCard); setIntro(null); }}
              onKnown={() => { markKnown(collections, introCard); setIntro(null); }}
            />
          </div>
        ) : hits === null ? (
          <p className="muted peek-wait" role="status">{t("Wird nachgeschlagen …")}</p>
        ) : hits === "offline" ? (
          <p className="muted peek-wait" role="status">{t("Ohne Verbindung gerade nicht nachschlagbar. Mit dem Sprachpaket geht es auch offline.")}</p>
        ) : hits.length ? (
          <>
            {shared && <div className="icon-line"><bdi lang={lang}>{own.lemma}</bdi> <State stage={ownStage} /></div>}
            {hits.map((h, n) => (
              <Hit
                key={h.lexeme.id}
                hit={h}
                word={word}
                lang={lang}
                card={lookup(h.lexeme.lemma, h.lexeme.id) ?? (hits.length === 1 ? own : undefined)}
                knownWord={!!own && ownStage !== "new"}
                repeated={hits.findIndex((x) => lemmaKey(x.lexeme.lemma) === lemmaKey(h.lexeme.lemma)) < n}
                context={context}
                onInsert={insert}
                onMeet={() => meet(h.lexeme)}
                onKnown={() => rememberKnown(cardFor(h.lexeme))}
                onDetails={() => setDetails(h.lexeme)}
              />
            ))}
          </>
        ) : own ? (
          <div className="stack">
            <div className="row"><bdi>{own.gloss}</bdi> <span className="spacer" /><StarButton card={own} word={own.lemma} /></div>
            <State stage={ownStage} />
            {ownStage === "new" && (
              <div className="peek-actions">
                <button type="button" className="primary" onClick={() => setIntro(own.id)}>{t("Jetzt kennenlernen")}</button>
                <button type="button" onClick={() => rememberKnown(own.id)}><IconCheck size={16} aria-hidden /> {t("Schon bekannt")}</button>
              </div>
            )}
          </div>
        ) : (
          <OwnMeaning word={word} lang={lang} />
        )}
      </Modal>
      {details && <WordDetails lexeme={details} onClose={() => setDetails(null)} />}
    </>
  );
}

/** Wo das Wort auf dem Lernweg steht (nur mit Karte). */
const State = ({ stage }: { stage: ReturnType<typeof wordStage> }) =>
  stage === "met" ? (
    <span className="stage stage-met inline"><IconVocab size={14} aria-hidden /> {t("kennengelernt, noch nicht gelernt")}</span>
  ) : (
    <StageMark stage={stage} listed inline />
  );

/** Ein Treffer: Grundwort, Form im Satz, Bedeutungen und was man damit tun kann. */
function Hit({ hit, word, lang, card: found, knownWord, repeated, context, onInsert, onMeet, onKnown, onDetails }: {
  hit: WordHit;
  word: string;
  lang: LangCode;
  card?: CardRow;
  /** Das angetippte Wort selbst ist schon begonnen. */
  knownWord: boolean;
  /** Gleiches Grundwort wie ein Treffer darüber: Lernstand und Lernknöpfe stehen nur dort. */
  repeated: boolean;
  context?: string | null;
  onInsert?: (text: string) => void;
  onMeet: () => void;
  onKnown: () => void;
  onDetails: () => void;
}) {
  const { collections, user } = useSession();
  const { lexeme } = hit;
  const { detail, error } = useLexemeDetail(lexeme.id, lang);
  // Nur eine Wortform eines anderen Eintrags: Dann zählt auch die Karte des Grundworts.
  const base = detail && !detail.formOwn ? detail.formOf : null;
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const card = found ?? (base ? findCard(cards, lang, base.lemma, base.lexemeId) : undefined);
  /** Solange das Grundwort noch lädt, nichts Neues anbieten. */
  const pending = !card && !detail && !error;
  const key = lemmaKey(word);
  const tags = key === lemmaKey(lexeme.lemma) ? undefined : detail?.forms?.find((f) => lemmaKey(f.form) === key)?.tags;
  const label = hit.label ?? (tags ? formLabel(lang, tags) : null);
  // Die eigene Übersetzung zuerst, dann die ersten Bedeutungen aus dem Wörterbuch.
  const [senseLang, senses] = (detail && groupSenses(detail)[0]) ?? [lexeme.glossLang ?? user.nativeLang, []];
  const own = card ? allGlosses(card) : [];
  const glossLang = own.length && card ? cardGlossLang(card, user.nativeLang) : senseLang;
  const listed = [...own, ...(glossLang === senseLang ? [...(lexeme.gloss ? [lexeme.gloss] : []), ...senses.map((s) => s.gloss)] : [])];
  // Einträge fassen oft mehrere Übersetzungen zusammen („jeden Tag; täglich“): einzeln, damit nichts doppelt steht.
  const glosses = uniqueByKey(listed.flatMap((g) => g.split(/[;؛]\s*(?![^(]*\))/)).map((g) => g.trim()).filter(Boolean)).slice(0, MAX_SENSES);
  const stage = wordStage(card);
  const isNew = stage === "new" && !knownWord && !repeated;
  const todo = findTodo(useTodos(lang), lang, { lemma: lexeme.lemma, lexemeId: lexeme.id });
  return (
    <section className="peek-hit">
      <div className="peek-head">
        <WordView lexemeId={lexeme.id} lemma={lexeme.lemma} lang={lang} pronunciation={lexeme.romanization} gender={lexeme.gender} pos={lexeme.pos} cefr={lexeme.cefr} />
        {!repeated && <StarButton card={card} word={lexeme.lemma} onAdd={() => addCardFromLexeme(collections, lexeme, lang, "sentence", user.nativeLang, true)} />}
      </div>
      {label && <div className="muted small">{grammarText(label)}</div>}
      <div className="peek-gloss" lang={glossLang} dir="auto">
        {glosses.length ? (
          <>{glossLang !== user.nativeLang && <><GlossLangTag lang={glossLang} />{" "}</>}{glosses.join(" · ")}</>
        ) : (
          <span className="muted">{t("(keine Bedeutung gespeichert)")}</span>
        )}
      </div>
      <div className="peek-actions">
        {onInsert && <button type="button" className="primary" onClick={() => onInsert(lexeme.lemma)}><IconInsert size={16} aria-hidden /> {t("In die Nachricht einfügen")}</button>}
        {isNew && (
          <>
            <button type="button" className={onInsert ? "" : "primary"} onClick={onMeet} disabled={pending}>{t("Jetzt kennenlernen")}</button>
            <button type="button" onClick={onKnown} disabled={pending}><IconCheck size={16} aria-hidden /> {t("Schon bekannt")}</button>
          </>
        )}
        {!card && !repeated && (
          <>
            <button type="button" onClick={() => addCardFromLexeme(collections, lexeme, lang, "sentence", user.nativeLang)}>
              <IconPlus size={16} aria-hidden /> {t("Lernliste")}
            </button>
            <button type="button" aria-pressed={!!todo} className={todo ? "on" : ""} title={t("Für später notieren, ohne es schon zu lernen")} onClick={() => (todo ? removeTodo(collections, todo) : addTodo(collections, lang, lexeme, user.nativeLang, context))}>
              <IconTodo size={16} fill={todo ? "currentColor" : "none"} aria-hidden /> {t("Merkliste")}
            </button>
          </>
        )}
        <button type="button" onClick={onDetails}>{t("Details")}</button>
      </div>
      <div className="peek-state" role="status">
        {!repeated && (card ? (
          <>
            {lemmaKey(card.lemma) !== lemmaKey(lexeme.lemma) && <><bdi lang={lang}>{card.lemma}</bdi>{" "}</>}
            <State stage={stage} />
          </>
        ) : todo && <span className="muted small icon-line"><IconCheck size={14} aria-hidden /> {t("auf deiner Merkliste")}</span>)}
      </div>
    </section>
  );
}

/** Nicht im Wörterbuch: eigene Bedeutung eintragen. */
function OwnMeaning({ word, lang }: { word: string; lang: LangCode }) {
  const { collections, user } = useSession();
  const [gloss, setGloss] = useState("");
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        if (gloss.trim()) addOwnWord(collections, { lang, lemma: word, gloss, origin: "sentence", native: user.nativeLang });
      }}
    >
      <p className="muted">{t("Dieses Wort steht nicht im Wörterbuch (vielleicht ein Name). Kennst du die Bedeutung, kannst du es selbst eintragen.")}</p>
      <input value={gloss} onChange={(e) => setGloss(e.target.value)} placeholder={t("Bedeutung")} aria-label={t("Bedeutung")} dir="auto" />
      <button type="submit" className="primary" disabled={!gloss.trim()}>{t("Auf die Lernliste")}</button>
    </form>
  );
}
