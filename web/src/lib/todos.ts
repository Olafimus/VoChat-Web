import { useMemo } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { findTodo, type Cefr, type LangCode, type LexemeSummary } from "@vochat/shared";
import type { Collections, WordTodoRow } from "../local/collections";
import { useSession } from "../session";
import { newId } from "./ids";

/** Wörter der Merkliste, zuletzt notierte zuerst. */
export function useTodos(lang?: LangCode): WordTodoRow[] {
  const { collections } = useSession();
  const rows = (useLiveQuery(() => collections.todos).data ?? []) as WordTodoRow[];
  return useMemo(() => rows.filter((r) => !r.deleted && (!lang || r.lang === lang)).sort((a, b) => b.createdAt - a.createdAt), [rows, lang]);
}

const lexemeFields = (lexeme: LexemeSummary, native: LangCode) => ({
  lemma: lexeme.lemma,
  lexemeId: lexeme.id,
  gloss: lexeme.gloss,
  glossLang: lexeme.gloss ? (lexeme.glossLang ?? native) : null,
  pronunciation: lexeme.romanization ?? null,
  cefr: (lexeme.cefr as Cefr | null) ?? null,
  rank: lexeme.frequencyRank || null,
});

const insert = (collections: Collections, lang: LangCode, fields: Partial<WordTodoRow>) => {
  const now = Date.now();
  void collections.todos.insert({
    id: newId(), lang, lemma: null, lexemeId: null, gloss: null, glossLang: null, pronunciation: null, cefr: null, rank: null, wanted: null, context: null,
    ...fields,
    createdAt: now, updatedAt: now, deleted: false,
  } as WordTodoRow);
};

const all = (collections: Collections) => collections.todos.toArray as WordTodoRow[];

/** Wort auf die Merkliste setzen; steht es schon dort, passiert nichts. */
export function addTodo(collections: Collections, lang: LangCode, lexeme: LexemeSummary, native: LangCode, context?: string | null): void {
  if (findTodo(all(collections), lang, { lemma: lexeme.lemma, lexemeId: lexeme.id })) return;
  insert(collections, lang, { ...lexemeFields(lexeme, native), context: context?.trim().slice(0, 300) || null });
}

/** Notieren, was man sagen wollte, wenn sich kein passendes Wort gefunden hat. */
export function addWanted(collections: Collections, lang: LangCode, wanted: string, context?: string | null): void {
  const text = wanted.trim().slice(0, 200);
  if (!text || findTodo(all(collections), lang, { wanted: text })) return;
  insert(collections, lang, { wanted: text, context: context?.trim().slice(0, 300) || null });
}

/** Zu einem notierten Wunsch das gefundene Wort eintragen. */
export function resolveTodo(collections: Collections, todo: WordTodoRow, lexeme: LexemeSummary, native: LangCode): void {
  collections.todos.update(todo.id, (d) => {
    Object.assign(d, lexemeFields(lexeme, native), { updatedAt: Date.now() });
  });
}

export const removeTodo = (collections: Collections, todo: Pick<WordTodoRow, "id">): void =>
  void collections.todos.update(todo.id, (d) => {
    d.deleted = true;
    d.updatedAt = Date.now();
  });

/** Sobald es eine Lernkarte zu einem Wort gibt, ist es auf der Merkliste erledigt. */
export function dropTodo(collections: Collections, lang: string, lemma: string, lexemeId: number | null): void {
  const todo = findTodo(all(collections), lang, { lemma, lexemeId });
  if (todo) removeTodo(collections, todo);
}
