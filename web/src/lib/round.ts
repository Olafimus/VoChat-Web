import { useSyncExternalStore } from "react";
import type { FormItem, LangCode, PlanItem } from "@vochat/shared";

/**
 * Angefangene Lernrunden: Nach jeder Karte gemerkt, damit man nach einer Nachricht, einem Blick ins Wörterbuch oder einem Neustart
 * genau dort weitermacht. Nur auf diesem Gerät; die Antworten selbst sind längst gespeichert und abgeglichen.
 */
export interface SavedRound {
  /** Sprache, Liste und Modus; je Kombination eine Runde. */
  key: string;
  lang: LangCode;
  url: string;
  /** Name der Liste oder des Modus; null = normaler Lernplan. */
  title: string | null;
  at: number;
  /** Schon etwas beantwortet, übersprungen oder kennengelernt. */
  touched: boolean;
  scope: string;
  queue: string[];
  total: number;
  score: { right: number; wrong: number };
  skipped: number;
  streak: number;
  bestStreak: number;
  introduced: string[];
  planInfo: Record<string, PlanItem>;
  planNotes: string[];
  formItems: Record<string, FormItem>;
  focusKeys: [string, string][];
}

const KEY = "vochat.learnRounds";
const KEEP = 5;
const DAY = 86_400_000;
const listeners = new Set<() => void>();

function load(): SavedRound[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(list) ? (list as SavedRound[]) : [];
  } catch {
    return [];
  }
}
let rounds = load();

function store(list: SavedRound[]): void {
  rounds = list.slice(-KEEP);
  try {
    localStorage.setItem(KEY, JSON.stringify(rounds));
  } catch {
    // voll oder gesperrt: gilt bis zum Neuladen
  }
  listeners.forEach((fn) => fn());
}

/** Der normale Plan von gestern ist überholt; eine gewählte Liste bleibt einen Tag lang. */
const fresh = (r: SavedRound) => (r.title === null ? new Date(r.at).toDateString() === new Date().toDateString() : Date.now() - r.at < DAY);

export const saveRound = (r: SavedRound): void => store([...rounds.filter((x) => x.key !== r.key), r]);
export const dropRound = (key: string): void => {
  if (rounds.some((x) => x.key === key)) store(rounds.filter((x) => x.key !== key));
};
export const readRound = (key: string): SavedRound | null => rounds.find((r) => r.key === key && r.touched && fresh(r)) ?? null;

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
/** Die zuletzt angefangene, noch offene Runde. `maxAge`: nur so frische; dann zählt auch eine gerade erst geöffnete. */
export function useOpenRound(maxAge?: number): SavedRound | null {
  const list = useSyncExternalStore(subscribe, () => rounds);
  return list.filter((r) => fresh(r) && (maxAge === undefined ? r.touched : Date.now() - r.at < maxAge)).at(-1) ?? null;
}

/** Kontowechsel oder „Daten auf diesem Gerät löschen“. */
export const clearRounds = (): void => store([]);
