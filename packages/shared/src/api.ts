import type { GlyphScript } from "./glyphs.js";
import type { FormMatch } from "./morph/types.js";
import type { CEFR_LEVELS, LangCode } from "./languages.js";
import type { LocalText } from "./i18n.js";

/** Öffentliche API-Typen zwischen Backend und Web-App. */

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  bio: string;
  avatarUrl: string | null;
  nativeLang: LangCode;
  /**
   * Lernsprachen. `targetCefr` ist das Ziel, `level` der selbst eingeschätzte aktuelle Stand
   * (beim Onboarding gefragt; fehlt/null = unbekannt bzw. Anfänger ohne Vorkenntnisse).
   */
  learnLangs: { lang: LangCode; targetCefr: (typeof CEFR_LEVELS)[number] | null; level?: (typeof CEFR_LEVELS)[number] | null }[];
  /** Öffentliches Profil: auffindbar und ohne Zustimmung folgbar. */
  profilePublic: boolean;
  /** Lernfortschritt für Freunde sichtbar. */
  showProgress: boolean;
  /** Nachrichten auch von Leuten, die nicht befreundet sind. */
  allowMessages: boolean;
  /** Rollen des Kontos (admin, expert je Sprache). Fehlt beim lokalen Profil ohne Konto. */
  roles?: { role: string; lang: string }[];
}

export type FollowState = "none" | "requested" | "accepted";
export type FriendState = "none" | "outgoing" | "incoming" | "accepted";

export interface PublicUser {
  id: string;
  name: string;
  avatarUrl: string | null;
  isPrivate: boolean;
  /** Nur bei öffentlichen Profilen bzw. für Freunde/Follower gefüllt. */
  bio: string | null;
  stats: { followers: number; following: number; publicCollections: number; verifiedContributions: number } | null;
  progress: { known: number; learning: number } | null;
  relation: { following: FollowState; followedBy: boolean; friend: FriendState };
  /** Darf der Betrachter einen Chat beginnen? */
  canMessage: boolean;
}

export interface FeedItem {
  type: "collection" | "contribution";
  userId: string;
  userName: string;
  at: number;
  title: string;
  detail: string;
}

export interface AuthResponse {
  token: string;
  user: UserProfile;
}

export interface LexemeSummary {
  id: number;
  lang: LangCode;
  lemma: string;
  pos: string | null;
  gender: string | null;
  cefr: string | null;
  frequencyRank: number | null;
  /** Erste Bedeutung in der Sprache des Nutzers; sonst die erste englische (siehe `glossLang`); sonst null. */
  gloss: string | null;
  /** Sprache von `gloss` (null, wenn es keine Bedeutung gibt). */
  glossLang: string | null;
  /** Aussprache in lateinischer Umschrift (bei Persisch z. B. "āb"); null, wenn unbekannt. */
  romanization: string | null;
}

export interface Sense {
  position: number;
  glossLang: string;
  gloss: string;
  source: string;
}

export interface Example {
  text: string;
  /** Umschrift (Japanisch: Romaji), falls vorhanden. */
  romanization?: string | null;
  /** Text mit Furigana (`食[た]べる`) und unsichtbaren Wortgrenzen, siehe furigana.ts. */
  furigana?: string | null;
  translation: string | null;
  translationLang: string | null;
  source: string;
}

export interface LexemeDetail extends LexemeSummary {
  romanization: string | null;
  senses: Sense[];
  examples: Example[];
  categories: { name: string; kind: string }[];
  /** Lautschrift aus dem Wörterbuch (z. B. Wiktionary). */
  ipa?: string | null;
  /** Beugungsklasse (Japanisch, JMdict: „v5k“, „adj-i“), für regelhaft gebildete Formen. */
  inflection?: string | null;
  /** Aussprache-Aufnahmen mit freier Lizenz (z. B. Lingua Libre / Wikimedia Commons). */
  audio?: AudioRecording[];
  /** Gebeugte Formen mit grammatischen Tags (siehe grammar.ts, groupForms für die Anzeige). */
  forms?: { form: string; tags: string[] }[];
  /** Wortbeziehungen; `lexemeId` ist gesetzt, wenn das Ziel selbst im Wörterbuch steht. */
  relations?: { kind: string; lemma: string; lexemeId: number | null }[];
  /**
   * Dieser Eintrag ist nur eine Wortform eines anderen (z. B. کنم → کردن). `label` beschreibt die Form
   * („1. Person Singular Präsens Konjunktiv“), null wenn unbekannt; `gloss` ist die Bedeutung des Grundworts.
   */
  formOf?: { lexemeId: number; lemma: string; romanization: string | null; gloss: string | null; label: string | null } | null;
  /** Mit `formOf`: Eintrag mit eigener Bedeutung, nur zusätzlich Form des Grundworts („Auch: Plural von …“). */
  formOwn?: boolean;
  /** Eigene Wörterbucheinträge, die Formen dieses Worts sind (Gegenrichtung zu `formOf`), häufigste zuerst. */
  formLexemes?: { lexemeId: number; form: string; romanization: string | null; label: string | null }[];
}

