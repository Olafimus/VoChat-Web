import { lemmaKey } from "@vochat/shared";
import type { CardRow, Collections, ReviewRow } from "../local/collections";
import type { Touched } from "../local/localStore";
import { readLearning, scheduleFor } from "./learning";

/**
 * Nach dem Abgleich den Lernstand vereinheitlichen. Antworten werden einzeln übertragen und gehen nie verloren; der Stand einer
 * Karte ergibt sich aus allen zusammen. Wurde auf zwei Geräten gelernt, wird er hier aus der gemeinsamen Historie neu berechnet.
 * Alle Geräte rechnen gleich und kommen deshalb zum selben Ergebnis.
 */
export function reconcile(collections: Collections, touched: Touched): void {
  const { cards: cardIds, reviews: reviewIds, merged } = touched;
  if (cardIds.size === 0 && reviewIds.size === 0) return;
  const cards = collections.cards.toArray as CardRow[];
  const reviews = collections.reviews.toArray as ReviewRow[];
  const byId = new Map(cards.map((c) => [c.id, c]));
  const check = new Set(cardIds);

  // Dasselbe Wort auf zwei Geräten hinzugefügt: Die ältere Karte bleibt und übernimmt Eigenes und Antworten der anderen.
  const wordKey = (c: CardRow) => `${c.lang}\u0001${lemmaKey(c.lemma)}\u0001${c.lexemeId ?? lemmaKey(c.gloss ?? "")}`;
  const changed = new Set([...cardIds].flatMap((id) => (byId.get(id)?.deleted === false ? [wordKey(byId.get(id)!)] : [])));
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
    const first = (values: (number | null | undefined)[]) => values.filter((v): v is number => v != null).sort((a, b) => a - b)[0] ?? null;
    const unique = <T,>(list: T[]) => [...new Map(list.map((x) => [JSON.stringify(x), x])).values()];
    collections.cards.update(keep.id, (d) => {
      Object.assign(d, {
        note: unique(group.map((c) => c.note).filter(Boolean)).join("\n").slice(0, 2000),
        glosses: unique(group.flatMap((c) => c.glosses ?? [])).slice(0, 20),
        examples: unique(group.flatMap((c) => c.examples ?? [])).slice(0, 20),
        starred: group.some((c) => c.starred),
        pinned: group.some((c) => c.pinned),
        introducedAt: first(group.map((c) => c.introducedAt)),
        updatedAt: Date.now(),
      });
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
}
