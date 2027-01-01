import { answerVariants, lemmaKey, newSchedule, normalizeAnswer, STAGE_ORDER, wordRefKey, wordStage, type Grade, type LangCode, type LearnSource, type LexemeSummary, type Mode, type Cefr } from "@vochat/shared";
import type { ReviewRow } from "../local/collections";
import { readLearning, scheduleFor } from "./learning";
import type { Collections, CardRow } from "../local/collections";
import { newId } from "./ids";
import { dropTodo } from "./todos";

export interface NewCard {
  lang: LangCode;
  lemma: string;
  lexemeId: number | null;
  gloss: string | null;
  /** Sprache von `gloss`; null = unbekannt (gilt als Muttersprache). */
  glossLang?: string | null;
  pronunciation?: string | null;
  cefr: Cefr | null;
  /** Felder, die als eigene Werte gelten (nicht vom Wörterbuch überschrieben). */
  custom?: ("lemma" | "gloss" | "pronunciation" | "cefr")[];
  rank?: number | null;
  /** Herkunft: "chat", "scan", "manual", "challenge:<id>", "collection:<id>". */
  origin?: string | null;
  /** Gleich als Favorit anlegen. */
  starred?: boolean;
}

/** Legt eine Lernkarte an (lokal, sofort sichtbar) und liefert ihre ID. */
export function addCard(collections: Collections, input: NewCard): string {
  const now = Date.now();
  const schedule = newSchedule(now);
  const row: CardRow = {
    id: newId(),
    lang: input.lang,
    lemma: input.lemma,
    lexemeId: input.lexemeId,
    gloss: input.gloss,
    glossLang: input.glossLang ?? null,
    pronunciation: input.pronunciation ?? null,
    custom: input.custom ?? [],
    note: "",
    glosses: [],
    examples: [],
    cefr: input.cefr,
    status: schedule.status,
    ease: schedule.ease,
    intervalDays: schedule.intervalDays,
    dueAt: schedule.dueAt,
    reps: schedule.reps,
    lapses: schedule.lapses,
    stability: 0,
    difficulty: 5,
    lastReviewAt: null,
    ignored: false,
    retention: null,
    pinned: false,
    starred: input.starred ?? false,
    resetAt: null,
    introducedAt: null,
    rank: input.rank ?? null,
    origin: input.origin ?? null,
    createdAt: now,
    updatedAt: now,
    deleted: false,
  };
  void collections.cards.insert(row);
  dropTodo(collections, row.lang, row.lemma, row.lexemeId);
  return row.id;
}

/** Sprache der Bedeutung einer Karte: die gespeicherte, bei älteren Karten die Muttersprache. */
export const cardGlossLang = (card: Pick<CardRow, "glossLang">, native: string): string => card.glossLang ?? native;

/** Abweichende Bedeutungssprache zum Kennzeichnen (GlossLangTag); null, wenn sie der Muttersprache entspricht oder unbekannt ist. */
export const foreignGlossLang = (card: Pick<CardRow, "glossLang">, native: string): string | null =>
  card.glossLang && card.glossLang !== native ? card.glossLang : null;

/** Karte aus einem Wörterbuch-Eintrag; die Bedeutung behält ihre Sprache (Rückfall: Muttersprache des Nutzers). */
export function addCardFromLexeme(collections: Collections, lexeme: LexemeSummary, lang: LangCode, origin: string | null, native: LangCode, starred = false): string {
  return addCard(collections, {
    starred,
    rank: lexeme.frequencyRank,
    origin,
    lang,
    lemma: lexeme.lemma,
    lexemeId: lexeme.id,
    gloss: lexeme.gloss,
    glossLang: lexeme.glossLang ?? native,
    pronunciation: lexeme.romanization,
    cefr: (lexeme.cefr as Cefr | null) ?? null,
  });
}

/**
 * Eigenes Wort anlegen, das (noch) nicht aus dem Wörterbuch kommt. Selbst eingetragene Felder gelten
 * als eigene Werte. Die Verknüpfung mit dem Wörterbuch passiert später automatisch über die Schreibung.
 */
export function addOwnWord(
  collections: Collections,
  input: { lang: LangCode; lemma: string; gloss?: string | null; pronunciation?: string | null; origin?: string | null; native: LangCode },
): string {
  const gloss = input.gloss?.trim() || null;
  const pronunciation = input.pronunciation?.trim() || null;
  return addCard(collections, {
    lang: input.lang,
    lemma: input.lemma.trim(),
    lexemeId: null,
    gloss,
    glossLang: input.native, // selbst getippte Bedeutung: in der Muttersprache
    pronunciation,
    cefr: null,
    origin: input.origin ?? "manual",
    custom: [...(gloss ? (["gloss"] as const) : []), ...(pronunciation ? (["pronunciation"] as const) : [])],
  });
}

