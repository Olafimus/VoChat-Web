import type { MissingItem } from "../components/WordList";
import type { FocusStage, LangCode } from "@vochat/shared";
import { newId } from "./ids";

/**
 * Ausdrücklich gewählte Liste, die gerade gelernt wird (`/learn?list=<id>`). Die letzten Listen bleiben auf dem Gerät
 * (auch nach einem Neustart der App und für „Zurück“ im Browser), werden aber nicht abgeglichen – gelernt wird immer
 * mit den normalen Karten.
 */
export interface FocusList {
  id: string;
  title: string;
  lang: LangCode;
  items: MissingItem[];
  /** Wörter je Runde; `null` = alle auf einmal. */
  block: number | null;
  /** Schon geübte Wörter (`focusKey`). */
  done: string[];
  /** Herkunft neuer Karten, z. B. „collection:“ oder „challenge:<id>“. */
  origin: string;
  /** Seite, von der aus gestartet wurde. */
  back: string;
  /** "intro": nur kennenlernen statt abfragen. */
  mode?: "intro";
  /** Nur diese Auswahl der Liste, z. B. nie abgefragte oder unsichere Wörter. */
  stage?: FocusStage;
  /** Übersprungene Wörter (`focusKey`): im nächsten Block zuletzt. */
  skipped?: string[];
}

/** Früher: nur die letzte Liste, im Sitzungsspeicher. */
const OLD_KEY = "vochat.focus";
const KEY = "vochat.focusLists";
const KEEP = 8;
/** Gilt auch, wenn der Speicher voll oder gesperrt ist – dann bis zum Neuladen. */
const memory = new Map<string, FocusList>();

function stored(): FocusList[] {
  try {
    const lists = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(lists) ? (lists as FocusList[]) : [];
  } catch {
    return [];
  }
}

export function saveFocus(list: FocusList): void {
  memory.set(list.id, list);
  // Zuletzt benutzte hinten; ist der Speicher voll, weichen die ältesten.
  let lists = [...stored().filter((l) => l.id !== list.id), list].slice(-KEEP);
  while (lists.length) {
    try {
      localStorage.setItem(KEY, JSON.stringify(lists));
      return;
    } catch {
      lists = lists.slice(1);
    }
  }
}

export function createFocus(list: Omit<FocusList, "id" | "done" | "skipped">): FocusList {
  const focus = { ...list, id: newId(), done: [] };
  saveFocus(focus);
  return focus;
}

export function readFocus(id: string | null): FocusList | null {
  if (!id) return null;
  let found = memory.get(id) ?? stored().find((l) => l.id === id);
  if (!found) {
    try {
      const old = JSON.parse(sessionStorage.getItem(OLD_KEY) ?? "null") as FocusList | null;
      if (old?.id === id) found = old;
    } catch {
      // unlesbar: gilt als nicht vorhanden
    }
  }
  if (found) memory.set(id, found);
  return found ?? null;
}
