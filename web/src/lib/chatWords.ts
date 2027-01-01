import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";
import { lemmaKey, textTokens, wordStage, type LangCode } from "@vochat/shared";
import { extract } from "../api/client";
import type { CardRow } from "../local/collections";
import { cardLookup, type CardLookup } from "./cards";
import { readWords, writeWords, type StoredWord } from "./chatDb";
import { messageSegments } from "./chatLang";
import { prefs } from "./prefs";

/**
 * Unbekannte Wörter im Verlauf hervorheben. Nachgeschlagen werden nur die Wörter sichtbarer Nachrichten, gebündelt je Sprache
 * und jedes nur einmal (der Endpunkt ist ratenbegrenzt); das Ergebnis bleibt auf dem Gerät und gilt auch offline. Ob ein Wort
 * neu ist, entscheiden die Karten: Lernt man es, verschwindet die Hervorhebung sofort.
 */

// ---- Einstellungen (gerätebezogen) ------------------------------------------------

export interface WordMarkPrefs {
  /** Komplett neue Wörter hervorheben. */
  on: boolean;
  /** Auch nur kennengelernte, noch nicht gelernte. */
  met: boolean;
}
const KEY = "vochat.chatWords";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
const notify = () => listeners.forEach((fn) => fn());

function readPrefs(): WordMarkPrefs {
  try {
    return { on: true, met: false, ...(JSON.parse(prefs.get(KEY) ?? "{}") as Partial<WordMarkPrefs>) };
  } catch {
    return { on: true, met: false };
  }
}
let settings = readPrefs();
export function writeWordMarks(patch: Partial<WordMarkPrefs>): void {
  settings = { ...settings, ...patch };
  prefs.set(KEY, JSON.stringify(settings));
  notify();
}
export const useWordMarkPrefs = (): WordMarkPrefs => useSyncExternalStore(subscribe, () => settings);

// ---- Wortformen nachschlagen ------------------------------------------------------

/** Wörter je Anfrage; der Server wertet höchstens 400 verschiedene aus. */
const CHUNK = 300;
const DEBOUNCE_MS = 300;
const PAUSE_MS = 1000;
const RETRY_MS = 30_000;
/** Nicht Gefundenes später noch einmal nachschlagen: Das Wörterbuch wächst. */
const MISS_MS = 14 * 86_400_000;

const known = new Map<LangCode, Map<string, StoredWord>>();
const loading = new Map<LangCode, Promise<void>>();
/** Noch nachzuschlagen: Wortschlüssel → Schreibung. */
const queue = new Map<LangCode, Map<string, string>>();
let timer: ReturnType<typeof setTimeout> | null = null;
let busy = false;
let version = 0;
let native: LangCode = "de";

const changed = () => {
  version++;
  notify();
};

/** Gemerktes dieser Sprache einmal vom Gerät holen. */
function load(lang: LangCode): Promise<void> {
  let p = loading.get(lang);
  if (p) return p;
  known.set(lang, known.get(lang) ?? new Map());
  p = readWords(lang)
    .then((rows) => {
      const map = known.get(lang)!;
      for (const row of rows) if (row.id !== null || Date.now() - row.at < MISS_MS) map.set(row.key.slice(lang.length + 1), row);
      if (rows.length) changed();
    })
    .catch(() => undefined);
  loading.set(lang, p);
  return p;
}

const schedule = (ms: number) => {
  timer ??= setTimeout(() => {
    timer = null;
    void run();
  }, ms);
};

