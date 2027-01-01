/**
 * Formen lernen: Sitzt ein Grundwort, tauchen nach und nach seine Formen auf (ich-Form, Präteritum, Plural …),
 * in der Reihenfolge der Stufen des Grammatik-Katalogs und mit eigenem Lernstand je Form. Reine Funktionen
 * ohne I/O; die Slots werden übergeben.
 */
import { z } from "zod";
import { LANG_CODES } from "./languages.js";
import { glyphTrackSchema } from "./glyphs.js";
import { answerVariants, judgeAnswer, normalizeAnswer, type Judgement } from "./typing.js";
import type { FormGloss } from "./formGloss.js";
import type { CardStatus } from "./memory.js";
import type { GrammarSlot } from "./morph/types.js";

const timestamp = z.number().int().nonnegative();

/** Lernstand einer Form. Die Form steht mit in der Zeile, damit das Lernen offline geht. */
export const formProgressSchema = z.object({
  id: z.string().min(8).max(64),
  cardId: z.string().min(8).max(64),
  lang: z.enum(LANG_CODES as [string, ...string[]]),
  slot: z.string().min(1).max(60),
  lemma: z.string().min(1).max(200),
  form: z.string().min(1).max(200),
  reading: z.string().max(200).nullable().default(null),
  /** null = eingeführt, aber noch nicht abgefragt. */
  track: glyphTrackSchema.nullable().default(null),
  createdAt: timestamp,
  updatedAt: timestamp,
  deleted: z.boolean(),
});
export type FormProgress = z.infer<typeof formProgressSchema>;

/** Ab dieser Stabilität (Tage) gilt ein Grundwort als sitzend genug für seine Formen. */
export const FORM_BASE_STABILITY = 7;
/** Ab dieser Stabilität (Tage) sitzt eine Form genug für die nächste Stufe. */
export const FORM_PASS_STABILITY = 3;

/** Aus Karte und Slot abgeleitet: Geräte erzeugen dieselbe Zeile. Passt immer in 64 Zeichen. */
export function formId(cardId: string, slot: string): string {
  const id = `f-${cardId}-${slot}`;
  if (id.length <= 64) return id;
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 16777619) >>> 0;
  return `f-${cardId.slice(0, 50)}-${hash.toString(16).padStart(8, "0")}`;
}

/** Das von einer Karte, was die Planung braucht. */
export interface FormCard {
  id: string;
  lang: string;
  lemma: string;
  status: CardStatus;
  stability?: number;
  ignored?: boolean;
  deleted?: boolean;
  rank?: number | null;
}

/**
 * Führt das Wörterbuch mehrere Formen für denselben Slot (umgangssprachlich, oder zwei Verben mit gleichem
 * Infinitiv wie رفتن „gehen“/„fegen“), gewinnt: eine Form mit eigenem Wörterbuch-Eintrag, sonst die erste
 * ohne unbelegten Stamm. `stems` sind die nackten Stämme des Eintrags, `listed` die Formen mit eigenem Eintrag;
 * deren Schreibung (z. B. mit Halbabstand) wird übernommen.
 */
export function pickForm(forms: string[], listed: string[], stems: string[]): string | undefined {
  const own = new Map(listed.map((f) => [normalizeAnswer(f), f]));
  const attested = stems.filter((s) => [...own.keys()].some((f) => f.includes(s)));
  const unattested = attested.length ? stems.filter((s) => !attested.includes(s)) : [];
  const match = forms.find((f) => own.has(normalizeAnswer(f)));
  if (match) return own.get(normalizeAnswer(match));
  return forms.find((f) => !unattested.some((s) => f.includes(s))) ?? forms[0];
}

/**
 * Die Beugungstabellen führen persische Formen ohne Halbabstand (میروم, رفتهام): für die Anzeige nach می/نمی und
 * vor den Perfekt-Endungen wieder einsetzen. `tags` sind die der Form.
 */
