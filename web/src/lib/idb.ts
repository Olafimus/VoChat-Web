import { createStore, type UseStore } from "idb-keyval";

/**
 * Handys (vor allem iPhones) kappen die Verbindung zum Gerätespeicher, wenn die App im Hintergrund liegt, oft ohne es zu melden.
 * Danach scheitert jeder Zugriff, bis neu verbunden wird. Deshalb: bei einem Fehler einmal neu verbinden und wiederholen.
 */
const STUCK_MS = 6000;

const full = (e: unknown) => e instanceof DOMException && e.name === "QuotaExceededError";

/** Antwortet der Speicher gar nicht mehr, gilt das als Fehler. */
export function inTime<T>(work: Promise<T>, ms = STUCK_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([work, new Promise<never>((_, no) => (timer = setTimeout(() => no(new Error("storage stuck")), ms)))]).finally(() => clearTimeout(timer));
}

/** `run` mit offener Verbindung; `reset` verwirft sie, damit der zweite Versuch neu verbindet. */
export async function reconnecting<T>(run: () => Promise<T>, reset: () => void): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (full(e)) throw e;
    reset();
    return run();
  }
}

/** Wie `createStore` von idb-keyval, verbindet sich aber selbst neu. Aufrufe müssen wiederholbar sein (lesen, setzen, löschen). */
export function durableStore(db: string, name: string): UseStore {
  let store = createStore(db, name);
  return (mode, callback) => reconnecting(async () => store(mode, callback), () => (store = createStore(db, name)));
}
