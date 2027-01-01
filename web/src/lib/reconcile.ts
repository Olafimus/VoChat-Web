import { lemmaKey } from "@vochat/shared";
import type { CardRow, Collections, ReviewRow } from "../local/collections";
import type { Touched } from "../local/localStore";
import { readLearning, scheduleFor } from "./learning";
import { prefs } from "./prefs";

/** Gesetzt, sobald die vorhandenen Dubletten dieses Geräts einmal durchgesehen sind. */
const SWEPT_KEY = "vochat.reconcile.spelling";

const spelling = (c: { lang: string; lemma: string }) => `${c.lang}\u0001${lemmaKey(c.lemma)}`;
const firstOf = <T,>(values: (T | null | undefined)[]): T | null => values.find((v): v is T => v != null && v !== "") ?? null;
const unique = <T,>(list: T[]) => [...new Map(list.map((x) => [JSON.stringify(x), x])).values()];

/**
 * Was die verbleibende Karte von den anderen übernimmt: den am weitesten gelernten Stand (die Antworten rechnen ihn gleich
 * neu), Verknüpfung, Eigenes und alle Übersetzungen. `group` ist nach Alter sortiert, damit alle Geräte gleich wählen.
 */
function mergedFields(group: CardRow[]): Partial<CardRow> {
  const keep = group[0]!;
  const advanced = group.reduce((a, c) => (c.reps > a.reps || (c.reps === a.reps && (c.lastReviewAt ?? 0) > (a.lastReviewAt ?? 0)) ? c : a));
  const { status, ease, intervalDays, dueAt, reps, lapses, stability, difficulty, lastReviewAt, resetAt } = advanced;
  const out: Partial<CardRow> = advanced === keep ? {} : { status, ease, intervalDays, dueAt, reps, lapses, stability, difficulty, lastReviewAt, resetAt };

  const custom = new Set(keep.custom ?? []);
  const values = { lemma: keep.lemma, gloss: keep.gloss, pronunciation: keep.pronunciation, cefr: keep.cefr };
  let glossLang = keep.glossLang;
  for (const field of ["lemma", "gloss", "pronunciation", "cefr"] as const) {
    if (custom.has(field)) continue;
    // Selbst Eingetragenes geht vor; sonst werden nur leere Felder gefüllt.
    const source = group.find((c) => c.custom?.includes(field) && c[field]) ?? (values[field] ? undefined : group.find((c) => c[field]));
    if (!source) continue;
    Object.assign(values, { [field]: source[field] });
    if (field === "gloss") glossLang = source.glossLang;
    if (source.custom?.includes(field)) custom.add(field);
  }
  const main = lemmaKey(values.gloss ?? "");
  const glosses = group.flatMap((c) => [...(c.gloss && (!c.lexemeId || c.custom?.includes("gloss")) ? [c.gloss] : []), ...(c.glosses ?? [])]);

  return Object.assign(out, values, {
    glossLang,
    custom: [...custom],
    lexemeId: firstOf(group.map((c) => c.lexemeId)),
    note: unique(group.map((c) => c.note).filter(Boolean)).join("\n").slice(0, 2000),
    glosses: [...new Map(glosses.filter((g) => lemmaKey(g) !== main).map((g) => [lemmaKey(g), g])).values()].slice(0, 20),
    examples: unique(group.flatMap((c) => c.examples ?? [])).slice(0, 20),
    starred: group.some((c) => c.starred),
    pinned: group.some((c) => c.pinned),
    ignored: group.every((c) => c.ignored),
    introducedAt: group.map((c) => c.introducedAt).filter((v): v is number => v != null).sort((a, b) => a - b)[0] ?? null,
    retention: firstOf(group.map((c) => c.retention)),
    rank: firstOf(group.map((c) => c.rank)),
    origin: firstOf(group.map((c) => c.origin)),
  });
}

/**
 * Nach dem Abgleich den Lernstand vereinheitlichen. Antworten werden einzeln übertragen und gehen nie verloren; der Stand einer
 * Karte ergibt sich aus allen zusammen. Wurde auf zwei Geräten gelernt, wird er hier aus der gemeinsamen Historie neu berechnet.
 * Alle Geräte rechnen gleich und kommen deshalb zum selben Ergebnis.
 */
