import { useContext, useEffect, useState, type ReactNode } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { lemmaKey, type LangCode, type LexemeSummary } from "@vochat/shared";
import { addCardFromLexeme, findCard } from "../lib/cards";
import { dict } from "../lib/dict";
import { langName, t } from "../lib/i18n";
import type { CardRow } from "../local/collections";
import { useSession } from "../session";
import { LearnLangHint } from "./LearnLangHint";
import { Modal } from "./Modal";
import { StarButton } from "./StarButton";
import { PeekContext } from "./TapWords";
import { TodoButton } from "./TodoButton";
import { Empty } from "./ui";
import { STATUS_LABEL, WordRow } from "./WordRow";
import { IconTodo } from "./icons";

const LIMIT = 25;

/**
 * Passendes Wort finden und gleich verwenden (beim Schreiben einfügen, auf die Merkliste setzen). Die Sprache gilt nur hier
 * und stellt die Lernsprache der App nicht um. Tippen auf ein Wort zeigt Bedeutungen und alles, was man damit tun kann.
 */
export function WordSearch({ title, langs, lang: first, initial = "", context, action, onPick, onInsert, onNote, onClose }: {
  title: string;
  langs: LangCode[];
  lang: LangCode;
  initial?: string;
  /** Satz, für den das Wort gesucht wird. */
  context?: string;
  /** Beschriftung des Knopfs in jeder Zeile. */
  action: ReactNode;
  onPick: (lexeme: LexemeSummary, lang: LangCode) => void;
  /** Zusätzlich im Wort-Dialog „In die Nachricht einfügen“ anbieten. */
  onInsert?: (lexeme: LexemeSummary, lang: LangCode) => void;
  /** Nichts gefunden: nur notieren, was gesagt werden sollte. */
  onNote?: (wanted: string, lang: LangCode) => void;
  onClose: () => void;
}) {
  const { collections, user } = useSession();
  const peek = useContext(PeekContext);
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const [lang, setLang] = useState(first);
  const [input, setInput] = useState(initial);
  const [found, setFound] = useState<{ key: string; items: LexemeSummary[]; failed?: boolean } | null>(null);
  const q = input.trim();
  const key = `${lang}:${q}`;

  useEffect(() => {
    if (!q) return setFound(null);
    let live = true;
    const timer = setTimeout(() => {
      dict
        .browse({ lang, native: user.nativeLang, cefr: null, q, sort: "rank", glossed: true, offset: 0, limit: LIMIT })
        .then((r) => live && setFound({ key, items: r.items }))
        .catch(() => live && setFound({ key, items: [], failed: true }));
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, q, lang, user.nativeLang]);

  const done = found?.key === key;
  const items = q && found ? (found.key.startsWith(`${lang}:`) ? found.items : []) : [];
  const exact = items.some((i) => lemmaKey(i.lemma) === lemmaKey(q) || (i.gloss ?? "").split(/[,;·]/).some((g) => lemmaKey(g) === lemmaKey(q)));

  return (
    <Modal label={title} className="quick-search word-search" onClose={onClose}>
      <div className="quick-search-bar">
        <input type="search" autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder={t("Was möchtest du sagen?")} aria-label={t("Wort suchen")} enterKeyHint="search" autoCapitalize="none" autoComplete="off" dir="auto" />
        {langs.length > 1 && (
          <div className="chips lang-chips" role="group" aria-label={t("Sprache des gesuchten Worts")}>
            {langs.map((l) => <button key={l} type="button" className={`chip ${l === lang ? "on" : ""}`} aria-pressed={l === lang} onClick={() => setLang(l)}>{langName(l)}</button>)}
          </div>
        )}
      </div>
      <LearnLangHint lang={lang} />
      {!q && <div className="muted small">{t("Tippe das Wort in deiner Sprache oder auf {lang} ein, auch nach Aussprache.", { lang: langName(lang) })}</div>}
      {items.length > 0 && (
        <ul className="list">
          {items.map((i) => {
            const card = findCard(cards, lang, i.lemma, i.id);
            return (
              <li key={i.id}>
                <WordRow
                  lemma={i.lemma} lang={lang} lexemeId={i.id} pronunciation={i.romanization} gloss={i.gloss} glossLang={i.glossLang} cefr={i.cefr} pos={i.pos} gender={i.gender}
                  onOpen={() => peek?.({ lang, word: i.lemma, parts: [{ text: i.lemma }], lexeme: i, context, onInsert: onInsert && (() => onInsert(i, lang)) })}
                  meta={card && STATUS_LABEL[card.status]}
                  star={
                    <>
                      {!card && <TodoButton lexeme={i} lang={lang} context={context} />}
                      <StarButton card={card} word={i.lemma} onAdd={() => addCardFromLexeme(collections, i, lang, "chat", user.nativeLang, true)} />
                    </>
                  }
                  action={<button type="button" className="primary" aria-label={`${i.lemma}: ${typeof action === "string" ? action : title}`} onClick={() => onPick(i, lang)}>{action}</button>}
                />
              </li>
            );
          })}
        </ul>
      )}
      {done && found.failed && <div className="warn-box small" role="alert">{t("Das Wörterbuch ist gerade nicht erreichbar.")}</div>}
      {done && !found.failed && items.length === 0 && <Empty>{t("Nichts gefunden.")}</Empty>}
      {done && !exact && onNote && (
        <button type="button" onClick={() => onNote(q, lang)}><IconTodo size={16} aria-hidden /> {t("„{word}“ für später notieren", { word: q })}</button>
      )}
    </Modal>
  );
}