/** Alle Übersetzungen einer Karte: Hauptbedeutung zuerst, dann die weiteren – ohne Dubletten (gleicher Wortschlüssel). */
export const allGlosses = (card: Pick<CardRow, "gloss" | "glosses">): string[] => uniqueByKey([...(card.gloss ? [card.gloss] : []), ...(card.glosses ?? [])]);

/**
 * Bedeutungen fürs Abfragen: ohne Einträge, die nur die Übersetzung eines Beispielsatzes sind
 * (Altdaten wie را → „er hat das Auto verkauft“). Im Vordergrund steht das Wort, Sätze gehören in die Beispiele.
 */
export function learnGlosses(card: Pick<CardRow, "gloss" | "glosses" | "examples">): string[] {
  const sentences = new Set((card.examples ?? []).map((e) => e.translation?.trim().toLowerCase()).filter(Boolean));
  return allGlosses(card).filter((g) => !(sentences.has(g.trim().toLowerCase()) && g.trim().split(/\s+/).length >= 3));
}

/** Einträge mit gleichem Wortschlüssel („Haus“, „haus “) nur einmal, erste Schreibung gewinnt. */
export function uniqueByKey(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const v of values) {
    const text = v.trim();
    const k = lemmaKey(text);
    if (!text || seen.has(k)) continue;
    seen.add(k);
    out.push(text);
  }
  return out;
}

/** Durchsuchbarer Text einer Karte (Wort, alle Übersetzungen, Beispiele, Notiz) als Wortschlüssel. */
export const cardSearchKey = (c: CardRow): string =>
  lemmaKey([c.lemma, c.gloss ?? "", ...(c.glosses ?? []), ...(c.examples ?? []).flatMap((e) => [e.text, e.translation ?? ""]), c.note].join(" "));

/** Eigene Wörter zu einer Suche: genau dieses Wort zuerst, dann Wortanfang, dann alles andere (Bedeutung, Beispiel, Notiz). */
export function searchCards(cards: CardRow[], lang: string, query: string): CardRow[] {
  const q = lemmaKey(query);
  if (!q) return [];
  const quality = (c: CardRow) => {
    const word = lemmaKey(c.lemma);
    const meanings = [c.gloss ?? "", ...(c.glosses ?? [])].map(lemmaKey);
    if (word === q || meanings.includes(q)) return 0;
    if (word.startsWith(q)) return 1;
    return word.includes(q) || meanings.some((m) => m.startsWith(q)) ? 2 : 3;
  };
  return cards
    .filter((c) => !c.deleted && c.lang === lang && cardSearchKey(c).includes(q))
    .map((c) => ({ c, order: quality(c) }))
    .sort((a, b) => a.order - b.order || a.c.lemma.localeCompare(b.c.lemma, lang))
    .map((x) => x.c);
}

/** Karte zu einem Notiz-Verweis: zuerst über die ID, sonst über Sprache + Wortschlüssel. */
export function resolveCardLink(cards: CardRow[], link: { id: string; key?: string }): CardRow | undefined {
  const live = cards.filter((c) => !c.deleted);
  return live.find((c) => c.id === link.id) ?? (link.key ? live.find((c) => wordRefKey(c.lang, c.lemma) === link.key) : undefined);
}

export const hasCardFor = (cards: CardRow[], lexemeId: number): boolean =>
  cards.some((c) => !c.deleted && c.lexemeId === lexemeId);

/** Gibt es schon eine Karte zu diesem Wort? Über die Lexem-ID oder die normalisierte Schreibung. */
export const hasCardWord = (cards: CardRow[], lang: string, lemma: string, lexemeId?: number | null): boolean => {
  const k = lemmaKey(lemma);
  return cards.some((c) => !c.deleted && c.lang === lang && ((lexemeId && c.lexemeId === lexemeId) || lemmaKey(c.lemma) === k));
};

export type CardLookup = (lemma: string, lexemeId?: number | null) => CardRow | undefined;

/**
 * Karten einer Sprache zum schnellen Nachschlagen, über die Lexem-ID oder die normalisierte Schreibung. Gibt es ein Wort doppelt
 * (z. B. einmal ohne Wörterbuch-Verknüpfung), zählt die Karte, mit der schon gelernt wurde: Sonst gälte ein bekanntes Wort als neu.
 * `exact` für Wörterbuchlisten: Gleich geschriebene Einträge mit anderer Bedeutung sind eigene Wörter und einzeln lernbar.
 */
