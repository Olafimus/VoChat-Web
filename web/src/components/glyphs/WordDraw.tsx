import { useEffect, useRef, useState } from "react";
import { drawUnits, drawnText, gradeDrawnWord, type DrawUnit, type GlyphAttemptSummary, type LangCode, type Strictness } from "@vochat/shared";
import { loadGlyphIndex, loadStrokes } from "../../lib/glyphs";
import { num, t, tx } from "../../lib/i18n";
import { prefs } from "../../lib/prefs";
import { IconWhy } from "../icons";
import { StrokeBoard, type StrokeBoardHandle } from "./StrokeBoard";

export interface WordDrawResult {
  grade: "again" | "hard" | "good";
  mistakes: number;
  hints: number;
}

type Step = DrawUnit & { strokes: string[] | null };

const POSITION: Record<NonNullable<DrawUnit["position"]>, string> = {
  start: t("am Wortanfang verbunden"),
  middle: t("in der Mitte, beidseitig verbunden"),
  end: t("am Ende verbunden"),
  single: t("unverbunden"),
};

/** Dieselbe Strenge wie beim Zeichenlernen. */
function strictness(): Strictness {
  try {
    const s = (JSON.parse(prefs.get("vochat.glyphs.settings") ?? "{}") as { strictness?: Strictness }).strictness;
    return s === "relaxed" || s === "strict" ? s : "normal";
  } catch {
    return "normal";
  }
}

/** Zeichen des Worts mit Strichdaten; was es dort nicht gibt, bleibt ohne Striche und wird vorgegeben. */
async function loadSteps(word: string, lang: LangCode): Promise<Step[]> {
  const known = new Map((await loadGlyphIndex(lang)).glyphs.map((g) => [g.c, g]));
  return Promise.all(
    drawUnits(word, lang).map(async (u) => {
      const glyph = u.glyph ? known.get(u.glyph) : undefined;
      return { ...u, strokes: glyph ? await loadStrokes(lang, glyph) : null };
    }),
  );
}

/** Nächstes zu malendes Zeichen ab `from`; Vorgegebenes wird übersprungen. */
const nextStep = (steps: Step[], from: number) => {
  let i = from;
  while (i < steps.length && !steps[i]!.strokes) i++;
  return i;
};

/**
 * Ein Wort Zeichen für Zeichen aus dem Gedächtnis malen. Der geschriebene Teil steht darüber und wächst mit.
 * `onUnavailable`: keine Strichdaten (offline noch nie geladen oder nichts Malbares), die Seite fragt dann per Tippen.
 */
export function WordDraw({ word, lang, onDone, onGiveUp, onUnavailable }: {
  word: string;
  lang: LangCode;
  onDone: (result: WordDrawResult) => void;
  onGiveUp: () => void;
  onUnavailable: () => void;
}) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [at, setAt] = useState(0);
  /** Erstes Zeichen passt nicht: vielleicht hat man ein anderes Wort mit derselben Bedeutung im Kopf. */
  const [missedFirst, setMissedFirst] = useState(false);
  const [clue, setClue] = useState(false);
  const parts = useRef<GlyphAttemptSummary[]>([]);
  const board = useRef<StrokeBoardHandle>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const unavailable = useRef(onUnavailable);
  unavailable.current = onUnavailable;

  useEffect(() => {
    let alive = true;
    loadSteps(word, lang).then(
      (list) => {
        if (!alive) return;
        const first = nextStep(list, 0);
        if (first >= list.length) return unavailable.current();
        setSteps(list);
        setAt(first);
      },
      () => alive && unavailable.current(),
    );
    return () => {
      alive = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, [word, lang]);

  // Niedrige Bildschirme: Feld und Knöpfe über die untere Leiste holen (rückt nur, wenn es nicht passt).
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (steps) root.current?.scrollIntoView({ block: "nearest" });
  }, [steps]);

  if (!steps) return <div className="word-draw muted" role="status">{t("Lade Strichdaten …")}</div>;

  const step = steps[at]!;
  const drawable = steps.filter((s) => s.strokes);
  const n = drawable.indexOf(step) + 1;

  const complete = (summary: GlyphAttemptSummary) => {
    parts.current.push(summary);
    // Das fertige Zeichen kurz stehen lassen, dann weiter.
    timer.current = setTimeout(() => {
      const next = nextStep(steps, at + 1);
      if (next < steps.length) return setAt(next);
      const sum = (key: "mistakes" | "hints") => parts.current.reduce((total, p) => total + p[key], 0);
      onDone({ grade: gradeDrawnWord(parts.current), mistakes: sum("mistakes"), hints: sum("hints") });
    }, 350);
  };

  return (
    <div className="word-draw" ref={root}>
      <div className="word-draw-text" lang={lang} dir={lang === "fa" ? "rtl" : "ltr"} aria-label={t("Bisher geschrieben")}>
        {drawnText(steps, at)}
        <span className="word-draw-caret" aria-hidden />
      </div>
      <div className="small muted" aria-live="polite">
        {t("Zeichen {n} von {total}", { n, total: drawable.length })}
        {step.position && ` · ${POSITION[step.position]}`}
      </div>
      <StrokeBoard
        key={`${at}-${n === 1 && clue}`}
        ref={board}
        strokes={step.strokes!}
        mode="recall"
        strictness={strictness()}
        autoHintAfter={3}
        looseDots={lang === "fa"}
        label={t("Zeichen {n} von {total}", { n, total: drawable.length })}
        onStroke={(r) => n === 1 && r.verdict !== "ok" && setMissedFirst(true)}
        onComplete={complete}
      />
      {n === 1 && clue && (
        <div className="small" role="status">
          {tx("Das gesuchte Wort beginnt mit {letter} und hat {n} Zeichen. Kein Punktabzug.", { letter: <b><bdi lang={lang}>{[...word][0]}</bdi></b>, n: num(steps.length) })}
        </div>
      )}
      <div className="row center-row">
        <button type="button" className="small-btn" onClick={() => board.current?.hint()} title={t("Nächsten Strich zeigen (zählt als Hilfe)")}>
          <IconWhy size={15} aria-hidden /> {t("Hinweis")}
        </button>
        <button type="button" className="small-btn" onClick={onGiveUp}>{t("Weiß ich nicht")}</button>
        {n === 1 && missedFirst && !clue && (
          <button type="button" className="small-btn" onClick={() => setClue(true)}>{t("Anderes Wort im Kopf?")}</button>
        )}
      </div>
    </div>
  );
}
