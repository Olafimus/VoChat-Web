import { useSyncExternalStore } from "react";
import { createCollection } from "@tanstack/db";
import { clear, get as idbGet, set as idbSet } from "idb-keyval";
import { ApiError, chat, type ChatMessage, type ConversationView } from "../api/client";
import { clearAll, readAfter, readBefore, readSync, scan, write, type SyncRecord } from "./chatDb";
import { onChatEvent } from "./events";
import { newId } from "./ids";
import { durableStore } from "./idb";

/**
 * Chatverlauf, zuerst vom Gerät:
 * - Jedes Gerät speichert den ganzen Verlauf aller Chats (chatDb.ts). Quelle bleibt der Server; `syncChats` holt im
 *   Hintergrund Neues, nachträgliche Änderungen und ältere Nachrichten, bis der Anfang erreicht ist.
 * - Im Arbeitsspeicher (TanStack-DB-Collection) liegt je offenem Chat nur ein Ausschnitt, der beim Scrollen mitwandert: Auf der
 *   einen Seite kommt eine Seite aus dem Gerätespeicher dazu (vom Server nur, was dort noch fehlt), am anderen Ende fällt eine
 *   weg. So bleibt auch ein Chat mit zehntausenden Nachrichten so flüssig wie ein kurzer.
 * - Optimistisches Senden: die Nachricht steht sofort da (ausstehend) und wird mit Client-ID gesendet (idempotent).
 *   Fehlgeschlagene bleiben gespeichert und lassen sich erneut senden, auch nach einem Neustart.
 */
export type LocalMessage = ChatMessage & {
  /** Stabiler Schlüssel: Client-ID (eigene) oder Server-ID. */
  key: string;
  /** Sortierung: Server-ID; ausstehende ans Ende (nach Zeit). */
  sort: number;
  pending?: "sending" | "failed";
  /** Für ausstehende Medien: Datei bis zum Hochladen. */
  blob?: Blob;
  localUrl?: string;
  mediaQuery?: MediaQuery;
};
type MediaQuery = { kind: "image" | "voice"; caption?: string; durationMs?: number; width?: number; height?: number };

const PENDING_BASE = 1e15;
const keyOf = (m: Pick<ChatMessage, "clientId" | "id">) => (m.clientId ? `c${m.clientId}` : `m${m.id}`);
const toRow = (m: ChatMessage, extra: Partial<LocalMessage> = {}): LocalMessage => ({
  ...m,
  key: keyOf(m),
  sort: m.id > 0 ? m.id : PENDING_BASE + m.createdAt,
  // Updates werden mit der vorhandenen Zeile zusammengeführt: lokale Felder ausdrücklich zurücksetzen
  pending: undefined,
  blob: undefined,
  localUrl: undefined,
  mediaQuery: undefined,
  ...extra,
});

const meta = durableStore("vochat-chat-meta", "meta");

type SyncApi = {
  begin: () => void;
  write: (m: { type: "insert" | "update" | "delete"; value: LocalMessage }) => void;
  commit: () => void;
};
let api: SyncApi | null = null;
/** Alles, was gerade in der Collection steht. */
const known = new Map<string, LocalMessage>();

export const chatMessages = createCollection<LocalMessage, string>({
  id: "chat-messages",
  getKey: (m) => m.key,
  sync: {
    sync: ({ begin, write: put, commit, markReady }) => {
      api = { begin, write: put, commit };
      markReady();
    },
  },
});
// Sync sofort starten (nicht erst bei der ersten Abfrage), damit Schreibzugriffe nie verloren gehen.
void chatMessages.preload?.();

/** Nur Arbeitsspeicher: Zeilen zeigen oder herausnehmen. */
function show(rows: LocalMessage[], remove: string[] = []): void {
  const gone = remove.flatMap((k) => known.get(k) ?? []);
  if (!api || (rows.length === 0 && gone.length === 0)) return;
  api.begin();
  for (const value of rows) {
    api.write({ type: known.has(value.key) ? "update" : "insert", value });
    known.set(value.key, value);
  }
  for (const value of gone) {
    api.write({ type: "delete", value });
    known.delete(value.key);
  }
  api.commit();
}

