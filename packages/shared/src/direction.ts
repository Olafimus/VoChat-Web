/**
 * Abfragerichtung: Erkennen (Fremdwort → Bedeutung) oder Abrufen (Bedeutung → Fremdwort).
 *
 * Abrufen ist deutlich schwerer als Erkennen. Deshalb
 *  - wächst die Stabilität nach einer richtigen Erkennen-Antwort weniger (siehe `memory.ts`),
 *  - wählt „Auto“ je Karte die Richtung, die gerade am meisten bringt: neue und gerade vergessene
 *    Wörter erst erkennen, sobald das sitzt abrufen, danach die schwächere Richtung üben.
 */
import { t } from "./i18n.js";
import type { Grade } from "./memory.js";
import type { Mode } from "./review.js";

export type Direction = "recognize" | "produce";
export type DirectionPref = "auto" | Direction;

/** Richtung einer protokollierten Antwort; null bei „als bekannt markiert“. */
export function directionOf(mode: Mode | string | null | undefined): Direction | null {
  if (mode === "flip" || mode === "type_meaning") return "recognize";
  if (mode === "reverse" || mode === "type") return "produce";
  return null;
}

export interface DirectionReview {
  at: number;
  grade: Grade;
  mode?: Mode | string | null;
}

export interface DirectionStats {
  n: number;
  right: number;
  /** Ergebnis der letzten Antwort in dieser Richtung (null = noch nie). */
  lastRight: boolean | null;
  lastAt: number | null;
}

export function directionStats(history: DirectionReview[]): Record<Direction, DirectionStats> {
  const out: Record<Direction, DirectionStats> = {
    recognize: { n: 0, right: 0, lastRight: null, lastAt: null },
    produce: { n: 0, right: 0, lastRight: null, lastAt: null },
  };
  for (const r of [...history].sort((a, b) => a.at - b.at)) {
    const d = directionOf(r.mode);
    if (!d) continue;
    const s = out[d];
    const ok = r.grade !== "again";
    s.n++;
    if (ok) s.right++;
    s.lastRight = ok;
    s.lastAt = r.at;
  }
  return out;
}

/** Erfolgsquote mit leichter Glättung (zwei gedachte Antworten zu 50 %), damit 1 von 1 nicht 100 % ist. */
const rate = (s: DirectionStats) => (s.right + 1) / (s.n + 2);

/** Richtung für die nächste Abfrage einer Karte – mit lesbarem Grund. */
export function pickDirection(history: DirectionReview[], pref: DirectionPref): { direction: Direction; reason: string } {
  if (pref !== "auto") return { direction: pref, reason: t("fest eingestellt") };
  const s = directionStats(history);
  if (s.recognize.n + s.produce.n === 0) return { direction: "recognize", reason: t("neues Wort – erst erkennen") };
  if (s.recognize.lastRight === false) return { direction: "recognize", reason: t("zuletzt nicht erkannt – erst wieder erkennen") };
  if (s.produce.lastRight === false && s.recognize.lastRight) return { direction: "produce", reason: t("zuletzt nicht abgerufen – nochmal aktiv") };
  if (s.produce.right === 0 && s.recognize.right > 0) return { direction: "produce", reason: t("erkennst du schon – jetzt aktiv abrufen") };
  const rr = rate(s.recognize);
  const rp = rate(s.produce);
  if (Math.abs(rr - rp) >= 0.1) {
    return rr < rp
      ? { direction: "recognize", reason: t("Erkennen ist bei diesem Wort die schwächere Richtung") }
      : { direction: "produce", reason: t("Abrufen ist bei diesem Wort die schwächere Richtung") };
  }
  // Beide gleich gut: abwechseln, Abrufen leicht bevorzugt (bringt mehr).
  const last = (s.produce.lastAt ?? 0) >= (s.recognize.lastAt ?? 0) ? "produce" : "recognize";
  return last === "produce" && s.recognize.n * 2 < s.produce.n
    ? { direction: "recognize", reason: t("abwechseln – mal wieder erkennen") }
    : { direction: "produce", reason: t("aktiv abrufen festigt am stärksten") };
}
