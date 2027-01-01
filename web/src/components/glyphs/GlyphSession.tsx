import { useEffect, useMemo, useRef, useState } from "react";
import { buildChoices, gradeAttempt, kanaToRomaji, type Grade, type Strictness } from "@vochat/shared";
import { localText, num, t, tn, uiLang, uiLocale } from "../../lib/i18n";
import { useSession } from "../../session";
import { Romaji } from "../ui";
import { formatKun, glyphAnswer, glyphLang, markGlyphKnown, recordGlyphAnswer, recordTrace, useGlyphStrokes, type GlyphInfo } from "../../lib/glyphs";
import { SpeakButton } from "../SpeakButton";
import { StrokeBoard, type StrokeBoardHandle, type StrokeBoardSummary } from "./StrokeBoard";
import { GlyphAnimation } from "./GlyphAnimation";
import { IconFlame, IconWhy } from "../icons";
import { BackButton } from "../PageHeader";
import { useDetailView } from "../../lib/detail";

export type GlyphMode = "intro" | "recognize" | "trace" | "master";

export const MODE_INFO: Record<GlyphMode, { label: string; hint: string }> = {
  intro: { label: t("Kennenlernen"), hint: t("Neue Zeichen ansehen, hören, nachzeichnen und einmal selbst schreiben") },
  recognize: { label: t("Erkennen"), hint: t("Zeichen sehen, Lesung bzw. Bedeutung wählen") },
  trace: { label: t("Nachzeichnen"), hint: t("Mit Vorlage in der richtigen Strichreihenfolge schreiben") },
  master: { label: t("Masterclass"), hint: t("Aus dem Gedächtnis schreiben – Strichreihenfolge und Richtung zählen") },
};

export interface SessionItem {
  glyph: GlyphInfo;
  kind: "relearn" | "review" | "new";
}

const GRADE_LABEL: Record<Grade, string> = { again: t("Nochmal"), hard: t("Schwer"), good: t("Gut"), easy: t("Leicht") };
const KIND_LABEL: Record<SessionItem["kind"], string> = { relearn: t("festigen"), review: t("wiederholen"), new: t("neu") };