// ---- Ausschnitt je Chat ---------------------------------------------------------

interface ConvState {
  /** Vor dem Ausschnitt gibt es ältere Nachrichten. */
  hasMore: boolean;
  /** Nach dem Ausschnitt gibt es neuere: Man ist weiter oben im Verlauf. */
  hasNewer: boolean;
  loading: boolean;
  loaded: boolean;
  /** Zählt hoch, wenn der Ausschnitt ans Ende gesprungen ist; die Ansicht scrollt dann mit. */
  latest: number;
  /** Zählt hoch, wenn nach einer Pause erneut nachgeladen werden darf. */
  retry: number;
}
/** Geladener Ausschnitt eines Chats; `to` ist unendlich, solange er bis zur neuesten Nachricht reicht. */
interface Span {
  from: number;
  to: number;
}
/** Nachrichten je Seite beim Hochscrollen. */
const PAGE = 80;
/** So viele sind je Chat höchstens geladen. */
const MAX_LOADED = 400;
/** So viele bleiben nach dem Verlassen eines Chats im Arbeitsspeicher. */
const KEEP = 80;
/** Größte Seite, die der Server liefert. */
const SYNC_PAGE = 500;
/** Änderungen etwas überlappend abfragen: Zwei gleichzeitige Änderungen können in anderer Reihenfolge ankommen. */
const OVERLAP_MS = 10_000;

const states = new Map<string, ConvState>();
/** Was außerhalb liegt, ist nur gespeichert, nicht geladen. */
const windows = new Map<string, Span>();
/** Der Gerätespeicher nimmt nichts an (voll, gesperrt): Dann bleibt alles Geladene im Arbeitsspeicher. */
let volatile = false;
const listeners = new Map<string, Set<() => void>>();
// Stabile Referenz je Chat (useSyncExternalStore verlangt identische Snapshots ohne Änderung)
const getState = (id: string): ConvState => {
  let s = states.get(id);
  if (!s) states.set(id, (s = { hasMore: true, hasNewer: false, loading: false, loaded: false, latest: 0, retry: 0 }));
  return s;
};
function setState(id: string, patch: Partial<ConvState>) {
  states.set(id, { ...getState(id), ...patch });
  listeners.get(id)?.forEach((fn) => fn());
}
export function useConversationState(id: string): ConvState {
  return useSyncExternalStore(
    (fn) => {
      let set = listeners.get(id);
      if (!set) listeners.set(id, (set = new Set()));
      set.add(fn);
      return () => set!.delete(fn);
    },
    () => getState(id),
  );
}
const inWindow = (m: LocalMessage) => {
  const w = windows.get(m.conversationId);
  return !!w && m.sort >= w.from && m.sort <= w.to;
};
/** Geladene Nachrichten eines Chats, älteste zuerst. */
const loadedRows = (id: string) => [...known.values()].filter((m) => m.conversationId === id).sort((a, b) => a.sort - b.sort);

/** Neueste bekannte Fassung je Nachricht dieser Sitzung: Eine später eintreffende ältere Antwort überschreibt sie nicht. */
const versions = new Map<string, number>();

/** Zeilen speichern und zeigen, soweit sie im geladenen Ausschnitt liegen. `false`: Der Gerätespeicher hat sie nicht angenommen. */
async function save(rows: LocalMessage[], opts: { remove?: string[]; sync?: SyncRecord } = {}): Promise<boolean> {
  show(rows.filter((m) => inWindow(m) || known.has(m.key)), opts.remove);
  const ok = await write(rows, opts).then(() => true, () => false);
  volatile = !ok; // Speicher voll oder gesperrt: Die Anzeige läuft weiter
  return ok;
}

/** Vom Server geladene Nachrichten übernehmen (ersetzt ausstehende mit gleicher Client-ID). */
function mergeServer(list: ChatMessage[], sync?: SyncRecord): Promise<boolean> {
  const fresh = list.filter((m) => (m.changedAt ?? 0) >= (versions.get(keyOf(m)) ?? 0));
  for (const m of fresh) if (m.changedAt) versions.set(keyOf(m), m.changedAt);
  return save(fresh.map((m) => toRow(m)), { sync });
}

