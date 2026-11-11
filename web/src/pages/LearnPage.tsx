import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import {
  answerVariants,
  buildPlan,
  hasGlyphLearning,
  directionStats,
  judgeAnswer,
  LANGUAGES,
  pickDirection,
  splitAnswers,
  type Direction,
  type DirectionPref,
  type Grade,
  type Judgement,
  type LangCode,
  type Mode,
  type Cefr,
  type PlanItem,
} from "@vochat/shared";
import { useSession } from "../session";
import { useActiveLang } from "../lib/lang";
import { addGloss, allGlosses, markKnown, recordAnswer, setIgnored } from "../lib/cards";
import { CardExtras } from "../components/CardExtras";
import { formatDays, historyOf, plannerSettings, scheduleFor, startOfToday, toPlannerCard, useLearningSettings } from "../lib/learning";
import type { CardRow, ReviewRow } from "../local/collections";
import { CefrBadge, Empty } from "../components/ui";
import { WordView } from "../components/WordView";
import { useDisplay } from "../lib/display";
import { playPronunciation } from "../lib/audio";
import { kanaReading } from "../lib/kana";
import { IconCheck, IconFlame, IconLanguages, IconSettings, IconStats } from "../components/icons";
import { PageHeader } from "../components/PageHeader";
import { IconCards } from "../components/icons";

const DIR_HINT: Record<DirectionPref, string> = {
  auto: "Neue Wörter erst erkennen, bei Wiederholungen auch andersherum – je nachdem, welche Richtung schwächer ist",
  recognize: "Fremdwort sehen, Bedeutung nennen",
  produce: "Bedeutung sehen, Fremdwort nennen",
};

/** So lange bleibt „Richtig!“ beim Tippen stehen, bevor die nächste Karte kommt. */
const CORRECT_PAUSE_MS = 1100;

/** Modus, wie er protokolliert wird – aus Richtung und Antwortart. */
const modeFor = (direction: Direction, typing: boolean): Mode =>
  direction === "recognize" ? (typing ? "type_meaning" : "flip") : typing ? "type" : "reverse";

const GRADES: { grade: Grade; label: string; hint: string }[] = [
  { grade: "again", label: "Nochmal", hint: "falsch" },
  { grade: "hard", label: "Schwer", hint: "richtig, mühsam" },
  { grade: "good", label: "Gut", hint: "richtig" },
  { grade: "easy", label: "Leicht", hint: "sehr sicher" },
];

const KIND_LABEL: Record<PlanItem["kind"], string> = { relearn: "festigen", review: "wiederholen", new: "neu" };

/**
 * Lernseite: drei Formate. Was drankommt, entscheidet der Planer (Gedächtnismodell + Wichtigkeit);
 * jede Karte zeigt auf Wunsch, warum sie jetzt dran ist.
 */