export function cardLookup(cards: readonly CardRow[], lang: string, exact = false): CardLookup {
  const byId = new Map<number, CardRow[]>();
  const byKey = new Map<string, CardRow[]>();
  const put = <K>(map: Map<K, CardRow[]>, key: K, card: CardRow) => {
    const list = map.get(key);
    if (list) list.push(card);
    else map.set(key, [card]);
  };
  for (const c of cards) {
    if (c.deleted || c.lang !== lang) continue;
    if (c.lexemeId) put(byId, c.lexemeId, c);
    put(byKey, lemmaKey(c.lemma), c);
  }
  /** Die am weitesten gelernte; bei Gleichstand die erste. */
  const best = (list: CardRow[]) => list.reduce<CardRow | undefined>((a, c) => (!a || STAGE_ORDER[wordStage(c)] > STAGE_ORDER[wordStage(a)] ? c : a), undefined);
  return (lemma, lexemeId) => {
    const spelled = byKey.get(lemmaKey(lemma)) ?? [];
    // Gleich geschriebene andere Wörter (eigene Lexem-ID) zählen nur, wenn es zu diesem Eintrag keine Karte gibt.
    const same = lexemeId ? [...(byId.get(lexemeId) ?? []), ...spelled.filter((c) => !c.lexemeId)] : [];
    return best(same) ?? (exact && lexemeId ? undefined : best(spelled));
  };
}

/** Die Karte zu einem einzelnen Wort; für viele Wörter `cardLookup` nehmen. */
export const findCard = (cards: readonly CardRow[], lang: string, lemma: string, lexemeId?: number | null, exact = false): CardRow | undefined => cardLookup(cards, lang, exact)(lemma, lexemeId);

/** Kennengelernt: zählt nicht als Lernantwort, ab jetzt wird das Wort abgefragt. */
export function markIntroduced(collections: Collections, card: Pick<CardRow, "id">): void {
  const now = Date.now();
  collections.cards.update(card.id, (d) => {
    d.introducedAt ??= now; // der erste Zeitpunkt bleibt
    d.updatedAt = now;
  });
}

export type EditableField = "lemma" | "gloss" | "pronunciation" | "cefr";

/**
 * Eigene Änderung an einer Karte. Geänderte Felder werden als „eigen“ markiert und beim
 * Abgleich mit dem Wörterbuch nicht überschrieben. Die Verknüpfung (lexemeId) bleibt bestehen.
 */
export function editCard(
  collections: Collections,
  card: CardRow,
  patch: Partial<Pick<CardRow, EditableField | "note" | "glosses" | "examples">>,
  native?: LangCode,
): void {
  const personal = ["note", "glosses", "examples"];
  const changed = (Object.keys(patch) as (keyof typeof patch)[]).filter((k) => !personal.includes(k) && patch[k] !== card[k]) as EditableField[];
  // Selbst getippte Bedeutungen: Hatte die Karte noch keine Bedeutungssprache, ist es die Muttersprache; sonst bleibt sie.
  const glossTouched = changed.includes("gloss") || (patch.glosses !== undefined && JSON.stringify(patch.glosses) !== JSON.stringify(card.glosses ?? []));
  collections.cards.update(card.id, (d) => {
    Object.assign(d, patch);
    if (native && glossTouched && !d.glossLang && (d.gloss || (d.glosses ?? []).length > 0)) d.glossLang = native;
    d.custom = [...new Set([...(d.custom ?? []), ...changed])];
    d.updatedAt = Date.now();
  });
}

/** Höchstzahl weiterer Übersetzungen je Karte (wie im Schema). */
export const MAX_GLOSSES = 20;

/**
 * Getippte Antwort als weitere Übersetzung übernehmen. „glosses“ ist persönlich (kein „custom“-Feld).
 * Liefert „exists“ (gleichwertiger Eintrag vorhanden oder leer), „full“ (Höchstzahl erreicht) oder „added“.
 */
export function addGloss(collections: Collections, card: CardRow, text: string, native: LangCode): "added" | "exists" | "full" {
  const value = text.trim().slice(0, 200);
  const key = normalizeAnswer(value);
  if (!key) return "exists";
  const known = allGlosses(card).some((g) => normalizeAnswer(g) === key || answerVariants(g).some((v) => normalizeAnswer(v) === key));
  if (known) return "exists";
  const glosses = card.glosses ?? [];
  if (glosses.length >= MAX_GLOSSES) return "full";
  editCard(collections, card, { glosses: [...glosses, value] }, native);
  return "added";
}

