import { PACK_FORMAT, type LangCode, type PackCatalog, type PackChanges, type PackInfo, type PackWord } from "@vochat/shared";
import { api, ApiError } from "../../api/client";
import { t } from "../i18n";
import { prefs } from "../prefs";
import { stopWorker } from "./client";
import { catalogKey, metaKey, packKey, partKey, readMetas, readValue, readValues, removePrefix, updateId, writeValue, writeValues, type PackMeta, type PackTarget } from "./store";

export type { PackMeta } from "./store";
export { updateId };

/** Laden, Aktualisieren und Entfernen der Wörterbuch-Pakete samt beobachtbarem Zustand für die Oberfläche. */

export interface PackState {
  ready: boolean;
  /** Je `lang:native`. */
  metas: Record<string, PackMeta>;
  /** Angebot des Servers je Muttersprache; fehlt, solange nicht gefragt. */
  infos: Partial<Record<LangCode, PackInfo[]>>;
  /** Läuft gerade (laden oder Änderungen einspielen). */
  busy: Record<string, "load" | "update">;
  errors: Record<string, string>;
}

let state: PackState = { ready: false, metas: {}, infos: {}, busy: {}, errors: {} };
const listeners = new Set<() => void>();
export const subscribePacks = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const getPacks = () => state;

function patch(next: Partial<PackState>) {
  state = { ...state, ...next };
  listeners.forEach((fn) => fn());
}
const without = <T>(map: Record<string, T>, key: string) => {
  const next = { ...map };
  delete next[key];
  return next;
};
const putMeta = (meta: PackMeta) => patch({ metas: { ...state.metas, [packKey(meta.lang, meta.native)]: meta } });
const setBusy = (key: string, kind: "load" | "update" | null) => patch({ busy: kind ? { ...state.busy, [key]: kind } : without(state.busy, key) });
const setError = (key: string, message: string | null) => patch({ errors: message ? { ...state.errors, [key]: message } : without(state.errors, key) });

async function saveMeta(meta: PackMeta) {
  putMeta(meta);
  await writeValue(metaKey(meta.lang, meta.native), meta);
}

let opened: Promise<void> | null = null;
/** Gespeicherten Zustand einmalig lesen, abgebrochene Downloads fortsetzen. */
export function openPacks(): Promise<void> {
  opened ??= (async () => {
    try {
      const metas = await readMetas();
      patch({ ready: true, metas: Object.fromEntries(metas.map((m) => [packKey(m.lang, m.native), m])) });
    } catch {
      patch({ ready: true }); // ohne IndexedDB gibt es keine Pakete
    }
    window.addEventListener("online", resumeAll);
    resumeAll();
  })();
  return opened;
}

function resumeAll() {
  for (const m of Object.values(state.metas)) if (!m.complete || m.next) void run(packKey(m.lang, m.native));
}

export async function loadInfos(native: LangCode, force = false): Promise<PackInfo[]> {
  const cached = state.infos[native];
  if (cached && !force) return cached;
  const list = await api.packs.list(native);
  patch({ infos: { ...state.infos, [native]: list } });
  return list;
}

const target = (info: PackInfo): PackTarget => ({
  gen: Date.now(),
  version: info.version,
  total: info.parts,
  done: [],
  words: info.words,
  bytes: info.bytes,
  size: 0,
  catalog: false,
  updatedAt: info.updatedAt,
});

/** Paket laden (oder vollständig neu laden; der alte Stand bleibt bis zum Schluss benutzbar). */
export async function startPack(lang: LangCode, native: LangCode): Promise<void> {
  await openPacks();
  const key = packKey(lang, native);
  if (state.busy[key]) return;
  setError(key, null);
  setBusy(key, "load");
  try {
    const current = state.metas[key];
    // Ein angefangener Download wird fortgesetzt; neu begonnen wird nur, wenn sich die Version geändert hat (409).
    if (!current || (current.complete && !current.next)) {
      const info = (await loadInfos(native, true)).find((i) => i.lang === lang);
      if (!info) throw new ApiError(404, "no-pack");
      // Frühere Muttersprache derselben Lernsprache nicht doppelt aufbewahren.
      for (const m of Object.values(state.metas)) if (m.lang === lang && m.native !== native) await removePack(lang, m.native);
      void navigator.storage?.persist?.().catch(() => false);
      await saveMeta(current ? { ...current, next: target(info) } : { ...target(info), lang, native, rev: 0, complete: false });
    }
  } catch (err) {
    setError(key, message(err));
    setBusy(key, null);
    return;
  }
  setBusy(key, null);
  await run(key);
}