export interface AudioRecording {
  /** Fehlt bei Aufnahmen aus älteren Antworten. */
  id?: number;
  /** Absolute URL (Commons) oder Pfad hinter der API-Basis (eigene Aufnahmen). */
  url: string;
  /** Nur bei eigenen Aufnahmen: ausstehend bis zur Freigabe durch Experten. */
  status?: "approved" | "pending" | "hidden";
  /** Vom aktuellen Nutzer aufgenommen. */
  mine?: boolean;
  license: string | null;
  speaker: string | null;
  region: string | null;
  source: string;
}

export interface CatalogItem {
  lemma: string;
  lang: LangCode;
  lexemeId: number | null;
  gloss: string | null;
  /** Sprache von `gloss`, wenn bekannt. */
  glossLang?: string | null;
  pronunciation?: string | null;
  cefr: string | null;
  /** Häufigkeitsrang (nur bei eingebauten Lernpfaden). */
  rank?: number | null;
  /** Kuratierte Bedeutungen je Sprache (nur serverintern; Antworten enthalten die passende in `gloss`). */
  glosses?: Partial<Record<"de" | "en" | "fa" | "ja", string>>;
}

export interface CatalogCollection {
  id: string;
  kind: "path" | "media";
  mediaType: string | null;
  /** Deutsch; `titleText`/`descriptionText` enthalten alle Sprachfassungen, die Oberfläche wählt mit `localText()`. */
  title: string;
  description: string;
  titleText?: LocalText;
  descriptionText?: LocalText;
  /** Gruppe der VoChat-Sammlung (Schlüssel aus `COLLECTION_GROUPS`). */
  group?: string;
  /** Niveaus der enthaltenen Wörter, leichtestes zuerst. */
  levels?: (typeof CEFR_LEVELS)[number][];
  lang: LangCode;
  level: (typeof CEFR_LEVELS)[number] | null;
  ownerName: string;
  /** Sprache der kuratierten Bedeutungen der Sammlung; null/fehlt = unbekannt. */
  glossLang?: string | null;
  itemCount: number;
  /** In Listen ohne `items`: die Wörter als Lexem-ID, ohne Verknüpfung als Schreibung (für den eigenen Fortschritt). */
  words?: (number | string)[];
  rating: { average: number | null; count: number };
  items?: CatalogItem[];
  /** Einstiegspfade: Beispielsätze, die sich mit den Wörtern dieses Schritts bilden lassen. */
  sentences?: { text: string; translation: string; translationLang: string; romanization?: string; furigana?: string }[];
  /** Position in einer Reihe aufeinander aufbauender Schritte (1 = Anfang). */
  step?: number;
  /** Geübte Formen dieses Schritts (Slot-IDs des Grammatik-Katalogs). */
  grammar?: string[];
}

/** Station im empfohlenen Lernpfad: Schrift lernen, ein Wort-Schritt oder eine Sammlung (Lied, Thema). */
export type RoadmapStation =
  | { kind: "glyphs"; script: GlyphScript; /** Nur eine Auswahl der Schrift (Kategorie-ID der Zeichenseite). */ cat?: string }
  | { kind: "words"; path: CatalogCollection; /** Wörter der Einheit, nur bei Niveau-Pfaden (für den Fortschritt). */ lemmas?: string[] }
  | { kind: "collection"; collection: CatalogCollection; note: string; noteText?: LocalText };

/** Lernstand gegen eine Referenzliste (z. B. JLPT N5 oder CEFR A1). */
export interface LevelCheck {
  id: string;
  label: string;
  /** Prüfstufe, leichteste zuerst. */
  order: number;
  description: string;
  /** Stufen nur geschätzt (z. B. nach Häufigkeit). */
  estimated?: boolean;
  /** Quelle nur für nicht-kommerzielle Nutzung lizenziert. */
  nonCommercial?: boolean;
  items: CatalogItem[];
}

export interface SyncChange {
  entity: "cards" | "messages" | "reviews" | "collections" | "notes" | "goals" | "glyphs" | "forms" | "practice" | "todos" | "activity";
  row: Record<string, unknown>;
}

export interface PullResponse {
  changes: SyncChange[];
  cursor: number;
  hasMore: boolean;
}

export interface PushResponse {
  accepted: number;
  rejected: { id: string; reason: string }[];
  cursor: number;
}

/** Eigene Wörter in Chats: was wie oft benutzt wurde (GET /usage). */
export interface UsageStats {
  lang: LangCode;
  messages: number;
  words: number;
  /** Lexem-ID → Anzahl, alle benutzten Wörter. */
  used: Record<number, number>;
  /** Die häufigsten mit Bedeutung. */
  top: { lexeme: LexemeSummary; n: number }[];
  /** Grammatik-Slot (siehe GRAMMAR) → Anzahl. */
  slots: Record<string, number>;
  /** Nicht im Wörterbuch gefunden. */
  unknown: { word: string; n: number }[];
}