/** Eigenen Wert verwerfen: Das Feld folgt wieder dem Wörterbuch (übernommen beim nächsten Abgleich). */
export function resetField(collections: Collections, card: CardRow, field: EditableField): void {
  collections.cards.update(card.id, (d) => {
    d.custom = (d.custom ?? []).filter((f) => f !== field);
    d.updatedAt = Date.now();
  });
}

/** Aktueller Stand der Karte; der übergebene kann älter sein (z. B. Favorit gesetzt, während die Antwort noch angezeigt wird). */
const fresh = (collections: Collections, card: CardRow): CardRow => (collections.cards.get(card.id) as CardRow | undefined) ?? card;

const allReviews = (collections: Collections) => collections.reviews.toArray as ReviewRow[];

/** Zeitplan einer Karte aus ihrer Historie neu berechnen und speichern. */
function reschedule(collections: Collections, card: CardRow, patch: Partial<CardRow> = {}): void {
  const merged = { ...card, ...patch } as CardRow;
  const next = scheduleFor(merged, allReviews(collections), readLearning());
  collections.cards.update(card.id, (d) => {
    Object.assign(d, patch, next, { updatedAt: Date.now() });
  });
}

/**
 * Antwort auswerten: protokolliert das Lernereignis (append-only) und berechnet den Zeitplan der Karte
 * aus ihrer gesamten Historie neu – mit dem zeitlichen Abstand jeder einzelnen Antwort.
 */
export function recordAnswer(
  collections: Collections,
  card: CardRow,
  args: { mode: Mode; grade: Grade; typed: string | null; responseMs?: number | null; list?: LearnSource | null },
): void {
  const now = Date.now();
  const review: ReviewRow = {
    id: newId(),
    cardId: card.id,
    lang: card.lang,
    lemma: card.lemma,
    outcome: args.grade === "again" ? "wrong" : "right",
    grade: args.grade,
    responseMs: args.responseMs == null ? null : Math.min(3_600_000, Math.max(0, Math.round(args.responseMs))),
    mode: args.mode,
    typed: args.typed,
    ...(args.list ? { list: args.list } : {}),
    at: now,
    updatedAt: now,
    deleted: false,
  };
  void collections.reviews.insert(review);
  const next = scheduleFor(fresh(collections, card), [...allReviews(collections).filter((r) => r.id !== review.id), review], readLearning());
  collections.cards.update(card.id, (d) => {
    Object.assign(d, next, { pinned: false, updatedAt: now });
  });
}

// ---- Eigene Entscheidungen (der Lernweg bleibt persönlich) -----------------

/** Wort ausblenden: wird nie geplant, bleibt aber in der Sammlung und in Statistiken sichtbar. */
export const setIgnored = (collections: Collections, card: CardRow, ignored: boolean) =>
  collections.cards.update(card.id, (d) => {
    d.ignored = ignored;
    d.updatedAt = Date.now();
  });

/** Im nächsten Lernblock zuerst. */
export const setPinned = (collections: Collections, card: CardRow, pinned: boolean) =>
  collections.cards.update(card.id, (d) => {
    d.pinned = pinned;
    d.updatedAt = Date.now();
  });

/**
 * Favorit setzen oder entfernen. Favoriten haben eine höhere Zielquote und strengere Maßstäbe, deshalb ändern sich Stand und
 * Termin sofort. Fehlt noch ein Teil der Historie (Sync läuft), bleibt der Stand bis zur nächsten Antwort stehen.
 */
export function setStarred(collections: Collections, card: CardRow, starred: boolean): void {
  const next = card.reps > 0 ? scheduleFor({ ...card, starred }, allReviews(collections), readLearning()) : null;
  collections.cards.update(card.id, (d) => {
    Object.assign(d, { starred }, next && next.reps >= card.reps ? next : {}, { updatedAt: Date.now() });
  });
}

/** Eigene Zielquote: 0,95 = öfter üben, 0,8 = seltener, null = Standard. Plant sofort neu. */
export const setRetention = (collections: Collections, card: CardRow, retention: number | null) =>
  reschedule(collections, card, { retention });