const running = new Map<string, AbortController>();

function run(key: string): Promise<void> {
  if (running.has(key)) return Promise.resolve();
  const controller = new AbortController();
  running.set(key, controller);
  setBusy(key, "load");
  setError(key, null);
  const job = async () => {
    try {
      await download(key, controller.signal);
    } catch (err) {
      if (!controller.signal.aborted) setError(key, message(err));
    } finally {
      if (running.get(key) === controller) {
        running.delete(key);
        setBusy(key, null);
      }
    }
  };
  // Nur ein Tab lädt dieselbe Sprache.
  if (!navigator.locks) return job();
  return navigator.locks.request(`vochat-pack-${key}`, { ifAvailable: true }, async (lock): Promise<void> => {
    if (lock) return job();
    running.delete(key);
    setBusy(key, null);
  }).then(() => undefined);
}

const PARALLEL = 3;

class Stale extends Error {}

async function download(key: string, signal: AbortSignal): Promise<void> {
  for (let restarts = 0; ; restarts++) {
    const meta = state.metas[key];
    if (!meta || (meta.complete && !meta.next)) return;
    const { lang, native } = meta;
    const full = !meta.complete;
    const current = () => (full ? state.metas[key]! : state.metas[key]!.next!);
    const gen = current().gen;
    const version = current().version;
    /** Fortschritt und Daten gemeinsam speichern – so passt beides auch nach einem Abbruch zusammen. */
    const store = async (data: [string, unknown], change: (old: PackTarget) => Partial<PackTarget>) => {
      signal.throwIfAborted();
      const now = state.metas[key]!;
      const next: PackMeta = full ? { ...now, ...change(now) } : { ...now, next: { ...now.next!, ...change(now.next!) } };
      putMeta(next);
      await writeValues([data, [metaKey(lang, native), next]]);
    };
    const loadPart = async (n: number) => {
      const part = await retry(() => api.packs.part(lang, n, native, version, signal), signal);
      if (part.format !== PACK_FORMAT) throw new ApiError(422, "format");
      const size = JSON.stringify(part.words).length;
      await store([partKey(lang, native, gen, n), part.words], (old) => ({ done: [...old.done, n], size: old.size + size }));
    };
    try {
      const todo = Array.from({ length: current().total }, (_, n) => n).filter((n) => !current().done.includes(n));
      // Teil 0 zuerst: damit ist die Wörterliste schon benutzbar.
      if (todo[0] === 0) await loadPart(todo.shift()!);
      let failed = false;
      const results = await Promise.allSettled(
        Array.from({ length: PARALLEL }, async () => {
          while (todo.length && !failed)
            await loadPart(todo.shift()!).catch((err) => {
              failed = true;
              throw err;
            });
        }),
      );
      const broken = results.find((r) => r.status === "rejected");
      if (broken) throw (broken as PromiseRejectedResult).reason;
      if (!current().catalog) {
        const catalog = await retry(() => api.packs.catalog(lang, native, signal), signal);
        if (catalog.version !== version) throw new Stale();
        const size = JSON.stringify(catalog).length;
        await store([catalogKey(lang, native, gen), catalog], (old) => ({ catalog: true, catalogVersion: catalog.catalogVersion, size: old.size + size }));
      }
      signal.throwIfAborted();
      const done = state.metas[key]!;
      if (full) await saveMeta({ ...done, complete: true });
      else {
        await saveMeta({ ...done, ...done.next!, rev: done.rev + 1, complete: true, next: undefined, update: undefined });
        await removePrefix(`part:${key}:${done.gen}:`, `catalog:${key}:${done.gen}`);
      }
      return;
    } catch (err) {
      const stale = err instanceof Stale || (err instanceof ApiError && err.status === 409);
      if (!stale || restarts >= 3 || signal.aborted) throw err;
      // Neue Version während des Ladens: Angebot neu lesen und von vorn beginnen.
      const info = (await loadInfos(native, true)).find((i) => i.lang === lang);
      if (!info) throw err;
      const now = state.metas[key]!;
      await saveMeta(full ? { ...now, ...target(info), complete: false } : { ...now, next: target(info) });
      await removePrefix(`part:${key}:${gen}:`, `catalog:${key}:${gen}`);
    }
  }
}

