/**
 * Lernplaner: Was ist jetzt dran – und warum?
 *
 * 1. Wiederlernen: zuletzt falsch beantwortete Karten (nach kurzer Pause in derselben Sitzung).
 * 2. Wiederholen: fällige Karten, sortiert nach aktueller Erinnerungswahrscheinlichkeit – was am
 *    ehesten vergessen ist, kommt zuerst, Favoriten davor. Fälligkeit = Erinnerung fällt unter die Zielquote.
 * 3. Neu: nach Wichtigkeit (Häufigkeit, passendes Niveau, Herkunft wie laufende Challenge oder
 *    eigener Scan, vom Nutzer vorgezogen) – begrenzt durch „neue Wörter pro Tag“ und gebremst,
 *    wenn sich Wiederholungen stauen.
 *
 * Neue Karten werden zwischen die Wiederholungen gemischt (jede vierte Position), damit Blöcke
 * abwechslungsreich bleiben. Die ausgewählte Portion mischt anschließend `shuffleSession`, damit man nicht die
 * Reihenfolge lernt; `buildPlan` selbst bleibt deterministisch. Jede Entscheidung trägt lesbare Gründe – keine Black Box.
 */
import { CEFR_LEVELS, type Cefr } from "./languages.js";
import { t, tn, uiLocale } from "./i18n.js";
import { DAY_MS, retrievability } from "./memory.js";
import { DEFAULT_RETENTION, targetRetention } from "./srs.js";

export interface PlannerCard {
  id: string;
  status: "new" | "learning" | "review" | "mastered";
  stability: number;
  dueAt: number;
  lastReviewAt: number | null;
  createdAt: number;
  lapses: number;
  ignored?: boolean;
  pinned?: boolean;
  /** Favorit: kommt öfter und innerhalb des Plans früher dran. */
  starred?: boolean;
  retention?: number | null;
  rank?: number | null;
  cefr?: string | null;
  origin?: string | null;
  /** Im Kennenlern-Modus vorgestellt, siehe `needsIntro`. */
  introducedAt?: number | null;
}

export interface PlannerSettings {
  /** Zielquote: Wahrscheinlichkeit, mit der ein Wort bei der Wiederholung noch sitzt (0,8–0,97). */
  retention: number;
  newPerDay: number;
  /** Ab so vielen fälligen Wiederholungen gibt es keine neuen Wörter mehr. */
  maxReviewsPerDay: number;
  targetCefr?: Cefr | null;
  /** Herkünfte mit Vorrang, z. B. laufende Challenges ("challenge:<id>"). */
  activeOrigins?: string[];
}

export const DEFAULT_PLANNER: PlannerSettings = { retention: DEFAULT_RETENTION, newPerDay: 10, maxReviewsPerDay: 150 };

export type PlanKind = "relearn" | "review" | "new";

export interface PlanItem {
  cardId: string;
  kind: PlanKind;
  /** Erinnerungswahrscheinlichkeit jetzt (null bei neuen Karten). */
  recallNow: number | null;
  score: number;
  reasons: string[];
}

export interface Plan {
  items: PlanItem[];
  relearn: number;
  due: number;
  newAvailable: number;
  newIntroducedToday: number;
  newAllowed: number;
  reviewsToday: number;
  /** Geschätzte Minuten für alle geplanten Karten. */
  minutes: number;
  /** Fällige Wiederholungen der nächsten 14 Tage (Index 0 = heute, inkl. Rückstand). */
  forecast: number[];
  notes: string[];
}

export interface PlannerReview {
  cardId: string;
  at: number;
  responseMs?: number | null;
  /** "manual" = „schon bekannt“, keine echte Abfrage. */
  mode?: string | null;
}

/** Noch nie gesehen: weder abgefragt noch im Kennenlern-Modus vorgestellt (und nicht ignoriert). */
export const needsIntro = (card: { lastReviewAt?: number | null; introducedAt?: number | null; ignored?: boolean }): boolean =>
  !card.lastReviewAt && !card.introducedAt && !card.ignored;

/** Versuche, eine Mischung ohne Nachbarn der ursprünglichen Reihenfolge zu finden. */
const SHUFFLE_ATTEMPTS = 50;
/** Ab so vielen Karten einer Art darf keine ihren ursprünglichen Nachfolger direkt hinter sich haben. */
const SEPARATE_FROM = 4;

/**
 * Ausgewählte Lernportion mischen: Das Muster der Arten (festigen/wiederholen/neu je Position) bleibt, innerhalb
 * jeder Art wird gemischt. Was vorher nacheinander kam (1, 2, 3 …), steht danach nicht direkt hintereinander.
 */