export function persianHalfSpace(form: string, tags: readonly string[]): string {
  if (tags.includes("perfect")) return form.replace(/ه(ام|ای|ایم|اید|اند)(?= |$)/g, "ه\u200c$1");
  if (!tags.includes("present") && !tags.includes("past") && !tags.includes("imperfect")) return form;
  if (tags.includes("participle") || tags.includes("subjunctive")) return form;
  return form.replace(/(^| )(ن?می)(?=[^ \u200c]{2})/g, "$1$2\u200c");
}

/** Vorhandene Form eines Worts, einem Slot zugeordnet. */
export interface FormCandidate {
  slot: string;
  form: string;
  reading: string | null;
}

type Row = Pick<FormProgress, "id" | "cardId" | "slot" | "form" | "reading" | "track" | "createdAt" | "deleted">;

/** Formen werden geübt, solange das Grundwort sitzt; wird es vergessen, pausieren sie. */
export const formsActive = (card: FormCard): boolean => !card.deleted && !card.ignored && (card.status === "review" || card.status === "mastered");

/** Darf dieses Wort neue Formen bekommen? */
export const formBaseReady = (card: FormCard): boolean => formsActive(card) && (card.stability ?? 0) >= FORM_BASE_STABILITY;

/** Mindestens einmal richtig und stabil genug. */
export const formPassed = (row: Pick<FormProgress, "track">): boolean =>
  !!row.track && row.track.lastGrade !== "again" && row.track.stability >= FORM_PASS_STABILITY;

/**
 * Slots, die ein Wort als Nächstes bekommt: die noch nicht eingeführten der niedrigsten offenen Stufe. Die nächste
 * Stufe folgt erst, wenn alle eingeführten Formen der vorigen sitzen. Gleich geschriebene Formen (wie das Grundwort,
 * eine schon eingeführte Form oder ein früherer Slot) werden übersprungen.
 */
export function nextForms(card: FormCard, rows: Row[], slots: GrammarSlot[], candidates: FormCandidate[]): FormCandidate[] {
  const own = rows.filter((r) => !r.deleted && r.cardId === card.id);
  const introduced = new Set(own.map((r) => r.slot));
  const written = new Set([card.lemma, ...own.map((r) => r.form)].map(normalizeAnswer));
  const bySlot = new Map<string, FormCandidate>();
  for (const c of candidates) if (!bySlot.has(c.slot)) bySlot.set(c.slot, c);
  const stageOf = new Map(slots.map((s) => [s.id, s.stage]));
  for (const stage of [...new Set(slots.map((s) => s.stage))].sort((a, b) => a - b)) {
    const open: FormCandidate[] = [];
    for (const slot of slots) {
      if (slot.stage !== stage || !slot.learn || introduced.has(slot.id)) continue;
      const c = bySlot.get(slot.id);
      if (!c) continue;
      const key = normalizeAnswer(c.form);
      if (!key || written.has(key)) continue;
      written.add(key);
      open.push(c);
    }
    if (open.length) return open;
    if (!own.filter((r) => stageOf.get(r.slot) === stage).every(formPassed)) return [];
  }
  return [];
}

export interface FormItem {
  /** `formId` der Zeile. */
  id: string;
  cardId: string;
  lang: string;
  lemma: string;
  slot: string;
  form: string;
  reading: string | null;
}

const byRank = (a: FormCard, b: FormCard) => (a.rank ?? Number.MAX_SAFE_INTEGER) - (b.rank ?? Number.MAX_SAFE_INTEGER);

const item = (card: FormCard, c: FormCandidate): FormItem => ({
  id: formId(card.id, c.slot),
  cardId: card.id,
  lang: card.lang,
  lemma: card.lemma,
  slot: c.slot,
  form: c.form,
  reading: c.reading,
});

