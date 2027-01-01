import { useEffect, useRef, useState } from "react";
import {
  applyGlyphAnswer,
  formGloss,
  judgeForm,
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
import { allGlosses, cardGlossLang, foreignGlossLang, learnGlosses } from "../../lib/cards";
import { useDisplay } from "../../lib/display";
import { t } from "../../lib/i18n";
import { judgeWord, kanaReading } from "../../lib/kana";
import { formatDays, readLearning } from "../../lib/learning";
import type { CardRow, FormProgressRow } from "../../local/collections";
import { useSession } from "../../session";
import { IconCheck } from "../icons";
import { Furigana, GlossLangTag, Romaji } from "../ui";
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
  /** Später in dieser Runde noch einmal, ohne Wertung. */
  onLater: () => void;
  /** Die Lösung ist zu sehen. */
  onResolved: () => void;
  onDetails: () => void;
}

/**
 * Eine Form lernen: erst kurze Einführung, dann erkennen (Form → Übersetzung der Form, z. B. „ich gehe“) oder bilden
 * (Übersetzung → Form). Lässt sich die Form nicht verlässlich übersetzen, stehen Grundwort und Bezeichnung da.
 */
export function FormTask({ card, item, slot, row, direction, typing, onIntroduced, onAnswer, onLater, onResolved, onDetails }: Props) {
  const { user } = useSession();
  // Beim Erscheinen festlegen, damit das Speichern der eigenen Antwort die Karte nicht umbaut.
  const [intro] = useState(() => !row);
  const [dir] = useState(() => formDirection(row, direction));
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState("");
  const [judgement, setJudgement] = useState<Judgement | null>(null);
  /** Nur das Grundwort genannt: Hinweis, neuer Versuch. */
  const [baseHint, setBaseHint] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const [autoRunning, setAutoRunning] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownAt = useRef(Date.now());
  const display = useDisplay();
  const lang = item.lang as LangCode;
  const recognize = dir === "recognize";
  const glosses = learnGlosses(card).join(" · ");
  const baseReading = kanaReading(card);
  const glossLang = cardGlossLang(card, user.nativeLang) as LangCode;
  const foreign = foreignGlossLang(card, user.nativeLang);
  const translation = formGloss(learnGlosses(card), glossLang, slot);
  const more = translation.all.filter((x) => x !== translation.main);
  /** „Lösung zeigen“ nach dem Hinweis: ohne Wertung weiter. */
  const excused = baseHint && revealed && !judgement;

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

  useEffect(() => {
    if (revealed) onResolved();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealed]);

  const answer = (grade: Grade) => {
    stopAuto();
    onAnswer(grade);
  };

  const submit = () => {
    if (judgement) return answer(judgement.verdict === "wrong" ? "again" : judgement.verdict === "typo" ? "hard" : "good");
    if (!typed.trim()) return;
    let result = judgeForm({
      direction: dir, typed, lang, slot, form: item.form, reading: item.reading, lemma: item.lemma, lemmaReading: baseReading,
      meanings: allGlosses(card), gloss: translation, glossLang,
    });
    // Japanisch auch in Romaji.
    if (lang === "ja" && result.verdict === "wrong") {
      if (!recognize) {
        const romaji = judgeWord({ lang, lemma: item.form, pronunciation: item.reading }, typed);
        result = romaji.verdict === "wrong" && judgeWord(card, typed).verdict === "correct" ? { verdict: "base" } : romaji;
      } else if (judgeWord(card, typed).verdict === "correct") result = translation.main ? { verdict: "base" } : judgeWord(card, typed);
    }
    if (result.verdict === "base") {
      setBaseHint(true);
      setTyped("");
      input.current?.focus();
      return;
    }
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
  /** Übersetzung der Form, z. B. „ich gehe“; weitere Bedeutungen klein darunter. */
  const meaning = translation.main && (
    <div className="form-meaning-block">
      <div className="form-meaning" lang={glossLang} dir="auto">{foreign && <><GlossLangTag lang={foreign} />{" "}</>}{translation.main}</div>
      {more.length > 0 && <div className="muted small" lang={glossLang} dir="auto">{more.join(" · ")}</div>}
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
          {meaning}
          {baseWord}
          <p className="form-hint">{t(slot.hint)}</p>
          <button className="primary wide" autoFocus data-next type="button" onClick={onIntroduced}>{t("Verstanden – gleich abfragen")}</button>
          {detailsButton}
        </>
      ) : (
        <>
          {recognize ? (
            <>
              <div className="muted small">{translation.main ? t("Was heißt diese Form?") : t("Von welchem Wort, und welche Form?")}</div>
              {formWord}
            </>
          ) : translation.main ? (
            <>
              {meaning}
              <div className="form-base-small">
                {baseWord}
                <div className="small">{t("→ {label}", { label: slotLabel(slot.label) })}</div>
              </div>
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
                  {meaning}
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
              {baseHint && !judgement && (
                <div className="verdict verdict-synonym" role="status">
                  {revealed
                    ? <span className="small">{t("Nur das Grundwort war genannt. Das zählt nicht als Fehler, die Form kommt gleich noch einmal.")}</span>
                    : <b>{t("Das Grundwort stimmt. Gesucht ist die passende Form: {slot}.", { slot: slotLabel(slot.label) })}</b>}
                </div>
              )}
              <input
                ref={input}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={!recognize ? t("Form eintippen …") : translation.main ? t("Bedeutung der Form eintippen …") : t("Grundwort oder Bedeutung …")}
                aria-label={t("Antwort")}
                autoFocus
                disabled={judgement !== null || excused}
                dir="auto"
                lang={recognize ? (translation.main ? glossLang : undefined) : lang}
              />
              {excused ? (
                <>
                  <button className="primary wide" type="button" autoFocus data-next onClick={onLater}>{t("Weiter")}</button>
                  {detailsButton}
                </>
              ) : !judgement ? (
                <>
                  <button className="primary wide" type="submit" disabled={!typed.trim()}>{t("Prüfen")}</button>
                  {baseHint && <button className="small-btn wide" type="button" onClick={() => setRevealed(true)}>{t("Lösung zeigen")}</button>}
                </>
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
