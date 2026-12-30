import { useEffect, useRef, useState } from "react";
import {
  answerVariants,
  applyGlyphAnswer,
  judgeAnswer,
  LANGUAGES,
  slotLabel,
  withFurigana,
  wordRomaji,
  type DirectionPref,
  type FormItem,
  type GrammarSlot,
  type Grade,
  type Judgement,
  type LangCode,
} from "@vochat/shared";
import { playPronunciation } from "../../lib/audio";
import { allGlosses, learnGlosses } from "../../lib/cards";
import { useDisplay } from "../../lib/display";
import { t } from "../../lib/i18n";
import { judgeWord, kanaReading } from "../../lib/kana";
import { formatDays, readLearning } from "../../lib/learning";
import type { CardRow, FormProgressRow } from "../../local/collections";
import { IconCheck } from "../icons";
import { Furigana, Romaji } from "../ui";
import { SpeakButton } from "../SpeakButton";
import "./forms.css";

const GRADES: { grade: Grade; label: string }[] = [
  { grade: "again", label: t("Nochmal") },
  { grade: "hard", label: t("Schwer") },
  { grade: "good", label: t("Gut") },
  { grade: "easy", label: t("Leicht") },
];

/** Auto: neue Formen erst erkennen, sobald sie sitzen bilden. */
export const formDirection = (row: FormProgressRow | undefined, pref: DirectionPref): "recognize" | "produce" =>
  pref !== "auto" ? pref : row?.track && row.track.lastGrade !== "again" && row.track.stability >= 3 ? "produce" : "recognize";

interface Props {
  card: CardRow;
  item: FormItem;
  slot: GrammarSlot;
  /** Fehlt, solange die Form noch nicht eingeführt ist. */
  row: FormProgressRow | undefined;
  direction: DirectionPref;
  typing: boolean;
  onIntroduced: () => void;
  onAnswer: (grade: Grade) => void;
  onDetails: () => void;
}