async function run(): Promise<void> {
  if (busy) return;
  const [lang, words] = [...queue].find(([, w]) => w.size > 0) ?? [];
  if (!lang || !words) return;
  busy = true;
  let pause = PAUSE_MS;
  try {
    await load(lang);
    const map = known.get(lang)!;
    const batch = [...words].filter(([key]) => !map.has(key)).slice(0, CHUNK);
    for (const key of words.keys()) if (map.has(key)) words.delete(key);
    if (batch.length > 0) {
      // Je Zeile ein Wort: So verbindet der Server keine Nachbarn, die gar nicht zusammengehören.
      const result = await extract(lang, batch.map(([, word]) => word).join("\n"), native);
      const at = Date.now();
      const found = new Map<string, { id: number; lemma: string }>();
      const names = new Set(result.matches.filter((m) => m.pos === "name").map((m) => m.id));
      for (const m of result.matches) found.set(lemmaKey(m.lemma), m);
      for (const m of result.matches) for (const f of result.forms?.[m.id] ?? []) found.set(lemmaKey(f.form), m);
      const rows = batch.map(([key]) => {
        const hit = found.get(key);
        const row: StoredWord = { key: `${lang}:${key}`, id: hit && !names.has(hit.id) ? hit.id : null, lemma: hit?.lemma ?? "", at };
        map.set(key, row);
        words.delete(key);
        return row;
      });
      void writeWords(rows).catch(() => undefined);
      changed();
    }
  } catch {
    pause = RETRY_MS; // offline oder zu viele Anfragen: Die Wörter bleiben vorgemerkt
  } finally {
    busy = false;
    if ([...queue.values()].some((w) => w.size > 0)) schedule(pause);
  }
}

globalThis.addEventListener?.("online", () => {
  if (timer) clearTimeout(timer);
  timer = null;
  schedule(DEBOUNCE_MS);
});

type Message = { body: string; lang?: LangCode | null; correction?: { body: string } | null };
const seen = new WeakMap<object, [LangCode, string[]][]>();

/** Wörter einer Nachricht je Sprache, ohne die Muttersprache. */
function wordsOf(m: Message, prefer: readonly string[], own: string): [LangCode, string[]][] {
  let list = seen.get(m);
  if (!list) {
    list = [m.body, m.correction?.body].flatMap((body) =>
      body ? messageSegments({ body, lang: m.lang ?? null }, prefer).flatMap((s) => (s.lang && s.lang !== own ? [[s.lang, textTokens(s.lang, s.text)] as [LangCode, string[]]] : [])) : [],
    );
    seen.set(m, list);
  }
  return list;
}

function request(messages: readonly Message[], prefer: readonly string[], own: LangCode): void {
  native = own;
  let added = false;
  for (const m of messages) {
    for (const [lang, words] of wordsOf(m, prefer, own)) {
      void load(lang);
      const map = known.get(lang);
      for (const word of words) {
        const key = lemmaKey(word);
        if (!key || map?.has(key)) continue;
        let waiting = queue.get(lang);
        if (!waiting) queue.set(lang, (waiting = new Map()));
        if (!waiting.has(key)) {
          waiting.set(key, word);
          added = true;
        }
      }
    }
  }
  if (added) schedule(DEBOUNCE_MS);
}

export type WordClass = (lang: LangCode, word: string) => string | undefined;

/**
 * Klasse je Wort (`w-new`, `w-met`) für die gerade gezeigten Nachrichten. Die Karten werden je Sprache nur einmal
 * aufbereitet; die Funktion ändert sich, sobald sich Karten, Nachgeschlagenes oder Einstellungen ändern.
 */
export function useWordClass(messages: readonly Message[], cards: readonly CardRow[], prefer: readonly string[], own: LangCode): WordClass | undefined {
  const marks = useWordMarkPrefs();
  const seenVersion = useSyncExternalStore(subscribe, () => version);
  const enabled = marks.on || marks.met;
  useEffect(() => {
    if (enabled) request(messages, prefer, own);
  }, [enabled, messages, prefer, own]);
  const lookups = useMemo(() => new Map<LangCode, CardLookup>(), [cards]);
  const classFor = useCallback<WordClass>(
    (lang, word) => {
      const hit = known.get(lang)?.get(lemmaKey(word));
      if (!hit || hit.id === null) return undefined;
      let lookup = lookups.get(lang);
      if (!lookup) lookups.set(lang, (lookup = cardLookup(cards, lang)));
      const stage = wordStage(lookup(hit.lemma, hit.id));
      if (stage === "new") return marks.on ? "w-new" : undefined;
      return stage === "met" && marks.met ? "w-met" : undefined;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [cards, lookups, marks, seenVersion],
  );
  return enabled ? classFor : undefined;
}
