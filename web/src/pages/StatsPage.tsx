import { IconAlert, IconCards, IconCheck, IconShield, IconSparkles, IconStreak, IconTarget, IconTrend, IconVocab } from "../components/icons";
import type { ReactNode } from "react";
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { buildPlan, computeInsights, computeStats, hasGlyphLearning, type Cefr, type LearningStats } from "@vochat/shared";
import { AreaChart, BarChart, Heatmap, Meter } from "../components/charts";
import { AutoAdvanceSelect } from "../components/AutoAdvanceSelect";
import { useSession } from "../session";
import { useActiveLang } from "../lib/lang";
import { langName, num, t, tn, tx, uiLocale } from "../lib/i18n";
import type { CardRow, ReviewRow } from "../local/collections";
import {
  DEFAULT_LEARNING,
  formatDays,
  plannerSettings,
  startOfToday,
  toPlannerCard,
  toStatsCard,
  toStatsReview,
  useLearningSettings,
  writeLearning,
  type LearningSettings,
  answerMode,
  answerPatch,
  type AnswerMode,
} from "../lib/learning";

const pct = (x: number | null) => (x === null ? "–" : t("{n} %", { n: Math.round(x * 100) }));
/** Eine feste Nachkommastelle in der Schreibweise der Sprache. */
const dec = (x: number) => x.toLocaleString(uiLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const WEEKDAY = new Intl.DateTimeFormat(uiLocale(), { weekday: "short" });
const DAY = new Intl.DateTimeFormat(uiLocale(), { day: "numeric", month: "numeric" });

/** Statistik und Lern-Einstellungen – macht sichtbar, wie der Planer entscheidet. */
export function StatsPage() {
  const { collections, user } = useSession();
  const [lang, , learning] = useActiveLang();
  const settings = useLearningSettings();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const reviews = (useLiveQuery(() => collections.reviews).data ?? []) as ReviewRow[];

  const { stats, plan, insights } = useMemo(() => {
    const now = Date.now();
    const today = startOfToday(now);
    const langCards = cards.filter((c) => !c.deleted && c.lang === lang);
    const ids = new Set(langCards.map((c) => c.id));
    const langReviews = reviews.filter((r) => !r.deleted && ids.has(r.cardId));
    const targetCefr = (user.learnLangs.find((l) => l.lang === lang)?.targetCefr ?? null) as Cefr | null;
    return {
      stats: computeStats(langCards.map(toStatsCard), langReviews.map(toStatsReview), now, today),
      plan: buildPlan(langCards.map(toPlannerCard), langReviews, plannerSettings(settings, { targetCefr }), now, today),
      insights: computeInsights(
        langCards.map((c) => ({ ...toStatsCard(c), lemma: c.lemma, cefr: c.cefr, difficulty: c.difficulty, lapses: c.lapses })),
        langReviews.map(toStatsReview),
        today,
        (at) => new Date(at).getHours(),
        371,
      ),
    };
  }, [cards, reviews, lang, settings, user.learnLangs]);

  const update = (patch: Partial<LearningSettings>) => writeLearning({ ...settings, ...patch });
  const today = startOfToday();

  return (
    <div className="stack">
      <div className="row">
        <h1 style={{ margin: 0 }}>{t("Statistik")}{learning.length > 1 ? ` · ${langName(lang)}` : ""}</h1>
      </div>

      <div className="tiles">
        <Tile accent icon={<IconCards size={17} />} label={t("Heute dran")} value={num(plan.relearn + plan.due + plan.newAllowed)} hint={`${tn(plan.due + plan.relearn, "{n} Wiederholung", "{n} Wiederholungen")} · ${t("{n} neu", { n: plan.newAllowed })} · ≈ ${t("{n} Min.", { n: plan.minutes })}`} />
        <Tile tone="qt-lime" icon={<IconStreak size={17} />} label={t("Serie")} value={num(stats.streakDays)} hint={t("Tage in Folge gelernt")} />
        <Tile icon={<IconTarget size={17} />} label={t("Behaltensquote")} value={pct(stats.retention.rate)} hint={`${t("nach ≥ 1 Tag Pause")} · ${t("Ziel {value}", { value: pct(settings.retention) })} · ${t("{n} Antworten", { n: stats.retention.n })}`} />
        <Tile tone="qt-lime" icon={<IconCheck size={17} />} label={t("Heute")} value={num(stats.today.reviews)} hint={`${t("Antworten")} · ${t("{n} richtig", { n: stats.today.correct })} · ${t("{n} Min.", { n: stats.today.minutes })}`} />
      </div>
      {plan.notes.length > 0 && <div className="muted small">{plan.notes.join(" ")}</div>}
      <h2 className="section-title"><IconVocab size={20} aria-hidden /> {t("So steht es um deine Wörter")}</h2>
      <div className="tiles">
        <WordGroupTiles stats={stats} />
      </div>
      <IgnoredNote stats={stats} />
      <div className="row">
        <Link to="/learn" className="button primary">{t("Lernblock starten")}</Link>
        <Link to="/usage" className="button"><IconTrend size={16} aria-hidden /> {t("Wörter im Gebrauch")}</Link>
      </div>

      <section className="card stack">
        <div className="row">
          <h3>{t("Aktivität")}</h3>
          <span className="spacer" />
          <span className="muted small">{t("letzte Wochen")}</span>
        </div>
        <Heatmap days={insights.heatmap} />
      </section>

      <div className="stats-grid">
        <section className="card stack">
          <h3>{t("Wortschatz-Wachstum")}</h3>
          <p className="muted small">{t("Gelernte Wörter insgesamt (ab der ersten Antwort), letzte 90 Tage.")}</p>
          <AreaChart points={insights.growth} label={t("Gelernte Wörter")} unit={t("Wörter")} />
        </section>

        <section className="card stack">
          <h3>{t("Fällige Wiederholungen")}</h3>
          <p className="muted small">{t("Nächste 14 Tage – heute inklusive Rückstand.")}</p>
          <BarChart
            label={t("Fällige Wiederholungen je Tag")}
            data={plan.forecast.map((n, i) => {
              const day = today + i * 86_400_000;
              return { label: i === 0 ? t("heute") : WEEKDAY.format(day), value: n, tip: i === 0 ? t("Heute") : `${WEEKDAY.format(day)} ${DAY.format(day)}` };
            })}
            highlight={0}
          />
        </section>

        <section className="card stack">
          <h3>{t("Wie fest sitzen deine Wörter?")}</h3>
          <p className="muted small">{t("Stabilität: so lange behältst du ein Wort mit 90 % Wahrscheinlichkeit.")}</p>
          <BarChart label={t("Wörter je Stabilität")} data={insights.stability.map((b) => ({ label: t(b.label), value: b.count }))} format={(n) => tn(n, "{n} Wort", "{n} Wörter")} />
        </section>

        <section className="card stack">
          <h3>{t("Wann du lernst")}</h3>
          {(() => {
            const best = insights.hours.filter((h) => h.reviews >= 10).sort((a, b) => b.correct / b.reviews - a.correct / a.reviews)[0];
            return (
              <p className="muted small">
                {t("Antworten je Uhrzeit.")}
                {best ? ` ${t("Am sichersten um {hour} Uhr ({pct} % richtig).", { hour: best.hour, pct: Math.round((best.correct / best.reviews) * 100) })}` : ""}
                {insights.avgResponseSec !== null ? ` ${t("Ø Antwortzeit {sec} s.", { sec: dec(insights.avgResponseSec) })}` : ""}
              </p>
            );
          })()}
          <BarChart
            label={t("Antworten je Stunde")}
            data={insights.hours.map((h) => ({ label: num(h.hour), value: h.reviews, tip: `${t("{from}–{to} Uhr", { from: h.hour, to: h.hour + 1 })}${h.reviews ? `, ${t("{n} % richtig", { n: Math.round((h.correct / h.reviews) * 100) })}` : ""}` }))}
            height={100}
          />
        </section>

        {insights.levels.length > 0 && (
          <section className="card stack">
            <h3>{t("Nach Niveau")}</h3>
            {insights.levels.map((l) => (
              <Meter key={l.level} label={l.level} value={l.known} total={l.total} />
            ))}
          </section>
        )}

        <section className="card stack">
          <h3>{t("Schwierigste Wörter")}</h3>
          {insights.hardest.length === 0 ? (
            <p className="muted small">{t("Noch keine – gut so!")}</p>
          ) : (
            <ol className="hardest">
              {insights.hardest.map((h) => (
                <li key={h.id}>
                  <b>{h.lemma}</b>
                  <span className="muted small">
                    {t("{n}× vergessen", { n: h.lapses })} · {t("Schwierigkeit {value}", { value: dec(h.difficulty) })}
                  </span>
                </li>
              ))}
            </ol>
          )}
          <Link to="/vocab" className="small">{t("Im Wortschatz ansehen, ignorieren oder öfter üben →")}</Link>
        </section>
      </div>

      <section className="card stack">
        <h3>{t("Antworten – letzte 30 Tage")}</h3>
        <BarChart
          label={t("Antworten je Tag")}
          data={stats.daily.map((d) => ({ label: DAY.format(d.day), value: d.reviews, tip: `${DAY.format(d.day)} – ${t("{n} richtig", { n: d.correct })}` }))}
          height={90}
        />
        <div className="muted small">
          {t("Karten: {new} neu · {met} kennengelernt · {learning} in Arbeit · {known} bekannt (davon {mastered} mit Stabilität ≥ 60 Tage) · {ignored} ignoriert", { new: stats.fresh, met: stats.met, learning: stats.cards.learning, known: stats.cards.review + stats.cards.mastered, mastered: stats.cards.mastered, ignored: stats.cards.ignored })}
          {stats.medianStability !== null && ` · ${t("typische Stabilität {time}", { time: formatDays(stats.medianStability) })}`}
        </div>
      </section>

      <section className="card stack">
        <h3>{t("Passt das Modell zu dir?")}</h3>
        <p className="muted small">
          {t("Vor jeder Antwort sagt das Modell voraus, wie wahrscheinlich du das Wort noch weißt. Hier steht, wie oft du dann tatsächlich richtig lagst. Liegen die Werte nah beieinander, sind die Abstände gut gewählt. Antworten am selben Tag zählen nicht mit (dort: {rate} richtig bei {n} Antworten).", { rate: pct(stats.sameDay.rate), n: stats.sameDay.n })}
        </p>
        <div className="calibration">
          {stats.calibration.filter((b) => b.n > 0).map((b) => (
            <div key={b.label} className="calib-row" role="img" aria-label={t("{label}: vorhergesagt {predicted}, tatsächlich {actual} bei {n} Antworten", { label: t(b.label), predicted: pct(b.predicted), actual: pct(b.actual), n: b.n })}>
              <span className="calib-label small">{t(b.label)}</span>
              <span className="calib-track">
                <span className="calib-actual" style={{ width: `${b.actual * 100}%` }} />
                <span className="calib-pred" style={{ insetInlineStart: `${b.predicted * 100}%` }} title={t("Vorhersage {value}", { value: pct(b.predicted) })} />
              </span>
              <span className="small">{pct(b.actual)}</span>
            </div>
          ))}
          {stats.calibration.every((b) => b.n === 0) && <p className="muted small">{t("Noch zu wenige Wiederholungen nach mindestens einem Tag Pause.")}</p>}
          <div className="muted small">{t("Balken = tatsächlich richtig · Strich = Vorhersage des Modells")}</div>
        </div>
        <details className="small">
          <summary>{t("Als Tabelle")}</summary>
        <div className="table-scroll">
          <table className="history-table">
            <thead>
              <tr><th>{t("Bereich")}</th><th>{t("Ø Modell")}</th><th>{t("Richtig")}</th><th>{t("Anz.")}</th></tr>
            </thead>
            <tbody>
              {stats.calibration.map((b) => (
                <tr key={b.label}>
                  <td>{t(b.label)}</td>
                  <td>{b.n ? pct(b.predicted) : "–"}</td>
                  <td>{b.n ? pct(b.actual) : "–"}</td>
                  <td>{num(b.n)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        </details>
      </section>

      <section className="card stack">
        <h3>{t("Einstellungen")}</h3>
        <label>
          {t("Zielquote: {value}", { value: pct(settings.retention) })}
          <input type="range" min={0.8} max={0.97} step={0.01} value={settings.retention} onChange={(e) => update({ retention: Number(e.target.value) })} />
          <span className="muted small">
            {t("Höher = du weißt mehr sicher, wiederholst aber deutlich öfter. 90 % ist ein guter Mittelweg. Gilt für künftige Antworten; einzelne Wörter kannst du im Wortschatz auf „öfter“ oder „seltener“ stellen.")}
          </span>
        </label>
        <div className="row wrap">
          <label className="inline">
            {t("Neue Wörter pro Tag")}
            <input type="number" min={0} max={100} value={settings.newPerDay} onChange={(e) => update({ newPerDay: clampInt(e.target.value, 0, 100) })} style={{ width: "5rem" }} />
          </label>
          <label className="inline">
            {t("Lernblock")}
            <input type="number" min={5} max={100} value={settings.blockSize} onChange={(e) => update({ blockSize: clampInt(e.target.value, 5, 100) })} style={{ width: "5rem" }} />
          </label>
          <label className="inline">
            {t("Keine neuen ab")}
            <input type="number" min={20} max={1000} value={settings.maxReviewsPerDay} onChange={(e) => update({ maxReviewsPerDay: clampInt(e.target.value, 20, 1000) })} style={{ width: "5rem" }} />
            {t("Wiederholungen")}
          </label>
        </div>
        <div className="row wrap">
          <label className="inline">
            {t("Richtung")}
            <select value={settings.direction} onChange={(e) => update({ direction: e.target.value as LearningSettings["direction"] })}>
              <option value="auto">{t("Auto (empfohlen)")}</option>
              <option value="recognize">{t("{from} → {to}", { from: langName(lang), to: langName(user.nativeLang) })}</option>
              <option value="produce">{t("{from} → {to}", { from: langName(user.nativeLang), to: langName(lang) })}</option>
            </select>
          </label>
          <label className="inline">
            {t("Antwort")}
            <select value={answerMode(settings, lang)} onChange={(e) => update(answerPatch(e.target.value as AnswerMode))}>
              <option value="card">{t("Karteikarte (aufdecken)")}</option>
              <option value="type">{t("Tippen")}</option>
              {hasGlyphLearning(lang) && <option value="draw">{t("Malen (Schrift zeichnen)")}</option>}
            </select>
          </label>
          <label className="inline">
            {t("Umfang")}
            <select value={settings.scope} onChange={(e) => update({ scope: e.target.value as LearningSettings["scope"] })}>
              <option value="block">{t("Lernblock")}</option>
              <option value="all">{t("Alles für heute")}</option>
            </select>
          </label>
          <label className="inline">
            {t("Bei richtiger Antwort")}
            <AutoAdvanceSelect value={settings.autoAdvanceMs} onChange={(autoAdvanceMs) => update({ autoAdvanceMs })} />
          </label>
        </div>
        <span className="muted small">
          {t("Auto: Neue Wörter fragt die App erst vom Fremdwort zur Bedeutung ab, bei Wiederholungen auch andersherum – vor allem in der Richtung, die bei dem Wort schwächer ist. Auf der Lernseite kannst du Richtung, Antwort und Umfang auch direkt umstellen, beides ist dieselbe Einstellung.")}
        </span>
        <div className="row wrap">
          <label className="inline">
            <input type="checkbox" checked={settings.forms} onChange={(e) => update({ forms: e.target.checked })} />
            {t("Formen mitlernen")}
          </label>
          <label className="inline">
            {t("Neue Formen pro Tag")}
            <input type="number" min={0} max={50} disabled={!settings.forms} value={settings.newFormsPerDay} onChange={(e) => update({ newFormsPerDay: clampInt(e.target.value, 0, 50) })} style={{ width: "5rem" }} />
          </label>
        </div>
        <span className="muted small">
          {t("Sitzt ein Grundwort, kommen nach und nach seine Formen dazu (ich-Form, Präteritum, Plural …), jede mit eigenem Lernstand. 0 = keine neuen Formen.")}
        </span>
        <button className="small-btn" onClick={() => writeLearning(DEFAULT_LEARNING)}>{t("Standard wiederherstellen")}</button>
      </section>

      <section className="card stack small">
        <h3>{t("So entscheidet der Planer")}</h3>
        <ol className="explain">
          <li>
            <b>{t("Gedächtnismodell (FSRS):")}</b> {tx("Jedes Wort hat eine {stability} (nach so vielen Tagen weißt du es noch zu 90 %) und eine {difficulty}. Beide werden aus allen deinen Antworten berechnet.", { stability: <i>{t("Stabilität")}</i>, difficulty: <i>{t("Schwierigkeit")}</i> })}
          </li>
          <li>
            <b>{t("Zeitlicher Abstand zählt:")}</b> {t("Eine richtige Antwort bringt umso mehr, je eher du das Wort schon hättest vergessen können. Richtig nach einer Woche Pause lässt die Stabilität stark wachsen, richtig fünf Sekunden nach einem Fehler fast gar nicht.")}
          </li>
          <li>
            <b>{t("Wiederholen:")}</b> {t("Ein Wort ist fällig, wenn seine Erinnerung unter deine Zielquote fällt. Was am ehesten vergessen ist, kommt zuerst; falsch Beantwortetes kommt nach ein paar Minuten noch einmal.")}
          </li>
          <li>
            <b>{t("Richtung zählt:")}</b> {t("Ein Wort zu erkennen ist leichter, als es selbst abzurufen. Richtige Antworten vom Fremdwort zur Bedeutung lassen die Stabilität deshalb weniger wachsen. Für jedes Wort wird getrennt gezählt, wie oft du es in welcher Richtung richtig oder falsch hattest – „Auto“ übt dann die schwächere Richtung.")}
          </li>
          <li>
            <b>{t("Neue Wörter:")}</b> {t("nach Wichtigkeit – häufige Wörter, passendes Niveau, Wörter aus laufenden Challenges und selbst gefundene zuerst. Begrenzt pro Tag und gebremst, wenn sich Wiederholungen stauen.")}
          </li>
          <li>
            <b>{t("Du entscheidest mit:")}</b> {t("Im Wortschatz kannst du Wörter ignorieren, als bekannt markieren, vorziehen, öfter oder seltener wiederholen oder zurücksetzen. Beim Lernen zeigt „warum?“ die Gründe für jede Karte.")}
          </li>
        </ol>
      </section>
    </div>
  );
}

/** Alle Wörter einer Sprache in fünf Gruppen, die zusammen jedes nicht ignorierte Wort genau einmal zählen. */
export function WordGroupTiles({ stats }: { stats: LearningStats }) {
  return (
    <>
      <Tile icon={<IconSparkles size={17} />} label={t("Neu")} value={num(stats.fresh)} hint={t("noch nie gesehen")} />
      <Tile tone="qt-coral" icon={<IconVocab size={17} />} label={t("Kennengelernt")} value={num(stats.met)} hint={t("noch nie abgefragt")} />
      <Tile tone="qt-lime" icon={<IconTrend size={17} />} label={t("Im Aufbau")} value={num(stats.building)} hint={t("schon gelernt, wird noch gefestigt")} />
      <Tile icon={<IconShield size={17} />} label={t("Sitzt sicher")} value={num(stats.safeNow)} hint={t("mehrfach gewusst, hält ≥ 3 Wochen")} />
      <Tile tone="qt-coral" icon={<IconAlert size={17} />} label={t("Gefährdet")} value={num(stats.atRisk)} hint={t("Erinnerung unter 70 %")} />
    </>
  );
}

/** Ignorierte Wörter stehen in keiner der fünf Gruppen. */
export function IgnoredNote({ stats }: { stats: LearningStats }) {
  if (stats.cards.ignored === 0) return null;
  return <div className="muted small">{tn(stats.cards.ignored, "Dazu {n} ignoriertes Wort.", "Dazu {n} ignorierte Wörter.")}</div>;
}

export function Tile({ label, value, hint, icon, accent, tone = "qt-violet" }: { label: string; value: string; hint: string; icon?: ReactNode; accent?: boolean; tone?: string }) {
  return (
    <div className={`tile ${accent ? "accent" : ""}`}>
      {icon && <span className={`tile-icon ${accent ? "" : tone}`}>{icon}</span>}
      <span className="tile-label">{label}</span>
      <span className="tile-value">{value}</span>
      <span className="tile-hint">{hint}</span>
    </div>
  );
}

const clampInt = (v: string, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(Number(v) || 0)));