// ---- Abgleich mit dem Server ------------------------------------------------------

/** Der Gerätespeicher ist nicht erreichbar; der Server schon. */
class StorageError extends Error {}

const records = new Map<string, SyncRecord>();
const record = async (id: string): Promise<SyncRecord> => {
  const cached = records.get(id);
  if (cached) return cached;
  const stored = await readSync(id).catch(() => null);
  // Nicht lesbar heißt nicht „leer“: nichts merken, beim nächsten Mal erneut lesen.
  if (stored === null) return { conversationId: id, oldest: 0, newest: 0, complete: false, changed: 0 };
  const r = records.get(id) ?? stored ?? { conversationId: id, oldest: 0, newest: 0, complete: false, changed: 0 };
  records.set(id, r);
  return r;
};
async function store(id: string, list: ChatMessage[], patch: Partial<SyncRecord>): Promise<void> {
  const before = await record(id);
  const next = { ...before, ...patch };
  records.set(id, next);
  if (await mergeServer(list, next)) return;
  // Nicht gespeichert: Der Stand darf nicht weiterrücken, sonst fehlten diese Nachrichten auf dem Gerät für immer.
  records.set(id, before);
  throw new StorageError();
}

/** Je Chat und Aufgabe höchstens eine Anfrage zugleich; wer dazukommt, wartet auf dieselbe. */
const running = new Map<string, Promise<unknown>>();
function once<T>(key: string, task: () => Promise<T>): Promise<T> {
  const active = running.get(key) as Promise<T> | undefined;
  if (active) return active;
  const p = task().finally(() => running.delete(key));
  running.set(key, p);
  return p;
}

/** Neue Nachrichten und nachträgliche Änderungen (Korrektur, Reaktion, Löschen …) holen. */
const pullNew = (token: string, id: string): Promise<void> =>
  once(`new:${id}`, async () => {
    let r = await record(id);
    if (!r.newest) {
      const page = await chat.messages(token, id, { limit: PAGE });
      if (!page.length) return store(id, [], { complete: true });
      const ids = page.map((m) => m.id);
      return store(id, page, { newest: Math.max(...ids), oldest: Math.min(...ids), complete: page.length < PAGE, changed: Math.max(...page.map((m) => m.createdAt)) - OVERLAP_MS });
    }
    for (;;) {
      const page = await chat.messages(token, id, { after: r.newest, limit: SYNC_PAGE });
      // Eigene gesendete Nachrichten verschieben `newest` nie: Dazwischen könnte eine fremde liegen, die noch fehlt.
      if (page.length) await store(id, page, { newest: page[page.length - 1]!.id });
      r = await record(id);
      if (page.length < SYNC_PAGE) break;
    }
    for (let from = Math.max(0, r.changed - OVERLAP_MS); ; ) {
      const page = await chat.messages(token, id, { changed: from, limit: SYNC_PAGE });
      const last = page[page.length - 1]?.changedAt ?? 0;
      if (page.length) await store(id, page, { changed: Math.max(r.changed, last) });
      if (page.length < SYNC_PAGE) return;
      from = last > from ? last : last + 1;
    }
  });

/** Die nächstältere Seite vom Server auf das Gerät holen. */
const pullOlder = (token: string, id: string): Promise<void> =>
  once(`old:${id}`, async () => {
    const r = await record(id);
    if (r.complete || !r.oldest) return;
    const page = await chat.messages(token, id, { before: r.oldest, limit: SYNC_PAGE });
    await store(id, page, { oldest: Math.min(r.oldest, ...page.map((m) => m.id)), complete: page.length < SYNC_PAGE });
  });

let syncToken: string | null = null;
let queue: string[] = [];
let working = false;

