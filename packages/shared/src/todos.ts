import { z } from "zod";
import { LANG_CODES } from "./languages.js";
import { lemmaKey } from "./keys.js";

/**
 * Merkliste: Wörter, die man später kennenlernen will, ohne dass sie schon im Lernplan stehen. Meist beim Schreiben notiert.
 * Entweder ein Wort der Lernsprache (`lemma`) oder nur, was man sagen wollte (`wanted`), wenn das passende Wort noch fehlt.
 */
export const wordTodoSchema = z
  .object({
    id: z.string().min(8).max(64),
    lang: z.enum(LANG_CODES as [string, ...string[]]),
    lemma: z.string().trim().max(200).nullable(),
    lexemeId: z.number().int().nullable(),
    gloss: z.string().max(500).nullable().default(null),
    glossLang: z.enum(LANG_CODES as [string, ...string[]]).nullable().default(null),
    pronunciation: z.string().max(200).nullable().default(null),
    cefr: z.enum(["A1", "A2", "B1", "B2", "C1", "C2"]).nullable().default(null),
    rank: z.number().int().positive().nullable().default(null),
    /** Was gesagt werden sollte, in eigenen Worten. */
    wanted: z.string().trim().max(200).nullable().default(null),
    /** Der Satz, in dem es vorkam oder fehlte. */
    context: z.string().max(300).nullable().default(null),
    createdAt: z.number().int().nonnegative(),
    updatedAt: z.number().int().nonnegative(),
    deleted: z.boolean(),
  })
  .refine((t) => !!t.lemma || !!t.wanted);
export type WordTodo = z.infer<typeof wordTodoSchema>;

/** Steht das Wort schon auf der Merkliste? */
export const findTodo = <T extends Pick<WordTodo, "lang" | "lemma" | "lexemeId" | "wanted" | "deleted">>(
  list: readonly T[],
  lang: string,
  word: { lemma?: string | null; lexemeId?: number | null; wanted?: string | null },
): T | undefined =>
  list.find(
    (t) =>
      !t.deleted &&
      t.lang === lang &&
      ((!!word.lexemeId && t.lexemeId === word.lexemeId) ||
        (!!word.lemma && !!t.lemma && !(word.lexemeId && t.lexemeId) && lemmaKey(t.lemma) === lemmaKey(word.lemma)) ||
        (!!word.wanted && !!t.wanted && lemmaKey(t.wanted) === lemmaKey(word.wanted))),
  );
