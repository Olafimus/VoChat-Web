import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { foldRomaji, judgeOrder, judgeTyped, matchesRomaji, promptTranslation, shuffled, type ExerciseItem, type LangCode, type Prompt } from "@vochat/shared";
import { useSession } from "../../session";
import { localText, num, t, uiLang } from "../../lib/i18n";
import { recordPractice, useLessonReading } from "../../lib/grammar";
import { Romaji } from "../ui";
import { explain, Gap, LessonRomaji, Rich, SessionTop, Target } from "./parts";

/**
 * Eine Runde Übungen: Reihenfolge gemischt, sofortige Rückmeldung, falsche kommen am Ende noch einmal.
 * Gezählt (und gemerkt) wird nur der erste Versuch.
 */
export function ExerciseRunner({
  lang,
  items,
  label,
  onExit,
  onAgain,
  onFinish,
  more,
}: {
  lang: LangCode;
  items: ExerciseItem[];
  label: string;
  onExit: () => void;
  onAgain: () => void;
  onFinish?: (right: number, total: number) => void;
  /** Weitere Knöpfe im Ergebnis (z. B. „Nächste Lektion“). */
  more?: ReactNode;
}) {
  const { collections } = useSession();
  const [queue, setQueue] = useState(() => shuffled(items).map((item) => ({ item, retry: false })));
  const [step, setStep] = useState(0);
  const [score, setScore] = useState({ done: 0, right: 0 });
  const total = useRef(queue.length).current;
  const current = queue[0];

  const answered = (right: boolean) => {
    if (!current || current.retry) return;
    recordPractice(collections, lang, "lesson", current.item.key, right);
    const next = { done: score.done + 1, right: score.right + (right ? 1 : 0) };
    setScore(next);
    if (next.done === total) onFinish?.(next.right, total);
  };
  const advance = (right: boolean) => {
    setQueue((q) => {
      const [head, ...rest] = q;
      return !right && head && !head.retry ? [...rest, { item: head.item, retry: true }] : rest;
    });
    setStep((s) => s + 1);
  };

  return (
    <div className="gr-session">
      <SessionTop label={label} done={score.done} total={total} right={score.right} onExit={onExit} />
      {current ? (
        <ExerciseCard key={step} lang={lang} item={current.item} retry={current.retry} onAnswer={answered} onNext={advance} />
      ) : (
        <div className="card center-card stack" data-grammar-result>
          <h2>{total ? t("Geschafft!") : t("Keine Übungen vorhanden")}</h2>
          {total > 0 && <p className="gr-score">{t("{n} %", { n: Math.round((score.right / total) * 100) })}</p>}
          {total > 0 && <p className="muted">{t("{right} von {total} auf Anhieb richtig", { right: score.right, total })}</p>}
          <div className="row center-row">
            <button type="button" onClick={onAgain}>{t("Noch einmal")}</button>
            {more}
            <button type="button" className="primary" onClick={onExit} autoFocus>{t("Zur Übersicht")}</button>
          </div>
        </div>
      )}
      {current && <p className="muted small text-center gr-left">{t("Noch {n} offen", { n: num(queue.length) })}</p>}
    </div>
  );
}

/** Frage oder Option anzeigen: Text in der Lernsprache oder die übersetzte Fassung mit deren Schreibrichtung. */
function Shown({ lang, value, children }: { lang: LangCode; value: Prompt; children: ReactNode }) {
  if (typeof value === "string") return <Target lang={lang}>{children}</Target>;
  const version = uiLang() === "fa" && value.fa ? "fa" : uiLang() === "de" ? "de" : "en";
  return (
    <bdi lang={version} dir={version === "fa" ? "rtl" : "ltr"}>
      {children}
    </bdi>
  );
}

