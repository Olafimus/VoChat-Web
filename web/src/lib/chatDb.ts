import type { LocalMessage } from "./chatStore";
import { inTime, reconnecting } from "./idb";

/**
 * Chatverlauf im Gerätespeicher (IndexedDB), nach Chat und Reihenfolge sortiert: So lassen sich aus beliebig langen Chats
 * einzelne Seiten lesen, ohne je alles in den Arbeitsspeicher zu holen.
 */
export interface SyncRecord {
  conversationId: string;
  /** Alle Nachrichten von hier bis `newest` liegen auf dem Gerät. */
  oldest: number;
  newest: number;
  /** Der Verlauf reicht bis zum Anfang des Chats. */
  complete: boolean;
  /** Serverzeit, bis zu der nachträgliche Änderungen übernommen sind. */
  changed: number;
}

const NAME = "vochat-chat-history";
/** Alter Speicher (ein Objekt je Nachricht ohne Reihenfolge), wird einmal übernommen. */
const OLD_NAME = "vochat-chat";

const wait = <T>(r: IDBRequest<T>) =>
  new Promise<T>((yes, no) => {
    r.onsuccess = () => yes(r.result);
    r.onerror = () => no(r.error);
  });
const finished = (tx: IDBTransaction) =>
  new Promise<void>((yes, no) => {
    tx.oncomplete = () => yes();
    tx.onabort = tx.onerror = () => no(tx.error);
  });

let opened: Promise<IDBDatabase> | null = null;
function db(): Promise<IDBDatabase> {
  opened ??= new Promise<IDBDatabase>((yes, no) => {
    const r = indexedDB.open(NAME, 2);
    r.onupgradeneeded = (e) => {
      if (e.oldVersion < 1) {
        r.result.createObjectStore("messages", { keyPath: "key" }).createIndex("order", ["conversationId", "sort"]);
        r.result.createObjectStore("sync", { keyPath: "conversationId" });
      }
      // Nachgeschlagene Wortformen fürs Hervorheben (chatWords.ts)
      r.result.createObjectStore("words", { keyPath: "key" }).createIndex("at", "at");
    };
    r.onsuccess = () => {
      // Ein anderer Tab will die Datenbank löschen oder erneuern: nicht blockieren.
      r.result.onversionchange = () => {
        r.result.close();
        opened = null;
      };
      // Vom System gekappt (App lag im Hintergrund).
      r.result.onclose = () => (opened = null);
      yes(r.result);
    };
    r.onerror = () => no(r.error);
  }).then(async (d) => {
    await adoptOld(d).catch(() => undefined);
    return d;
  });
  opened.catch(() => (opened = null));
  return opened;
}

/** Zugriff mit Neuverbinden; `run` muss wiederholbar sein. */
const withDb = <T>(run: (d: IDBDatabase) => Promise<T>): Promise<T> =>
  reconnecting(
    async () => inTime(db().then(run)),
    () => (opened = null),
  );

/** Nachrichten aus dem alten Speicher übernehmen (vor allem noch nicht gesendete) und ihn danach löschen. */
async function adoptOld(target: IDBDatabase): Promise<void> {
  const known = await indexedDB.databases?.();
  if (known && !known.some((x) => x.name === OLD_NAME)) return;
  const old = await wait(indexedDB.open(OLD_NAME));
  if (old.objectStoreNames.contains("messages")) {
    const rows = (await wait(old.transaction("messages").objectStore("messages").getAll())) as LocalMessage[];
    if (rows.length) {
      const tx = target.transaction("messages", "readwrite");
      for (const row of rows) tx.objectStore("messages").put(row);
      await finished(tx);
    }
  }
  old.close();
  indexedDB.deleteDatabase(OLD_NAME);
}

const range = (conversationId: string, from: number, to: number, toOpen = false) => IDBKeyRange.bound([conversationId, from], [conversationId, to], false, toOpen);

