import { useEffect, useRef, useState } from "react";
import { formReading, groupForms, introExamples, LANGUAGES, withFurigana, wordRomaji, type Judgement, type LangCode, type LexemeDetail } from "@vochat/shared";
import { playPronunciation } from "../lib/audio";
import { cardGlossLang, foreignGlossLang, learnGlosses } from "../lib/cards";
import { useDisplay } from "../lib/display";
import { t, translateMessage, tx } from "../lib/i18n";
import { judgeWord, kanaReading } from "../lib/kana";
import { useSession } from "../session";
import type { CardRow } from "../local/collections";
import { IconCheck } from "./icons";
import { useLexemeDetail } from "./LexemeInfo";
import { TapHint } from "./TapWords";
import { CefrBadge, GlossLangTag, Lemma, Sentence, Translation } from "./ui";
import { WordView } from "./WordView";
import "./intro.css";

type Step = "word" | "examples" | "forms" | "write";

const STEP_LABEL: Record<Step, () => string> = {
  word: () => t("Wort"),
  examples: () => t("Beispiele"),
  forms: () => t("Formen"),
  write: () => t("Schreiben"),
};

const ARTICLE: Record<string, string> = { m: "der", f: "die", n: "das" }; // i18n-ok
/** So lange wird höchstens auf das Wörterbuch gewartet, bevor es ohne dessen Angaben weitergeht. */
const DETAIL_WAIT_MS = 4000;
const MAX_EXAMPLES = 3;
const MAX_GROUPS = 2;
const MAX_ROWS = 6;

interface Props {
  card: CardRow;
  /** Wort einmal selbst geschrieben. */
  onDone: () => void;
  /** „Schon bekannt“. */
  onKnown: () => void;
  /** Richtig geschrieben. */
  onResolved?: () => void;
}

/**
 * Ein neues Wort kennenlernen: Grundform, Beispiele, Formen und zuletzt aus der Bedeutung selbst schreiben.
 * Schritte ohne Inhalt entfallen. Gibt keine Lernpunkte.
 */
