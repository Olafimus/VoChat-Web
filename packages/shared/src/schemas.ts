import { z } from "zod";
import { CEFR_LEVELS, LANG_CODES } from "./languages.js";
import { lemmaKey } from "./keys.js";
import { goalSchema } from "./goals.js";
import { glyphSchema } from "./glyphs.js";
import { formProgressSchema } from "./forms.js";
import { wordTodoSchema } from "./todos.js";
import { activitySchema } from "./history.js";

export const langSchema = z.enum(LANG_CODES as [string, ...string[]]);
export const cefrSchema = z.enum(CEFR_LEVELS);
export const cardStatusSchema = z.enum(["new", "learning", "review", "mastered"]);

const timestamp = z.number().int().nonnegative();

/** Vokabelkarte des Nutzers – vollständig lokal nutzbar, wird synchronisiert. */
export const cardSchema = z.object({
  id: z.string().min(8).max(64),
  lang: langSchema,
  lemma: z.string().min(1).max(200),
  lexemeId: z.number().int().nullable(),
  gloss: z.string().max(500).nullable(),
  pronunciation: z.string().max(200).nullable().default(null),
  /** Felder, die der Nutzer selbst geändert hat. Sie werden beim Abgleich mit dem Wörterbuch nicht überschrieben. */
  custom: z.array(z.enum(["lemma", "gloss", "pronunciation", "cefr"])).max(4).default([]),
  /** Persönliche Notiz (Eselsbrücke, Kontext …). */
  note: z.string().max(2000),
  /** Weitere Übersetzungen neben der Hauptbedeutung `gloss`. */
  glosses: z.array(z.string().trim().min(1).max(200)).max(20).default([]),
  /** Sprache von `gloss`/`glosses`; null = ältere Karte, gilt als Muttersprache des Besitzers. */
  glossLang: langSchema.nullable().default(null),
  /** Eigene Beispielsätze mit optionaler Übersetzung. */
  examples: z
    .array(z.object({ text: z.string().trim().min(1).max(500), translation: z.string().trim().max(500).nullable().default(null) }))
    .max(20)
    .default([]),
  cefr: cefrSchema.nullable(),
  status: cardStatusSchema,
  ease: z.number().min(1.3).max(3),
  intervalDays: z.number().min(0),
  dueAt: timestamp,
  reps: z.number().int().nonnegative(),
  lapses: z.number().int().nonnegative(),
  /** Gedächtnismodell: Stabilität (Tage) und Schwierigkeit (1–10), aus der Historie berechnet. */
  stability: z.number().min(0).max(36500).default(0),
  difficulty: z.number().min(1).max(10).default(5),
  lastReviewAt: timestamp.nullable().default(null),
  /** Vom Nutzer ausgeblendet: wird nie geplant, bleibt aber in der Sammlung. */
  ignored: z.boolean().default(false),
  /** Eigene Zielquote für diese Karte (z. B. 0,95 = öfter üben), null = Standard. */
  retention: z.number().min(0.7).max(0.98).nullable().default(null),
  /** Vom Nutzer vorgezogen: kommt im nächsten Lernblock zuerst. */
  pinned: z.boolean().default(false),
  /** Favorit: dem Nutzer besonders wichtig oder schwierig; kommt öfter dran und wird strenger gewertet. */
  starred: z.boolean().default(false),
  /** Fortschritt zurückgesetzt: Antworten davor zählen für das Gedächtnismodell nicht mehr. */
  resetAt: timestamp.nullable().default(null),
  /** Wann das Wort im Kennenlern-Modus einmal selbst geschrieben wurde; zählt nicht als Lernantwort. */
  introducedAt: timestamp.nullable().default(null),
  /** Häufigkeitsrang aus dem Wörterbuch (kleiner = wichtiger). */
  rank: z.number().int().positive().nullable().default(null),
  /**
   * Vorgeschlagene Korrektur aus dem Wörterbuch (z. B. ein Experte hat die Bedeutung berichtigt). Wird erst
   * nach Zustimmung übernommen; `ignoredUpdate` merkt sich abgelehnte Werte, damit sie nicht wiederkommen.
   */
  pendingUpdate: z
    .object({
      fields: z.partialRecord(z.enum(["gloss", "pronunciation", "cefr"]), z.object({ from: z.string().nullable(), to: z.string().nullable() })),
      at: timestamp,
      /** Sprache der vorgeschlagenen Bedeutung; wird bei Zustimmung zur `glossLang` der Karte. Fehlt bei älteren Vorschlägen. */
      glossLang: langSchema.nullable().optional(),
    })
    .nullable()
    .default(null),
  ignoredUpdate: z.string().max(2000).nullable().default(null),
  /** Herkunft, z. B. "scan", "chat", "challenge:<id>", "collection:<id>" – fließt in die Priorität ein. */
  origin: z.string().max(80).nullable().default(null),
  createdAt: timestamp,
  updatedAt: timestamp,
  deleted: z.boolean(),
});
export type Card = z.infer<typeof cardSchema>;