/** Alle Chats auf dieses Gerät holen, einer nach dem anderen und mit Pausen; der offene zuerst. */
async function work(): Promise<void> {
  if (working) return;
  working = true;
  try {
    while (syncToken && queue.length) {
      const id = queue[0]!;
      try {
        await pullNew(syncToken, id);
        while (syncToken && queue[0] === id && !(await record(id)).complete && (await record(id)).oldest) {
          await pullOlder(syncToken, id);
          await new Promise((r) => setTimeout(r, 120));
        }
      } catch (e) {
        // Offline: beim nächsten „wieder verbunden“ geht es dort weiter, wo es aufgehört hat.
        if (e instanceof ApiError && e.status === 0) return;
      }
      if (queue[0] === id) queue.shift();
      else if (!syncToken || (await record(id)).complete) queue = queue.filter((x) => x !== id);
    }
  } finally {
    working = false;
  }
}

/** Hintergrundabgleich starten; hält auch Chats aktuell, die gerade nicht offen sind. */
export function syncChats(token: string): () => void {
  syncToken = token;
  void navigator.storage?.persist?.().catch(() => false); // Verlauf nicht bei knappem Speicher verwerfen
  const all = () =>
    chat
      .conversations(token)
      .then((list) => {
        queue = [...new Set([...queue, ...list.map((c) => c.id)])];
        return work();
      })
      .catch(() => undefined);
  const start = setTimeout(all, 1500); // erst die Seite, dann der Verlauf
  // Zurück aus dem Hintergrund: gleich nachholen, auch wenn die Echtzeit-Verbindung noch nichts gemerkt hat.
  let hidden = 0;
  const onVisible = () => {
    if (document.visibilityState === "hidden") hidden = Date.now();
    else if (hidden && Date.now() - hidden > 5000) void all();
  };
  document.addEventListener("visibilitychange", onVisible);
  const off = onChatEvent((e) => {
    if (e.type === "reconnected") return void all();
    if (e.type === "message") void pullNew(token, e.conversationId).catch(() => undefined);
    else if (e.type === "update") void refreshMessages(token, e.conversationId, [e.messageId]).catch(() => undefined);
  });
  return () => {
    clearTimeout(start);
    document.removeEventListener("visibilitychange", onVisible);
    off();
    if (syncToken === token) {
      syncToken = null;
      queue = [];
    }
  };
}

/** Nach einem Neustart ist nichts mehr „unterwegs“: ausstehende gelten als fehlgeschlagen. */
const restored = (rows: LocalMessage[]) => rows.filter((m) => !known.has(m.key)).map((m) => (m.pending === "sending" ? { ...m, pending: "failed" as const } : m));

/**
 * Das Ende des Verlaufs vollständig zeigen. Der Hintergrundabgleich kann Nachrichten gespeichert haben, ehe der Ausschnitt
 * feststand: Ohne diesen Schritt stünde nur das zuletzt Angekommene da, und alles davor fehlte.
 */
async function showTail(id: string, synced: boolean): Promise<void> {
  const w = windows.get(id);
  if (!w || w.to !== Infinity) return;
  const tail = await readBefore(id, Infinity, PAGE);
  const r = await record(id);
  if (windows.get(id) !== w) return;
  const first = tail[0]?.sort;
  if (tail.length < PAGE && r.complete) w.from = 0;
  else if (first !== undefined && (!w.from || first < w.from)) w.from = first;
  else if (!w.from && !r.complete) w.from = r.oldest;
  show(restored(tail).filter((m) => m.sort >= w.from));
  if (synced || tail.length) setState(id, { loaded: true, hasMore: w.from > 0 || (!r.complete && r.oldest > 0) });
}

/** Ohne Gerätespeicher: das Ende vom Server, Älteres holt `loadOlder` beim Scrollen ebenfalls dort. */
async function openFromServer(token: string, id: string): Promise<void> {
  const list = await chat.messages(token, id, { limit: PAGE });
  volatile = true;
  const from = list.length < PAGE ? 0 : Math.min(...list.map((m) => m.id));
  windows.set(id, { from, to: Infinity });
  show(list.map((m) => toRow(m)));
  setState(id, { loaded: true, hasMore: from > 0, hasNewer: false });
}

