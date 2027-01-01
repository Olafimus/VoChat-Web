import { SESSION_GAP_MS, type ActivityKind, type LearnSource } from "@vochat/shared";
import type { ActivityRow, Collections } from "../local/collections";
import type { FocusList } from "./focus";
import { newId } from "./ids";

/** Antwort außerhalb der Wörter (Formen, Zeichen, Grammatik) im Verlauf festhalten; nahe beieinander liegende zählen zu einer Runde. */
export function recordActivity(collections: Collections, kind: ActivityKind, lang: string, right: boolean): void {
  const now = Date.now();
  const open = (collections.activity.toArray as ActivityRow[])
    .filter((a) => !a.deleted && a.kind === kind && a.lang === lang && now - a.endedAt <= SESSION_GAP_MS)
    .sort((a, b) => b.endedAt - a.endedAt)[0];
  if (open)
    collections.activity.update(open.id, (d) => {
      if (right) d.right++;
      else d.wrong++;
      d.endedAt = Math.max(d.endedAt, now);
      d.updatedAt = now;
    });
  else void collections.activity.insert({ id: newId(), kind, lang, startedAt: now, endedAt: now, right: right ? 1 : 0, wrong: right ? 0 : 1, updatedAt: now, deleted: false });
}

/** Herkunft einer Antwort für den Verlauf: die gewählte Liste, sonst nichts. */
export const sourceOf = (focus: FocusList | null): LearnSource | null =>
  focus && /^\/(?!\/)/.test(focus.back) && focus.back.length <= 400 ? { title: focus.title.slice(0, 300), to: focus.back } : null;