/** Chat-Nachricht. `payload` trägt strukturierte Inhalte (z. B. Wörterbuch-Treffer). */
export const messageSchema = z.object({
  id: z.string().min(8).max(64),
  role: z.enum(["user", "assistant"]),
  kind: z.enum(["text", "lookup", "extract", "system"]),
  body: z.string().max(5000),
  payload: z.unknown().nullable(),
  createdAt: timestamp,
  /** Zeitpunkt der letzten Korrektur (null = nie korrigiert). */
  editedAt: timestamp.nullable().default(null),
  updatedAt: timestamp,
  deleted: z.boolean(),
});
export type Message = z.infer<typeof messageSchema>;

/** Ein protokolliertes Lernereignis (append-only, wird synchronisiert). */
export const reviewSchema = z.object({
  id: z.string().min(8).max(64),
  cardId: z.string().min(8).max(64),
  lang: langSchema,
  lemma: z.string().max(200),
  outcome: z.enum(["right", "wrong"]),
  /** Feinere Bewertung (nochmal/schwer/gut/leicht); ältere Einträge haben nur `outcome`. */
  grade: z.enum(["again", "hard", "good", "easy"]).nullable().default(null),
  /** Antwortzeit in ms (vom Anzeigen bis zur Antwort), sofern gemessen. */
  responseMs: z.number().int().min(0).max(3_600_000).nullable().default(null),
  /** "manual": vom Nutzer als bekannt markiert (keine echte Abfrage). */
  mode: z.enum(["flip", "reverse", "type", "type_meaning", "manual"]),
  typed: z.string().max(200).nullable(),
  /** Ausdrücklich gewählte Liste (Sammlung, Lernpfad-Schritt …), aus der gelernt wurde; fehlt beim normalen Lernplan. */
  list: z.object({ title: z.string().max(300), to: z.string().max(400).regex(/^\/(?!\/)/) }).nullish(),
  at: timestamp,
  updatedAt: timestamp,
  deleted: z.boolean(),
});
export type Review = z.infer<typeof reviewSchema>;

export const MEDIA_TYPES = ["topic", "book", "song", "film", "series", "other"] as const;

const localTextSchema = z.object({ de: z.string().max(2000), en: z.string().max(2000).optional(), fa: z.string().max(2000).optional() });

/** Lernpfad oder Medien-Wortschatz (Buch, Lied, Film …). Kann öffentlich geteilt werden. */
export const collectionSchema = z.object({
  id: z.string().min(8).max(64),
  kind: z.enum(["path", "media"]),
  mediaType: z.enum(MEDIA_TYPES).nullable(),
  title: z.string().min(1).max(160),
  description: z.string().max(2000),
  /** VoChat-Sammlungen: Titel und Beschreibung in allen Sprachen, Gruppe (`COLLECTION_GROUPS`). */
  titleText: localTextSchema.optional(),
  descriptionText: localTextSchema.optional(),
  group: z.string().max(40).optional(),
  lang: langSchema,
  level: cefrSchema.nullable(),
  visibility: z.enum(["private", "public"]),
  ownerName: z.string().max(100),
  /** Sprache der Bedeutungen in `items` (sofern nicht je Wort angegeben); null = unbekannt (ältere Sammlungen). */
  glossLang: langSchema.nullable().default(null),
  /** Übergeordnete Sammlung, z. B. das Buch zu einer Seite; null = ganz oben. */
  parentId: z.string().min(8).max(64).nullable().default(null),
  /** Kennung der geteilten Sammlung, von der diese übernommen wurde. */
  sourceId: z.string().max(120).nullish(),
  items: z
    .array(
      z.object({
        lemma: z.string().min(1).max(200),
        lang: langSchema,
        lexemeId: z.number().int().nullable(),
        gloss: z.string().max(500).nullable(),
        /** Sprache dieser Bedeutung, wenn sie von `glossLang` der Sammlung abweicht (z. B. nach dem Übernehmen). */
        glossLang: langSchema.nullable().default(null),
        pronunciation: z.string().max(200).nullable().default(null),
        cefr: cefrSchema.nullable(),
        /** Kuratierte Bedeutungen je Sprache (VoChat-Sammlungen). */
        glosses: z.partialRecord(z.enum(["de", "en", "fa", "ja"]), z.string().max(500)).optional(),
      }),
    )
    .max(3000),
  createdAt: timestamp,
  updatedAt: timestamp,
  deleted: z.boolean(),
});
export type Collection = z.infer<typeof collectionSchema>;

