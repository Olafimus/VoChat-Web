import { mergeRows, SYNC_ENTITIES, type SyncEntity } from "@vochat/shared";
import { inTime } from "../lib/idb";
import { clearLocalKv, loadEntries, removeKeys, saveEntries, type Kv } from "./kv";

export type Row = { id: string; updatedAt: number; deleted: boolean } & Record<string, unknown>;
type Listener = (rows: Row[]) => void;
type Pending = { entity: SyncEntity; row: Row; /** Letzter gemeinsamer Stand mit dem Server; fehlt bei neuen Zeilen. */ base?: Row; /** Zuletzt gesendeter Stand: Kommt er vom Server zurück, ist es die eigene Änderung. */ sent?: Row };
/** Was ein Abgleich verändert hat (IDs). `merged`: auf beiden Seiten geändert und zusammengeführt. */
export type Touched = { cards: Set<string>; reviews: Set<string>; merged: Set<string> };
/** Höchstens so viele Zeichen je Übertragung; der Server nimmt 4 MB an. */
const BATCH_CHARS = 1_000_000;

const DATA = "data/";
const OUTBOX = "outbox/";
const BASE = "base/";
const SENT = "sent/";
const CURSOR = "meta/cursor/";
const OWNER = "meta/owner";
/** Nach einem gescheiterten Schreiben erneut versuchen. */
const RETRY_MS = 5000;
/** Sofortsicherung beim Verlassen der Seite (localStorage schreibt sofort, IndexedDB käme womöglich nicht mehr zum Zug). */
const UNSAVED = "vochat.unsaved";

/**
 * Local-first-Speicher des Geräts. Die App liest und schreibt ausschließlich hier.
 * Lokale Änderungen landen in der Outbox und werden gesendet, sobald ein Konto
 * verbunden ist. Der Pull-Cursor gehört zu einem Konto, damit Konten sich nicht mischen.
 */
export class LocalStore {
  private rows = new Map<string, Map<string, Row>>();
  private outbox = new Map<string, Pending>();
  private listeners = new Map<SyncEntity, Set<Listener>>();
  private dirty = new Map<string, unknown | undefined>();
  private cursors = new Map<string, number>();
  /** Konto, dem die lokalen Daten gehören; "local" = noch keinem (anonym genutzt). */
  private ownerId = "local";
  private flushTimer: ReturnType<typeof setTimeout> | null = null;
  private onOutboxChange: (() => void) | null = null;
  /** Je Schlüssel der letzte Schreibvorgang: Ein gescheiterter wird nur wiederholt, wenn kein neuerer unterwegs ist. */
  private writes = new Map<string, number>();
  private writeNo = 0;
  /** Gerade unterwegs zum Gerätespeicher. */
  private inFlight = new Set<Map<string, unknown | undefined>>();

