import type { LangCode } from "./languages.js";
import type { CatalogCollection, LevelCheck, RoadmapStation } from "./api.js";

/**
 * Wörterbuch-Pakete: der komplette Inhalt einer Sprache zum einmaligen Laden auf das Gerät.
 *
 * Jede Sprache hat eine fortlaufende Version, jedes Stammwort die Version seiner letzten Änderung. Das Gerät lädt
 * beim ersten Mal alle Teile und danach nur noch die Änderungen seit seiner Version.
 * Enthalten sind nur Stammwörter; Wortformen (auch solche mit eigenem Eintrag) stehen beim Stammwort.
 */
export const PACK_FORMAT = 1;
/** Stammwörter je Teil. Teil 0 enthält die häufigsten Wörter, damit die Liste sofort benutzbar ist. */
export const PACK_PART_SIZE = 5000;

/** Wortform: [Form, Tags mit Leerzeichen (siehe grammar.ts), fertige Beschriftung oder null]. */
export type PackForm = [form: string, tags: string, label: string | null];

/** Stammwort als Tupel (kompakt: Japanisch hat über 200.000 Einträge). */
export type PackWord = [
  id: number,
  lemma: string,
  pos: string | null,
  gender: string | null,
  cefr: string | null,
  frequencyRank: number | null,
  romanization: string | null,
  /** Bis zu vier Bedeutungen in `glossLang`, die wichtigste zuerst; leer = keine Bedeutung bekannt. */
  glosses: string[],
  glossLang: string | null,
  /** 1 = gebräuchliches Wort laut Quelle. */
  common: 0 | 1,
  /** Andere Schreibungen (Wortschlüssel), z. B. Kana zu Kanji; ohne gebeugte Formen. */
  spellings: string[],
  forms: PackForm[],
];

/** GET /packs?native=de */
export interface PackInfo {
  lang: LangCode;
  version: number;
  updatedAt: number;
  words: number;
  parts: number;
  /** Ungefähre Downloadgröße (komprimiert) aller Teile samt Katalog. */
  bytes: number;
  /** Kennung des Kataloginhalts (Lernpfade, Niveaus, VoChat-Sammlungen); ändert sich auch ohne neue `version`. */
  catalogVersion: string;
}

/** GET /packs/:lang/parts/:n?native=de&v=<version> – unveränderlich je Version. */
export interface PackPart {
  format: number;
  lang: LangCode;
  version: number;
  part: number;
  words: PackWord[];
}

/** GET /packs/:lang/changes?since=<version>&native=de */
export interface PackChanges {
  format: number;
  lang: LangCode;
  from: number;
  version: number;
  /** Zu viele Änderungen (oder `since` unbekannt): Paket neu laden; `words`/`removed` sind dann leer. */
  full: boolean;
  words: PackWord[];
  removed: number[];
}

/** GET /packs/:lang/catalog?native=de – Lernpfade, Fahrplan, Niveau-Tests und öffentliche VoChat-Sammlungen mit Wörtern. */
export interface PackCatalog {
  format: number;
  lang: LangCode;
  version: number;
  /** Wie in PackInfo. */
  catalogVersion: string;
  paths: CatalogCollection[];
  roadmap: RoadmapStation[];
  levels: LevelCheck[];
  collections: CatalogCollection[];
  /** Alle eingebauten Pfade und VoChat-Sammlungen mit `items`, nach ID. */
  details: Record<string, CatalogCollection>;
}
