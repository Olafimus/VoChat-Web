import { applyPractice, practiceId, type PracticeRow } from "@vochat/shared";
import { describe, expect, it } from "vitest";
import { pullChanges, pushOps } from "../src/sync.js";
import { testDb } from "./helpers.js";

// Quelltext der Web-App (ohne Browser lauffähig); über eine Variable, weil dort andere Importregeln gelten als im Backend
const source = "../../web/src/local/localStore.ts";
type Row = { id: string } & Record<string, unknown>;
interface Store {
  pendingCount: number;
  cursorFor(id: string): number;
  setCursor(id: string, value: number): void;
  applyRemote(entity: string, row: unknown): void;
  upsertLocal(entity: string, row: unknown): void;
  pendingBatch(limit: number): { entity: string; row: unknown }[];
  markSent(batch: unknown[]): Promise<void>;
  acknowledge(batch: unknown[]): void;
  all(entity: string): Row[];
}
const { LocalStore } = (await import(/* @vite-ignore */ new URL(source, import.meta.url).href)) as { LocalStore: new (kv: null) => Store };

/** Drei Geräte eines Kontos lernen in zufälliger Folge, mal mit und mal ohne Netz. */
describe.each([{ dropped: false }, { dropped: true }])("devices that learned offline (confirmations lost: $dropped)", ({ dropped }) => it("end up in the same state without losing anything", async () => {
  const db = await testDb();
  await db.run("INSERT INTO users (id, email, password_hash, name, native_lang, created_at) VALUES ('u', 'u@example.com', 'x', 'U', 'de', 0)");
  let seed = 7;
  const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648), seed / 2147483648);
  const pick = (n: number) => Math.floor(random() * n);
  let now = 1_800_000_000_000;

  const devices = [0, -90_000, 45_000].map((skew) => ({ store: new LocalStore(null), skew })); // Uhren gehen verschieden
  type Device = (typeof devices)[number];
  const pull = async ({ store }: Device) => {
    for (let more = true; more; ) {
      const page = await pullChanges(db, "u", store.cursorFor("u"), 7);
      for (const c of page.changes) store.applyRemote(c.entity, c.row as never);
      store.setCursor("u", page.cursor);
      more = page.hasMore;
    }
  };
  const sync = async (d: Device, lost = false) => {
    await pull(d);
    for (let batch = d.store.pendingBatch(5); batch.length; batch = d.store.pendingBatch(5)) {
      await d.store.markSent(batch);
      const r = await pushOps(db, "u", batch.map(({ entity, row }: { entity: string; row: unknown }) => ({ entity, row })));
      expect(r.rejected).toEqual([]);
      if (lost) return; // angekommen, aber die Antwort nicht
      d.store.acknowledge(batch);
    }
    await pull(d);
  };
  const find = (d: Device, entity: "cards" | "practice", id: string) => d.store.all(entity).find((r: { id: string }) => r.id === id);

  const card = (i: number) => ({
    id: `card-000${i}`, lang: "fa", lemma: `w${i}`, lexemeId: i, gloss: "x", note: "", glosses: [], examples: [], custom: [], cefr: null, status: "new", ease: 2.5, intervalDays: 0,
    dueAt: 0, reps: 0, lapses: 0, stability: 0, difficulty: 5, lastReviewAt: null, starred: false, createdAt: 1, updatedAt: 1, deleted: false,
  });
  for (let i = 0; i < 4; i++) devices[0]!.store.upsertLocal("cards", card(i) as never);
  for (const d of devices) await sync(d);

  let reviews = 0;
  const right = [0, 0, 0];
  for (let step = 0; step < 600; step++) {
    now += 1000 + pick(60_000);
    const d = devices[pick(3)]!;
    const at = now + d.skew;
    const action = pick(10);
    if (action < 4) {
      const c = find(d, "cards", `card-000${pick(4)}`)!;
      d.store.upsertLocal("reviews", { id: `review-${String(reviews++).padStart(4, "0")}`, cardId: c.id, lang: "fa", lemma: String(c.lemma), outcome: "right", mode: "type", typed: null, at, updatedAt: at, deleted: false });
      d.store.upsertLocal("cards", { ...c, reps: Number(c.reps) + 1, lastReviewAt: at, updatedAt: at });
    } else if (action < 7) {
      const k = pick(3);
      right[k]!++;
      d.store.upsertLocal("practice", applyPractice(find(d, "practice", practiceId("fa", "lesson", `nomen-${k}`)) as PracticeRow | undefined, "fa", "lesson", `nomen-${k}`, true, at) as never);
    } else await sync(d, dropped && action === 7);
  }
  for (const d of [...devices, ...devices]) await sync(d);
  const fresh = { store: new LocalStore(null), skew: 0 }; // neues Gerät
  await sync(fresh);

  const state = (d: Device) => (["cards", "reviews", "practice"] as const).map((e) => d.store.all(e).sort((a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : 1)));
  for (const d of devices) {
    expect(d.store.pendingCount).toBe(0);
    expect(state(d)).toEqual(state(fresh));
  }
  expect(fresh.store.all("reviews").length).toBe(reviews);
  const counted = [0, 1, 2].map((k) => Number(find(fresh, "practice", practiceId("fa", "lesson", `nomen-${k}`))?.right));
  // Bekannte Grenze: Reißt die Bestätigung ab und ändert zugleich ein anderes Gerät die Zeile, zählt die Statistik etwas zu viel, nie zu wenig.
  if (dropped) counted.forEach((n, k) => expect(n).toBeGreaterThanOrEqual(right[k]!));
  else expect(counted).toEqual(right);
}, 60_000));