/** Beim Öffnen: Gespeichertes sofort zeigen, dann vom Server holen, was fehlt. */
export async function openConversation(token: string, id: string): Promise<void> {
  try {
    await openStored(token, id);
  } catch (e) {
    // Keine Antwort vom Server meldet die Ansicht; alles andere kommt vom Gerätespeicher.
    if (e instanceof ApiError) throw e;
    await openFromServer(token, id);
  }
}

async function openStored(token: string, id: string): Promise<void> {
  if (!windows.has(id)) {
    const rows = await readBefore(id, Infinity, PAGE);
    const local = restored(rows);
    const r = await record(id);
    windows.set(id, { from: rows.length < PAGE && r.complete ? 0 : (rows[0]?.sort ?? 0), to: Infinity });
    show(local);
    if (rows.length) setState(id, { loaded: true, hasMore: rows.length === PAGE || !r.complete });
  }
  queue = [id, ...queue.filter((x) => x !== id)];
  let synced = false;
  try {
    await pullNew(token, id);
    synced = true;
  } finally {
    // Auch offline: zeigen, was auf dem Gerät liegt. Neu auf diesem Gerät: nur die erste Seite, den Rest holt `work`.
    await showTail(id, synced);
  }
  void work();
}

/** Beim Verlassen nur das Ende im Arbeitsspeicher lassen; gespeichert bleibt alles. */
export function closeConversation(id: string): void {
  const rows = loadedRows(id);
  if (windows.get(id)?.to !== Infinity) {
    // Mitten im Verlauf verlassen: beim nächsten Öffnen wieder am Ende anfangen. Was gerade gesendet wird, bleibt.
    windows.delete(id);
    states.delete(id);
    return show([], rows.filter((m) => !m.pending).map((m) => m.key));
  }
  if (rows.length <= KEEP || volatile) return;
  windows.set(id, { from: rows[rows.length - KEEP]!.sort, to: Infinity });
  setState(id, { hasMore: true });
  show([], rows.slice(0, -KEEP).map((m) => m.key));
}

/** Nach einem gescheiterten oder ergebnislosen Nachladen so lange warten: Sonst liefe offline eine Anfrage nach der anderen. */
const RETRY_MS = 4000;
const blocked = new Set<string>();
function unblock(id: string) {
  if (blocked.delete(id) && states.has(id)) setState(id, { retry: getState(id).retry + 1 });
}
globalThis.addEventListener?.("online", () => [...blocked].forEach(unblock));

/** Eine Seite laden, höchstens eine zugleich. Hat sich der Ausschnitt inzwischen verschoben, verfällt sie (`current`). */
async function page(id: string, load: (w: Span, current: () => boolean) => Promise<void>): Promise<void> {
  const w = windows.get(id);
  if (!w || getState(id).loading || blocked.has(id)) return;
  setState(id, { loading: true });
  try {
    await load(w, () => windows.get(id) === w);
  } catch {
    // offline: nach einer Pause erneut, auch ohne weiteres Scrollen
    blocked.add(id);
    setTimeout(() => unblock(id), RETRY_MS);
  } finally {
    if (states.has(id)) setState(id, { loading: false });
  }
}