/** Kurze Aussetzer (Netz, Drosselung, Serverfehler) mit wachsendem Abstand wiederholen. */
async function retry<T>(call: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call();
    } catch (err) {
      signal.throwIfAborted();
      const temporary = err instanceof ApiError && (err.status === 0 || err.status === 429 || err.status >= 500);
      if (!temporary || attempt >= 4 || !navigator.onLine) throw err;
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
}

function message(err: unknown): string {
  if (err instanceof DOMException && err.name === "QuotaExceededError")
    return t("Nicht genug Speicherplatz auf dem Gerät. Gib Speicher frei und versuche es erneut.");
  if (err instanceof ApiError && err.status === 0) return t("Keine Verbindung. Das Laden wird fortgesetzt, sobald du wieder online bist.");
  return t("Laden fehlgeschlagen.");
}

/** Laufendes Laden beenden. Ein schon vorhandener Stand bleibt. */
export async function cancelPack(key: string): Promise<void> {
  const meta = state.metas[key];
  if (!meta) return;
  if (!meta.complete) return removePack(meta.lang, meta.native);
  abort(key);
  if (!meta.next) return;
  const gen = meta.next.gen;
  await saveMeta({ ...state.metas[key]!, next: undefined });
  await removePrefix(`part:${key}:${gen}:`, `catalog:${key}:${gen}`);
}

function abort(key: string) {
  running.get(key)?.abort();
  running.delete(key);
  patch({ busy: without(state.busy, key), errors: without(state.errors, key) });
}

export async function removePack(lang: LangCode, native: LangCode): Promise<void> {
  const key = packKey(lang, native);
  // Bewusst entfernt oder abgebrochen: nicht sofort wieder anbieten.
  postponeOffer(lang);
  abort(key);
  stopWorker();
  patch({ metas: without(state.metas, key) });
  await removePrefix(`meta:${key}`, `part:${key}:`, `catalog:${key}:`);
}

/* ---------- Aktualisierungen ---------- */

const CHECK_KEY = "vochat.packCheck";
const CHECK_EVERY = 6 * 60 * 60 * 1000;
const changeSets = new Map<string, PackChanges>();

/** Höchstens alle 6 Stunden nach neueren Versionen der geladenen Sprachen fragen; false, wenn das nicht ging. */
export async function checkUpdates(native: LangCode, force = false): Promise<boolean> {
  await openPacks();
  const loaded = Object.values(state.metas).filter((m) => m.complete && !m.next && m.native === native);
  if (loaded.length === 0 || (!force && Date.now() - Number(prefs.get(CHECK_KEY) ?? 0) < CHECK_EVERY)) return true;
  try {
    const infos = await loadInfos(native, true);
    for (const meta of loaded) {
      const info = infos.find((i) => i.lang === meta.lang);
      const key = packKey(meta.lang, native);
      // Kleinere Versionsnummer: Der Server wurde neu aufgesetzt, sein Wörterbuch hat andere Wort-IDs.
      if (info && info.version < meta.version) {
        await saveMeta({ ...state.metas[key]!, update: { version: info.version, changed: info.words, full: true, bytes: info.bytes } });
        continue;
      }
      if (!info || info.version <= meta.version) {
        // Gleiche Wörter, aber anderer Katalog (auch: Stand noch ohne Kennung): nur diesen neu laden.
        const update =
          info?.version === meta.version && info.catalogVersion && info.catalogVersion !== meta.catalogVersion
            ? { version: meta.version, changed: 0, full: false, bytes: 0, catalog: info.catalogVersion }
            : undefined;
        if (update || meta.update) await saveMeta({ ...state.metas[key]!, update });
        continue;
      }
      const changes = await api.packs.changes(meta.lang, meta.version, native);
      changeSets.set(key, changes);
      const update = { version: changes.version, changed: changes.words.length + changes.removed.length, full: changes.full, bytes: info.bytes };
      await saveMeta({ ...state.metas[key]!, update });
    }
    prefs.set(CHECK_KEY, String(Date.now()));
    return true;
  } catch {
    return false; // offline: beim nächsten Mal
  }
}

