import { useEffect, useRef, type ReactNode } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { GLYPH_LANGS, hasGlyphLearning, isLangCode, type LangCode } from "@vochat/shared";
import { GRAMMAR_LESSONS, useActiveLang } from "../lib/lang";
import { useLearningSettings } from "../lib/learning";
import { langName, num, t, tn } from "../lib/i18n";
import { LangCard, useLangPlans } from "../components/LangCard";
import { NextSteps } from "../components/NextSteps";
import { PageHeader } from "../components/PageHeader";
import { IconBack, IconCards, IconCollections, IconGrammar, IconLanguages, IconPaths, IconStats, IconStreak, IconTarget, IconTodo, IconVocab } from "../components/icons";
import { GoalsSection } from "./HomePage";
import { IgnoredNote, Tile, WordGroupTiles } from "./StatsPage";

/** Seite einer Lernsprache (`/lang/fa`, ohne Kürzel die Fokussprache): heute lernen, nächste Schritte, Stand, Ziele und alle Bereiche. */
export function LangPage() {
  const code = useParams().lang ?? "";
  const [active, setActive, learning] = useActiveLang();
  const navigate = useNavigate();
  const valid = isLangCode(code) && learning.includes(code);

  // Die geöffnete Sprache wird zur Fokussprache, denn alle Links der Seite richten sich danach.
  // Wechselt man sie danach in der Kopfzeile, zeigt die Seite die neue Sprache.
  const before = useRef<LangCode | null>(null);
  useEffect(() => {
    if (!valid) return;
    if (active !== code) {
      if (before.current === code) navigate(`/lang/${active}`, { replace: true });
      else setActive(code);
    }
    before.current = active;
  }, [active, code, valid, navigate, setActive]);

  if (!valid) return <Navigate to={!code && learning.length > 0 ? `/lang/${active}` : "/"} replace />;
  return <LangDetail key={code} lang={code} />;
}

function LangDetail({ lang }: { lang: LangCode }) {
  const [data] = useLangPlans([lang]);
  const settings = useLearningSettings();
  const { stats, total, freshLeft, targetCefr } = data;
  const { rate, n } = stats.retention;
  const pct = (x: number) => t("{n} %", { n: Math.round(x * 100) });
  return (
    <div className="stack lang-page">
      <Link to="/" className="small icon-line lang-back"><IconBack size={15} className="flip-rtl" aria-hidden /> {t("Alle Sprachen")}</Link>
      <PageHeader
        icon={<IconLanguages size={22} />}
        title={langName(lang)}
        subtitle={[tn(total, "{n} Wörter", "{n} Wörter"), targetCefr && t("Ziel {value}", { value: targetCefr })].filter(Boolean).join(" · ")}
      />
      <div className="lang-cols">
        <div className="stack">
          <section className="stack">
            <h2 className="section-title"><IconCards size={20} aria-hidden /> {t("Heute lernen")}</h2>
            <LangCard data={data} detail />
          </section>
          <NextSteps lang={lang} cardCount={total} freshLeft={freshLeft} title={<h2 className="section-title"><IconPaths size={20} aria-hidden /> {t("Nächste Schritte")}</h2>} />
        </div>
        <div className="stack">
          <section className="stack">
            <h2 className="section-title"><IconStats size={20} aria-hidden /> {t("Dein Stand")}</h2>
            <div className="tiles">
              <WordGroupTiles stats={stats} />
              <Tile tone="qt-lime" icon={<IconStreak size={17} />} label={t("Serie")} value={num(stats.streakDays)} hint={t("Tage in Folge gelernt")} />
              <Tile icon={<IconTarget size={17} />} label={t("Behaltensquote")} value={rate === null ? "–" : pct(rate)} hint={`${t("Ziel {value}", { value: pct(settings.retention) })} · ${t("{n} Antworten", { n })}`} />
            </div>
            <IgnoredNote stats={stats} />
          </section>
          <GoalsSection lang={lang} />
          <section className="stack">
            <h2 className="section-title"><IconCollections size={20} aria-hidden /> {t("Alles zu dieser Sprache")}</h2>
            <div className="lang-areas">
              <Area to="/vocab" icon={<IconVocab size={18} aria-hidden />}>{t("Wortschatz")}</Area>
              <Area to="/vocab?tab=todo" icon={<IconTodo size={18} aria-hidden />}>{t("Merkliste")}</Area>
              <Area to="/paths" icon={<IconPaths size={18} aria-hidden />}>{t("Lernpfad")}</Area>
              <Area to="/collections" icon={<IconCollections size={18} aria-hidden />}>{t("Sammlungen")}</Area>
              {GRAMMAR_LESSONS.includes(lang) && <Area to="/grammar" icon={<IconGrammar size={18} aria-hidden />}>{t("Grammatik")}</Area>}
              {hasGlyphLearning(lang) && <Area to={`/glyphs?script=${GLYPH_LANGS[lang]![0]}`} icon={<IconLanguages size={18} aria-hidden />}>{t("Zeichen lernen")}</Area>}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

const Area = ({ to, icon, children }: { to: string; icon: ReactNode; children: ReactNode }) => (
  <Link to={to} className="next-step">{icon}<b>{children}</b></Link>
);