export function LearnPage() {
  const { collections, user } = useSession();
  const settings = useLearningSettings();
  const [lang] = useActiveLang();
  const cards = (useLiveQuery((q) => collections.cards).data ?? []) as CardRow[];
  const reviews = (useLiveQuery((q) => collections.reviews).data ?? []) as ReviewRow[];

  // Standard aus den Einstellungen, hier für die laufende Sitzung umschaltbar.
  const [dirPref, setDirPref] = useState<DirectionPref>(settings.direction);
  const [typing, setTyping] = useState(settings.typing);
  const [showSettings, setShowSettings] = useState(false);
  // Richtige Tipp-Antwort: Bestätigung kurz zeigen, danach weiter.
  const correctTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCorrect = useRef<(() => void) | null>(null);
  // Antwortzeit der getippten Antwort (für „Als richtig werten“ nach der Prüfung).
  const answerMs = useRef(0);
  useEffect(() => () => { if (correctTimer.current) clearTimeout(correctTimer.current); }, []);
  const [scope, setScope] = useState<"block" | "all">("block");
  const [queue, setQueue] = useState<string[]>([]);
  const [planInfo, setPlanInfo] = useState<Record<string, PlanItem>>({});
  const [planNotes, setPlanNotes] = useState<string[]>([]);
  const [showWhy, setShowWhy] = useState(false);
  const shownAt = useRef(Date.now());
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState("");
  const [judgement, setJudgement] = useState<Judgement | null>(null);
  const [score, setScore] = useState({ right: 0, wrong: 0 });
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [total, setTotal] = useState(0);
  const [feedback, setFeedback] = useState<"right" | "wrong" | null>(null);
  const [sessionKey, setSessionKey] = useState(0);

  const langCards = useMemo(() => cards.filter((c) => !c.deleted && c.lang === lang), [cards, lang]);

  // Warteschlange nur bei Wechsel von Sprache oder Umfang neu aufbauen (nicht bei jeder Änderung).
  useEffect(() => {
    const now = Date.now();
    const ids = new Set(langCards.map((c) => c.id));
    const targetCefr = (user.learnLangs.find((l) => l.lang === lang)?.targetCefr ?? null) as Cefr | null;
    const activeOrigins = [...new Set(langCards.map((c) => c.origin).filter((o): o is string => !!o?.startsWith("challenge:")))];
    const plan = buildPlan(
      langCards.map(toPlannerCard),
      reviews.filter((r) => ids.has(r.cardId)),
      plannerSettings(settings, { targetCefr, activeOrigins }),
      now,
      startOfToday(now),
    );
    const items = scope === "block" ? plan.items.slice(0, settings.blockSize) : plan.items;
    setQueue(items.map((i) => i.cardId));
    setPlanInfo(Object.fromEntries(items.map((i) => [i.cardId, i])));
    setPlanNotes(plan.notes);
    setScore({ right: 0, wrong: 0 });
    setStreak(0);
    setBestStreak(0);
    setFeedback(null);
    setRevealed(false);
    setTyped("");
    setJudgement(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, scope, sessionKey]);

  useEffect(() => {
    setTotal((t) => Math.max(t, queue.length + score.right + score.wrong));
  }, [queue.length, score.right, score.wrong]);

  const current = queue.map((id) => langCards.find((c) => c.id === id)).find(Boolean) as CardRow | undefined;
  // Richtung je Karte: fest eingestellt oder (Auto) nach bisherigen Antworten in beide Richtungen.
  // Bewusst nur beim Kartenwechsel neu bestimmen, nicht wenn die eigene Antwort gespeichert wird.
  const history = useMemo(() => (current ? historyOf(current, reviews) : []), [current?.id, queue.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = useMemo(() => pickDirection(history, dirPref), [history, dirPref]);
  const direction = pick.direction;
  const format = modeFor(direction, typing);
  const recognize = direction === "recognize";
  const dirStats = useMemo(() => directionStats(history), [history]);
  useEffect(() => resetCard(), [dirPref, typing]); // eslint-disable-line react-hooks/exhaustive-deps

  const display = useDisplay();
  // Vorlesen, sobald das Wort in der Zielsprache sichtbar wird.
  const targetVisible = !!current && (recognize || (format === "reverse" && revealed) || (format === "type" && !!judgement));
  useEffect(() => {
    if (!display.autoplay || !targetVisible || !current) return;
    void playPronunciation({ lang: current.lang as LangCode, text: current.lemma, lexemeId: current.lexemeId, mode: display.voice });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [display.autoplay, targetVisible, current?.id, queue.length]);

  useEffect(() => {
    shownAt.current = Date.now();
    setShowWhy(false);
  }, [current?.id, queue.length]);

  const resetCard = () => {
    setRevealed(false);
    setTyped("");
    setJudgement(null);
  };

  const dropCurrent = () => {
    if (!current) return;
    setQueue((q) => q.filter((id) => id !== current.id));
    resetCard();
  };

  /** Vorschau: wann käme die Karte bei dieser Bewertung wieder? */
  const preview = (grade: Grade) => {
    if (!current) return "";
    const now = Date.now();
    const next = scheduleFor(current, reviews, settings, { at: now, grade, mode: format });
    return formatDays((next.dueAt - now) / 86_400_000);
  };

  const finish = (grade: Grade, typedValue: string | null, responseMs = Date.now() - shownAt.current) => {
    if (!current) return;
    recordAnswer(collections, current, { mode: format, grade, typed: typedValue, responseMs });
    const wrong = grade === "again";
    setScore((s) => ({ right: s.right + (wrong ? 0 : 1), wrong: s.wrong + (wrong ? 1 : 0) }));
    setStreak((n) => {
      const next = wrong ? 0 : n + 1;
      setBestStreak((b) => Math.max(b, next));
      return next;
    });
    setFeedback(wrong ? "wrong" : "right");
    setQueue((q) => {
      // Genau die beantwortete Karte entfernen (nicht blind die erste ID – die kann inzwischen gelöscht sein).
      const at = q.indexOf(current.id);
      const rest = at >= 0 ? [...q.slice(0, at), ...q.slice(at + 1)] : q;
      if (!wrong) return rest;
      // Falsche Karte kommt nach ein paar anderen Karten noch einmal dran.
      const later = Math.min(3, rest.length);
      return [...rest.slice(0, later), current.id, ...rest.slice(later)];
    });
    resetCard();
  };

  const submitTyped = () => {
    if (!current || judgement) return;
    // Bedeutung eintippen: jede gespeicherte Bedeutung zählt. Wort eintippen: Japanisch auch als
    // Kana-Lesung (Kanji per Tastatur sind mühsam).
    const reading = kanaReading(current);
    const accepted = recognize ? allGlosses(current).flatMap(answerVariants) : reading ? [current.lemma, reading] : [current.lemma];
    const result = judgeAnswer(accepted, typed);
    setJudgement(result);
    setRevealed(true);
    // Richtig, aber sehr langsam (> 20 s) zählt als „schwer“.
    const ms = Date.now() - shownAt.current;
    answerMs.current = ms;
    if (result.verdict === "correct") {
      // Erst kurz bestätigen („Richtig!“ mit Animation), dann automatisch weiter – Enter geht sofort weiter.
      const grade: Grade = ms > 20_000 ? "hard" : "good";
      const value = typed;
      pendingCorrect.current = () => finish(grade, value, ms);
      correctTimer.current = setTimeout(advanceCorrect, CORRECT_PAUSE_MS);
    }
    // Tippfehler: Korrektur zeigen, Nutzer bestätigt mit "Weiter" (wird als richtig gewertet)
  };

  function advanceCorrect() {
    if (correctTimer.current) clearTimeout(correctTimer.current);
    correctTimer.current = null;
    const run = pendingCorrect.current;
    pendingCorrect.current = null;
    run?.();
  }

  const continueAfterTypo = () => {
    if (!current || !judgement) return;
    if (judgement.verdict === "correct") return advanceCorrect();
    // Tippfehler: richtig, aber unsicher → „schwer“ (kleinerer Zuwachs als „gut“).
    finish(judgement.verdict === "typo" ? "hard" : "again", typed);
  };

  /** „Als richtig werten“: wie eine richtige Tipp-Antwort (gut, bei sehr langsamer Antwort schwer). Optional die Eingabe als Übersetzung merken. */
  const acceptTyped = (saveAsGloss: boolean) => {
    if (!current || !judgement || judgement.verdict === "correct") return;
    if (saveAsGloss) addGloss(collections, current, typed); // bei voller Liste: nur bewerten
    finish(answerMs.current > 20_000 ? "hard" : "good", typed, answerMs.current);
  };

  const glyphLink = hasGlyphLearning(lang) && (
    <Link to="/glyphs" className="small icon-line"><IconLanguages size={15} aria-hidden /> Zeichen lernen (Kana & Kanji)</Link>
  );

  if (langCards.length === 0) {
    return (
      <div className="learn">
        <PageHeader icon={<IconCards size={22} />} title="Lernen" subtitle="Der Planer wählt, was jetzt am meisten bringt" />
        <Empty>
          Noch keine Wörter auf {LANGUAGES[lang].name}. Starte mit dem <Link to="/paths">Lernpfad</Link>, wähle eine{" "}
          <Link to="/collections">Sammlung</Link> oder füge im Chat Wörter hinzu.
        </Empty>
        {glyphLink && <p className="text-center">{glyphLink}</p>}
      </div>
    );
  }

  const target = LANGUAGES[lang].name;
  const native = LANGUAGES[user.nativeLang as LangCode]?.name ?? "Deutsch";
  const glossText = current ? allGlosses(current).join(" · ") : "";
  // Anzeige der Lösung beim Tippen: saubere Hauptform, die übrigen Bedeutungen gedämpft darunter.
  const shownGlosses = current ? allGlosses(current).flatMap((g) => splitAnswers(g).map((a) => answerVariants(a)[0] ?? a)) : [];
  const mainGloss = shownGlosses[0] ?? "";
  const otherGlosses = [...new Set(shownGlosses.slice(1))].filter((g) => g !== mainGloss);
  const nativeCode = user.nativeLang.toUpperCase();

  return (
    <div className="learn">
      {/* Kompakt: eine Zeile mit der aktuellen Einstellung, Details erst auf Tipp. */}
      <button className="learn-summary" onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings}>
        <span>
          {dirPref === "auto" ? "Auto-Richtung" : dirPref === "recognize" ? `${lang.toUpperCase()} → ${nativeCode}` : `${nativeCode} → ${lang.toUpperCase()}`}
          {" · "}{typing ? "Tippen" : "Karteikarte"}{" · "}{scope === "block" ? `Block ${settings.blockSize}` : "alles für heute"}
        </span>
        <IconSettings size={16} aria-hidden />
      </button>
      {showSettings && <div className="learn-controls">
        <div className="segmented three" role="group" aria-label="Richtung">
          {(["auto", "recognize", "produce"] as const).map((d) => (
            <button key={d} className={dirPref === d ? "on" : ""} onClick={() => setDirPref(d)} title={DIR_HINT[d]}>
              {d === "auto" ? "Auto" : d === "recognize" ? `${lang.toUpperCase()} → ${nativeCode}` : `${nativeCode} → ${lang.toUpperCase()}`}
            </button>
          ))}
        </div>
        <div className="segmented" role="group" aria-label="Antwort">
          <button className={!typing ? "on" : ""} onClick={() => setTyping(false)} title="Antwort aufdecken und selbst bewerten">Karteikarte</button>
          <button className={typing ? "on" : ""} onClick={() => setTyping(true)} title="Antwort eintippen, die App prüft">Tippen</button>
        </div>
        <div className="segmented">
          <button className={scope === "block" ? "on" : ""} onClick={() => setScope("block")} title="Die wichtigsten Karten jetzt">
            Lernblock ({settings.blockSize})
          </button>
          <button className={scope === "all" ? "on" : ""} onClick={() => setScope("all")} title="Alles, was heute dran ist">
            Alles für heute
          </button>
        </div>
        <Link to="/stats" className="small icon-line"><IconStats size={15} aria-hidden /> Statistik & Standard-Einstellungen</Link>
        {glyphLink}
      </div>}
      {planNotes.length > 0 && <div className="muted small" role="status">{planNotes.join(" ")}</div>}

      <div className="pack-stats" aria-live="polite">
        <div className="pack-bar" aria-label={`${total - queue.length} von ${total} erledigt`}>
          <span style={{ width: `${total ? Math.round(((total - queue.length) / total) * 100) : 0}%` }} />
        </div>
        <div className="pack-numbers">
          <span>noch <b>{queue.length}</b> von {total}</span>
          <span>
            {score.right + score.wrong > 0 ? `${Math.round((score.right / (score.right + score.wrong)) * 100)} % richtig` : "– % richtig"}
          </span>
          <span key={streak} className={`streak ${streak >= 3 ? "hot" : ""} ${streak > 0 ? "pop" : ""}`}>
            <IconFlame size={16} aria-hidden /> {streak} <span className="muted small">(Serie {bestStreak})</span>
          </span>
        </div>
      </div>

      {!current ? (
        <div className="card center-card celebrate">
          {score.right + score.wrong > 0 && <Confetti />}
          <h2>{score.right + score.wrong > 0 ? "Geschafft!" : "Gerade nichts dran"}</h2>
          <p className="muted">
            {score.right + score.wrong > 0
              ? `${score.right} richtig · ${score.wrong} falsch · beste Serie ${bestStreak} · ${Math.round((score.right / (score.right + score.wrong)) * 100)} % richtig.`
              : "Alle fälligen Wörter sitzen, und das Tageslimit für neue Wörter ist erreicht. Mehr dazu in der Statistik."}
          </p>
          <div className="row center-row">
            <button className="primary" onClick={() => setSessionKey((k) => k + 1)}>Nochmal starten</button>
          </div>
        </div>
      ) : (
        <div className={`flip-scene ${feedback ? `fb-${feedback}` : ""}`} key={`${current.id}-${queue.length}`} onAnimationEnd={() => setFeedback(null)}>
        <div className="card flashcard">
          <div className="row center-row">
            {planInfo[current.id] && (
              <button className="badge subtle why" onClick={() => setShowWhy((v) => !v)} aria-expanded={showWhy} title="Warum jetzt?">
                {KIND_LABEL[planInfo[current.id].kind]} · warum?
              </button>
            )}
            <span className="badge subtle" title={pick.reason}>{recognize ? `${target} → ${native}` : `${native} → ${target}`}</span>
          </div>
          {showWhy && planInfo[current.id] && (
            <ul className="why-list small">
              {planInfo[current.id].reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
              <li>Richtung: {pick.reason}</li>
              <li>
                {target} → {native}: {dirStats.recognize.right} richtig · {dirStats.recognize.n - dirStats.recognize.right} falsch
                {" · "}
                {native} → {target}: {dirStats.produce.right} richtig · {dirStats.produce.n - dirStats.produce.right} falsch
              </li>
              {current.stability ? <li>Stabilität {formatDays(current.stability)} · Schwierigkeit {(current.difficulty ?? 5).toFixed(1)}/10</li> : null}
              <li className="row">
                <button className="link small" onClick={() => { markKnown(collections, current); dropCurrent(); }}>Kenne ich schon</button>
                <button className="link small danger" onClick={() => { setIgnored(collections, current, true); dropCurrent(); }}>Ignorieren</button>
              </li>
            </ul>
          )}

          {recognize ? <PromptWord card={current} /> : <PromptMeaning card={current} />}

          {!typing && (
            <>
              {!revealed ? (
                <button className="primary wide" onClick={() => setRevealed(true)}>
                  {recognize ? "Bedeutung zeigen" : "Wort zeigen"}
                </button>
              ) : (
                <>
                  <div className="answer reveal" key="answer">
                    {recognize ? (
                      glossText || <span className="muted">(keine Bedeutung gespeichert)</span>
                    ) : (
                      <WordView lexemeId={current.lexemeId} lemma={current.lemma} lang={current.lang as LangCode} pronunciation={current.pronunciation} large />
                    )}
                  </div>
                  <CardExtras card={current} />
                  <div className="grades">
                    {GRADES.map((g) => (
                      <button key={g.grade} className={`grade grade-${g.grade}`} onClick={() => finish(g.grade, null)}>
                        <span>{g.label}</span>
                        <small>{preview(g.grade)}</small>
                      </button>
                    ))}
                  </div>
                </>
              )}
            </>
          )}

          {typing && (
            <form
              className="typing"
              onSubmit={(e) => {
                e.preventDefault();
                if (judgement) continueAfterTypo();
                else submitTyped();
              }}
            >
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={recognize ? `Bedeutung auf ${native} eintippen …` : "Wort eintippen …"}
                aria-label="Antwort"
                autoFocus
                disabled={judgement !== null}
                dir={!recognize && current.lang === "fa" ? "rtl" : "ltr"}
                lang={recognize ? user.nativeLang : current.lang}
              />
              {judgement && (
                <div className={`verdict verdict-${judgement.verdict}`} role="status">
                  {judgement.verdict === "correct" && (
                    <span className="verdict-ok">
                      <span className="verdict-check" aria-hidden><IconCheck size={20} strokeWidth={3} /></span> Richtig!
                    </span>
                  )}
                  {!recognize && judgement.verdict !== "wrong" && <WordView lexemeId={current.lexemeId} lemma={current.lemma} lang={current.lang as LangCode} pronunciation={current.pronunciation} />}
                  {recognize && judgement.verdict === "correct" && glossText && <span className="small">{glossText}</span>}
                  {judgement.verdict === "correct" && <span className="verdict-timer" aria-hidden style={{ animationDuration: `${CORRECT_PAUSE_MS}ms` }} />}
                  {judgement.verdict === "typo"
                    ? `Fast – richtig ist „${judgement.expected}“ (ein Tippfehler ist erlaubt).`
                    : judgement.verdict === "correct"
                      ? null
                      : recognize
                        ? `Leider falsch. Richtig wäre „${mainGloss}“.`
                        : `Leider falsch. Richtig wäre „${current.lemma}“${kanaReading(current) ? ` (${kanaReading(current)})` : ""}.`}
                  {recognize && judgement.verdict === "wrong" && otherGlosses.length > 0 && (
                    <span className="small muted"> Weitere Bedeutungen: {otherGlosses.join(" · ")}</span>
                  )}
                </div>
              )}
              {!judgement ? (
                <button className="primary wide" type="submit" disabled={!typed.trim()}>Prüfen</button>
              ) : (
                <>
                  <button className="primary wide" type="submit">Weiter</button>
                  {judgement.verdict !== "correct" && (
                    <button className="small-btn wide" type="button" onClick={() => acceptTyped(false)}>Als richtig werten</button>
                  )}
                  {judgement.verdict === "wrong" && recognize && (
                    <button className="small-btn wide" type="button" onClick={() => acceptTyped(true)}>
                      Als richtig werten und als Übersetzung übernehmen
                    </button>
                  )}
                </>
              )}
            </form>
          )}
          <CefrBadge level={current.cefr} lang={current.lang} />
        </div>
        </div>
      )}
    </div>
  );
}

/** Kleine Konfetti-Explosion am Ende einer Runde. Entfällt bei reduzierter Bewegung (CSS). */
function Confetti() {
  const pieces = Array.from({ length: 36 }, (_, i) => i);
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((i) => (
        <span
          key={i}
          style={{
            left: `${(i * 37) % 100}%`,
            animationDelay: `${(i % 9) * 0.05}s`,
            background: ["#f59e0b", "#4f46e5", "#16a34a", "#e11d48", "#0ea5e9"][i % 5],
            transform: `rotate(${(i * 53) % 360}deg)`,
          }}
        />
      ))}
    </div>
  );
}

function PromptWord({ card }: { card: CardRow }) {
  return <WordView lexemeId={card.lexemeId} lemma={card.lemma} lang={card.lang as LangCode} pronunciation={card.pronunciation} large />;
}

function PromptMeaning({ card }: { card: CardRow }) {
  const all = allGlosses(card).flatMap(splitAnswers);
  return <div className="answer">{all.length ? [...new Set(all)].join(" · ") : <span className="muted">(keine Bedeutung)</span>}</div>;
}

