import { useMemo } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { GLYPH_LANGS, buildPlan, computeStats, hasGlyphLearning, needsIntro, type Cefr, type LangCode } from "@vochat/shared";
import { useSession } from "../session";
import { GRAMMAR_LESSONS, useActiveLang } from "../lib/lang";
import { langName, num, t, tn, tx } from "../lib/i18n";
import { plannerSettings, startOfToday, toPlannerCard, toStatsCard, toStatsReview, useLearningSettings } from "../lib/learning";
import type { CardRow, ReviewRow } from "../local/collections";
import { useDueForms } from "../lib/forms";
import { IconChevron, IconDone, IconPlay, IconTimer } from "./icons";

/** Heutiger Plan und Stand je Lernsprache. */
export function useLangPlans(langs: LangCode[]) {
  const { collections, user } = useSession();
  const settings = useLearningSettings();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const reviews = (useLiveQuery(() => collections.reviews).data ?? []) as ReviewRow[];
  const key = langs.join();
  return useMemo(() => {
    const now = Date.now();
    const today = startOfToday(now);
    return langs.map((lang) => {
      const langCards = cards.filter((c) => !c.deleted && c.lang === lang);
      const ids = new Set(langCards.map((c) => c.id));
      const langReviews = reviews.filter((r) => !r.deleted && ids.has(r.cardId));
      const targetCefr = (user.learnLangs.find((l) => l.lang === lang)?.targetCefr ?? null) as Cefr | null;
      const plan = buildPlan(langCards.map(toPlannerCard), langReviews, plannerSettings(settings, { targetCefr }), now, today);
      const stats = computeStats(langCards.map(toStatsCard), langReviews.map(toStatsReview), now, today);
      return {
        lang, plan, stats, targetCefr,
        total: langCards.length,
        unmet: langCards.filter(needsIntro).length,
        freshLeft: langCards.filter((c) => !c.ignored && (c.status === "new" || !c.lastReviewAt)).length,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, reviews, key, settings, user.learnLangs]);
}
export type LangPlan = ReturnType<typeof useLangPlans>[number];

/**
 * Heutiger Lernstand einer Sprache mit den Knöpfen zum Lernen.
 * Auf der Startseite führt die ganze Karte zur Seite der Sprache; dort steht sie mit `detail` ohne Namen und Link.
 */
export function LangCard({ data, detail = false }: { data: LangPlan; detail?: boolean }) {
  const { lang, plan, stats, total, unmet } = data;
  const [focus, setLang, learning] = useActiveLang();
  const settings = useLearningSettings();
  const navigate = useNavigate();
  const forms = useDueForms(lang);
  const here = useLocation().pathname;
  const multi = learning.length > 1;
  const isFocus = lang === focus;
  const page = `/lang/${lang}`;
  const reviewsDue = plan.due + plan.relearn;
  const nothing = reviewsDue + plan.newAllowed === 0;
  const done = stats.today.reviews;
  const goal = done + reviewsDue + plan.newAllowed;
  const ratio = goal ? done / goal : 1;
  /** `choose`: nichts fällig – erst fragen, womit es weitergehen soll. */
  const start = (choose = false) => {
    setLang(lang);
    navigate("/learn", { state: { choose } });
  };
  return (
    <div
      // Die ganze Karte ist Klickfläche; Tastatur und Vorlesehilfen nutzen den Namen der Sprache als Link.
      onClick={detail ? undefined : (e) => { if (!(e.target as HTMLElement).closest("a, button")) navigate(page); }}
      className={`card block-card ${detail ? "detail" : "clickable"} ${!detail && multi && isFocus ? "focus" : ""}`}
    >
      <ProgressRing value={total === 0 ? 0 : ratio} label={total === 0 ? t("neu") : nothing ? t("fertig") : t("{n} %", { n: Math.round(ratio * 100) })} />
      <div className="stack block-body">
        {!detail && (
          <div className="row">
            <Link to={page} className="block-lang">{langName(lang)} <IconChevron size={18} className="flip-rtl" aria-hidden /></Link>
            {multi && isFocus && <span className="badge">{t("Fokus")}</span>}
            <span className="spacer" />
            {GRAMMAR_LESSONS.includes(lang) && <Link to="/grammar" className="small" onClick={() => setLang(lang)}>{t("Grammatik")}</Link>}
            <span className="muted small">{tn(total, "{n} Wörter", "{n} Wörter")}</span>
          </div>
        )}
        {total === 0 ? (
          <>
            {hasGlyphLearning(lang) && <Link to={`/glyphs?script=${GLYPH_LANGS[lang]![0]}`} className="icon-line" onClick={() => setLang(lang)}><b>{lang === "fa" ? t("Zuerst das Alphabet lernen") : t("Zuerst die Schrift lernen")}</b></Link>}
            <p className="muted small">{tx("Noch keine Wörter. {path} oder {scan}.", { path: <Link to="/paths" onClick={() => setLang(lang)}>{t("Lernpfad wählen")}</Link>, scan: <Link to="/scan" onClick={() => setLang(lang)}>{t("Text scannen")}</Link> })}</p>
          </>
        ) : nothing ? (
          <p className="small icon-line"><IconDone size={16} aria-hidden /> {t("Alles erledigt. Morgen fällig: {n}.", { n: plan.forecast[1] ?? 0 })}</p>
        ) : (
          <>
            <div className="block-numbers">
              <span>{tx("{n} wiederholen", { n: <b>{num(reviewsDue)}</b> })}</span>
              <span>{tx("{n} neu", { n: <b>{num(plan.newAllowed)}</b> })}</span>
              <span className="icon-line"><IconTimer size={14} aria-hidden /> <span>{tx("{n} Min.", { n: <b>{num(plan.minutes)}</b> })}</span></span>
            </div>
            {plan.notes[0] && <p className="muted small">{plan.notes[0]}</p>}
          </>
        )}
      </div>
      {/* Aktionen über die volle Kartenbreite – neben dem Ring wäre die Spalte zu schmal. */}
      {(total > 0 || (!detail && multi && !isFocus)) && (
        <div className="block-actions">
          {total > 0 && nothing && <button onClick={() => start(true)}>{t("Weiter lernen")}</button>}
          {total > 0 && !nothing && (
            <button className="primary" onClick={() => start()}>
              <IconPlay size={16} fill="currentColor" aria-hidden /> {t("Lernblock starten · {n}", { n: Math.min(settings.blockSize, plan.items.length) })}
            </button>
          )}
          {unmet > 0 && (
            <button className="small-btn" onClick={() => { setLang(lang); navigate("/learn?mode=intro"); }}>
              {t("Neue Wörter kennenlernen ({n})", { n: unmet })}
            </button>
          )}
          {total > 0 && forms.available && (
            <button className="small-btn" onClick={() => { setLang(lang); navigate("/learn?mode=forms", { state: { back: here } }); }}>
              {forms.due > 0 ? t("Formen lernen ({n} fällig)", { n: forms.due }) : t("Formen lernen")}
            </button>
          )}
          {!detail && multi && !isFocus && <button className="small-btn" onClick={() => setLang(lang)}>{t("Fokus setzen")}</button>}
        </div>
      )}
    </div>
  );
}

/** Fortschrittsring (heute erledigt von geplant) mit Verlauf. */
function ProgressRing({ value, label }: { value: number; label: string }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <svg className="ring" width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={t("Heute erledigt: {value}", { value: label })}>
      <defs>
        <linearGradient id="ring-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--coral)" />
        </linearGradient>
      </defs>
      <circle cx="38" cy="38" r={r} className="ring-track" />
      {v > 0 && <circle cx="38" cy="38" r={r} className="ring-value" stroke="url(#ring-g)" strokeDasharray={`${c * v} ${c}`} transform="rotate(-90 38 38)" />}
      <text x="38" y="43" textAnchor="middle" className="ring-label">{label}</text>
    </svg>
  );
}
