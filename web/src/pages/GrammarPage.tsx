import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  exerciseItems,
  isLangCode,
  levelLabel,
  mixedExercises,
  PASS_PERCENT,
  practiceId,
  type LangCode,
  type Lesson,
  type PracticeRow,
} from "@vochat/shared";
import { useSession } from "../session";
import { useActiveLang } from "../lib/lang";
import { langName, num, t } from "../lib/i18n";
import { recordLessonResult, useLessons, usePractice, type LessonLevel } from "../lib/grammar";
import { PageHeader } from "../components/PageHeader";
import { Empty } from "../components/ui";
import { IconDictionary, IconDone } from "../components/icons";
import { ArticleTrainer } from "../components/grammar/ArticleTrainer";
import { FillTrainer } from "../components/grammar/FillTrainer";
import { ExerciseRunner } from "../components/grammar/ExerciseRunner";
import { LessonBlocks } from "../components/grammar/LessonBlocks";
import { explain, Rich } from "../components/grammar/parts";
import "../components/grammar/grammar.css";

const MIXED_COUNT = 15;

/** Grammatik: Übersicht, Lektion (/grammar/<id>?lang=…) und Trainer (/grammar/trainer/…). */
export function GrammarPage() {
  const { id, trainer } = useParams();
  const [params] = useSearchParams();
  const [active, setActive, learning] = useActiveLang();
  const wanted = params.get("lang");
  const lang: LangCode = wanted && isLangCode(wanted) ? wanted : active;
  const navigate = useNavigate();
  const overview = () => navigate("/grammar");

  return (
    <div className={`stack gr-page ${id ? "action-page" : ""}`}>
      {trainer === "artikel" && lang === "de" ? (
        <ArticleTrainer onExit={overview} />
      ) : trainer === "formen" && lang === "de" ? (
        <FillTrainer onExit={overview} />
      ) : trainer ? (
        <Mixed key={lang} lang={lang} onExit={overview} />
      ) : id ? (
        <LessonView key={`${lang}/${id}`} lang={lang} id={id} />
      ) : (
        <Overview lang={lang} learning={learning} onLang={setActive} />
      )}
    </div>
  );
}

const lessonUrl = (lang: LangCode, id: string) => `/grammar/${id}?lang=${lang}`;
const rowOf = (practice: Map<string, PracticeRow>, lang: string, lesson: Lesson) => practice.get(practiceId(lang, "lesson", lesson.id));
const passed = (row: PracticeRow | undefined) => (row?.best ?? 0) >= PASS_PERCENT;

function Status({ row }: { row: PracticeRow | undefined }) {
  if (passed(row)) {
    return (
      <span className="gr-status is-done">
        <IconDone size={15} aria-hidden /> {t("geschafft")}
      </span>
    );
  }
  return <span className={`gr-status ${row?.best != null ? "is-partial" : ""}`}>{row?.best != null ? t("{n} %", { n: row.best }) : t("noch offen")}</span>;
}