/** Welche unbekannten Wörter gemeint sind: komplett neue, nur kennengelernte oder beide. */
export type UnknownStage = "new" | "met" | "all";

/** Ein Wort aus den eigenen Chats, das man noch nicht lernt. */
export interface UnknownWord {
  lexeme: LexemeSummary;
  /** Wie oft es vorkommt. */
  n: number;
  stage: "new" | "met";
  /** Letzte Fundstelle. */
  example: { conversationId: string; messageId: number; text: string; at: number } | null;
}

/** Unbekannte Wörter aus allen Chats, die häufigsten zuerst (GET /usage/unknown). */
export interface UnknownWords {
  lang: LangCode;
  items: UnknownWord[];
  /** Anzahl in der gewählten Auswahl, auch über die Seite hinaus. */
  total: number;
  counts: { new: number; met: number };
  /** So viele Nachrichten sind noch nicht ausgewertet; erneut anfragen. */
  pending: number;
}

export interface ExtractResult {
  /** Wörter aus dem Text, die im Wörterbuch vorkommen (je Wort eine Lexem-Zeile). */
  matches: LexemeSummary[];
  /** Wörter ohne Treffer. */
  unknown: string[];
  /** So steht das Wort im Text, je Lexem-ID, mit grammatischer Bestimmung (z. B. 12 → „aß“, 3. Person Singular Präteritum). */
  forms?: Record<number, FormMatch[]>;
  /** Nur auf Wunsch: „gemeint war vielleicht …“ für Wörter aus `unknown` (Lesefehler der Texterkennung), beste zuerst. */
  suggestions?: Record<string, WordSuggestion[]>;
}

/** Vermutete Lesart eines nicht gefundenen Worts. Wird nie ohne Zustimmung übernommen. */
export interface WordSuggestion {
  /** So stünde es im Text; zwei Wörter, wenn das Leerzeichen fehlte. */
  text: string;
  words: { lexeme: LexemeSummary; form: FormMatch }[];
}

// ---- Admin: Daten-Importe und Seeds ---------------------------------------
export interface SeedTaskInfo {
  id: string;
  title: string;
  description: string;
  group: "dictionary" | "content";
  /** Aufgaben, die vorher gelaufen sein sollten (nur Hinweis). */
  needs: string[];
  sources: { label: string; path?: string; url?: string }[];
  available: boolean;
  /** Fehlende lokale Dateien, wenn nicht verfügbar. */
  missing: string[];
}

export interface SeedJob {
  id: string;
  taskId: string;
  status: "running" | "done" | "failed";
  startedAt: number;
  finishedAt: number | null;
  /** Die letzten (höchstens 500) Protokollzeilen. */
  log: string[];
  error: string | null;
  startedBy: string;
}

export interface ImportRun {
  source: string;
  lang: string | null;
  file: string;
  rows: number;
  importedAt: number;
}

/** Eintrag der Expertenübersicht „Alle Vokabeln“ (GET /review/lexemes); `status` gilt für das Sprachpaar Lexem-Sprache -> Prüfsprache. */
export interface ReviewLexeme {
  id: number;
  lang: LangCode;
  lemma: string;
  pos: string | null;
  romanization: string | null;
  cefr: string | null;
  frequencyRank: number | null;
  status: "unreviewed" | "approved" | "needs_fix";
  note: string | null;
  reviewedAt: number | null;
  /** Sichtbare Bedeutungen in der Prüfsprache; nur wenn es keine gibt, die englischen (zum Übersetzen). */
  senses: { id: number; position: number; glossLang: string; gloss: string; source: string }[];
  /** Bis zu drei Beispielsätze, wenn möglich mit Übersetzung in die Prüfsprache. */
  examples: { id: number; text: string; translation: string | null; source: string }[];
}

/** Prüfstand einer Lektion oder eines Schriftzeichens (GET /review/content); `hash` = geprüfte Fassung. */
export interface ContentReview {
  kind: "lesson" | "glyph";
  itemId: string;
  status: "approved" | "needs_fix";
  note: string | null;
  hash: string;
  reviewedBy: string | null;
  reviewedAt: number;
}

export interface ReviewLexemeList {
  total: number;
  items: ReviewLexeme[];
}

export interface ReviewSummary {
  total: number;
  approved: number;
  needsFix: number;
  unreviewed: number;
  /** Einträge ohne sichtbare Bedeutung in der Prüfsprache. */
  missingGloss: number;
}

export interface SeedOverview {
  tasks: SeedTaskInfo[];
  runs: ImportRun[];
  languages: { lang: string; lexemes: number; withCefr: number; withFrequency: number }[];
  jobs: SeedJob[];
}
