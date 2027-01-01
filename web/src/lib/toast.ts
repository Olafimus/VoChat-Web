import { useSyncExternalStore } from "react";

/* Kurze Einblendungen unten (components/Toaster.tsx zeigt sie an). */

export interface ToastInput {
  /** Gleicher Schlüssel ersetzt die vorhandene Einblendung. */
  key?: string;
  title: string;
  body?: string;
  avatar?: { name: string; url: string | null };
  /** Ziel beim Antippen. */
  to?: string;
  tone?: "info" | "ok" | "error";
  /** Anzeigedauer in Millisekunden. */
  duration?: number;
}

export interface ToastItem extends ToastInput {
  key: string;
  /** Neu bei jedem Aufruf, damit die Anzeigedauer beim Ersetzen von vorn beginnt. */
  id: number;
}

const MAX = 3;
let items: ToastItem[] = [];
let next = 0;
const listeners = new Set<() => void>();

function set(list: ToastItem[]): void {
  items = list;
  listeners.forEach((fn) => fn());
}

/** Einblendung zeigen; liefert ihren Schlüssel. */
export function toast(input: ToastInput): string {
  const id = ++next;
  const key = input.key ?? `toast-${id}`;
  set([{ ...input, key, id }, ...items.filter((x) => x.key !== key)].slice(0, MAX));
  return key;
}

export function dismissToast(key: string): void {
  if (items.some((x) => x.key === key)) set(items.filter((x) => x.key !== key));
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const useToasts = (): ToastItem[] => useSyncExternalStore(subscribe, () => items);