/** Eine Form lernen: erst kurze Einführung, dann erkennen (Form → Grundwort) oder bilden (Grundwort → Form). */
export function FormTask({ card, item, slot, row, direction, typing, onIntroduced, onAnswer, onDetails }: Props) {
  // Beim Erscheinen festlegen, damit das Speichern der eigenen Antwort die Karte nicht umbaut.
  const [intro] = useState(() => !row);
  const [dir] = useState(() => formDirection(row, direction));
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState("");
  const [judgement, setJudgement] = useState<Judgement | null>(null);
  const [autoRunning, setAutoRunning] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownAt = useRef(Date.now());
  const display = useDisplay();
  const lang = item.lang as LangCode;
  const recognize = dir === "recognize";
  const glosses = learnGlosses(card).join(" · ");
  const baseReading = kanaReading(card);

  const stopAuto = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setAutoRunning(false);
  };
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  // Vorlesen, sobald die Form sichtbar wird.
  const formVisible = intro || recognize || revealed;
  useEffect(() => {
    if (display.autoplay && formVisible) void playPronunciation({ lang, text: item.form, mode: display.voice });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [display.autoplay, formVisible]);

  const answer = (grade: Grade) => {
    stopAuto();
    onAnswer(grade);
  };

  const submit = () => {
    if (judgement) return answer(judgement.verdict === "wrong" ? "again" : judgement.verdict === "typo" ? "hard" : "good");
    const accepted = recognize
      ? [item.lemma, ...(baseReading ? [baseReading] : []), ...allGlosses(card).flatMap(answerVariants)]
      : [item.form, ...(item.reading ? [item.reading] : [])];
    let result = judgeAnswer(accepted, typed);
    // Japanisch auch in Romaji.
    if (lang === "ja" && result.verdict === "wrong") result = judgeWord(recognize ? card : { lang, lemma: item.form, pronunciation: item.reading }, typed);
    setJudgement(result);
    setRevealed(true);
    const ms = Date.now() - shownAt.current;
    const { autoAdvanceMs } = readLearning();
    if (result.verdict === "correct" && autoAdvanceMs > 0) {
      timer.current = setTimeout(() => answer(ms > 20_000 ? "hard" : "good"), autoAdvanceMs);
      setAutoRunning(true);
    }
  };

  const preview = (grade: Grade) => {
    const now = Date.now();
    const next = applyGlyphAnswer(row?.track ?? null, grade, now, readLearning().retention, item.id);
    return formatDays((next.dueAt - now) / 86_400_000);
  };

  const formWord = (
    <div className="form-word">
      <span className="form-text" lang={lang} dir={LANGUAGES[lang].dir}><Furigana text={withFurigana(item.form, item.reading)} /></span>
      <SpeakButton lang={lang} text={item.form} />
      {item.reading && item.reading !== item.form && !(display.furigana && withFurigana(item.form, item.reading) !== item.form) && <span className="muted form-reading">{item.reading}</span>}
      {lang === "ja" && <Romaji text={wordRomaji(item.form, item.reading)} />}
    </div>
  );
  const baseWord = (
    <div className="form-base">
      <span lang={lang} dir={LANGUAGES[lang].dir}><Furigana text={withFurigana(card.lemma, baseReading)} /></span>
      {baseReading && !(display.furigana && withFurigana(card.lemma, baseReading) !== card.lemma) && <span className="muted"> ({baseReading})</span>}
      {lang === "ja" && <> <Romaji text={wordRomaji(card.lemma, baseReading)} /></>}
      {glosses && <span className="muted"> · {glosses}</span>}
    </div>
  );
  const detailsButton = (
    <button className="small-btn wide" type="button" onClick={() => { stopAuto(); onDetails(); }}>{t("Details zum Wort")}</button>
  );

  return (
    <div className="card flashcard form-card" data-form-task={intro ? "intro" : dir}>
      <div className="row center-row">
        <span className="badge form-badge">{intro ? t("Neue Form") : recognize ? t("Form erkennen") : t("Form bilden")}</span>
        {!intro && row && !row.track && <span className="badge subtle">{t("neu")}</span>}
      </div>

      {intro ? (
        <>
          <div className="form-label">{slotLabel(slot.label)}</div>
          {formWord}
          {baseWord}
          <p className="form-hint">{t(slot.hint)}</p>
          <button className="primary wide" autoFocus data-next type="button" onClick={onIntroduced}>{t("Verstanden – gleich abfragen")}</button>
          {detailsButton}
        </>
      ) : (
        <>
          {recognize ? (
            <>
              <div className="muted small">{t("Von welchem Wort, und welche Form?")}</div>
              {formWord}
            </>
          ) : (
            <>
              <div className="form-base-prompt">{baseWord}</div>
              <div className="form-label">{t("→ {label}", { label: slotLabel(slot.label) })}</div>
            </>
          )}

          {revealed && (
            <div className="reveal form-solution" role="status">
              {judgement && (
                <div className={`verdict verdict-${judgement.verdict}`}>
                  {judgement.verdict === "correct" ? (
                    <span className="verdict-ok">
                      <span className="verdict-check" aria-hidden><IconCheck size={20} strokeWidth={3} /></span> {t("Richtig!")}
                    </span>
                  ) : judgement.verdict === "typo" ? (
                    t("Fast – richtig ist „{word}“ (ein Tippfehler ist erlaubt).", { word: judgement.expected })
                  ) : (
                    t("Leider falsch.")
                  )}
                  {judgement.verdict === "correct" && autoRunning && <span className="verdict-timer" aria-hidden style={{ animationDuration: `${readLearning().autoAdvanceMs}ms` }} />}
                </div>
              )}
              {recognize ? (
                <>
                  {baseWord}
                  <div className="form-label">{slotLabel(slot.label)}</div>
                </>
              ) : (
                formWord
              )}
              <p className="form-hint">{t(slot.hint)}</p>
            </div>
          )}

          {!typing && !revealed && (
            <button className="primary wide" autoFocus data-next type="button" onClick={() => setRevealed(true)}>
              {recognize ? t("Auflösen") : t("Form zeigen")}
            </button>
          )}
          {!typing && revealed && (
            <>
              {detailsButton}
              <div className="grades">
                {GRADES.map((g) => (
                  <button key={g.grade} type="button" className={`grade grade-${g.grade}`} autoFocus={g.grade === "good"} data-next={g.grade === "good" || undefined} onClick={() => answer(g.grade)}>
                    <span>{g.label}</span>
                    <small>{preview(g.grade)}</small>
                  </button>
                ))}
              </div>
            </>
          )}

          {typing && (
            <form className="typing" onSubmit={(e) => { e.preventDefault(); submit(); }}>
              <input
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={recognize ? t("Grundwort oder Bedeutung …") : t("Form eintippen …")}
                aria-label={t("Antwort")}
                autoFocus
                disabled={judgement !== null}
                dir="auto"
                lang={recognize ? undefined : lang}
              />
              {!judgement ? (
                <button className="primary wide" type="submit" disabled={!typed.trim()}>{t("Prüfen")}</button>
              ) : (
                <>
                  <button className="primary wide" type="submit" autoFocus data-next>{t("Weiter")}</button>
                  {judgement.verdict !== "correct" && (
                    <button className="small-btn wide" type="button" onClick={() => answer("good")}>{t("Als richtig werten")}</button>
                  )}
                  {detailsButton}
                </>
              )}
            </form>
          )}
        </>
      )}
    </div>
  );
}
