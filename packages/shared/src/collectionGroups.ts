import { msg } from "./i18n.js";

/**
 * Gruppen der VoChat-Sammlungen (Themen, Lieder). Die Namen sind deutsch und zugleich Schlüssel der
 * Oberflächen-Übersetzung (`t(COLLECTION_GROUPS[group])`); die Reihenfolge ist die der Anzeige.
 */
export const COLLECTION_GROUPS = {
  grundlagen: msg("Grundlagen"),
  haushalt: msg("Haushalt & Wohnen"),
  essen: msg("Essen & Trinken"),
  reisen: msg("Reisen"),
  hobbys: msg("Hobbys & Freizeit"),
  alltag: msg("Alltag & Leute"),
  arbeit: msg("Arbeit, Schule & Ämter"),
  gesundheit: msg("Körper & Gesundheit"),
  gesellschaft: msg("Gesellschaft"),
  natur: msg("Natur & Technik"),
  kultur: msg("Kultur & Feste"),
  gefuehle: msg("Gefühle & Gespräch"),
  lieder: msg("Lieder"),
} as const;

export type CollectionGroup = keyof typeof COLLECTION_GROUPS;