/** Die nächste ältere Seite in den Ausschnitt holen; am unteren Ende fällt weg, was weit entfernt ist. */
export const loadOlder = (token: string, id: string): Promise<void> =>
  page(id, async (w, current) => {
    const before = w.from || (loadedRows(id)[0]?.sort ?? Infinity);
    if (volatile) {
      const list = await chat.messages(token, id, { before, limit: PAGE });
      if (!current()) return;
      w.from = list.length < PAGE ? 0 : Math.min(...list.map((m) => m.id));
      show(list.map((m) => toRow(m)));
      return setState(id, { hasMore: w.from > 0 });
    }
    let rows = await readBefore(id, before, PAGE);
    let r = await record(id);
    // Zu wenig auf dem Gerät: erst nachholen, dann noch einmal lesen.
    if ((rows.length < PAGE || rows[0]!.sort < r.oldest) && !r.complete) {
      try {
        if (!r.oldest) await pullNew(token, id);
        await pullOlder(token, id);
        rows = await readBefore(id, before, PAGE);
      } catch (e) {
        // Offline: Was lückenlos auf dem Gerät liegt, wird trotzdem gezeigt.
        rows = rows.filter((m) => m.sort >= r.oldest);
        if (!rows.length) throw e;
      }
    }
    r = await record(id);
    const more = rows.length === PAGE || !r.complete;
    if (!current()) return;
    // Nichts dazugekommen, obwohl noch etwas fehlen soll: mit Pause erneut statt in einer Schleife.
    if (!rows.length && more) throw new Error("no older messages yet");
    const all = [...rows, ...loadedRows(id)];
    const drop = all.slice(MAX_LOADED);
    w.from = more ? (rows[0]?.sort ?? w.from) : 0;
    if (drop.length) w.to = all[MAX_LOADED - 1]!.sort;
    setState(id, { hasMore: more, hasNewer: w.to !== Infinity });
    show(rows, drop.map((m) => m.key));
  });

/** Die nächste neuere Seite holen, wenn man von weiter oben wieder herunterscrollt. */
export const loadNewer = (id: string): Promise<void> =>
  page(id, async (w, current) => {
    if (w.to === Infinity) return;
    const rows = await readAfter(id, w.to, PAGE);
    if (!current()) return;
    const all = [...loadedRows(id), ...rows];
    const drop = all.slice(0, Math.max(0, all.length - MAX_LOADED));
    if (drop.length) w.from = all[drop.length]!.sort;
    w.to = rows.length < PAGE ? Infinity : rows[rows.length - 1]!.sort;
    show(rows, drop.map((m) => m.key));
    setState(id, { hasNewer: w.to !== Infinity, ...(drop.length ? { hasMore: true } : {}) });
  });

/** Ausschnitt durch einen anderen ersetzen. */
function replace(id: string, rows: LocalMessage[], span: Span, patch: Partial<ConvState>): void {
  const keep = new Set(rows.map((m) => m.key));
  windows.set(id, span);
  show(rows.map((m) => known.get(m.key) ?? m), loadedRows(id).flatMap((m) => (keep.has(m.key) ? [] : [m.key])));
  setState(id, { hasMore: span.from > 0, hasNewer: span.to !== Infinity, ...patch });
}

/** Zurück zu den neuesten Nachrichten. */
export async function showLatest(id: string): Promise<void> {
  if (windows.get(id)?.to !== Infinity) {
    const rows = await readBefore(id, Infinity, PAGE);
    replace(id, rows, { from: rows.length < PAGE ? 0 : rows[0]!.sort, to: Infinity }, { latest: getState(id).latest + 1 });
  } else setState(id, { latest: getState(id).latest + 1 });
}

/** Ausschnitt um eine bestimmte Nachricht herum zeigen (Sprung zur zitierten). */
export async function loadUntil(token: string, id: string, messageId: number): Promise<boolean> {
  while (!(await record(id)).complete && (await record(id)).oldest > messageId) await pullOlder(token, id);
  const before = await readBefore(id, messageId, PAGE / 2);
  const after = await readAfter(id, messageId - 1, PAGE);
  if (after[0]?.id !== messageId) return false;
  replace(id, [...before, ...after], { from: before.length < PAGE / 2 ? 0 : before[0]!.sort, to: after.length < PAGE ? Infinity : after[after.length - 1]!.sort }, {});
  return true;
}

export async function refreshMessages(token: string, id: string, ids: number[]): Promise<void> {
  await mergeServer(await chat.messages(token, id, { ids }));
}

/** Gespeicherte Nachrichten durchsuchen, auch nicht geladene. */
export const scanMessages = scan;

/** Die letzten Nachrichten eines Chats, auch wenn sie nicht geladen sind. */
export const recentMessages = (id: string, limit: number) => readBefore(id, Infinity, limit);

// ---- Senden ------------------------------------------------------------------------