export function shuffleSession<T extends { cardId: string; kind: PlanKind }>(items: T[], random: () => number = Math.random): T[] {
  const groups = new Map<PlanKind, number[]>();
  items.forEach((item, i) => {
    const group = groups.get(item.kind);
    if (group) group.push(i);
    else groups.set(item.kind, [i]);
  });
  const successor = new Map<number, number>();
  for (const group of groups.values()) {
    if (group.length >= SEPARATE_FROM) for (let i = 1; i < group.length; i++) successor.set(group[i - 1]!, group[i]!);
  }
  let best: number[] = [];
  let bestBad = Number.POSITIVE_INFINITY;
  for (let attempt = 0; attempt < SHUFFLE_ATTEMPTS && bestBad > 0; attempt++) {
    const pools = new Map<PlanKind, number[]>();
    for (const [kind, group] of groups) {
      const pool = [...group];
      for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(random() * (i + 1));
        [pool[i], pool[j]] = [pool[j]!, pool[i]!];
      }
      pools.set(kind, pool);
    }
    const order = items.map((item) => pools.get(item.kind)!.shift()!);
    const bad = order.filter((from, i) => successor.has(from) && successor.get(from) === order[i + 1]).length;
    if (bad < bestBad) {
      best = order;
      bestBad = bad;
    }
  }
  return best.map((i) => items[i]!);
}

const LOG_MAX_RANK = Math.log10(50_000);

/** Wichtigkeit einer neuen Karte (≈0–2) mit Begründung. */
export function importance(card: PlannerCard, settings: PlannerSettings): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  if (card.pinned) {
    score += 2;
    reasons.push(t("von dir vorgezogen"));
  }
  if (card.starred) {
    score += 1;
    reasons.push(t("dein Favorit"));
  }
  if (card.rank) {
    const f = Math.max(0, 1 - Math.log10(card.rank) / LOG_MAX_RANK);
    score += f;
    // Ein Rang ist eine Nummer: ohne Tausendertrennung.
    const rank = { rank: new Intl.NumberFormat(uiLocale(), { useGrouping: false }).format(card.rank) };
    reasons.push(card.rank <= 1000 ? t("Häufigkeitsrang {rank} (Grundwortschatz)", rank) : t("Häufigkeitsrang {rank}", rank));
  } else score += 0.3;
  const target = settings.targetCefr ? CEFR_LEVELS.indexOf(settings.targetCefr) : -1;
  const level = card.cefr ? CEFR_LEVELS.indexOf(card.cefr as Cefr) : -1;
  if (target >= 0 && level >= 0) {
    if (level <= target) {
      score += 0.3;
      reasons.push(t("Niveau {level} passt zu deinem Ziel {target}", { level: card.cefr!, target: settings.targetCefr! }));
    } else if (level >= target + 2) {
      score -= 0.3;
      reasons.push(t("Niveau {level} liegt deutlich über deinem Ziel", { level: card.cefr! }));
    }
  } else if (level >= 0 && level <= 1) {
    score += 0.15;
    reasons.push(t("Niveau {level}", { level: card.cefr! }));
  }
  const origin = card.origin ?? "";
  if (origin && settings.activeOrigins?.includes(origin)) {
    score += 0.5;
    reasons.push(t("Teil einer laufenden Challenge"));
  } else if (origin.startsWith("collection:")) {
    score += 0.2;
    reasons.push(t("aus einer deiner Sammlungen"));
  } else if (origin === "scan" || origin === "chat" || origin === "manual") {
    score += 0.15;
    reasons.push(origin === "scan" ? t("selbst in einem Text gefunden") : t("selbst hinzugefügt"));
  }
  return { score, reasons };
}

