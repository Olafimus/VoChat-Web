import { useSyncExternalStore } from "react";
import { prefs } from "./prefs";

/** Aufbau der Navigation. Gerätebezogen, wird im Profil gesetzt. */
export interface NavPrefs {
  /** Die vier Plätze der Leiste unten (mobil); alles andere steht unter „Mehr“. */
  bar: string[];
  /** Symbole in der Kopfzeile. */
  search: boolean;
  bell: boolean;
  scan: boolean;
  /** Was die Glocke meldet. */
  bellChats: boolean;
  bellCommunity: boolean;
  bellApp: boolean;
  /** Neue Nachrichten in der App kurz einblenden. */
  chatToasts: boolean;
}

export const DEFAULT_NAV: NavPrefs = {
  bar: ["/", "/learn", "/paths", "/collections"],
  search: true,
  bell: true,
  scan: true,
  bellChats: true,
  bellCommunity: true,
  bellApp: true,
  chatToasts: true,
};

const KEY = "vochat.nav";
const listeners = new Set<() => void>();

function read(): NavPrefs {
  try {
    const stored = JSON.parse(prefs.get(KEY) ?? "{}") as Partial<NavPrefs>;
    const bar = Array.isArray(stored.bar) && new Set(stored.bar).size === DEFAULT_NAV.bar.length ? stored.bar : DEFAULT_NAV.bar;
    return { ...DEFAULT_NAV, ...stored, bar };
  } catch {
    return DEFAULT_NAV;
  }
}

let current = read();

export function writeNav(patch: Partial<NavPrefs>): void {
  current = { ...current, ...patch };
  prefs.set(KEY, JSON.stringify(current));
  listeners.forEach((fn) => fn());
}

/** Zurück auf die Vorgaben. */
export function resetNav(): void {
  current = DEFAULT_NAV;
  prefs.set(KEY, null);
  listeners.forEach((fn) => fn());
}

const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const useNav = (): NavPrefs => useSyncExternalStore(subscribe, () => current);

/** Platz neu belegen; steht das Ziel schon woanders in der Leiste, tauschen beide. */
export function placeInBar(bar: string[], index: number, to: string): string[] {
  const from = bar.indexOf(to);
  return bar.map((x, i) => (i === index ? to : i === from ? bar[index]! : x));
}
