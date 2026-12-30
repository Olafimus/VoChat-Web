import type { LangCode, LexemeSummary, PackForm } from "@vochat/shared";

/** Nachrichten zwischen Hauptfenster und Wörterbuch-Worker. */

export interface Dataset {
  lang: LangCode;
  native: LangCode;
  gen: number;
  rev: number;
  parts: number[];
}

export type BrowseSort = "rank" | "alpha" | "alpha_desc" | "level";

export interface BrowseQuery {
  cefr?: string | null;
  q?: string;
  sort?: BrowseSort;
  glossed?: boolean;
  offset: number;
  limit: number;
}

export interface LookupHit {
  lexeme: LexemeSummary;
  /** Formen des Stammworts, deren Schlüssel dem gesuchten entspricht (leer = Grundform oder andere Schreibung). */
  forms: PackForm[];
}

/** Wort, das genau so geschrieben wird wie die Suche, mit allen Bedeutungen. */
export interface WordMeaning {
  id: number;
  lemma: string;
  glosses: string[];
}

export interface WorkerOps {
  browse: { args: BrowseQuery; result: { total: number; items: LexemeSummary[] } };
  search: { args: { q: string; limit: number }; result: LexemeSummary[] };
  byIds: { args: { ids: number[] }; result: LexemeSummary[] };
  lookup: { args: { keys: string[] }; result: Record<string, LookupHit> };
  word: { args: { id: number }; result: { lexeme: LexemeSummary; glosses: string[]; glossLang: string | null; forms: PackForm[] } | null };
  meanings: { args: { key: string }; result: WordMeaning[] };
  warm: { args: null; result: number };
}

export type WorkerRequest = { [K in keyof WorkerOps]: { id: number; ds: Dataset; op: K; args: WorkerOps[K]["args"] } }[keyof WorkerOps];
export type WorkerResponse = { id: number; result: unknown } | { id: number; error: string };