export async function postponeUpdate(key: string): Promise<void> {
  const meta = state.metas[key];
  if (meta?.update) await saveMeta({ ...meta, dismissed: updateId(meta.update) });
}

/** Änderungen einspielen; alles wird in einem Schritt geschrieben, bis dahin gilt der alte Stand. */
export async function applyUpdate(lang: LangCode, native: LangCode): Promise<void> {
  const key = packKey(lang, native);
  const meta = state.metas[key];
  if (!meta?.complete || state.busy[key]) return;
  if (meta.next || meta.update?.full) return startPack(lang, native);
  setBusy(key, "update");
  setError(key, null);
  try {
    if (meta.update?.catalog) return await applyCatalog(meta);
    let changes = changeSets.get(key);
    if (!changes || changes.from !== meta.version || changes.version !== meta.update?.version) changes = await api.packs.changes(lang, meta.version, native);
    if (changes.full || changes.format !== PACK_FORMAT) {
      setBusy(key, null);
      return startPack(lang, native);
    }
    const catalog = await api.packs.catalog(lang, native);
    const numbers = [...meta.done].sort((a, b) => a - b);
    const parts = await readValues<PackWord[]>(numbers.map((n) => partKey(lang, native, meta.gen, n)));
    const upsert = new Map(changes.words.map((w) => [w[0], w]));
    const removed = new Set(changes.removed);
    const writes: [string, unknown][] = [];
    let count = 0;
    parts.forEach((part, i) => {
      if (!part) throw new Error("missing-part");
      let touched = false;
      const next: PackWord[] = [];
      for (const w of part) {
        const changed = upsert.get(w[0]);
        if (changed) upsert.delete(w[0]);
        if (changed || removed.has(w[0])) touched = true;
        if (!removed.has(w[0])) next.push(changed ?? w);
      }
      // Neue Wörter kommen an den letzten Teil (die Reihenfolge bestimmt der Worker selbst).
      if (i === parts.length - 1 && upsert.size) {
        next.push(...upsert.values());
        touched = true;
      }
      count += next.length;
      if (touched) writes.push([partKey(lang, native, meta.gen, numbers[i]), next]);
    });
    const next: PackMeta = {
      ...state.metas[key]!,
      version: changes.version,
      words: count,
      catalogVersion: catalog.catalogVersion,
      rev: meta.rev + 1,
      updatedAt: Date.now(),
      update: undefined,
    };
    writes.push([catalogKey(lang, native, meta.gen), catalog], [metaKey(lang, native), next]);
    await writeValues(writes);
    changeSets.delete(key);
    putMeta(next);
  } catch (err) {
    setError(key, err instanceof ApiError && err.status === 0 ? t("Keine Verbindung – versuch es gleich nochmal.") : message(err));
  } finally {
    if (state.busy[key] === "update") setBusy(key, null);
  }
}

/** Nur Lernpfade und Sammlungen neu laden; die Wörter bleiben. */
async function applyCatalog(meta: PackMeta): Promise<void> {
  const { lang, native, gen } = meta;
  const key = packKey(lang, native);
  const catalog = await api.packs.catalog(lang, native);
  // Inzwischen gibt es auch neue Wörter: dann die normale Aktualisierung anbieten.
  if (catalog.version !== meta.version) return void (await checkUpdates(native, true));
  const old = await readValue<PackCatalog>(catalogKey(lang, native, gen));
  const size = meta.size + JSON.stringify(catalog).length - (old ? JSON.stringify(old).length : 0);
  const next: PackMeta = { ...state.metas[key]!, catalogVersion: catalog.catalogVersion, size, rev: meta.rev + 1, update: undefined };
  await writeValues([
    [catalogKey(lang, native, gen), catalog],
    [metaKey(lang, native), next],
  ]);
  putMeta(next);
}

/* ---------- „Später“ beim Angebot ---------- */

const laterKey = (lang: LangCode) => `vochat.packLater.${lang}`;
export const isPostponed = (lang: LangCode) => !!prefs.get(laterKey(lang));
export const postponeOffer = (lang: LangCode) => prefs.set(laterKey(lang), "1");
