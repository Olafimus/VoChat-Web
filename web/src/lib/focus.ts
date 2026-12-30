import type { MissingItem } from "../components/WordList";
import type { LangCode } from "@vochat/shared";
import { newId } from "./ids";

/**
 * Ausdrücklich gewählte Liste, die gerade gelernt wird (`/learn?list=<id>`). Liegt im Sitzungsspeicher des Tabs:
 * überlebt ein Neuladen, wird aber nicht abgeglichen – gelernt wird immer mit den normalen Karten.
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
}

const KEY = "vochat.focus";
let current: FocusList | null = null;

export function saveFocus(list: FocusList): void {
  current = list;
  try {
    sessionStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    // Speicher voll oder gesperrt: gilt dann bis zum Neuladen
  }
}

export function createFocus(list: Omit<FocusList, "id" | "done">): FocusList {
  const focus = { ...list, id: newId(), done: [] };
  saveFocus(focus);
  return focus;
}

export function readFocus(id: string | null): FocusList | null {
  if (!id) return null;
  if (!current) {
    try {
      current = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as FocusList | null;
    } catch {
      current = null;
    }
  }
  return current?.id === id ? current : null;
}