/** Ein Lernblock mit Zeichen: Erkennen, Nachzeichnen oder Masterclass. */
export function GlyphSession({
  lang,
  mode,
  items,
  pool,
  strictness,
  moreNew,
  onStart,
  onExit,
}: {
  lang: string;
  mode: GlyphMode;
  items: SessionItem[];
  pool: GlyphInfo[];
  strictness: Strictness;
  /** So viele neue Zeichen hätte die nächste Kennenlernrunde (0 = alle kennengelernt). */
  moreNew: number;
  onStart: (mode: GlyphMode) => void;
  onExit: () => void;
}) {
  useDetailView();
  const { collections } = useSession();
  const [queue, setQueue] = useState(items);
  const [step, setStep] = useState(0);
  const [score, setScore] = useState({ right: 0, wrong: 0 });
  const [streak, setStreak] = useState(0);
  const requeued = useRef(new Map<string, number>());
  const total = useRef(items.length);
  const current = queue[0];

  const next = (grade: Grade | null) => {
    if (!current) return;
    const wrong = grade === "again";
    if (grade) {
      setScore((s) => ({ right: s.right + (wrong ? 0 : 1), wrong: s.wrong + (wrong ? 1 : 0) }));
      setStreak((n) => (wrong ? 0 : n + 1));
    }
    setQueue((q) => {
      const rest = q.slice(1);
      const times = requeued.current.get(current.glyph.c) ?? 0;
      if (!wrong || times >= 2) return rest;
      requeued.current.set(current.glyph.c, times + 1);
      total.current++;
      const at = Math.min(3, rest.length);
      return [...rest.slice(0, at), { ...current, kind: "relearn" }, ...rest.slice(at)];
    });
    setStep((s) => s + 1);
  };

  const doneCount = total.current - queue.length;
  return (
    <div className="glyph-session">
      <div className="session-head">
        <div className="row gs-top">
          <BackButton onClick={onExit} />
          <span className="badge">{MODE_INFO[mode].label}</span>
          <span className="muted small grow">
            {num(doneCount)}/{num(total.current)}
            {score.right + score.wrong > 0 && <> · {t("{n} % richtig", { n: Math.round((score.right / (score.right + score.wrong)) * 100) })}</>}
          </span>
          <span className={`streak ${streak >= 3 ? "hot" : ""}`}>
            <IconFlame size={16} aria-hidden /> {num(streak)}
          </span>
        </div>
        <div className="pack-bar" aria-hidden>
          <span style={{ width: `${total.current ? Math.round((doneCount / total.current) * 100) : 0}%` }} />
        </div>
      </div>

      {!current ? (
        <div className="card center-card">
          <h2>{score.right + score.wrong > 0 || total.current > 0 ? t("Geschafft!") : t("Gerade nichts dran")}</h2>
          <p className="muted">
            {mode === "intro"
              ? total.current > 0 ? t("{n} Zeichen kennengelernt.", { n: total.current }) : t("Hier kennst du schon alle Zeichen.")
              : mode === "trace"
              ? t("{n} Zeichen nachgezeichnet.", { n: total.current })
              : score.right + score.wrong > 0
                ? t("{right} richtig · {wrong} falsch.", { right: score.right, wrong: score.wrong })
                : t("Alles Fällige sitzt. Wähle eine andere Kategorie oder erhöhe die Zahl neuer Zeichen.")}
          </p>
          {mode === "intro" ? (
            <div className="gs-next">
              {moreNew > 0 && <button className="primary" onClick={() => onStart("intro")}>{tn(moreNew, "{n} weiteres kennenlernen", "{n} weitere kennenlernen")}</button>}
              <button className={moreNew > 0 ? "" : "primary"} onClick={() => onStart("recognize")}>{t("Jetzt erkennen üben")}</button>
              <button onClick={onExit}>{t("Zur Übersicht")}</button>
            </div>
          ) : (
            <button className="primary" onClick={onExit}>{t("Zur Übersicht")}</button>
          )}
        </div>
      ) : mode === "intro" ? (
        <IntroStep
          key={step}
          lang={lang}
          item={current}
          onDone={() => {
            recordTrace(collections, lang, current.glyph);
            next(null);
          }}
          onKnown={() => {
            markGlyphKnown(collections, lang, current.glyph);
            next(null);
          }}
        />
      ) : mode === "recognize" ? (
        <RecognizeStep
          key={step}
          item={current}
          pool={pool}
          onDone={(grade) => {
            recordGlyphAnswer(collections, lang, current.glyph, "read", grade);
            next(grade);
          }}
        />
      ) : mode === "trace" ? (
        <TraceStep
          key={step}
          lang={lang}
          item={current}
          strictness={strictness}
          onDone={() => {
            recordTrace(collections, lang, current.glyph);
            next(null);
          }}
        />
      ) : (
        <MasterStep
          key={step}
          lang={lang}
          item={current}
          strictness={strictness}
          onDone={(grade, mistakes) => {
            recordGlyphAnswer(collections, lang, current.glyph, "write", grade, mistakes);
            next(grade);
          }}
        />
      )}
    </div>
  );
}