export function IntroTask({ card, onDone, onKnown, onResolved }: Props) {
  const { user } = useSession();
  const lang = card.lang as LangCode;
  const { detail, error } = useLexemeDetail(card.lexemeId, lang);
  const display = useDisplay();
  const [step, setStep] = useState<Step>("word");
  const [typed, setTyped] = useState("");
  const [judgement, setJudgement] = useState<Judgement | null>(null);
  const [waited, setWaited] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const primary = useRef<HTMLButtonElement>(null);
  const loading = card.lexemeId !== null && !detail && !error && !waited;

  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), DETAIL_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (display.autoplay) void playPronunciation({ lang, text: card.lemma, lexemeId: card.lexemeId, mode: display.voice });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [display.autoplay]);
  // Enter führt immer zum nächsten Schritt: Eingabefeld bzw. Hauptknopf bekommen den Fokus.
  useEffect(() => {
    (step === "write" && !judgement ? input.current : primary.current)?.focus({ preventScroll: true });
  }, [step, judgement, loading]);

  // Eigene Sätze zuerst, dann die aus dem Wörterbuch (vom Server vom einfachen zum schwierigen geordnet).
  const examples = introExamples<{ text: string; translation?: string | null; translationLang?: string | null; romanization?: string | null; furigana?: string | null }>(
    [...(card.examples ?? []), ...(detail?.examples ?? [])].filter((e, i, all) => all.findIndex((x) => x.text === e.text) === i),
    lang,
    MAX_EXAMPLES,
  );
  const forms = detail && (detail.forms?.length || detail.formLexemes?.length) ? detail : null;
  const steps: Step[] = ["word", ...(examples.length ? (["examples"] as const) : []), ...(forms ? (["forms"] as const) : []), "write"];
  const at = Math.max(0, steps.indexOf(step));

  const glosses = learnGlosses(card);
  const foreign = foreignGlossLang(card, user.nativeLang);
  const meaning = glosses.length ? (
    <>{foreign && <><GlossLangTag lang={foreign} />{" "}</>}{glosses.join(" · ")}</>
  ) : (
    <span className="muted">{t("(keine Bedeutung gespeichert)")}</span>
  );
  const reading = kanaReading(card);
  const article = lang === "de" && detail?.pos === "noun" && !/^(der|die|das)\s/i.test(card.lemma) ? ARTICLE[detail.gender ?? ""] : undefined;
  const passed = !!judgement && judgement.verdict !== "wrong";

  useEffect(() => {
    if (passed) onResolved?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [passed]);

  const submit = () => {
    if (step !== "write") {
      if (!loading) setStep(steps[at + 1] ?? "write");
      return;
    }
    if (passed) return onDone();
    if (judgement) {
      // Falsch: noch einmal verdeckt schreiben.
      setTyped("");
      setJudgement(null);
      return;
    }
    if (!typed.trim()) return;
    setJudgement(judgeWord(card, typed));
  };
  const back = () => {
    setTyped("");
    setJudgement(null);
    setStep(steps[at - 1] ?? "word");
  };

  const headword = <Lemma lang={lang} romaji={wordRomaji(card.lemma, reading)} furigana={withFurigana(card.lemma, reading)}>{card.lemma}</Lemma>;
  const word = <WordView lexemeId={card.lexemeId} lemma={card.lemma} lang={lang} pronunciation={card.pronunciation} large />;

  return (
    <form
      className="card flashcard intro-card"
      data-intro-step={step}
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <span className="badge intro-badge">{t("Kennenlernen")}</span>
      <ol className="intro-steps">
        {steps.map((s, i) => (
          <li key={s} className={i === at ? "on" : i < at ? "done" : ""} aria-current={i === at ? "step" : undefined}>
            {STEP_LABEL[s]()}
          </li>
        ))}
      </ol>

      <div className="intro-body">
        {step === "word" && (
          <>
            {article && <span className="intro-article" lang="de">{article}</span>}
            {word}
            <div className="answer" lang={cardGlossLang(card, user.nativeLang)} dir="auto">{meaning}</div>
            <CefrBadge level={card.cefr} lang={card.lang} />
            <div className="muted small intro-loading" role="status">{loading ? t("Details werden geladen …") : ""}</div>
          </>
        )}

        {step === "examples" && (
          <>
            <div className="intro-headword">{headword}</div>
            <ul className="intro-examples">
              {examples.map((e) => (
                <li key={e.text}>
                  <Sentence lang={lang} text={e.text} furigana={e.furigana} romaji={e.romanization} />
                  {e.translation && <span className="muted" dir="auto"><Translation text={e.translation} lang={e.translationLang} /></span>}
                </li>
              ))}
            </ul>
            <TapHint />
          </>
        )}

        {step === "forms" && forms && (
          <>
            <div className="intro-headword">{headword}</div>
            <IntroForms detail={forms} lang={lang} reading={reading ?? forms.romanization} />
          </>
        )}

        {step === "write" && (
          <>
            <div className="muted small">{t("Schreib das Wort")}</div>
            <div className="answer" dir="auto">{meaning}</div>
            <input
              ref={input}
              className="intro-input"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder={lang === "ja" ? t("Wort eintippen, auch in Romaji …") : t("Wort eintippen …")}
              aria-label={t("Antwort")}
              readOnly={!!judgement}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              dir={LANGUAGES[lang].dir}
              lang={lang}
            />
            {judgement && (
              <div className={`verdict verdict-${judgement.verdict}`} role="status">
                {judgement.verdict === "correct" ? (
                  <span className="verdict-ok">
                    <span className="verdict-check" aria-hidden><IconCheck size={20} strokeWidth={3} /></span> {t("Richtig!")}
                  </span>
                ) : judgement.verdict === "typo" ? (
                  t("Fast – richtig ist „{word}“ (ein Tippfehler ist erlaubt).", { word: judgement.expected })
                ) : (
                  <>
                    {word}
                    <div>{tx("Du hast „{typed}“ geschrieben.", { typed: <bdi>{typed}</bdi> })}</div>
                  </>
                )}
              </div>
            )}
          </>
        )}
      </div>

      <div className="intro-actions">
        <button type="button" onClick={back} disabled={at === 0}>{t("Zurück")}</button>
        <button
          ref={primary}
          className="primary"
          type="submit"
          data-next
          disabled={step === "write" ? !judgement && !typed.trim() : loading}
        >
          {step !== "write" || passed ? t("Weiter") : judgement ? t("Noch einmal schreiben") : t("Prüfen")}
        </button>
        <button type="button" className="small-btn intro-known" onClick={onKnown}>{t("Schon bekannt")}</button>
      </div>
    </form>
  );
}

/** Die wichtigsten Formen auf einen Blick: wenige Gruppen, je Zeile eine Form. */
function IntroForms({ detail, lang, reading }: { detail: LexemeDetail; lang: LangCode; reading: string | null }) {
  const groups = groupForms(detail.forms ?? [], lang).slice(0, MAX_GROUPS);
  // Ohne Beugungstabelle (z. B. Persisch): die Formen mit eigenem Wörterbuch-Eintrag.
  const listed = groups.length
    ? []
    : (detail.formLexemes ?? []).filter((f, i, all) => all.findIndex((x) => x.form === f.form) === i).slice(0, MAX_ROWS);
  const sections = groups.length
    ? groups.map((g) => ({ title: g.title, rows: g.rows.slice(0, MAX_ROWS).map((r) => ({ label: r.label, form: r.forms[0]! })) }))
    : [{ title: "", rows: listed.map((f) => ({ label: translateMessage(f.label ?? ""), form: f.form })) }];
  return (
    <div className="intro-forms">
      {sections.map((s) => (
        <section key={s.title}>
          {s.title && <h4>{s.title}</h4>}
          <dl>
            {s.rows.map((r) => (
              <div key={`${r.label}-${r.form}`}>
                <dt className="muted">{r.label}</dt>
                <dd><Lemma lang={lang} romaji={wordRomaji(r.form, formReading(r.form, detail.lemma, reading))} furigana={withFurigana(r.form, formReading(r.form, detail.lemma, reading))}>{r.form}</Lemma></dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
