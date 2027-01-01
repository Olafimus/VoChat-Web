import { delMany, entries, get, getMany, keys, set, setMany, type UseStore } from "idb-keyval";
import { durableStore } from "../idb";
import type { LangCode } from "@vochat/shared";

/**
 * Speicher der Wörterbuch-Pakete: eigene IndexedDB, getrennt von `vochat-device`. Die Inhalte gehören keinem
 * Konto und bleiben beim Abmelden erhalten. Wird vom Hauptfenster (schreiben) und vom Worker (lesen) genutzt.
 *
 * Schlüssel: `meta:<lang>:<native>`, `part:<lang>:<native>:<gen>:<n>`, `catalog:<lang>:<native>:<gen>`.
 * `gen` wechselt bei jedem vollständigen Laden – so bleibt der alte Stand nutzbar, bis der neue fertig ist.
 */

/** Ein Ladevorgang (bzw. der geladene Stand). */
export interface PackTarget {
  gen: number;
  version: number;
  /** Anzahl Teile. */
  total: number;
  /** Bereits gespeicherte Teile. */
  done: number[];
  words: number;
  /** Downloadgröße laut Server. */
  bytes: number;
  /** Ungefähre Größe auf dem Gerät (Zeichen der gespeicherten Daten). */
  size: number;
  catalog: boolean;
  /** Kennung des gespeicherten Katalogs; fehlt bei älteren Ständen. */
  catalogVersion?: string;
  /** Stand der Daten laut Server. */
  updatedAt: number;
}

export interface PackMeta extends PackTarget {
  lang: LangCode;
  native: LangCode;
  /** Zählt Änderungen am gespeicherten Stand (der Worker lädt dann neu). */
  rev: number;
  complete: boolean;
  /** Vollständiges Neuladen, während der alte Stand weiter benutzt wird. */
  next?: PackTarget;
  /** `catalog`: nur Lernpfade/Sammlungen sind neu (dann bleiben die Wortteile). */
  update?: { version: number; changed: number; full: boolean; bytes: number; catalog?: string };
  /** Für diese Aktualisierung wurde „Später“ gewählt (siehe `updateId`). */
  dismissed?: string;
}

let db: UseStore | null = null;
const store = () => (db ??= durableStore("vochat-dict", "packs"));

/** Kennung einer angebotenen Aktualisierung. */
export const updateId = (u: NonNullable<PackMeta["update"]>) => `${u.version}:${u.catalog ?? ""}`;

export const packKey = (lang: string, native: string) => `${lang}:${native}`;
export const metaKey = (lang: string, native: string) => `meta:${lang}:${native}`;
export const partKey = (lang: string, native: string, gen: number, n: number) => `part:${lang}:${native}:${gen}:${n}`;
export const catalogKey = (lang: string, native: string, gen: number) => `catalog:${lang}:${native}:${gen}`;

export const readValue = <T>(key: string) => get<T>(key, store());
export const readValues = <T>(list: string[]) => getMany<T>(list, store());
export const writeValue = (key: string, value: unknown) => set(key, value, store());
/** Alle Einträge in einer Transaktion: entweder alles oder nichts. */
export const writeValues = (list: [string, unknown][]) => setMany(list, store());

export async function readMetas(): Promise<PackMeta[]> {
  const all = await entries<string, unknown>(store());
  return all.filter(([k]) => k.startsWith("meta:")).map(([, v]) => v as PackMeta);
}

/** Alle Schlüssel mit einem der Anfänge entfernen. */
export async function removePrefix(...prefixes: string[]): Promise<void> {
  const all = (await keys(store())) as string[];
  const hit = all.filter((k) => prefixes.some((p) => k.startsWith(p)));
  if (hit.length) await delMany(hit, store());
}
