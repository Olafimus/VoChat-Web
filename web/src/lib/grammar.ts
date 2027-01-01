import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { recordActivity } from "./activity";
import {
  applyLessonResult,
  applyPractice,
  CEFR_LEVELS,
  lessonSchema,
  practiceId,
  type Cefr,
  type LangCode,
  type Lesson,
  type LocalText,
  type PracticeRow,
  type TrainerNoun,
} from "@vochat/shared";
import { useSession } from "../session";
import type { CardRow, Collections, PracticeProgressRow } from "../local/collections";
import { dict } from "./dict";
import { useDisplay } from "./display";

export interface LessonLevel {
  level: Cefr;
  lessons: Lesson[];
}

/** Deutsch reicht bis C2, die anderen Sprachen bis C1 (Japanisch angezeigt als N5–N1); welche es gibt, sagt index.json. */
const LEVELS = CEFR_LEVELS;

/** Erklärtext in einer bestimmten Sprache statt der Oberflächensprache; ohne Fassung Englisch. */
export const explainIn = (text: LocalText, lang: LangCode): string => (text as Partial<Record<LangCode, string>>)[lang] ?? text.en ?? text.de;

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

const cache = new Map<string, Promise<LessonLevel[]>>();

async function fetchLevels(lang: string): Promise<LessonLevel[]> {
  // Ohne Verzeichnis (offline vor dem ersten Laden, ältere Version) alle Stufen versuchen.
  const index = await fetchJson<Record<string, string[]>>("/grammar/index.json").catch(() => null);
  const wanted = index ? (index[lang] ?? []) : LEVELS.map((l) => l.toLowerCase());
  let failed = false;
  const levels = await Promise.all(
    LEVELS.filter((l) => wanted.includes(l.toLowerCase())).map(async (level): Promise<LessonLevel | null> => {
      try {
        const file = await fetchJson<{ lessons?: unknown[] }>(`/grammar/${lang}/${level.toLowerCase()}.json`);
        // Eine fehlerhafte Lektion soll nicht die ganze Stufe verstecken.
        const lessons = (file.lessons ?? []).flatMap((raw) => {
          const parsed = lessonSchema.safeParse(raw);
          return parsed.success ? [parsed.data] : [];
        });
        return lessons.length ? { level, lessons } : null;
      } catch {
        failed = true;
        return null;
      }
    }),
  );
  if (failed || !index) cache.delete(lang); // beim nächsten Öffnen erneut versuchen
  return levels.filter((l): l is LessonLevel => l !== null);
}

/** Lädt alle Stufen einer Sprache (damit sie danach offline da sind); der Service Worker hält sie vor. */
export function loadLessons(lang: string): Promise<LessonLevel[]> {
  let p = cache.get(lang);
  if (!p) {
    p = fetchLevels(lang);
    cache.set(lang, p);
  }
  return p;
}

/** null = lädt noch; leer = keine Lektionen (nicht vorhanden oder offline und noch nie geladen). */
export function useLessons(lang: string): LessonLevel[] | null {
  const [state, setState] = useState<{ lang: string; levels: LessonLevel[] } | null>(null);
  useEffect(() => {
    let alive = true;
    void loadLessons(lang).then((levels) => alive && setState({ lang, levels }));
    return () => {
      alive = false;
    };
  }, [lang]);
  return state?.lang === lang ? state.levels : null;
}

/** Lesehilfen der japanischen Lektionen (scripts/build-romaji.mjs): je Text [Romaji, mit Furigana?], dazu Stellen in Erklärungen. */
interface Readings {
  texts: Record<string, [string, string?]>;
  runs: Record<string, string>;
}
let readings: Readings | null = null;
let readingsLoad: Promise<void> | null = null;

export interface LessonReading {
  romaji: string | null;
  /** Text mit Furigana, sonst unverändert. */
  furigana: string;
}

/** Lesehilfen zu einem Lektionstext; ohne Angaben, solange sie laden, fehlen oder beide ausgeschaltet sind. */
export function useLessonReading(lang: LangCode | undefined, text: string): LessonReading {
  const { romaji, furigana } = useDisplay();
  const wanted = lang === "ja" && (romaji || furigana);
  const [, loaded] = useState(!!readings);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!wanted) return;
    // Zwischen Anzeige und Effekt fertig geworden: neu zeichnen.
    if (readings) return loaded(true);
    let alive = true;
    readingsLoad ??= fetchJson<Readings>("/grammar/ja/readings.json").then(
      (data) => void (readings = data),
      () => void (readingsLoad = null), // offline: beim nächsten Öffnen erneut versuchen
    );
    let retry: ReturnType<typeof setTimeout> | undefined;
    void readingsLoad.then(() => {
      if (!alive) return;
      if (readings) loaded(true);
      else if (attempt < 3) retry = setTimeout(() => setAttempt(attempt + 1), 1500 * (attempt + 1)); // kurzer Aussetzer
    });
    return () => {
      alive = false;
      clearTimeout(retry);
    };
  }, [wanted, attempt]);
  if (!wanted || !readings) return { romaji: null, furigana: text };
  const [latin, ruby] = readings.texts[text] ?? [];
  const { runs } = readings;
  return { romaji: latin ?? null, furigana: ruby ?? (latin ? text : text.replace(/[ぁ-ヿ㐀-鿿々]{2,}(?!\s*[（(][ぁ-ん])/g, (run) => runs[run] ?? run)) };
}