function optimistic(id: string, me: string, partial: Partial<LocalMessage>): LocalMessage {
  const clientId = newId();
  const now = Date.now();
  const row: LocalMessage = {
    id: -now,
    conversationId: id,
    authorId: me,
    kind: "text",
    body: "",
    replyTo: null,
    media: null,
    correction: null,
    lang: null,
    langManual: false,
    reactions: [],
    createdAt: now,
    editedAt: null,
    deleted: false,
    clientId,
    key: `c${clientId}`,
    sort: PENDING_BASE + now,
    pending: "sending",
    ...partial,
  };
  // Eine gerade geschriebene Nachricht steht immer am Ende und damit im Ausschnitt.
  if (!windows.has(id)) windows.set(id, { from: row.sort, to: Infinity });
  void save([row]).then(() => {
    if (windows.get(id)?.to !== Infinity) void showLatest(id);
  });
  return row;
}

const setPending = (row: LocalMessage, pending: LocalMessage["pending"]) => save([{ ...(known.get(row.key) ?? row), pending }]);

async function deliver(token: string, row: LocalMessage): Promise<void> {
  await setPending(row, "sending");
  try {
    const saved =
      row.kind === "text"
        ? await chat.send(token, row.conversationId, { body: row.body, replyTo: row.replyTo?.id ?? null, clientId: row.clientId! })
        : await chat.sendMedia(token, row.conversationId, row.blob!, { ...row.mediaQuery!, clientId: row.clientId! });
    await mergeServer([saved]);
    if (row.localUrl) setTimeout(() => URL.revokeObjectURL(row.localUrl!), 30_000);
  } catch (e) {
    await setPending(row, "failed");
    if (e instanceof ApiError && e.status !== 0 && e.status < 500) throw e;
  }
}

export function sendText(token: string, id: string, me: string, body: string, replyTo: ChatMessage | null): void {
  const row = optimistic(id, me, {
    body,
    replyTo: replyTo ? { id: replyTo.id, authorId: replyTo.authorId, preview: replyTo.body.slice(0, 120) } : null,
  });
  void deliver(token, row).catch(() => undefined);
}

export function sendMedia(token: string, id: string, me: string, blob: Blob, q: MediaQuery): void {
  const localUrl = URL.createObjectURL(blob);
  const row = optimistic(id, me, {
    kind: q.kind,
    body: q.caption ?? "",
    blob,
    localUrl,
    mediaQuery: q,
    media: { url: localUrl, type: blob.type, width: q.width, height: q.height, durationMs: q.durationMs },
  });
  void deliver(token, row).catch(() => undefined);
}

/** Fehlgeschlagene Nachricht erneut senden (auch nach Neustart – Text und Blob liegen in IndexedDB). */
export function retry(token: string, row: LocalMessage): void {
  if (row.kind !== "text" && row.blob && !row.localUrl) {
    const localUrl = URL.createObjectURL(row.blob);
    row = { ...row, localUrl, media: row.media ? { ...row.media, url: localUrl } : row.media };
  }
  void deliver(token, row).catch(() => undefined);
}

export function discardFailed(row: LocalMessage): void {
  void save([], { remove: [row.key] });
}

/** Lokale Änderung (z. B. Reaktion) sofort anzeigen; der Server bestätigt per Ereignis. */
export function patchMessage(row: LocalMessage, fn: (m: LocalMessage) => LocalMessage): void {
  const current = known.get(row.key) ?? row;
  void save([fn(current)]);
}

// ---- Chat-Liste (für die Offline-Anzeige zwischengespeichert) ----------------------

export const cachedConversations = () => idbGet<ConversationView[]>("conversations", meta).catch(() => undefined);
export const cacheConversations = (list: ConversationView[]) => void idbSet("conversations", list, meta).catch(() => undefined);

/** Beim Abmelden oder Kontowechsel: alles Lokale zum Chat löschen. */
export async function clearChats(): Promise<void> {
  syncToken = null;
  queue = [];
  show([], [...known.keys()]);
  states.clear();
  windows.clear();
  records.clear();
  versions.clear();
  await Promise.all([clearAll(), clear(meta), globalThis.caches?.delete("chat-media")]).catch(() => undefined);
}
