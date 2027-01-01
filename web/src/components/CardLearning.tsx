import { useLiveQuery } from "@tanstack/react-db";
import { DAY_MS, importance, replay, retrievability, targetRetention, wordStage, type Grade } from "@vochat/shared";
import { useSession } from "../session";
import { num, t, tn, translateMessage, uiLocale } from "../lib/i18n";
import type { CardRow, ReviewRow } from "../local/collections";
import { markKnown, resetProgress, setIgnored, setPinned, setRetention, setStarred } from "../lib/cards";
import { formatDays, historyOf, plannerSettings, toPlannerCard, useLearningSettings } from "../lib/learning";
import { IconPin, IconStar } from "./icons";
import { StageMark } from "./WordRow";

const GRADE_LABEL: Record<Grade, string> = { again: t("falsch"), hard: t("schwer"), good: t("gut"), easy: t("leicht") };
const QUALITY_LABEL = {
  start: t("erstes Lernen"),
  strong: t("starker Zuwachs"),
  solid: t("Zuwachs"),
  weak: t("kaum Zuwachs (zu kurz nach der letzten Antwort)"),
  lapse: t("vergessen"),
} as const;
/** Zahl mit fester Stellenzahl in der Schreibweise der Oberfläche. */
const fixed = (x: number, digits: number) => x.toLocaleString(uiLocale(), { minimumFractionDigits: digits, maximumFractionDigits: digits });
const pct = (x: number) => t("{n} %", { n: Math.round(x * 100) });
const date = (t: number) => new Date(t).toLocaleString(uiLocale(), { dateStyle: "short", timeStyle: "short" });

/**
 * Lernverlauf einer Karte – macht das Gedächtnismodell nachvollziehbar – plus eigene Entscheidungen
 * (kenne ich, ignorieren, vorziehen, öfter/seltener, zurücksetzen).
 */