/** Lesung und Bedeutung eines Zeichens. */
export function GlyphFacts({ glyph, compact = false }: { glyph: GlyphInfo; compact?: boolean }) {
  if (glyph.script === "farsi" || glyph.script === "farsi_forms") {
    return (
      <div className="glyph-facts">
        <div className="gf-romaji">{glyph.name}</div>
        <div className="gf-reading">{t("Laut: {sound}", { sound: glyph.romaji ?? "" })}</div>
        {!compact && glyph.note && <div className="muted small">{localText(glyph.note)}</div>}
      </div>
    );
  }
  if (glyph.script === "farsi_digits") {
    return (
      <div className="glyph-facts">
        <div className="gf-romaji">{glyph.romaji}</div>
        <div className="muted small">{glyph.name}</div>
      </div>
    );
  }
  if (glyph.script !== "kanji") {
    return (
      <div className="glyph-facts">
        <div className="gf-romaji">{glyph.romaji}</div>
        {!compact && <div className="muted small">{glyph.script === "hiragana" ? t("Hiragana") : t("Katakana")} · {t("{n} Striche", { n: glyph.strokes })}</div>}
      </div>
    );
  }
  return (
    <div className="glyph-facts">
      <div className="gf-meaning">{glyph.meanings?.join(", ") || "—"}</div>
      {!!glyph.on?.length && (
        <div className="gf-reading">
          <span className="muted small">On</span> <span lang="ja">{glyph.on.join("、")}</span> <Romaji text={glyph.on.map(kanaToRomaji).join(", ")} />
        </div>
      )}
      {!!glyph.kun?.length && (
        <div className="gf-reading">
          <span className="muted small">Kun</span> <span lang="ja">{glyph.kun.map(formatKun).join("、")}</span> <Romaji text={glyph.kun.map((k) => kanaToRomaji(formatKun(k))).join(", ")} />
        </div>
      )}
      {!compact && (
        <div className="muted small">
          {t("{n} Striche", { n: glyph.strokes })}{glyph.jlpt ? ` · JLPT N${glyph.jlpt}` : ""}
          {glyph.grade && glyph.grade <= 6 ? ` · ${t("{n}. Klasse", { n: glyph.grade })}` : glyph.grade === 8 ? ` · ${t("Mittelstufe")}` : ""}
          {glyph.freq ? ` · ${t("Häufigkeit #{rank}", { rank: glyph.freq.toLocaleString(uiLocale(), { useGrouping: false }) })}` : ""}
        </div>
      )}
    </div>
  );
}

const FORM_LABEL = [t("Am Anfang"), t("In der Mitte"), t("Am Ende")];

const FORM_PROMPT = { start: t("Schreibe den Buchstaben am Wortanfang"), middle: t("Schreibe den Buchstaben in der Wortmitte"), end: t("Schreibe den Buchstaben am Wortende") };

