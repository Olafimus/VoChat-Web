import { useContext, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import type { LangCode, LexemeSummary } from "@vochat/shared";
import { findCard } from "../lib/cards";
import { createFocus } from "../lib/focus";
import { langName, t } from "../lib/i18n";
import { addTodo, addWanted, removeTodo, resolveTodo, useTodos } from "../lib/todos";
import type { CardRow, WordTodoRow } from "../local/collections";
import { useSession } from "../session";
import { addCardOf } from "./WordList";
import { IconPlay, IconSearch, IconTodo } from "./icons";
import { StarButton } from "./StarButton";
import { PeekContext } from "./TapWords";
import { Empty } from "./ui";
import { WordRow } from "./WordRow";
import { WordSearch } from "./WordSearch";

const asLexeme = (x: WordTodoRow): LexemeSummary | undefined =>
  x.lexemeId && x.lemma
    ? ({ id: x.lexemeId, lang: x.lang as LangCode, lemma: x.lemma, romanization: x.pronunciation, gloss: x.gloss, glossLang: x.glossLang, cefr: x.cefr, frequencyRank: x.rank, pos: "", gender: null } as unknown as LexemeSummary)
    : undefined;

/** Merkliste: Wörter für später. Von hier aus kennenlernen; zu notierten Wünschen fehlt noch das passende Wort. */
export function TodoList({ lang }: { lang: LangCode }) {
  const { collections, user } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const peek = useContext(PeekContext);
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const todos = useTodos(lang);
  /** Suche: neues Wort (`null`) oder das passende zu einem notierten Wunsch. */
  const [search, setSearch] = useState<{ todo: WordTodoRow | null } | null>(null);
  const words = todos.filter((x) => x.lemma);

  const meetAll = () => {
    const focus = createFocus({
      title: t("Merkliste"),
      lang,
      items: words.map((x) => ({ lang, lemma: x.lemma!, lexemeId: x.lexemeId, gloss: x.gloss, glossLang: x.glossLang, pronunciation: x.pronunciation, cefr: x.cefr, rank: x.rank })),
      block: 5,
      origin: "chat",
      mode: "intro",
      back: location.pathname + location.search,
    });
    navigate(`/learn?list=${focus.id}`);
  };
  const removeButton = (x: WordTodoRow) => (
    <button type="button" className="star-btn todo-btn on" aria-pressed aria-label={t("{word} auf der Merkliste", { word: x.lemma ?? x.wanted ?? "" })} title={t("Von der Merkliste nehmen")} onClick={() => removeTodo(collections, x)}>
      <IconTodo size={19} aria-hidden />
    </button>
  );

  return (
    <>
      <div className="row">
        {words.length > 0 && <button type="button" className="primary" onClick={meetAll}><IconPlay size={16} fill="currentColor" aria-hidden /> {t("Kennenlernen ({n})", { n: words.length })}</button>}
        <button type="button" className={words.length ? "" : "primary"} onClick={() => setSearch({ todo: null })}><IconSearch size={16} aria-hidden /> {t("Wort suchen und merken")}</button>
      </div>
      {todos.length === 0 && <Empty>{t("Noch nichts gemerkt. Tippe bei einem Wort auf das Lesezeichen, zum Beispiel im Chat, dann wartet es hier auf dich.")}</Empty>}
      <ul className="list">
        {todos.map((x) => {
          const card = x.lemma ? findCard(cards, lang, x.lemma, x.lexemeId) : undefined;
          const context = x.context && x.context !== x.lemma ? <span className="muted small todo-context" dir="auto">{t("Aus: {text}", { text: x.context })}</span> : null;
          return (
            <li key={x.id}>
              {x.lemma ? (
                <WordRow
                  lemma={x.lemma} lang={lang} lexemeId={x.lexemeId} pronunciation={x.pronunciation} gloss={x.gloss} glossLang={x.glossLang} cefr={x.cefr}
                  onOpen={() => peek?.({ lang, word: x.lemma!, parts: [{ text: x.lemma! }] })}
                  tags={context}
                  star={<>{removeButton(x)}<StarButton card={card} word={x.lemma} onAdd={() => addCardOf(collections, { ...x, lemma: x.lemma! }, user.nativeLang, "chat", true)} /></>}
                  action={<button type="button" className="primary" onClick={() => peek?.({ lang, word: x.lemma!, parts: [{ text: x.lemma! }], lexeme: asLexeme(x), meet: true })}>{t("Kennenlernen")}</button>}
                />
              ) : (
                <div className="card row-card word-row">
                  <div className="wr-main">
                    <b dir="auto">{x.wanted}</b>
                    <span className="muted small">{t("Noch kein Wort auf {lang} gefunden", { lang: langName(lang) })}</span>
                    {context}
                  </div>
                  <div className="wr-side">
                    <span className="wr-meta"><span className="wr-note" />{removeButton(x)}</span>
                    <span className="wr-action"><button type="button" onClick={() => setSearch({ todo: x })}><IconSearch size={15} aria-hidden /> {t("Suchen")}</button></span>
                  </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {search && (
        <WordSearch
          title={search.todo ? t("Wort für „{word}“", { word: search.todo.wanted ?? "" }) : t("Wort suchen und merken")}
          langs={[lang]}
          lang={lang}
          initial={search.todo?.wanted ?? ""}
          action={<><IconTodo size={15} aria-hidden /> {t("Merken")}</>}
          onPick={(lexeme) => {
            if (search.todo) resolveTodo(collections, search.todo, lexeme, user.nativeLang);
            else addTodo(collections, lang, lexeme, user.nativeLang);
            setSearch(null);
          }}
          onNote={search.todo ? undefined : (wanted) => { addWanted(collections, lang, wanted); setSearch(null); }}
          onClose={() => setSearch(null)}
        />
      )}
    </>
  );
}