/** Die letzten `limit` Nachrichten vor `before` (Reihenfolge), älteste zuerst. */
export function readBefore(conversationId: string, before: number, limit: number): Promise<LocalMessage[]> {
  return withDb((d) => new Promise((yes, no) => {
    const index = d.transaction("messages").objectStore("messages").index("order");
    const out: LocalMessage[] = [];
    const r = index.openCursor(range(conversationId, 0, before, true), "prev");
    r.onerror = () => no(r.error);
    r.onsuccess = () => {
      if (r.result) out.push(r.result.value as LocalMessage);
      if (!r.result || out.length >= limit) return yes(out.reverse());
      r.result.continue();
    };
  }));
}

/** Die nächsten `limit` Nachrichten nach `after`, älteste zuerst. */
export async function readAfter(conversationId: string, after: number, limit: number): Promise<LocalMessage[]> {
  const later = IDBKeyRange.bound([conversationId, after], [conversationId, Infinity], true);
  return withDb(async (d) => wait(d.transaction("messages").objectStore("messages").index("order").getAll(later, limit) as IDBRequest<LocalMessage[]>));
}

export async function readSync(conversationId: string): Promise<SyncRecord | undefined> {
  return withDb(async (d) => wait(d.transaction("sync").objectStore("sync").get(conversationId) as IDBRequest<SyncRecord | undefined>));
}

/** Nachrichten und Stand in einem Zug: Bricht etwas ab, passt beides weiter zusammen. */
export async function write(rows: LocalMessage[], opts: { remove?: string[]; sync?: SyncRecord } = {}): Promise<void> {
  return withDb(async (d) => {
    const tx = d.transaction(["messages", "sync"], "readwrite");
    const messages = tx.objectStore("messages");
    for (const { localUrl: _url, ...row } of rows) messages.put(row);
    for (const key of opts.remove ?? []) messages.delete(key);
    if (opts.sync) tx.objectStore("sync").put(opts.sync);
    return finished(tx);
  });
}

/** Den ganzen gespeicherten Verlauf durchgehen, in Portionen, damit die Oberfläche flüssig bleibt. */
export async function scan(visit: (m: LocalMessage) => void, stopped: () => boolean): Promise<void> {
  let last: IDBValidKey | undefined;
  while (!stopped()) {
    const rows = await withDb(async (d) => wait(d.transaction("messages").objectStore("messages").getAll(last === undefined ? null : IDBKeyRange.lowerBound(last, true), 1000) as IDBRequest<LocalMessage[]>));
    rows.forEach(visit);
    if (rows.length < 1000) return;
    last = rows[rows.length - 1]!.key;
    await new Promise((r) => setTimeout(r));
  }
}

/** Wortform im Chat → Wörterbuch-Eintrag; `id` null = steht nicht im Wörterbuch. */
export interface StoredWord {
  /** "<sprache>:<wortschlüssel>" */
  key: string;
  id: number | null;
  lemma: string;
  /** Wann nachgeschlagen. */
  at: number;
}
/** So viele Formen bleiben höchstens auf dem Gerät, die ältesten fallen weg. */
const MAX_WORDS = 20_000;

export async function readWords(lang: string): Promise<StoredWord[]> {
  return withDb(async (d) => wait(d.transaction("words").objectStore("words").getAll(IDBKeyRange.bound(`${lang}:`, `${lang};`, false, true)) as IDBRequest<StoredWord[]>));
}

export async function writeWords(rows: StoredWord[]): Promise<void> {
  const tx = (await db()).transaction("words", "readwrite");
  const store = tx.objectStore("words");
  for (const row of rows) store.put(row);
  const count = store.count();
  count.onsuccess = () => {
    let over = count.result - MAX_WORDS;
    if (over <= 0) return;
    const oldest = store.index("at").openCursor();
    oldest.onsuccess = () => {
      if (!oldest.result || over-- <= 0) return;
      oldest.result.delete();
      oldest.result.continue();
    };
  };
  return finished(tx);
}

export async function clearAll(): Promise<void> {
  const tx = (await db()).transaction(["messages", "sync", "words"], "readwrite");
  tx.objectStore("messages").clear();
  tx.objectStore("words").clear();
  tx.objectStore("sync").clear();
  return finished(tx);
}