/** „Kenne ich schon“: zählt wie eine sichere Antwort (als manuell markiert, nicht als echte Abfrage). */
export function markKnown(collections: Collections, card: CardRow): void {
  const now = Date.now();
  const review: ReviewRow = {
    id: newId(),
    cardId: card.id,
    lang: card.lang,
    lemma: card.lemma,
    outcome: "right",
    grade: "easy",
    responseMs: null,
    mode: "manual",
    typed: null,
    at: now,
    updatedAt: now,
    deleted: false,
  };
  void collections.reviews.insert(review);
  const next = scheduleFor(fresh(collections, card), [...allReviews(collections).filter((r) => r.id !== review.id), review], readLearning());
  collections.cards.update(card.id, (d) => {
    Object.assign(d, next, { pinned: false, updatedAt: now });
    // Wer es kennt, hat es auch kennengelernt – sonst gälte es nach dem Zurücksetzen wieder als komplett neu.
    d.introducedAt ??= now;
  });
}

/** Fortschritt zurücksetzen: frühere Antworten bleiben im Verlauf, zählen aber nicht mehr. */
export const resetProgress = (collections: Collections, card: CardRow) => reschedule(collections, card, { resetAt: Date.now() + 1 });

/**
 * Einmalig nach dem Update: Karten ohne Modellwerte aus ihrer Historie berechnen.
 * Liefert die Anzahl aktualisierter Karten.
 */
export function migrateSchedules(collections: Collections, cards: CardRow[]): number {
  let n = 0;
  const reviews = allReviews(collections);
  const settings = readLearning();
  for (const card of cards) {
    if (card.deleted || (card.stability !== undefined && !(card.reps > 0 && !card.stability))) continue;
    // Historie (noch) nicht da, z. B. weil der Sync die Lernereignisse erst später liefert: nichts zurücksetzen.
    if (card.reps > 0 && !reviews.some((r) => r.cardId === card.id)) continue;
    const next = scheduleFor(card, reviews, settings);
    collections.cards.update(card.id, (d) => {
      Object.assign(d, next, { ignored: d.ignored ?? false, pinned: d.pinned ?? false, updatedAt: Date.now() });
    });
    n++;
  }
  return n;
}

/**
 * Karten, die nach älteren, lockereren Regeln schon als gekonnt gespeichert sind, neu einstufen (nur der Status;
 * Stabilität und Fälligkeit bleiben). Karten mit unvollständiger Historie (Sync läuft noch) bleiben unberührt.
 */
export function refreshStatuses(collections: Collections, cards: CardRow[]): number {
  const known = cards.filter((c) => !c.deleted && c.reps > 0 && !!c.stability && (c.status === "review" || c.status === "mastered"));
  if (known.length === 0) return 0;
  const byCard = new Map<string, ReviewRow[]>();
  for (const r of allReviews(collections)) {
    const list = byCard.get(r.cardId);
    if (list) list.push(r);
    else byCard.set(r.cardId, [r]);
  }
  const settings = readLearning();
  let n = 0;
  for (const card of known) {
    const next = scheduleFor(card, byCard.get(card.id) ?? [], settings);
    if (next.reps < card.reps || next.status === card.status) continue;
    collections.cards.update(card.id, (d) => {
      d.status = next.status;
      d.updatedAt = Date.now();
    });
    n++;
  }
  return n;
}

// ---- Korrekturen aus dem Wörterbuch ------------------------------------------

/**
 * Vorgeschlagene Korrektur übernehmen. `resetLearning`: Lernstand zurücksetzen (sinnvoll, wenn sich die
 * Bedeutung inhaltlich geändert hat – dann hat man bisher etwas anderes gelernt).
 */
export function acceptUpdate(collections: Collections, card: CardRow, opts: { resetLearning: boolean }): void {
  const fields = card.pendingUpdate?.fields ?? {};
  const patch: Partial<CardRow> = { pendingUpdate: null, ignoredUpdate: null };
  if (fields.gloss) {
    patch.gloss = fields.gloss.to;
    if (card.pendingUpdate?.glossLang) patch.glossLang = card.pendingUpdate.glossLang; // Bedeutung in neuer Sprache
  }
  if (fields.pronunciation) patch.pronunciation = fields.pronunciation.to;
  if (fields.cefr) patch.cefr = fields.cefr.to;
  if (opts.resetLearning) reschedule(collections, card, { ...patch, resetAt: Date.now() + 1 });
  else
    collections.cards.update(card.id, (d) => {
      Object.assign(d, patch, { updatedAt: Date.now() });
    });
}

/** Vorschlag ignorieren: bleibt beim eigenen Wert; derselbe Vorschlag kommt nicht wieder. */
export function ignoreUpdate(collections: Collections, card: CardRow, signature: string): void {
  collections.cards.update(card.id, (d) => {
    d.pendingUpdate = null;
    d.ignoredUpdate = signature;
    d.updatedAt = Date.now();
  });
}