  constructor(private readonly kv: Kv | null) {
    // Beim Verlassen oder Ausblenden der Seite sofort schreiben, damit nichts verloren geht.
    if (typeof window !== "undefined") {
      const flushNow = () => {
        this.keepUnsaved();
        void this.flush();
      };
      window.addEventListener("pagehide", flushNow);
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") flushNow();
      });
    }
  }

  async load(): Promise<void> {
    if (!this.kv) return;
    const entries = await loadEntries(this.kv);
    this.adoptUnsaved(entries);
    const bases = new Map<string, Row>();
    const sents = new Map<string, Row>();
    for (const [key, value] of entries) {
      if (key.startsWith(DATA)) {
        const [, entity, id] = key.split("/");
        this.table(entity as SyncEntity).set(id, value as Row);
      } else if (key.startsWith(OUTBOX)) {
        const [, entity, id] = key.split("/");
        this.outbox.set(`${entity}/${id}`, { entity: entity as SyncEntity, row: value as Row });
      } else if (key.startsWith(BASE)) {
        bases.set(key.slice(BASE.length), value as Row);
      } else if (key.startsWith(SENT)) {
        sents.set(key.slice(SENT.length), value as Row);
      } else if (key.startsWith(CURSOR)) {
        this.cursors.set(key.slice(CURSOR.length), Number(value) || 0);
      } else if (key === OWNER) {
        this.ownerId = String(value || "local");
      }
    }
    for (const [key, pending] of this.outbox) {
      pending.base = bases.get(key);
      pending.sent = sents.get(key);
    }
  }

  get owner(): string {
    return this.ownerId;
  }

  setOwner(id: string): void {
    this.ownerId = id;
    this.persist(OWNER, id);
  }

  /** Alle lokalen Daten entfernen (z. B. beim Kontowechsel). Danach sollte die Seite neu laden. */
  async clearAll(): Promise<void> {
    this.rows.clear();
    this.outbox.clear();
    this.cursors.clear();
    this.dirty.clear();
    this.inFlight.clear();
    this.writes.clear();
    this.ownerId = "local";
    try {
      localStorage.removeItem(UNSAVED);
    } catch {
      // gesperrt: dann steht dort auch nichts
    }
    if (this.kv) await clearLocalKv(this.kv);
  }

  setOutboxListener(fn: () => void) {
    this.onOutboxChange = fn;
  }

  cursorFor(accountId: string): number {
    return this.cursors.get(accountId) ?? 0;
  }

  setCursor(accountId: string, value: number): void {
    this.cursors.set(accountId, value);
    this.persist(CURSOR + accountId, value);
  }

  get pendingCount(): number {
    return this.outbox.size;
  }

  all(entity: SyncEntity): Row[] {
    return [...this.table(entity).values()];
  }

  subscribe(entity: SyncEntity, fn: Listener): () => void {
    let set = this.listeners.get(entity);
    if (!set) this.listeners.set(entity, (set = new Set()));
    set.add(fn);
    return () => set!.delete(fn);
  }

  /** Lokale Schreibung: sofort sichtbar, wird in die Outbox gelegt. */
  upsertLocal(entity: SyncEntity, row: Row): void {
    const key = `${entity}/${row.id}`;
    const before = this.table(entity).get(row.id);
    // Geht die Uhr dieses Geräts nach, wäre die Änderung sonst „älter“ als der bekannte Stand und ginge verloren.
    if (before && row.updatedAt <= before.updatedAt) row = { ...row, updatedAt: before.updatedAt + 1 };
    const pending = this.outbox.get(key);
    this.table(entity).set(row.id, row);
    this.setPending(key, { entity, row, base: pending ? pending.base : before, sent: pending?.sent });
    this.persist(DATA + key, row);
    this.emit(entity, [row]);
    this.onOutboxChange?.();
  }

  /** Alle lokalen Zeilen in die Outbox legen (beim ersten Verbinden eines Kontos). */
  enqueueAll(): void {
    for (const entity of SYNC_ENTITIES) {
      for (const row of this.all(entity)) {
        this.setPending(`${entity}/${row.id}`, { entity, row });
      }
    }
    this.onOutboxChange?.();
  }

  /**
   * Serverstand übernehmen. Gibt es zu der Zeile noch nicht gesendete Änderungen, werden beide Stände zusammengeführt und das
   * Ergebnis beim nächsten Senden übertragen.
   */
  applyRemote(entity: SyncEntity, remote: Row, touched?: Touched): void {
    const key = `${entity}/${remote.id}`;
    const pending = this.outbox.get(key);
    // Angekommen, aber die Bestätigung ging verloren: Der Serverstand ist der eigene, nichts doppelt zählen.
    const echo = pending?.sent?.updatedAt === remote.updatedAt;
    const row = pending ? mergeRows(entity, echo ? remote : pending.base, pending.row, remote) : remote;
    if (entity === "cards" || entity === "reviews") touched?.[entity].add(row.id);
    if (pending) {
      if (row.updatedAt === remote.updatedAt) this.setPending(key, undefined);
      else {
        this.setPending(key, { entity, row, base: remote });
        if (!echo) touched?.merged.add(row.id);
      }
    } else if (JSON.stringify(this.table(entity).get(row.id)) === JSON.stringify(row)) return; // eigene Änderung kommt zurück
    this.table(entity).set(row.id, row);
    this.persist(DATA + key, row);
    this.emit(entity, [row]);
  }

  private setPending(key: string, next: Pending | undefined): void {
    if (next) this.outbox.set(key, next);
    else this.outbox.delete(key);
    this.persist(OUTBOX + key, next?.row);
    this.persist(BASE + key, next?.base);
    this.persist(SENT + key, next?.sent);
  }

  pendingBatch(limit: number): { entity: SyncEntity; row: Row }[] {
    const out: Pending[] = [];
    let size = 0;
    for (const op of this.outbox.values()) {
      size += JSON.stringify(op.row).length;
      if (out.length > 0 && (out.length >= limit || size > BATCH_CHARS)) break;
      out.push(op);
    }
    return out;
  }

  /** Vor dem Senden festhalten, was unterwegs ist (auch über einen Neustart hinweg). */
  async markSent(batch: { entity: SyncEntity; row: Row }[]): Promise<void> {
    for (const op of batch) {
      const key = `${op.entity}/${op.row.id}`;
      const pending = this.outbox.get(key);
      if (pending) this.setPending(key, { ...pending, sent: op.row });
    }
    await this.flush();
  }

  /** Nach erfolgreichem Push: Einträge entfernen; inzwischen erneut geänderte bleiben, mit dem Gesendeten als gemeinsamem Stand. */
  acknowledge(sent: { entity: SyncEntity; row: Row }[]): void {
    for (const op of sent) {
      const key = `${op.entity}/${op.row.id}`;
      const pending = this.outbox.get(key);
      if (pending) this.setPending(key, pending.row === op.row ? undefined : { entity: op.entity, row: pending.row, base: op.row });
    }
    this.onOutboxChange?.();
  }

  private persist(key: string, value: unknown): void {
    if (!this.kv) return;
    this.dirty.set(key, value);
    if (this.flushTimer) return;
    this.flushTimer = setTimeout(() => void this.flush(), 50);
  }

  /** Startet sofort, auch neben einem laufenden Schreibvorgang: Beim Verlassen der Seite bleibt keine Zeit zu warten. */
  async flush(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    if (!this.kv || this.dirty.size === 0) return;
    const writes: [string, unknown][] = [];
    const deletes: string[] = [];
    for (const [key, value] of this.dirty) {
      if (value === undefined) deletes.push(key);
      else writes.push([key, value]);
    }
    const pending = this.dirty;
    this.dirty = new Map();
    this.inFlight.add(pending);
    const no = ++this.writeNo;
    for (const key of pending.keys()) this.writes.set(key, no);
    try {
      await inTime(saveEntries(this.kv, writes), 15_000);
      await inTime(removeKeys(this.kv, deletes), 15_000);
      this.inFlight.delete(pending);
      if (this.inFlight.size === 0 && this.dirty.size === 0) localStorage.removeItem(UNSAVED);
    } catch {
      // Speicher voll, gesperrt oder gerade nicht erreichbar: nichts vergessen, später noch einmal schreiben.
      for (const [key, value] of pending) if (this.writes.get(key) === no && !this.dirty.has(key)) this.dirty.set(key, value);
      this.flushTimer ??= setTimeout(() => void this.flush(), RETRY_MS);
    } finally {
      this.inFlight.delete(pending);
      for (const key of pending.keys()) if (this.writes.get(key) === no) this.writes.delete(key);
    }
  }

  private keepUnsaved(): void {
    const open = new Map([...this.inFlight, this.dirty].flatMap((m) => [...m]));
    if (!this.kv || open.size === 0) return;
    try {
      localStorage.setItem(UNSAVED, JSON.stringify([...open].map(([key, value]) => (value === undefined ? [key] : [key, value]))));
    } catch {
      // zu groß oder gesperrt: dann bleibt es beim normalen Schreiben
    }
  }

  /** Beim Start übernehmen, was beim letzten Verlassen noch nicht im Gerätespeicher stand. */
  private adoptUnsaved(entries: Map<string, unknown>): void {
    try {
      const list = JSON.parse(localStorage.getItem(UNSAVED) ?? "[]") as [string, unknown?][];
      const at = (v: unknown) => (v as { updatedAt?: number } | undefined)?.updatedAt ?? 0;
      for (const [key, value] of list) {
        // Ein anderer Tab kann inzwischen Neueres gespeichert haben.
        if (at(entries.get(key)) > at(value) && value !== undefined) continue;
        if (value === undefined) entries.delete(key);
        else entries.set(key, value);
        this.persist(key, value);
      }
    } catch {
      // unlesbar: ohne Sicherung weiter
    }
  }

  private table(entity: SyncEntity): Map<string, Row> {
    let t = this.rows.get(entity);
    if (!t) this.rows.set(entity, (t = new Map()));
    return t;
  }

  private emit(entity: SyncEntity, rows: Row[]) {
    this.listeners.get(entity)?.forEach((fn) => fn(rows));
  }
}