let nounCache: Promise<TrainerNoun[]> | null = null;

export function loadNouns(): Promise<TrainerNoun[]> {
  nounCache ??= fetchJson<{ nouns: TrainerNoun[] }>("/grammar/de/nouns.json")
    .then((f) => f.nouns)
    .catch(() => {
      nounCache = null;
      return [];
    });
  return nounCache;
}

export function useNouns(): TrainerNoun[] | null {
  const [nouns, setNouns] = useState<TrainerNoun[] | null>(null);
  useEffect(() => {
    let alive = true;
    void loadNouns().then((n) => alive && setNouns(n));
    return () => {
      alive = false;
    };
  }, []);
  return nouns;
}

/**
 * Nomen der eigenen deutschen Wörter mit bekanntem Genus: aus der Nomenliste, sonst aus dem Wörterbuch
 * (dann ohne Sonderformen, maskuline nur im Nominativ).
 */
export function useMyNouns(nouns: TrainerNoun[] | null): TrainerNoun[] | null {
  const { collections, user } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const mine = useMemo(() => cards.filter((c) => !c.deleted && !c.ignored && c.lang === "de"), [cards]);
  const key = mine.map((c) => c.id).join();
  const [result, setResult] = useState<TrainerNoun[] | null>(null);
  useEffect(() => {
    if (!nouns) return;
    let alive = true;
    const byLemma = new Map(nouns.map((n) => [n.l, n]));
    const out = new Map<string, TrainerNoun>();
    const unknown = new Map<number, CardRow>();
    for (const card of mine) {
      const lemma = card.lemma.replace(/^(der|die|das)\s+/i, "").trim();
      const noun = byLemma.get(lemma);
      if (noun) out.set(lemma, { ...noun, ...(card.gloss ? { en: card.gloss, fa: card.gloss } : {}) });
      else if (card.lexemeId && /^\p{Lu}/u.test(lemma)) unknown.set(card.lexemeId, card);
    }
    setResult([...out.values()]);
    const ids = [...unknown.keys()].slice(0, 500);
    if (ids.length) {
      void dict.byIds("de", ids, user.nativeLang).then(
        (found) => {
          for (const w of found) {
            const g = w.gender;
            if (w.pos !== "noun" || (g !== "m" && g !== "f" && g !== "n") || out.has(w.lemma)) continue;
            const gloss = unknown.get(w.id)?.gloss ?? w.gloss ?? undefined;
            out.set(w.lemma, { l: w.lemma, g, v: w.cefr, en: gloss, fa: gloss, ...(g === "f" ? { gen: w.lemma } : g === "m" ? { x: 1 } : {}) });
          }
          if (alive) setResult([...out.values()]);
        },
        () => undefined, // offline ohne Wörterbuch-Paket: nur die bekannten
      );
    }
    return () => {
      alive = false;
    };
  }, [nouns, key, user.nativeLang]);
  return result;
}

// ---------- Übungsstand ----------

/** Übungsstand einer Sprache nach ID. */
export function usePractice(lang: string): Map<string, PracticeRow> {
  const { collections } = useSession();
  const rows = (useLiveQuery(() => collections.practice).data ?? []) as PracticeProgressRow[];
  return useMemo(() => new Map(rows.filter((r) => !r.deleted && r.lang === lang).map((r) => [r.id, r as unknown as PracticeRow])), [rows, lang]);
}

function save(collections: Collections, id: string, change: (row: PracticeRow | undefined) => PracticeRow): void {
  const existing = (collections.practice.toArray as PracticeProgressRow[]).find((r) => r.id === id);
  const next = change(existing as unknown as PracticeRow | undefined) as unknown as PracticeProgressRow;
  if (existing) collections.practice.update(id, (draft) => void Object.assign(draft, next));
  else void collections.practice.insert(next);
}

export function recordPractice(collections: Collections, lang: LangCode, kind: PracticeRow["kind"], key: string, right: boolean): void {
  save(collections, practiceId(lang, kind, key), (row) => applyPractice(row, lang, kind, key, right, Date.now()));
  recordActivity(collections, "grammar", lang, right);
}

export function recordLessonResult(collections: Collections, lang: LangCode, lessonId: string, right: number, total: number): void {
  save(collections, practiceId(lang, "lesson", lessonId), (row) => applyLessonResult(row, lang, lessonId, right, total, Date.now()));
}
