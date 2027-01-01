import { createCollection } from "@tanstack/db";
import type { Activity, FormProgress, LearnSource, Goal, GlyphProgress, PracticeRow, SyncEntity, WordTodo } from "@vochat/shared";
import type { LocalStore, Row } from "./localStore";

/**
 * TanStack-DB-Collections als reaktive Sicht auf den LocalStore. Der Sync-Adapter
 * spiegelt den lokalen Speicher in die Collection; Mutationen schreiben zuerst
 * lokal (und landen in der Outbox), die Synchronisation übernimmt die Sync-Engine.
 */
function makeCollection<T extends Row>(store: LocalStore, entity: SyncEntity) {
  return createCollection({
    id: `${entity}-device`,
    getKey: (row: T) => row.id,
    sync: {
      sync: ({ begin, write, commit, markReady }) => {
        const known = new Set<string>();

        const apply = (rows: Row[]) => {
          if (rows.length === 0) return;
          begin();
          for (const row of rows) {
            if (known.has(row.id)) write({ type: "update", value: row as T });
            else {
              known.add(row.id);
              write({ type: "insert", value: row as T });
            }
          }
          commit();
        };

        apply(store.all(entity));
        markReady();
        return store.subscribe(entity, apply);
      },
    },
    onInsert: async ({ transaction }) => {
      for (const m of transaction.mutations) store.upsertLocal(entity, m.modified as Row);
    },
    onUpdate: async ({ transaction }) => {
      for (const m of transaction.mutations) store.upsertLocal(entity, m.modified as Row);
    },
  });
}

/** Collections des Geräts. Unabhängig vom Konto, damit sie beim Anmelden nicht neu entstehen. */
export function createDeviceCollections(store: LocalStore) {
  return {
    cards: makeCollection<CardRow>(store, "cards"),
    messages: makeCollection<MessageRow>(store, "messages"),
    reviews: makeCollection<ReviewRow>(store, "reviews"),
    collections: makeCollection<MediaCollectionRow>(store, "collections"),
    notes: makeCollection<NoteRow>(store, "notes"),
    goals: makeCollection<GoalRow>(store, "goals"),
    glyphs: makeCollection<GlyphRow>(store, "glyphs"),
    forms: makeCollection<FormProgressRow>(store, "forms"),
    practice: makeCollection<PracticeProgressRow>(store, "practice"),
    todos: makeCollection<WordTodoRow>(store, "todos"),
    activity: makeCollection<ActivityRow>(store, "activity"),
  };
}

export type CardRow = Row & {
  lang: string;
  lemma: string;
  lexemeId: number | null;
  gloss: string | null;
  /** Sprache von `gloss`/`glosses`; fehlt oder null bei älteren Karten (gilt als Muttersprache des Besitzers). */
  glossLang?: string | null;
  pronunciation: string | null;
  /** Vom Nutzer geänderte Felder; diese überschreibt der Abgleich mit dem Wörterbuch nicht. */
  custom: ("lemma" | "gloss" | "pronunciation" | "cefr")[];
  note: string;
  /** Weitere Übersetzungen neben `gloss`. Ältere Zeilen: undefined. */
  glosses?: string[];
  examples?: { text: string; translation: string | null }[];
  cefr: string | null;
  status: "new" | "learning" | "review" | "mastered";
  ease: number;
  intervalDays: number;
  dueAt: number;
  reps: number;
  lapses: number;
  createdAt: number;
  /** Gedächtnismodell (aus der Historie berechnet), siehe @vochat/shared memory.ts. Ältere Zeilen: undefined. */
  stability?: number;
  difficulty?: number;
  lastReviewAt?: number | null;
  ignored?: boolean;
  retention?: number | null;
  pinned?: boolean;
  /** Favorit: kommt öfter dran und wird strenger gewertet. Ältere Zeilen: undefined. */
  starred?: boolean;
  resetAt?: number | null;
  /** Im Kennenlern-Modus geschrieben (noch keine Lernantwort). Ältere Zeilen: undefined. */
  introducedAt?: number | null;
  rank?: number | null;
  origin?: string | null;
  pendingUpdate?: {
    fields: Partial<Record<"gloss" | "pronunciation" | "cefr", { from: string | null; to: string | null }>>;
    at: number;
    /** Sprache der vorgeschlagenen Bedeutung (wird bei Zustimmung zu `glossLang`); fehlt bei älteren Vorschlägen. */
    glossLang?: string | null;
  } | null;
  ignoredUpdate?: string | null;
};

export type MessageRow = Row & {
  role: "user" | "assistant";
  kind: "text" | "lookup" | "extract" | "system";
  body: string;
  payload: unknown;
  createdAt: number;
  editedAt: number | null;
};

export type ReviewRow = Row & {
  cardId: string;
  lang: string;
  lemma: string;
  outcome: "right" | "wrong";
  grade?: "again" | "hard" | "good" | "easy" | null;
  responseMs?: number | null;
  mode: "flip" | "reverse" | "type" | "type_meaning" | "manual";
  typed: string | null;
  /** Gewählte Liste, aus der gelernt wurde; fehlt beim normalen Lernplan und bei älteren Antworten. */
  list?: LearnSource | null;
  at: number;
};

export type ActivityRow = Row & Activity;

export type MediaCollectionRow = Row & {
  kind: "path" | "media";
  mediaType: "topic" | "book" | "song" | "film" | "series" | "other" | null;
  title: string;
  description: string;
  lang: string;
  level: string | null;
  visibility: "private" | "public";
  ownerName: string;
  /** Sprache der Bedeutungen in `items`; fehlt oder null bei älteren Sammlungen (unbekannt). */
  glossLang?: string | null;
  /** Übergeordnete Sammlung (z. B. das Buch zu einer Seite); fehlt oder null = ganz oben. */
  parentId?: string | null;
  /** Kennung der geteilten Sammlung, von der diese übernommen wurde; fehlt bei älteren Übernahmen. */
  sourceId?: string | null;
  items: { lemma: string; lang: string; lexemeId: number | null; gloss: string | null; glossLang?: string | null; pronunciation?: string | null; cefr: string | null }[];
  createdAt: number;
};

export type NoteRow = Row & {
  title: string;
  body: string;
  lang: string | null;
  links: { type: "card" | "collection" | "chat" | "note"; id: string; label: string; key?: string }[];
  pinned: boolean;
  createdAt: number;
};

/** Eigenes Ziel; Felder wie goalSchema in @vochat/shared. */
export type GoalRow = Row & Omit<Goal, "id" | "updatedAt" | "deleted">;

/** Lernstand eines Zeichens (Kana, Kanji …) – je Fertigkeit „lesen“ und „schreiben“. */
export type GlyphRow = Row & Omit<GlyphProgress, "id" | "updatedAt" | "deleted">;

/** Lernstand einer Wortform (ich-Form, Plural …) eines Grundworts. */
export type FormProgressRow = Row & Omit<FormProgress, "id" | "updatedAt" | "deleted">;

/** Übungsstand Grammatik (Lektion, Aufgabe, Artikel, Formenmuster). */
export type PracticeProgressRow = Row & Omit<PracticeRow, "id" | "updatedAt" | "deleted">;

/** Wort auf der Merkliste (für später, noch keine Lernkarte). */
export type WordTodoRow = Row & Omit<WordTodo, "id" | "updatedAt" | "deleted">;

export type Collections = ReturnType<typeof createDeviceCollections>;