export function reconcile(collections: Collections, touched: Touched): void {
  const { cards: cardIds, reviews: reviewIds, merged } = touched;
  // Einmalig nach einem vollständigen Abgleich auch alle schon vorhandenen Karten prüfen.
  const sweep = !prefs.get(SWEPT_KEY);
  if (!sweep && cardIds.size === 0 && reviewIds.size === 0) return;
  // Ohne laufende Abfrage wären die Collections noch leer.
  collections.cards.startSyncImmediate();
  collections.reviews.startSyncImmediate();
  const cards = collections.cards.toArray as CardRow[];
  const reviews = collections.reviews.toArray as ReviewRow[];
  const byId = new Map(cards.map((c) => [c.id, c]));
  const check = new Set(cardIds);

  // Dasselbe Wort doppelt (auf zwei Geräten hinzugefügt, oder einmal ohne Wörterbuch-Verknüpfung): Die ältere Karte bleibt und
  // übernimmt Eigenes und Antworten der anderen. Eine unverknüpfte Karte gehört zur verknüpften gleicher Schreibung, wenn es
  // genau eine gibt; sonst könnten es verschiedene Wörter sein.
  const links = new Map<string, Set<number>>();
  for (const c of cards) if (!c.deleted && c.lexemeId) links.set(spelling(c), (links.get(spelling(c)) ?? new Set()).add(c.lexemeId));
  const wordKey = (c: CardRow) => {
    const ids = links.get(spelling(c));
    const id = c.lexemeId ?? (ids?.size === 1 ? [...ids][0] : null);
    return `${spelling(c)}\u0001${id ? `#${id}` : `=${lemmaKey(c.gloss ?? "")}`}`;
  };
  const checked = sweep ? cards.map((c) => c.id) : [...cardIds];
  const changed = new Set(checked.flatMap((id) => (byId.get(id)?.deleted === false ? [wordKey(byId.get(id)!)] : [])));
  const same = new Map<string, CardRow[]>();
  for (const c of cards) {
    if (c.deleted) continue;
    const key = wordKey(c);
    if (changed.has(key)) same.set(key, [...(same.get(key) ?? []), c]);
  }
  const moved = new Map<string, string>();
  for (const group of same.values()) {
    if (group.length < 2) continue;
    const [keep, ...rest] = group.sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)) as [CardRow, ...CardRow[]];
    const fields = mergedFields(group);
    collections.cards.update(keep.id, (d) => {
      Object.assign(d, fields, { updatedAt: Date.now() });
    });
    for (const c of rest) {
      moved.set(c.id, keep.id);
      collections.cards.update(c.id, (d) => Object.assign(d, { deleted: true, updatedAt: Date.now() }));
    }
    check.add(keep.id);
    merged.add(keep.id);
  }

  // Antworten zu einer zusammengelegten Karte gehören zur verbliebenen, auch wenn sie erst später eintreffen.
  const live = new Map<string, CardRow>();
  for (const c of cards) if (!c.deleted && !moved.has(c.id)) live.set(`${c.lang}\u0001${lemmaKey(c.lemma)}`, c);
  for (const r of reviews) {
    let to = moved.get(r.cardId);
    if (!to && reviewIds.has(r.id) && byId.get(r.cardId)?.deleted) {
      const c = live.get(`${r.lang}\u0001${lemmaKey(r.lemma)}`);
      if (c && r.at >= c.createdAt) to = c.id;
    }
    if (to) {
      const cardId = to;
      collections.reviews.update(r.id, (d) => Object.assign(d, { cardId, updatedAt: Date.now() }));
      check.add(cardId);
    } else if (reviewIds.has(r.id)) check.add(r.cardId);
  }

  const history = new Map<string, ReviewRow[]>();
  for (const r of collections.reviews.toArray as ReviewRow[]) {
    if (!check.has(r.cardId)) continue;
    const list = history.get(r.cardId);
    if (list) list.push(r);
    else history.set(r.cardId, [r]);
  }
  const settings = readLearning();
  for (const [id, list] of history) {
    const card = collections.cards.get(id) as CardRow | undefined;
    if (!card || card.deleted) continue;
    const next = scheduleFor(card, list, settings);
    // Weniger Antworten als auf der Karte: Historie unvollständig, nichts zurückdrehen.
    if (next.reps > card.reps || (next.reps === card.reps && merged.has(id) && (next.stability !== card.stability || next.status !== card.status)))
      collections.cards.update(id, (d) => Object.assign(d, next, { updatedAt: Date.now() }));
  }
  if (sweep && cards.length > 0) prefs.set(SWEPT_KEY, "1");
}