export function buildPlan(
  cards: PlannerCard[],
  reviews: PlannerReview[],
  settings: PlannerSettings,
  now: number,
  startOfToday: number,
): Plan {
  const active = cards.filter((c) => !c.ignored);
  const notes: string[] = [];

  // Heute bereits eingeführte neue Karten und Wiederholungen
  const firstReview = new Map<string, PlannerReview>();
  let reviewsToday = 0;
  const times: number[] = [];
  for (const r of reviews) {
    const prev = firstReview.get(r.cardId);
    if (prev === undefined || r.at < prev.at) firstReview.set(r.cardId, r);
    if (r.at >= startOfToday) reviewsToday++;
    if (r.responseMs && r.responseMs < 120_000) times.push(r.responseMs);
  }
  // „Schon bekannt“ (erste Antwort manuell) verbraucht das Tageslimit nicht.
  const newIntroducedToday = [...firstReview.values()].filter((r) => r.at >= startOfToday && r.mode !== "manual").length;

  const relearn: PlanItem[] = [];
  const due: PlanItem[] = [];
  const fresh: PlanItem[] = [];
  const forecast = Array.from({ length: 14 }, () => 0);
  const introduced = new Set<string>();

  for (const c of active) {
    if (c.status === "new" || c.lastReviewAt === null) {
      const imp = importance(c, settings);
      if (c.introducedAt) {
        introduced.add(c.id);
        imp.reasons.unshift(t("schon kennengelernt – jetzt zum ersten Mal abfragen"));
      }
      fresh.push({ cardId: c.id, kind: "new", recallNow: null, score: imp.score - c.createdAt / 1e15, reasons: imp.reasons });
      continue;
    }
    const bucket = Math.max(0, Math.floor((c.dueAt - startOfToday) / DAY_MS));
    if (bucket < 14) forecast[bucket]++;
    if (c.dueAt > now) continue;
    const target = targetRetention(c, settings.retention);
    const recall = retrievability((now - c.lastReviewAt) / DAY_MS, c.stability);
    if (c.status === "learning" && c.stability < 1 && now - c.lastReviewAt < DAY_MS) {
      relearn.push({
        cardId: c.id,
        kind: "relearn",
        recallNow: recall,
        score: 10 - recall,
        reasons: [t("zuletzt falsch oder noch frisch – kurz danach festigen")],
      });
      continue;
    }
    const overdueDays = (now - c.dueAt) / DAY_MS;
    const reasons = [t("Erinnerung jetzt ≈ {recall} % (Ziel {target} %)", { recall: Math.round(recall * 100), target: Math.round(target * 100) })];
    if (overdueDays >= 1) reasons.push(tn(Math.floor(overdueDays), "fällig seit {n} Tag", "fällig seit {n} Tagen"));
    if (c.lapses >= 3) reasons.push(t("{n}× vergessen – braucht Aufmerksamkeit", { n: c.lapses }));
    if (c.pinned) reasons.push(t("von dir vorgezogen"));
    if (c.starred) reasons.push(t("dein Favorit"));
    if (c.retention && c.retention > settings.retention) reasons.push(t("du willst dieses Wort öfter üben"));
    due.push({ cardId: c.id, kind: "review", recallNow: recall, score: (c.pinned ? 2 : 0) + (c.starred ? 1 : 0) + (target - recall), reasons });
  }

  relearn.sort((a, b) => b.score - a.score);
  due.sort((a, b) => b.score - a.score);
  // Schon Vorgestelltes zuerst, danach nach Wichtigkeit.
  fresh.sort((a, b) => Number(introduced.has(b.cardId)) - Number(introduced.has(a.cardId)) || b.score - a.score);

  // Neue Wörter: Tageslimit, gebremst bei Rückstand
  let newAllowed = Math.max(0, settings.newPerDay - newIntroducedToday);
  const backlog = due.length + relearn.length;
  const half = settings.maxReviewsPerDay / 2;
  if (backlog >= settings.maxReviewsPerDay) {
    if (newAllowed > 0) notes.push(t("{n} Wiederholungen offen – heute keine neuen Wörter, erst den Rückstand abbauen.", { n: backlog }));
    newAllowed = 0;
  } else if (backlog > half && newAllowed > 0) {
    const reduced = Math.round(newAllowed * (1 - (backlog - half) / half));
    if (reduced < newAllowed) notes.push(t("Viele Wiederholungen offen – neue Wörter heute auf {n} reduziert.", { n: reduced }));
    newAllowed = reduced;
  }
  if (newIntroducedToday >= settings.newPerDay && fresh.length > 0) notes.push(t("Tageslimit von {n} neuen Wörtern erreicht.", { n: settings.newPerDay }));
  const pinnedIds = new Set(active.filter((c) => c.pinned).map((c) => c.id));
  const pinnedNew = fresh.filter((f) => pinnedIds.has(f.cardId));
  const chosenNew = [...pinnedNew, ...fresh.filter((f) => !pinnedNew.includes(f)).slice(0, Math.max(0, newAllowed - pinnedNew.length))];

  // Mischen: Wiederlernen zuerst, dann Wiederholungen mit jeder vierten Position neu
  const items: PlanItem[] = [...relearn];
  let ni = 0;
  for (let i = 0; i < due.length; i++) {
    if (i > 0 && i % 3 === 0 && ni < chosenNew.length) items.push(chosenNew[ni++]);
    items.push(due[i]);
  }
  while (ni < chosenNew.length) items.push(chosenNew[ni++]);

  const avgSec = times.length >= 10 ? times.reduce((a, b) => a + b, 0) / times.length / 1000 : 8;
  const minutes = Math.ceil(((relearn.length + due.length) * avgSec + chosenNew.length * avgSec * 2.5) / 60);

  return {
    items,
    relearn: relearn.length,
    due: due.length,
    newAvailable: fresh.length,
    newIntroducedToday,
    newAllowed: chosenNew.length,
    reviewsToday,
    minutes,
    forecast,
    notes,
  };
}
