import type { SyncEntity } from "./schemas.js";

/**
 * Zusammenführen einer Zeile, die auf zwei Geräten verändert wurde, z. B. nach dem Lernen ohne Verbindung. Verglichen wird mit
 * dem letzten gemeinsamen Stand (`base`): Was nur eine Seite geändert hat, bleibt erhalten; bei demselben Feld gilt die
 * spätere Änderung. So löscht ein Stern am Laptop keine Antwort vom Handy und umgekehrt.
 */
export type SyncRow = { id: string; updatedAt: number; deleted: boolean } & Record<string, unknown>;

interface Rule {
  /** Felder, die nur gemeinsam stimmen. Haben beide Seiten sie geändert, gilt die mit dem größeren Wert in `by`. */
  groups?: { fields: string[]; by: string }[];
  /** Zähler: Zuwächse beider Seiten addieren. */
  sums?: string[];
  /** Bestwerte: der größere gilt. */
  max?: string[];
  /** Zeilen, deren ID sich aus dem Inhalt ergibt, können auf zwei Geräten unabhängig entstehen: gemeinsamer Stand ist dann leer. */
  empty?: Record<string, unknown>;
}

const RULES: Partial<Record<SyncEntity, Rule>> = {
  cards: { groups: [{ fields: ["status", "ease", "intervalDays", "dueAt", "reps", "lapses", "stability", "difficulty", "lastReviewAt"], by: "lastReviewAt" }] },
  glyphs: { sums: ["traces"], empty: { read: null, write: null, traces: 0 } },
  forms: { empty: { track: null } },
  activity: { sums: ["right", "wrong"], max: ["endedAt"] },
  practice: { groups: [{ fields: ["box", "lastAt"], by: "lastAt" }], sums: ["right", "wrong"], max: ["best"], empty: { best: null, right: 0, wrong: 0, box: 0, lastAt: null } },
};

const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const n = (v: unknown): number => (typeof v === "number" ? v : 0);

export function mergeRows<T extends SyncRow>(entity: SyncEntity, base: T | undefined, local: T, remote: T): T {
  const rule = RULES[entity] ?? {};
  const newer = local.updatedAt >= remote.updatedAt ? local : remote;
  if (!base && !rule.empty) return newer;
  const from: SyncRow = base ?? { ...remote, ...rule.empty };
  const out: SyncRow = { ...remote };
  const done = new Set(["id", "updatedAt"]);

  for (const { fields, by } of rule.groups ?? []) {
    const mine = fields.some((f) => !same(local[f], from[f]));
    const theirs = fields.some((f) => !same(remote[f], from[f]));
    const side = mine && theirs ? (n(local[by]) === n(remote[by]) ? newer : n(local[by]) > n(remote[by]) ? local : remote) : mine ? local : remote;
    for (const f of fields) {
      if (f in side) out[f] = side[f];
      done.add(f);
    }
  }
  for (const f of rule.sums ?? []) {
    out[f] = Math.max(0, n(local[f]) + n(remote[f]) - n(from[f]));
    done.add(f);
  }
  for (const f of rule.max ?? []) {
    out[f] = local[f] == null ? (remote[f] ?? null) : remote[f] == null ? local[f] : Math.max(n(local[f]), n(remote[f]));
    done.add(f);
  }
  for (const f of new Set([...Object.keys(local), ...Object.keys(remote)])) {
    if (done.has(f) || same(local[f], from[f])) continue;
    out[f] = same(remote[f], from[f]) ? local[f] : newer[f];
  }
  // Muss beim Server gewinnen, sobald etwas vom eigenen Stand übrig bleibt.
  const equal = Object.keys(out).every((f) => f === "updatedAt" || same(out[f], remote[f]));
  out.updatedAt = equal ? remote.updatedAt : Math.max(local.updatedAt, remote.updatedAt) + 1;
  return out as T;
}