export const NOTE_LINK_TYPES = ["card", "collection", "chat", "note"] as const;
export type NoteLinkType = (typeof NOTE_LINK_TYPES)[number];

/** Allgemeine Notiz mit Querverweisen auf Karten, Lernpfade/Sammlungen, Chats und andere Notizen. */
export const noteSchema = z.object({
  id: z.string().min(8).max(64),
  title: z.string().trim().max(200),
  body: z.string().max(20000),
  lang: langSchema.nullable().default(null),
  links: z
    .array(
      z.object({
        type: z.enum(NOTE_LINK_TYPES),
        id: z.string().min(1).max(64),
        /** Anzeigename beim Anlegen des Verweises (bleibt lesbar, auch wenn das Ziel fehlt). */
        label: z.string().max(200),
        /**
         * Nur Wörter: „<sprache>:<wortschlüssel>“. Findet die Karte auch, wenn die ID nicht mehr existiert
         * (Wort gelöscht und neu angelegt, auf zwei Geräten doppelt angelegt).
         */
        key: z.string().max(260).optional(),
        /** Nur Chats: die Nachricht, zu der die Notiz gehört, und ihr Text. */
        messageId: z.number().int().positive().optional(),
        quote: z.string().max(4000).optional(),
      }),
    )
    .max(50)
    .default([]),
  pinned: z.boolean().default(false),
  createdAt: timestamp,
  updatedAt: timestamp,
  deleted: z.boolean(),
});
export type Note = z.infer<typeof noteSchema>;

/** Schlüssel eines Wortes für Verweise und Abgleich: gleiche Sprache und gleiche normalisierte Schreibung. */
export const wordRefKey = (lang: string, lemma: string): string => `${lang}:${lemmaKey(lemma)}`;

export const SYNC_ENTITIES = ["cards", "messages", "reviews", "collections", "notes", "goals", "glyphs", "forms", "practice", "todos", "activity"] as const;
export { goalSchema, glyphSchema, wordTodoSchema, activitySchema };
export type SyncEntity = (typeof SYNC_ENTITIES)[number];

export const syncOpSchema = z.object({
  entity: z.enum(SYNC_ENTITIES),
  row: z.record(z.string(), z.unknown()),
});
export type SyncOp = z.infer<typeof syncOpSchema>;

export const pushRequestSchema = z.object({
  ops: z.array(syncOpSchema).max(500),
});

export const ratingSchema = z.object({ difficulty: z.number().int().min(1).max(5) });

export const registerSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(8).max(200),
  name: z.string().min(1).max(100),
  nativeLang: langSchema,
});

export const loginSchema = z.object({
  email: z.email().max(254),
  password: z.string().min(1).max(200),
});

export const passwordForgotSchema = z.object({ email: z.email().max(254) });

export const passwordResetSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(8).max(200),
});

export const profileUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  bio: z.string().max(500).optional(),
  profilePublic: z.boolean().optional(),
  showProgress: z.boolean().optional(),
  allowMessages: z.boolean().optional(),
  nativeLang: langSchema.optional(),
  learnLangs: z
    .array(z.object({ lang: langSchema, targetCefr: cefrSchema.nullable(), level: cefrSchema.nullable().optional() }))
    .max(10)
    .optional(),
});
