import { useMemo } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { recordActivity } from "./activity";
import {
  applyGlyphAnswer,
  dueForms,
  formBaseReady,
  GRAMMAR,
  persianHalfSpace,
  pickForm,
  slotFor,
  type FormCandidate,
  type FormCard,
  type FormItem,
  type Grade,
  type GrammarSlot,
  type LangCode,
  type LexemeDetail,
} from "@vochat/shared";
import { api } from "../api/client";
import { useSession } from "../session";
import type { CardRow, Collections, FormProgressRow } from "../local/collections";
import { kanaReading } from "./kana";
import { readLearning } from "./learning";

/** Höchstzahl Wörterbuch-Abrufe je Sitzungsstart; bereits geholte Wörter zählen nicht. */
const MAX_FETCH = 8;

export const slotsFor = (lang: string): GrammarSlot[] => GRAMMAR[lang as LangCode]?.slots ?? [];

export const toFormCard = (c: CardRow): FormCard => ({
  id: c.id,
  lang: c.lang,
  lemma: c.lemma,
  status: c.status,
  stability: c.stability,
  ignored: c.ignored,
  deleted: c.deleted,
  rank: c.rank,
});

const cache = new Map<string, Promise<FormCandidate[]>>();
const cacheKey = (c: CardRow) => `${c.lang}:${c.lexemeId ?? c.lemma}`;

/** Persische Infinitive ohne Wörterbuch-Eintrag (اعتماد کردن): die Formen lassen sich trotzdem bilden. */
const ruleOnly = (c: CardRow) => !c.lexemeId && c.lang === "fa" && /.[دت]ن$/.test(c.lemma);
export const hasForms = (c: CardRow) => !!c.lexemeId || ruleOnly(c);

/**
 * Formen eines Worts, den Slots des Katalogs zugeordnet: zuerst aus dem Wörterbuch, für Slots ohne Eintrag
 * (Japanisch, persische Nomen) regelhaft gebildet. Führt das Wörterbuch mehrere Formen für einen Slot, gewinnt
 * die, die auch die Regel bildet, sonst entscheidet `pickForm`. Ohne beides (z. B. Deutsch ohne Einträge)
 * gibt es einfach keine Formen.
 */
async function fetchCandidates(card: CardRow, native: LangCode): Promise<FormCandidate[]> {
  const lang = card.lang as LangCode;
  const detail: Pick<LexemeDetail, "pos" | "romanization"> & Partial<LexemeDetail> = card.lexemeId
    ? await api.lexeme(card.lexemeId, native)
    : { pos: "verb", romanization: card.pronunciation ?? null };
  const romanization = new Map((detail.formLexemes ?? []).map((f) => [f.form, f.romanization]));
  const made = new Map<string, FormCandidate>();
  const pos = detail.pos?.startsWith("adj") ? "adjective" : detail.pos;
  // Gleiche Merkmale gibt es je Wortart (z. B. „Vergangenheit“ bei Verb und Adjektiv): den Slot der Wortart nehmen.
  const slotOf = (tags: Parameters<typeof slotFor>[1]): GrammarSlot | null => {
    const slot = slotFor(lang, tags);
    if (!slot || !pos || slot.pos === pos) return slot;
    const same = slot.tags.join(" ");
    return slotsFor(lang).find((s) => s.pos === pos && s.tags.join(" ") === same) ?? null;
  };
  const generated =
    GRAMMAR[lang]?.generate?.(card.lemma, {
      pos,
      reading: kanaReading(card) ?? detail.romanization,
      inflection: detail.inflection ?? null,
    }) ?? [];
  for (const g of generated) {
    const slot = slotOf(g.tags);
    if (slot && !made.has(slot.id)) made.set(slot.id, { slot: slot.id, form: g.form, reading: g.reading });
  }
  const found = new Map<string, string[]>();
  const stems: string[] = [];
  for (const f of detail.forms ?? []) {
    if (f.tags.length === 1 && (f.tags[0] === "present" || f.tags[0] === "past")) stems.push(f.form);
    // Das Wörterbuch führt das Perfekt teils als „Präsens Perfekt“; der Katalog nur als „Perfekt“.
    const tags = f.tags.includes("perfect") ? f.tags.filter((t) => t !== "present") : f.tags;
    const slot = slotOf(tags as Parameters<typeof slotFor>[1]);
    const form = lang === "fa" ? persianHalfSpace(f.form, f.tags) : f.form;
    if (slot) found.set(slot.id, [...(found.get(slot.id) ?? []), form]);
  }
  const listed = [...romanization.keys()];
  const out = new Map<string, FormCandidate>();
  for (const [slot, forms] of found) {
    const rule = made.get(slot);
    if (rule && forms.includes(rule.form)) out.set(slot, rule);
    else {
      const form = pickForm(forms, listed, stems)!;
      out.set(slot, { slot, form, reading: romanization.get(form) ?? null });
    }
  }
  for (const [slot, c] of made) if (!out.has(slot)) out.set(slot, c);
  return [...out.values()];
}