function Overview({ lang, learning, onLang }: { lang: LangCode; learning: LangCode[]; onLang: (lang: LangCode) => void }) {
  const levels = useLessons(lang);
  const practice = usePractice(lang);
  const all = useMemo(() => (levels ?? []).flatMap((l) => l.lessons), [levels]);
  // Zuerst die zuletzt geübte, noch nicht geschaffte Lektion, sonst die erste offene.
  const resume =
    all
      .filter((l) => rowOf(practice, lang, l)?.best != null && !passed(rowOf(practice, lang, l)))
      .sort((a, b) => (rowOf(practice, lang, b)?.lastAt ?? 0) - (rowOf(practice, lang, a)?.lastAt ?? 0))[0] ?? all.find((l) => !passed(rowOf(practice, lang, l)));

  return (
    <>
      <PageHeader icon={<IconDictionary size={24} />} title={t("Grammatik")} subtitle={t("{lang}: erklären und üben", { lang: langName(lang) })} />
      {learning.length > 1 && (
        <div className="chips">
          {learning.map((l) => (
            <button type="button" key={l} className={`chip ${l === lang ? "on" : ""}`} aria-pressed={l === lang} onClick={() => onLang(l)}>
              {langName(l)}
            </button>
          ))}
        </div>
      )}
      {resume && (
        <Link className="card gr-resume" to={lessonUrl(lang, resume.id)}>
          <span className="muted small">{t("Weiter mit …")}</span>
          <strong><Rich text={explain(resume.title)} lang={lang} /></strong>
        </Link>
      )}
      <div className="gr-trainers">
        {lang === "de" && (
          <>
            <Link className="card gr-trainer is-article" to="/grammar/trainer/artikel?lang=de">
              <strong>{t("Artikel lernen")}</strong>
              <span className="muted small">{t("der, die oder das?")}</span>
            </Link>
            <Link className="card gr-trainer is-forms" to="/grammar/trainer/formen?lang=de">
              <strong>{t("Formen einsetzen")}</strong>
              <span className="muted small">{t("ein, einer, eine, eins …")}</span>
            </Link>
          </>
        )}
        {all.length > 0 && (
          <Link className="card gr-trainer" to={`/grammar/trainer/gemischt?lang=${lang}`}>
            <strong>{t("Gemischte Übungen")}</strong>
            <span className="muted small">{t("Aus deinen Lektionen")}</span>
          </Link>
        )}
      </div>
      {levels === null ? (
        <Empty>{t("Lade …")}</Empty>
      ) : !all.length ? (
        <Empty>{t("Für diese Sprache sind hier noch keine Lektionen verfügbar. Sind sie schon erschienen, öffne die Seite einmal mit Internet.")}</Empty>
      ) : (
        levels.map(({ level, lessons }: LessonLevel) => (
          <section key={level} className="stack-tight">
            <h2 className="gr-level">
              {levelLabel(lang, level)}
              <span className="muted small">
                {num(lessons.filter((l) => passed(rowOf(practice, lang, l))).length)}/{num(lessons.length)}
              </span>
            </h2>
            <ul className="gr-lessons">
              {lessons.map((lesson) => (
                <li key={lesson.id}>
                  <Link className="card-line gr-lesson" to={lessonUrl(lang, lesson.id)}>
                    <span className="stack-tight">
                      <strong><Rich text={explain(lesson.title)} lang={lang} /></strong>
                      <span className="muted small gr-summary">{explain(lesson.summary)}</span>
                    </span>
                    <Status row={rowOf(practice, lang, lesson)} />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))
      )}
    </>
  );
}

function LessonView({ lang, id }: { lang: LangCode; id: string }) {
  const { collections } = useSession();
  const levels = useLessons(lang);
  const practice = usePractice(lang);
  const navigate = useNavigate();
  const [round, setRound] = useState(0);
  const all = (levels ?? []).flatMap((l) => l.lessons);
  const at = all.findIndex((l) => l.id === id);
  const lesson = all[at];
  const next = all[at + 1];
  useEffect(() => {
    window.scrollTo(0, 0); // Klammern nötig: neue Chrome-Versionen geben hier ein Promise zurück
  }, [id, round > 0]);

  if (levels === null) return <Empty>{t("Lade …")}</Empty>;
  if (!lesson) {
    return (
      <>
        <PageHeader back="/grammar" icon={<IconDictionary size={22} />} title={t("Grammatik")} />
        <Empty>{t("Diese Lektion ist nicht verfügbar.")}</Empty>
      </>
    );
  }
  if (round > 0) {
    return (
      <ExerciseRunner
        key={round}
        lang={lang}
        items={exerciseItems(lesson)}
        label={explain(lesson.title)}
        onExit={() => navigate("/grammar")}
        onAgain={() => setRound(round + 1)}
        onFinish={(right, total) => recordLessonResult(collections, lang, lesson.id, right, total)}
        more={next && <Link className="button" to={lessonUrl(lang, next.id)}>{t("Nächste Lektion")}</Link>}
      />
    );
  }
  return (
    <article className="stack gr-article-page action-page">
      <PageHeader back="/grammar" icon={<IconDictionary size={22} />} title={<Rich text={explain(lesson.title)} lang={lang} />} />
      <header className="stack-tight">
        <p className="muted">{explain(lesson.summary)}</p>
        <Status row={rowOf(practice, lang, lesson)} />
      </header>
      <LessonBlocks lang={lang} blocks={lesson.blocks} />
      <div className="action-bar">
        <button type="button" className="primary wide" onClick={() => setRound(1)}>{t("Üben")}</button>
      </div>
    </article>
  );
}

function Mixed({ lang, onExit }: { lang: LangCode; onExit: () => void }) {
  const levels = useLessons(lang);
  const practice = usePractice(lang);
  const [round, setRound] = useState(0);
  // Die Auswahl steht je Runde fest; neue Antworten ändern sie nicht mitten in der Runde.
  const items = useMemo(
    () => levels && mixedExercises(lang, levels.flatMap((l) => l.lessons), levels[0]?.lessons ?? [], practice, MIXED_COUNT, Date.now()),
    [levels, lang, round],
  );
  if (!items) return <Empty>{t("Lade …")}</Empty>;
  return <ExerciseRunner key={round} lang={lang} items={items} label={t("Gemischte Übungen")} onExit={onExit} onAgain={() => setRound(round + 1)} />;
}