function ExerciseCard({ lang, item, retry, onAnswer, onNext }: { lang: LangCode; item: ExerciseItem; retry: boolean; onAnswer: (right: boolean) => void; onNext: (right: boolean) => void }) {
  const { user } = useSession();
  const { exercise, lesson } = item;
  const [result, setResult] = useState<{ right: boolean; picked?: number } | null>(null);
  const [typed, setTyped] = useState("");
  const [laid, setLaid] = useState<number[]>([]);
  const nextButton = useRef<HTMLButtonElement>(null);

  // Optionen und Bausteine je Anzeige neu mischen (Bausteine möglichst nicht schon fertig gelegt).
  const order = useMemo(() => {
    const n = exercise.type === "choice" ? exercise.options.length : exercise.type === "order" ? exercise.parts.length : 0;
    const base = Array.from({ length: n }, (_, i) => i);
    let mixed = shuffled(base);
    if (exercise.type === "order") for (let i = 0; i < 5 && judgeOrder(exercise, mixed); i++) mixed = shuffled(base);
    return mixed;
  }, [exercise]);

  const finish = (right: boolean, picked?: number) => {
    if (result) return;
    setResult({ right, picked });
    onAnswer(right);
  };
  const choose = (i: number) => exercise.type === "choice" && finish(i === exercise.answer, i);

  useEffect(() => {
    if (result) nextButton.current?.focus({ preventScroll: true });
  }, [result]);
  useEffect(() => {
    if (result || exercise.type !== "choice") return;
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (!e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && n >= 1 && n <= order.length) choose(order[n - 1]!);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const joiner = lang === "ja" ? "" : " ";
  const question = exercise.type === "order" ? "" : localText(exercise.q);
  const solutionValue: Prompt = exercise.type === "choice" ? exercise.options[exercise.answer]! : exercise.type === "type" ? exercise.answers[0]! : exercise.parts.join(joiner);
  const solution = localText(solutionValue);
  // Vor der Antwort nur, was die Lösung nicht verrät; sonst erst danach.
  const before = exercise.tr ? promptTranslation(exercise.tr, lang, uiLang(), user.nativeLang) : null;
  const translation = before ?? (result && exercise.tr ? { text: localText(exercise.tr), lang: uiLang() } : null);
  const check = (e: FormEvent) => {
    e.preventDefault();
    if (result) return;
    if (exercise.type === "type" && typed.trim()) finish(judgeTyped(exercise.answers, typed, lesson.topic) || (lang === "ja" && exercise.answers.some((a) => matchesRomaji(typed, a))));
    if (exercise.type === "order" && laid.length === exercise.parts.length) finish(judgeOrder(exercise, laid));
  };
  // Fragt die Aufgabe nach der Lesung, verrieten Umschrift und Furigana die Lösung: dann erst nach der Antwort.
  const asked = useLessonReading(lang, question);
  const answer = useLessonReading(lang, solution);
  const [questionRomaji, answerRomaji] = [asked.romaji, answer.romaji];
  const spoils = !!questionRomaji && !!answerRomaji && !question.includes("___") && !question.includes(solution) && foldRomaji(questionRomaji).includes(foldRomaji(answerRomaji));
  const help = !spoils || !!result;
  const state = result ? (result.right ? "right" : "wrong") : undefined;

  return (
    <form className={`card gr-card ${state ? `fb-${state}` : ""}`} onSubmit={check} data-exercise={exercise.type}>
      <span className="badge subtle gr-kind">
        {retry ? t("noch einmal") : exercise.type === "choice" ? t("Auswählen") : exercise.type === "type" ? t("Eintippen") : t("Satz bauen")}
      </span>
      <div className="gr-prompt">
        {exercise.type !== "order" && (
          <p className="gr-question">
            <Shown lang={lang} value={exercise.q}>
              <Gap text={help ? asked.furigana : question} filled={result && exercise.type === "choice" ? answer.furigana : null} state={state} />
            </Shown>
            {help && <Romaji text={questionRomaji} block />}
          </p>
        )}
        {/* Platz bleibt auch ohne Übersetzung, damit beim Auflösen nichts springt. */}
        <p className={exercise.type === "order" ? "gr-question gr-translation" : "muted gr-translation"} lang={translation?.lang} dir="auto">
          {translation?.text}
        </p>
      </div>

      {exercise.type === "choice" && (
        <div className="gr-options">
          {order.map((index, i) => {
            const option = exercise.options[index]!;
            const right = result && index === exercise.answer;
            const wrong = result && !right && result.picked === index;
            return (
              <button type="button" key={index} className={`choice ${right ? "is-right" : ""} ${wrong ? "is-wrong" : ""}`} disabled={!!result} onClick={() => choose(index)}>
                <span className="choice-key muted small" aria-hidden>{num(i + 1)}</span>
                <span>
                  <Shown lang={lang} value={option}><Rich text={localText(option)} lang={help ? lang : undefined} /></Shown>
                  {typeof option === "string" && help && <LessonRomaji lang={lang} text={option} />}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {exercise.type === "type" && (
        <input
          className="gr-input"
          lang={lang}
          dir="auto"
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          readOnly={!!result}
          autoFocus
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          aria-label={t("Deine Antwort")}
        />
      )}
      {exercise.type === "order" && (
        <>
          <div className="gr-line" dir={lang === "fa" ? "rtl" : "ltr"} lang={lang} aria-label={t("Dein Satz")}>
            {laid.map((index) => (
              <button type="button" key={index} className="chip" disabled={!!result} onClick={() => setLaid((l) => l.filter((x) => x !== index))}>
                <span><Rich text={exercise.parts[index]!} lang={lang} /><LessonRomaji lang={lang} text={exercise.parts[index]!} /></span>
              </button>
            ))}
          </div>
          <div className="gr-bank" dir={lang === "fa" ? "rtl" : "ltr"} lang={lang} aria-label={t("Bausteine")}>
            {order.map((index) => (
              // gelegte Bausteine bleiben als Platzhalter stehen, damit nichts nachrückt
              <button type="button" key={index} className={`chip ${laid.includes(index) ? "gr-used" : ""}`} disabled={!!result || laid.includes(index)} onClick={() => setLaid((l) => [...l, index])}>
                <span><Rich text={exercise.parts[index]!} lang={lang} /><LessonRomaji lang={lang} text={exercise.parts[index]!} /></span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="gr-feedback" role="status">
        {result && (
          <div className={`verdict verdict-${result.right ? "correct" : "wrong"}`}>
            <b>{result.right ? t("Richtig!") : t("Leider falsch.")}</b>
            {!result.right && (
              <span>
                {t("Richtig ist:")} <Shown lang={lang} value={solutionValue}><Rich text={solution} lang={lang} tap /></Shown> <Romaji text={answerRomaji} />
              </span>
            )}
            {exercise.why && (
              <span className="gr-why">
                <Rich text={explain(exercise.why)} lang={lang} />
              </span>
            )}
          </div>
        )}
      </div>

      <div className="gr-foot">
        {result ? (
          <button type="button" ref={nextButton} className="primary wide" onClick={() => onNext(result.right)}>{t("Weiter")}</button>
        ) : exercise.type === "choice" ? (
          <button type="button" className="wide" disabled>{t("Weiter")}</button>
        ) : (
          <button type="submit" className="primary wide" disabled={exercise.type === "type" ? !typed.trim() : laid.length !== exercise.parts.length}>{t("Prüfen")}</button>
        )}
      </div>
    </form>
  );
}