/** Persisch: wie der Buchstabe im Wort aussieht, und Wörter damit. */
export function GlyphWordForms({ glyph }: { glyph: GlyphInfo }) {
  if (!glyph.forms && !glyph.examples?.length) return null;
  const native = uiLang() === "de" ? "de" : "en";
  return (
    <div className="glyph-word-forms">
      {glyph.forms && (
        <dl className="gwf-forms">
          {glyph.forms.map((f, i) => (
            <div key={FORM_LABEL[i]}>
              <dt className="muted small">{FORM_LABEL[i]}</dt>
              <dd lang="fa" dir="rtl">{f ?? glyph.c}</dd>
            </div>
          ))}
        </dl>
      )}
      {glyph.forms && !glyph.forms[0] && <p className="muted small">{t("Verbindet sich nicht mit dem nächsten Buchstaben.")}</p>}
      <ul className="gwf-examples">
        {glyph.examples?.map((e) => (
          <li key={e.w}>
            <b lang="fa" dir="rtl">{e.w}</b> <SpeakButton lang="fa" text={e.w} />
            <span className="muted">{e.r}{glyph.script === "farsi_digits" ? "" : ` · ${e[native]}`}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Ein neues Zeichen kennenlernen: ansehen, im Wort sehen, nachzeichnen, einmal aus dem Gedächtnis schreiben. Keine Lernpunkte. */
function IntroStep({ lang, item, onDone, onKnown }: { lang: string; item: SessionItem; onDone: () => void; onKnown: () => void }) {
  const { glyph } = item;
  const strokes = useGlyphStrokes(lang, glyph);
  const inWords = !!glyph.forms || !!glyph.examples?.length;
  const steps = ["look", ...(inWords ? ["words"] : []), "trace", "write"];
  const [at, setAt] = useState(0);
  const [done, setDone] = useState(false);
  const step = steps[at];
  const label: Record<string, string> = { look: t("Zeichen"), words: t("Im Wort"), trace: t("Nachzeichnen"), write: t("Schreiben") };
  const forward = () => {
    setDone(false);
    if (at + 1 < steps.length) setAt(at + 1);
    else onDone();
  };
  if (!strokes) return <div className="card center-card muted">{t("Lade Strichdaten …")}</div>;
  const drawing = step === "trace" || step === "write";
  return (
    <div className="card glyph-card glyph-intro" data-glyph-step={step}>
      <ol className="intro-steps">
        {steps.map((s, i) => (
          <li key={s} className={i === at ? "on" : i < at ? "done" : ""} aria-current={i === at ? "step" : undefined}>{label[s]}</li>
        ))}
      </ol>
      <div className="glyph-intro-body">
        {step === "look" && (
          <>
            <div className="glyph-intro-look">
              <div className="glyph-big" lang={glyphLang(glyph)}>{glyph.c}</div>
              {strokes && <GlyphAnimation strokes={strokes} label={t("Strichreihenfolge von {char}", { char: glyph.c })} />}
            </div>
            <GlyphFacts glyph={glyph} />
            {glyph.script !== "kanji" && glyph.script !== "farsi_forms" && <div className="glyph-intro-speak"><SpeakButton lang={glyphLang(glyph)} text={glyph.c} /></div>}
          </>
        )}
        {step === "words" && <GlyphWordForms glyph={glyph} />}
        {drawing && strokes && (
          <>
            {step === "write" ? <WritePrompt glyph={glyph} /> : <GlyphFacts glyph={glyph} compact />}
            <div className="board-pair">
              <StrokeBoard
                key={step}
                strokes={strokes}
                mode={step === "trace" ? "trace" : "recall"}
                strictness="relaxed"
                looseDots={glyphLang(glyph) === "fa"}
                autoHintAfter={step === "trace" ? 1 : 2}
                label={label[step!]}
                onComplete={() => setDone(true)}
              />
            </div>
          </>
        )}
      </div>
      <div className="intro-actions">
        <button type="button" onClick={() => { setDone(false); setAt(at - 1); }} disabled={at === 0}>{t("Zurück")}</button>
        <button type="button" className="primary" onClick={forward} disabled={drawing && !done} data-next>{t("Weiter")}</button>
        <button type="button" className="small-btn intro-known" onClick={onKnown}>{t("Schon bekannt")}</button>
      </div>
    </div>
  );
}

/** Aufgabe für das Schreiben: Kana → Romaji, Kanji → Bedeutung + Lesungen. */
function WritePrompt({ glyph }: { glyph: GlyphInfo }) {
  return (
    <div className="write-prompt">
      <span className="muted small">
        {glyph.script === "farsi_forms" ? FORM_PROMPT[glyph.row as keyof typeof FORM_PROMPT] : glyph.script === "farsi" ? t("Schreibe den Buchstaben") : glyph.script === "farsi_digits" ? t("Schreibe die Ziffer") : glyph.script === "kanji" ? t("Schreibe das Kanji für") : glyph.script === "hiragana" ? t("Schreibe das Hiragana") : t("Schreibe das Katakana")}
      </span>
      <GlyphFacts glyph={glyph} compact />
    </div>
  );
}

function RecognizeStep({ item, pool, onDone }: { item: SessionItem; pool: GlyphInfo[]; onDone: (grade: Grade) => void }) {
  const { glyph } = item;
  const shownAt = useRef(Date.now());
  const options = useMemo(() => buildChoices(glyph, pool.filter((g) => g.script === glyph.script), glyphAnswer, 4), [glyph, pool]);
  const correct = glyphAnswer(glyph);
  const [picked, setPicked] = useState<{ value: string; ms: number } | null>(null);
  const right = picked?.value === correct;
  const grade: Grade = !picked ? "again" : !right ? "again" : picked.ms > 9000 ? "hard" : picked.ms < 2500 ? "easy" : "good";

  useEffect(() => {
    if (!picked) return;
    const onKey = (e: KeyboardEvent) => e.key === "Enter" && onDone(grade);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className={`card glyph-card ${picked ? (right ? "fb-right" : "fb-wrong") : ""}`}>
      <span className="badge subtle">{KIND_LABEL[item.kind]}</span>
      <div className="glyph-big" lang={glyphLang(glyph)}>{glyph.c}</div>
      <div className="choice-grid">
        {options.map((o, i) => (
          <button
            key={o}
            className={`choice ${picked && o === correct ? "is-right" : ""} ${picked?.value === o && o !== correct ? "is-wrong" : ""}`}
            disabled={!!picked}
            onClick={() => setPicked({ value: o, ms: Date.now() - shownAt.current })}
          >
            <span className="choice-key muted small">{i + 1}</span> {o}
          </button>
        ))}
      </div>
      {picked && (
        <>
          <div className={`verdict verdict-${right ? "correct" : "wrong"}`} role="status">
            {right ? t("Richtig!") : t("Richtig wäre „{word}“.", { word: correct })}
          </div>
          <GlyphFacts glyph={glyph} />
          <button className="primary wide" onClick={() => onDone(grade)} autoFocus>{t("Weiter")}</button>
        </>
      )}
      <KeyChoices enabled={!picked} count={options.length} onPick={(i) => setPicked({ value: options[i]!, ms: Date.now() - shownAt.current })} />
    </div>
  );
}

/** Ziffern 1–4 wählen eine Antwort. */
function KeyChoices({ enabled, count, onPick }: { enabled: boolean; count: number; onPick: (i: number) => void }) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const n = Number(e.key);
      if (n >= 1 && n <= count) onPick(n - 1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return null;
}

function TraceStep({ lang, item, strictness, onDone }: { lang: string; item: SessionItem; strictness: Strictness; onDone: () => void }) {
  const strokes = useGlyphStrokes(lang, item.glyph);
  const [result, setResult] = useState<StrokeBoardSummary | null>(null);
  const [round, setRound] = useState(0);
  if (!strokes) return <div className="card center-card muted">{t("Lade Strichdaten …")}</div>;
  return (
    <div className="card glyph-card">
      <div className="row center-row">
        <span className="badge subtle">{KIND_LABEL[item.kind]}</span>
      </div>
      <GlyphFacts glyph={item.glyph} compact />
      <div className="board-pair">
        <StrokeBoard
          key={round}
          strokes={strokes}
          mode="trace"
          strictness={strictness}
          autoHintAfter={1}
          looseDots={glyphLang(item.glyph) === "fa"}
          label={t("Nachzeichnen: {char}", { char: item.glyph.c })}
          onComplete={setResult}
        />
      </div>
      {result ? (
        <>
          <AttemptLine summary={result} />
          <div className="row center-row">
            <button onClick={() => { setResult(null); setRound((r) => r + 1); }}>{t("Nochmal")}</button>
            <button className="primary" onClick={onDone} autoFocus>{t("Weiter")}</button>
          </div>
        </>
      ) : (
        <p className="muted small text-center">{t("Folge der Vorlage – der Punkt zeigt, wo der nächste Strich beginnt.")}</p>
      )}
    </div>
  );
}

function MasterStep({
  lang,
  item,
  strictness,
  onDone,
}: {
  lang: string;
  item: SessionItem;
  strictness: Strictness;
  onDone: (grade: Grade, mistakes: number) => void;
}) {
  const strokes = useGlyphStrokes(lang, item.glyph);
  // Neue Zeichen: erst ansehen und nachzeichnen, dann aus dem Gedächtnis.
  const [phase, setPhase] = useState<"intro" | "recall" | "result">(item.kind === "new" ? "intro" : "recall");
  const [result, setResult] = useState<{ summary: StrokeBoardSummary; grade: Grade } | null>(null);
  const [gaveUp, setGaveUp] = useState(false);
  const board = useRef<StrokeBoardHandle>(null);

  if (!strokes) return <div className="card center-card muted">{t("Lade Strichdaten …")}</div>;

  if (phase === "intro") {
    return (
      <div className="card glyph-card">
        <div className="row center-row">
          <span className="badge">{t("neu")}</span>
          <span className="muted small">{t("Sieh dir die Strichreihenfolge an und zeichne einmal nach.")}</span>
        </div>
        <GlyphFacts glyph={item.glyph} />
        <div className="board-pair">
          <GlyphAnimation strokes={strokes} label={t("Strichreihenfolge von {char}", { char: item.glyph.c })} />
          <StrokeBoard strokes={strokes} mode="trace" strictness="relaxed" looseDots={glyphLang(item.glyph) === "fa"} autoHintAfter={1} label={t("Nachzeichnen")} onComplete={() => setTimeout(() => setPhase("recall"), 450)} />
        </div>
        <button className="link small text-center" onClick={() => setPhase("recall")}>{t("Gleich aus dem Gedächtnis schreiben")}</button>
      </div>
    );
  }

  const finish = (summary: StrokeBoardSummary) => {
    const grade = gaveUp ? "again" : gradeAttempt(summary);
    setResult({ summary, grade });
    setPhase("result");
  };

  return (
    <div className={`card glyph-card ${result ? (result.grade === "again" ? "fb-wrong" : "fb-right") : ""}`}>
      <div className="row center-row">
        <span className="badge subtle">{KIND_LABEL[item.kind]}</span>
      </div>
      <WritePrompt glyph={item.glyph} />
      <div className="board-pair">
        <StrokeBoard
          ref={board}
          strokes={strokes}
          mode={gaveUp ? "trace" : "recall"}
          strictness={strictness}
          autoHintAfter={3}
          looseDots={glyphLang(item.glyph) === "fa"}
          showNumbers={phase === "result"}
          disabled={phase === "result"}
          label={t("Aus dem Gedächtnis schreiben")}
          onComplete={finish}
        />
        {phase === "result" && <GlyphAnimation strokes={strokes} label={t("Lösung: {char}", { char: item.glyph.c })} />}
      </div>
      {phase === "result" && result ? (
        <>
          <div className={`verdict verdict-${result.grade === "again" ? "wrong" : "correct"}`} role="status">
            <b>{GRADE_LABEL[result.grade]}</b> – <span lang={glyphLang(item.glyph)}>{item.glyph.c}</span>
          </div>
          <AttemptLine summary={result.summary} />
          <button className="primary wide" onClick={() => onDone(result.grade, result.summary.mistakes)} autoFocus>{t("Weiter")}</button>
        </>
      ) : (
        <div className="row center-row">
          <button className="small-btn" onClick={() => board.current?.hint()} title={t("Nächsten Strich zeigen (zählt als Hilfe)")}>
            <IconWhy size={15} aria-hidden /> {t("Hinweis")}
          </button>
          {!gaveUp && (
            <button
              className="small-btn"
              onClick={() => setGaveUp(true)}
              title={t("Zählt als falsch; die Vorlage erscheint und du schreibst das Zeichen fertig")}
            >
              {t("Weiß ich nicht")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function AttemptLine({ summary }: { summary: StrokeBoardSummary }) {
  return (
    <div className="attempt-line small">
      <span>{t("Genauigkeit")} <b>{t("{n} %", { n: Math.round(summary.accuracy * 100) })}</b></span>
      <span>{summary.mistakes === 0 ? t("fehlerfrei") : t("{n} Fehler", { n: summary.mistakes })}</span>
      {summary.hints > 0 && <span>{tn(summary.hints, "{n} Hilfe", "{n} Hilfen")}</span>}
      {summary.responseMs !== null && <span>{t("{n} s", { n: (summary.responseMs / 1000).toFixed(1) })}</span>}
    </div>
  );
}