/**
 * Neue Formen: höchstens eine je Wort (nicht mehrere Formen desselben Worts in einem Block), häufige Wörter
 * zuerst, begrenzt durch das Tageslimit (heute angelegte Zeilen zählen mit). `ready`: welche Wörter neue Formen
 * bekommen dürfen; beim ausdrücklich gewählten Formentraining genügt `formsActive`.
 */
export function unlockable(
  cards: FormCard[],
  rows: Row[],
  slots: GrammarSlot[],
  candidates: Map<string, FormCandidate[]>,
  { newPerDay, today, ready = formBaseReady }: { newPerDay: number; today: number; ready?: (card: FormCard) => boolean },
): FormItem[] {
  const budget = newPerDay - rows.filter((r) => !r.deleted && r.createdAt >= today).length;
  const out: FormItem[] = [];
  for (const card of [...cards].sort(byRank)) {
    if (out.length >= budget) break;
    if (!ready(card)) continue;
    const next = nextForms(card, rows, slots, candidates.get(card.id) ?? [])[0];
    if (next) out.push(item(card, next));
  }
  return out;
}

/** Fällige Formen (auch eingeführte, noch nie abgefragte) sitzender Wörter: zuletzt Falsches zuerst, dann am längsten überfällig. */
export function dueForms(cards: FormCard[], rows: Row[], now: number): FormItem[] {
  const byId = new Map(cards.filter(formsActive).map((c) => [c.id, c]));
  return rows
    .filter((r) => !r.deleted && byId.has(r.cardId) && (!r.track || r.track.dueAt <= now))
    .sort((a, b) => Number(b.track?.lastGrade === "again") - Number(a.track?.lastGrade === "again") || (a.track?.dueAt ?? a.createdAt) - (b.track?.dueAt ?? b.createdAt))
    .map((r) => item(byId.get(r.cardId)!, r));
}

/**
 * Formen in den Lernblock einstreuen (etwa jede vierte Karte). `size` wird eingehalten; Formen verdrängen nie
 * Wiederholungen der Grundwörter, höchstens neue Wörter am Ende. Ohne Grundwörter kommen die Formen allein.
 */
export function mixForms<T>(base: T[], forms: T[], size: number, isNewWord: (item: T) => boolean): T[] {
  const reviews = base.filter((b) => !isNewWord(b)).length;
  const share = Math.max(Math.floor(size / 4), size - base.length);
  const count = Number.isFinite(size) ? Math.max(0, Math.min(forms.length, share, size - reviews)) : forms.length;
  const words = [...base];
  for (let i = words.length - 1; i >= 0 && words.length > size - count; i--) if (isNewWord(words[i])) words.splice(i, 1);
  const rest = forms.slice(0, count);
  const out: T[] = [];
  words.forEach((word, i) => {
    out.push(word);
    if (i % 3 === 2 && rest.length) out.push(rest.shift()!);
  });
  return [...out, ...rest];
}

// ---- Getippte Antwort zu einer Form ----------------------------------------

/** Subjektpronomen je Sprache: 1./2./3. Person Einzahl, dann Mehrzahl. */
const PRONOUNS: Record<string, string[][]> = {
  de: [["ich"], ["du"], ["er", "sie", "es", "er/sie", "er/sie/es"], ["wir"], ["ihr"], ["sie"]],
  en: [["i"], ["you"], ["he", "she", "it", "he/she", "he/she/it"], ["we"], ["you"], ["they"]],
  es: [["yo"], ["tú"], ["él", "ella", "usted", "él/ella"], ["nosotros", "nosotras"], ["vosotros", "vosotras"], ["ellos", "ellas", "ustedes"]],
  fa: [["من"], ["تو"], ["او", "اون", "وی"], ["ما"], ["شما"], ["آنها", "آن‌ها", "ایشان", "اونا", "آن ها"]],
};
const PERSON_TAGS = ["first-person", "second-person", "third-person"];

