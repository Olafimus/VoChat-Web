import { findTodo, type LangCode, type LexemeSummary } from "@vochat/shared";
import { t } from "../lib/i18n";
import { addTodo, removeTodo, useTodos } from "../lib/todos";
import { useSession } from "../session";
import { IconTodo } from "./icons";
import "./star.css";

/** Lesezeichen: Wort auf die Merkliste setzen oder wieder herunternehmen. Mit Lernkarte ist es dort überflüssig. */
export function TodoButton({ lexeme, lang, context, disabled = false }: { lexeme: LexemeSummary; lang: LangCode; context?: string | null; disabled?: boolean }) {
  const { collections, user } = useSession();
  const todo = findTodo(useTodos(lang), lang, { lemma: lexeme.lemma, lexemeId: lexeme.id });
  return (
    <button
      type="button"
      className={`star-btn todo-btn ${todo ? "on" : ""}`}
      aria-pressed={!!todo}
      aria-label={t("{word} auf der Merkliste", { word: lexeme.lemma })}
      title={todo ? t("Von der Merkliste nehmen") : t("Auf die Merkliste")}
      disabled={disabled}
      onClick={() => (todo ? removeTodo(collections, todo) : addTodo(collections, lang, lexeme, user.nativeLang, context))}
    >
      <IconTodo size={19} aria-hidden />
    </button>
  );
}