export function CardLearning({ card }: { card: CardRow }) {
  const { collections } = useSession();
  const settings = useLearningSettings();
  const reviews = (useLiveQuery(() => collections.reviews).data ?? []) as ReviewRow[];
  const mine = reviews.filter((r) => r.cardId === card.id && !r.deleted).sort((a, b) => a.at - b.at);
  const history = historyOf(card, reviews);
  const r = replay(history);
  const now = Date.now();
  const target = targetRetention(card, settings.retention);
  const usual = targetRetention({ starred: card.starred }, settings.retention);
  const recall = r.state && r.lastReviewAt !== null ? retrievability((now - r.lastReviewAt) / DAY_MS, r.state.stability) : null;
  const imp = importance(toPlannerCard(card), plannerSettings(settings));
  const manualAt = new Set(mine.filter((x) => x.mode === "manual").map((x) => x.at));
  const ignoredBefore = mine.length - history.length;
  const reasons = imp.reasons.length ? imp.reasons.map(translateMessage).join(" · ") : t("Standard");

  return (
    <section className="card-learning stack">
      <b>{t("Lernstand")}</b>
      <StageMark stage={wordStage(card)} listed inline />
      {card.ignored && <div className="warn-box small">{t("Ignoriert – wird nicht abgefragt.")}</div>}
      {!r.state ? (
        <div className="small">
          {wordStage(card) === "met"
            ? t("Kennengelernt, aber noch nicht gelernt. Priorität für neue Wörter: {reasons}.", { reasons })
            : t("Noch nicht gelernt. Priorität für neue Wörter: {reasons}.", { reasons })}
        </div>
      ) : (
        <div className="learn-facts small">
          <span>
            {t("Erinnerung jetzt")} <b>{pct(recall!)}</b>
          </span>
          <span>
            {t("Stabilität")} <b>{formatDays(r.state.stability)}</b>
            <span className="muted"> {t("(nach dieser Zeit sitzt es noch zu {n} %)", { n: 90 })}</span>
          </span>
          <span>
            {t("Schwierigkeit")} <b>{fixed(r.state.difficulty, 1)}</b>/{num(10)}
          </span>
          <span>
            {t("Nächste Wiederholung")}{" "}
            <b>{card.dueAt <= now ? t("jetzt fällig") : t("in {time} ({date})", { time: formatDays((card.dueAt - now) / DAY_MS), date: date(card.dueAt) })}</b>
            <span className="muted"> {t("– dann liegt die Erinnerung bei etwa {value}", { value: pct(target) })}</span>
          </span>
          <span>
            {t("{reps} Antworten · {lapses}× vergessen", { reps: r.reps, lapses: r.lapses })}
          </span>
        </div>
      )}

      {r.steps.length > 0 && (
        <details>
          <summary className="small">{t("Verlauf ({n})", { n: r.steps.length })}</summary>
          <div className="table-scroll">
            <table className="history-table small">
              <thead>
                <tr><th>{t("Wann")}</th><th>{t("Pause")}</th><th>{t("Erinnerung vorher")}</th><th>{t("Antwort")}</th><th>{t("Wirkung")}</th></tr>
              </thead>
              <tbody>
                {r.steps.map((s) => (
                  <tr key={s.at} className={`q-${s.quality}`}>
                    <td>{date(s.at)}</td>
                    <td>{s.elapsedDays === null ? "–" : formatDays(s.elapsedDays)}</td>
                    <td>{s.recall === null ? "–" : pct(s.recall)}</td>
                    <td>{manualAt.has(s.at) ? t("„kenne ich“") : GRADE_LABEL[s.grade]}</td>
                    <td>
                      {s.stabilityBefore === null ? formatDays(s.stabilityAfter) : <>{formatDays(s.stabilityBefore)} <span className="flip-rtl">→</span> {formatDays(s.stabilityAfter)}</>}
                      {s.gain !== null && ` (×${fixed(s.gain, 2)})`} · {QUALITY_LABEL[s.quality]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {ignoredBefore > 0 && <div className="muted small">{tn(ignoredBefore, "{n} Antworten vor dem Zurücksetzen zählen nicht mehr.", "{n} Antworten vor dem Zurücksetzen zählen nicht mehr.")}</div>}
          <div className="muted small">
            {t("Je länger die Pause (und je niedriger die Erinnerung vorher), desto mehr bringt eine richtige Antwort.")}
          </div>
        </details>
      )}

      {card.starred && <p className="muted small star-note">{t("Favorit: kommt öfter dran und gilt erst nach drei richtigen Antworten mit Abstand als gekonnt, zwei davon selbst abgerufen.")}</p>}
      <div className="row wrap">
        <button className="small-btn" aria-pressed={!!card.starred} onClick={() => setStarred(collections, card, !card.starred)}>
          <IconStar size={14} fill={card.starred ? "currentColor" : "none"} aria-hidden /> {card.starred ? t("Favorit entfernen") : t("Als Favorit merken")}
        </button>
        {!card.ignored ? (
          <button className="small-btn" onClick={() => setIgnored(collections, card, true)}>{t("Ignorieren")}</button>
        ) : (
          <button className="small-btn" onClick={() => setIgnored(collections, card, false)}>{t("Wieder lernen")}</button>
        )}
        <button className="small-btn" onClick={() => markKnown(collections, card)}>{t("Kenne ich schon")}</button>
        <button className="small-btn" aria-pressed={!!card.pinned} onClick={() => setPinned(collections, card, !card.pinned)}>
          <IconPin size={14} aria-hidden /> {card.pinned ? t("vorgezogen") : t("Als Nächstes lernen")}
        </button>
        <label className="inline small nowrap-label">
          {t("Wiederholen")}
          <select
            value={card.retention == null ? "" : String(card.retention)}
            onChange={(e) => setRetention(collections, card, e.target.value ? Number(e.target.value) : null)}
          >
            <option value="">{t("normal ({value})", { value: pct(usual) })}</option>
            <option value="0.95">{t("öfter ({n} %)", { n: 95 })}</option>
            <option value="0.8">{t("seltener ({n} %)", { n: 80 })}</option>
          </select>
        </label>
        {r.reps > 0 && (
          <button
            className="small-btn danger"
            onClick={() => {
              if (window.confirm(t("Lernstand zurücksetzen? Der Verlauf bleibt sichtbar, zählt aber nicht mehr."))) resetProgress(collections, card);
            }}
          >
            {t("Zurücksetzen")}
          </button>
        )}
      </div>
    </section>
  );
}