/** Pronomen, die vor der Form dieses Slots stehen dürfen; ohne Person (oder im Imperativ) keine. */
function pronounsFor(lang: string, tags: readonly string[]): string[] {
  const person = PERSON_TAGS.findIndex((p) => tags.includes(p));
  if (person < 0 || tags.includes("imperative")) return [];
  return PRONOUNS[lang]?.[person + (tags.includes("plural") ? 3 : 0)] ?? [];
}

/** Text ohne führendes Pronomen („ich komme“ → „komme“); sonst null. */
function withoutPronoun(text: string, pronouns: string[]): string | null {
  const value = normalizeAnswer(text);
  for (const p of pronouns) {
    const lead = `${normalizeAnswer(p)} `;
    if (value.startsWith(lead)) return value.slice(lead.length);
  }
  return null;
}

export interface FormAnswer {
  direction: "recognize" | "produce";
  typed: string;
  /** Lernsprache. */
  lang: string;
  slot: Pick<GrammarSlot, "tags">;
  form: string;
  reading?: string | null;
  lemma: string;
  lemmaReading?: string | null;
  /** Bedeutungen des Grundworts. */
  meanings: readonly string[];
  /** Übersetzung der Form in der Sprache der Bedeutung (`glossLang`). */
  gloss: FormGloss;
  glossLang: string;
}

/** `base`: Das Grundwort stimmt, gesucht ist aber die Form – kein Fehler, neuer Versuch. */
export type FormJudgement = Judgement | { verdict: "base" };

/**
 * Getippte Antwort zu einer Form. Reihenfolge: exakt richtig, dann „nur das Grundwort“, erst danach die
 * Tippfehlertoleranz (sonst gälte „kommen“ als Tippfehler von „komme“). Ein Pronomen davor ist erlaubt.
 */
export function judgeForm(a: FormAnswer): FormJudgement {
  const typed = normalizeAnswer(a.typed);
  const recognize = a.direction === "recognize";
  const pronouns = pronounsFor(recognize ? a.glossLang : a.lang, a.slot.tags);
  const meanings = a.meanings.flatMap(answerVariants);
  const base = [a.lemma, a.lemmaReading ?? ""];
  const full = !recognize
    ? [a.form, a.reading ?? ""]
    : a.gloss.main
      ? [a.gloss.main, ...a.gloss.all]
      : [a.lemma, a.lemmaReading ?? "", ...meanings];
  const accepted = full.filter(Boolean);
  const inputs = [a.typed, ...(recognize ? [] : [withoutPronoun(a.typed, pronouns) ?? ""])].filter(Boolean);
  const exact = (list: string[]) => list.find((x) => inputs.some((i) => normalizeAnswer(i) === normalizeAnswer(x)));
  const hit = exact(accepted);
  if (hit !== undefined && typed) return { verdict: "correct", expected: hit, distance: 0 };
  // Nur mit eigener Übersetzung der Form lässt sich beim Erkennen die Grundbedeutung davon unterscheiden.
  if (typed && (!recognize || a.gloss.main) && exact([...base, ...(recognize ? meanings : [])].filter(Boolean)) !== undefined) return { verdict: "base" };
  // Ohne Pronomen zählt die Übersetzung auch („komme“); angezeigt wird weiter die volle Lösung.
  const shown = new Map<string, string>(accepted.map((x) => [x, x]));
  if (recognize && a.gloss.main)
    for (const x of accepted) {
      const bare = withoutPronoun(x, pronouns);
      if (bare && !shown.has(bare)) shown.set(bare, x);
    }
  let best: Judgement = { verdict: "wrong", expected: accepted[0] ?? "", distance: Number.POSITIVE_INFINITY };
  for (const input of inputs) {
    const result = judgeAnswer([...shown.keys()], input);
    if (result.verdict !== "wrong" && result.distance < best.distance) best = { ...result, expected: shown.get(result.expected) ?? result.expected };
  }
  return best;
}