/** Wirft offline oder bei Fehlern; dann wird beim nächsten Mal erneut gefragt. */
export function loadCandidates(card: CardRow, native: LangCode): Promise<FormCandidate[]> {
  if (!hasForms(card) || slotsFor(card.lang).length === 0) return Promise.resolve([]);
  const key = cacheKey(card);
  let p = cache.get(key);
  if (!p) {
    p = fetchCandidates(card, native);
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

/**
 * Vorab die Formen der bereiten Wörter holen – Wörter mit den wenigsten eingeführten Formen und die häufigsten
 * zuerst. Fehler werden still übergangen (`onError` meldet, dass etwas fehlt). `ready` und `maxFetch`: für das
 * ausdrücklich gewählte Formentraining.
 */
export async function prefetchCandidates(
  cards: CardRow[],
  rows: FormProgressRow[],
  native: LangCode,
  { ready: isReady = formBaseReady, maxFetch = MAX_FETCH, onError }: { ready?: (card: FormCard) => boolean; maxFetch?: number; onError?: () => void } = {},
): Promise<Map<string, FormCandidate[]>> {
  const count = new Map<string, number>();
  for (const r of rows) if (!r.deleted) count.set(r.cardId, (count.get(r.cardId) ?? 0) + 1);
  const ready = cards
    .filter((c) => hasForms(c) && isReady(toFormCard(c)))
    .sort((a, b) => (count.get(a.id) ?? 0) - (count.get(b.id) ?? 0) || (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER));
  let fetches = 0;
  const wanted = ready.filter((c) => cache.has(cacheKey(c)) || fetches++ < maxFetch);
  const found = await Promise.all(wanted.map(async (c) => [c.id, await loadCandidates(c, native).catch(() => (onError?.(), []))] as const));
  return new Map(found);
}

/** Lernstände aller Formen einer Sprache. */
export function useFormRows(lang: string): FormProgressRow[] {
  const { collections } = useSession();
  const rows = (useLiveQuery(() => collections.forms).data ?? []) as FormProgressRow[];
  return useMemo(() => rows.filter((r) => !r.deleted && r.lang === lang), [rows, lang]);
}

/** Gibt es in dieser Sprache Formen zu üben, und wie viele sind fällig? */
export function useDueForms(lang: string): { available: boolean; due: number } {
  const { collections } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const rows = useFormRows(lang);
  const due = useMemo(() => dueForms(cards.filter((c) => c.lang === lang).map(toFormCard), rows, Date.now()).length, [cards, rows, lang]);
  return { available: slotsFor(lang).length > 0, due };
}

const findRow = (collections: Collections, id: string) => (collections.forms.toArray as FormProgressRow[]).find((r) => r.id === id);

/** Form nach der Einführung anlegen (noch ohne Abfrage). */
export function introduceForm(collections: Collections, item: FormItem): void {
  const now = Date.now();
  const existing = findRow(collections, item.id);
  if (existing) {
    if (existing.deleted) collections.forms.update(item.id, (d) => Object.assign(d, { deleted: false, updatedAt: now }));
    return;
  }
  void collections.forms.insert({ ...item, track: null, createdAt: now, updatedAt: now, deleted: false });
}

/** Antwort ins Gedächtnismodell der Form übernehmen; die Statistik des Grundworts bleibt unberührt. */
export function recordFormAnswer(collections: Collections, id: string, grade: Grade): void {
  const row = findRow(collections, id);
  if (!row) return;
  const now = Date.now();
  const { retention } = readLearning();
  collections.forms.update(id, (d) => {
    const draft = d as FormProgressRow;
    draft.track = applyGlyphAnswer(draft.track ?? null, grade, now, retention, id);
    draft.updatedAt = now;
  });
  recordActivity(collections, "forms", row.lang, grade !== "again");
}
