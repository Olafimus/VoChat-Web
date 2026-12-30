import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CEFR_LEVELS, GOAL_TEMPLATES, hasGlyphLearning, LANGUAGES, LANG_CODES, cefrIndex, levelLabel, levelOptions, type Cefr, type CatalogCollection, type LangCode, type RoadmapStation } from "@vochat/shared";
import { glyphStation, isBasicScript, writeScriptKnown } from "../lib/glyphs";
import { readDisplay, writeDisplay } from "../lib/display";
import { PackOnboarding } from "../components/LanguagePack";
import { dict, postponeOffer } from "../lib/dict";
import { Logo } from "../components/Logo";
import { CefrBadge, UiLangSwitch } from "../components/ui";
import { useSession } from "../session";
import { setActiveLang } from "../lib/lang";
import { ONBOARDED_KEY, prefs } from "../lib/prefs";
import { readLearning, writeLearning } from "../lib/learning";
import { createGoal, draftFromTemplate, useGoals } from "../lib/goals";
import { AuthForm } from "./AuthPage";
import { langName, localText, num, t, tn, tx, uiLang } from "../lib/i18n";

const STEPS = [t("Willkommen"), t("Sprache"), t("Stand"), t("Lerneinstellungen"), t("Empfehlung")];
const SCRIPT_LEVELS: [ScriptLevel, string][] = [["no", t("Noch nicht")], ["some", t("Ein wenig")], ["yes", t("Ja")]];
const BLOCK_SIZES = [10, 20, 30, 50];
/** Einsteigerziele ohne Parameter, die es beim Einrichten noch nicht gibt (keine Sammlung, keine Checkliste). */
const START_GOALS = ["words-50-30", "streak-7", "reviews-200-14", "words-300-90"]
  .map((id) => GOAL_TEMPLATES.find((g) => g.id === id))
  .filter((g): g is NonNullable<typeof g> => !!g);

const LEVEL_HINT: Record<Cefr, string> = {
  A1: t("einfache Sätze, Begrüßen, Zahlen"),
  A2: t("Alltag: einkaufen, Familie, nach dem Weg fragen"),
  B1: t("Gespräche führen, von Erlebnissen erzählen"),
  B2: t("flüssig sprechen, Zeitungstexte verstehen"),
  C1: t("fast mühelos, auch Fachliches und Feines"),
  C2: t("nahezu wie eine Muttersprache"),
};

interface Rec {
  key: string;
  title: string;
  description: string;
  level: Cefr | null;
  count: number | null;
  to: string;
}

const pathLink = (c: CatalogCollection) => (c.kind === "media" ? `/collections?open=${encodeURIComponent(c.id)}` : `/paths?open=${encodeURIComponent(c.id)}`);
const collectionRec = (c: CatalogCollection, description = localText(c.descriptionText ?? c.description)): Rec => ({ key: c.id, title: localText(c.titleText ?? c.title), description, level: c.level, count: c.itemCount, to: pathLink(c) });

/** Wie gut jemand die Schrift der Lernsprache schon liest (nur Sprachen mit eigener Schrift). */
type ScriptLevel = "no" | "some" | "yes";
/** Ohne eigene Angabe: Einsteiger können die Schrift noch nicht, ab der zweiten Stufe meistens schon. */
const defaultScript = (level: Cefr | null): ScriptLevel => (cefrIndex(level) <= 0 ? "no" : "yes");

/**
 * Empfehlungen aus Lernpfad-Stationen und Pfad-Liste: Einsteiger bekommen den Anfang des Lernpfads, Fortgeschrittene passende
 * Niveaus. Wer die Schrift schon liest, bekommt keine Schrift-Stationen; wer sie trotz Vorkenntnissen nicht liest, sie zuerst.
 */
export function recommend(lang: LangCode, level: Cefr | null, all: RoadmapStation[], paths: CatalogCollection[], script: ScriptLevel = defaultScript(level)): Rec[] {
  const roadmap = script === "yes" ? all.filter((s) => s.kind !== "glyphs" || !isBasicScript(s)) : all;
  const fromStation = (s: RoadmapStation): Rec =>
    s.kind === "glyphs"
      ? { key: `glyphs:${glyphStation(s).key}`, title: glyphStation(s).title, description: glyphStation(s).description, level: null, count: null, to: glyphStation(s).to }
      : s.kind === "words"
        ? collectionRec(s.path)
        : collectionRec(s.collection, s.note ? localText(s.noteText ?? s.note) : undefined);

  if (cefrIndex(level) <= 0) {
    const first = roadmap.slice(0, 4).map(fromStation);
    if (first.length > 0) return first;
  }
  const min = Math.max(0, cefrIndex(level));
  // Einstiegsschritte sind für Fortgeschrittene zu leicht, außer der Pfad führt durch alle Niveaus (Persisch).
  const byLevel = roadmap.some((s) => s.kind === "words" && s.lemmas);
  const startPaths = (c: CatalogCollection) => !byLevel && c.id.startsWith(`builtin:${lang}:start`);
  const seen = new Set<string>();
  const pool = [...paths, ...roadmap.flatMap((s) => (s.kind === "words" ? [s.path] : s.kind === "collection" ? [s.collection] : []))].filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
  const fitting = pool
    .filter((c) => (c.level ? cefrIndex(c.level) >= min : cefrIndex(level) <= 0) && (min === 0 || !startPaths(c)))
    .sort((a, b) => cefrIndex(a.level) - cefrIndex(b.level) || (a.step ?? 0) - (b.step ?? 0) || b.itemCount - a.itemCount);
  const firstScript = script === "yes" ? [] : roadmap.filter((s) => s.kind === "glyphs" && isBasicScript(s)).slice(0, 2).map(fromStation);
  return [...firstScript, ...fitting.map((c) => collectionRec(c))].slice(0, 5);
}

/** Beim Zurückkommen die gewählte Stufe ins Bild holen. */
const showSelected = (list: HTMLElement | null) => list?.querySelector(".on")?.scrollIntoView({ block: "nearest" });

/** Auswahl, die beim Wechsel der Oberflächensprache (lädt neu) erhalten bleibt. */
const DRAFT_KEY = "vochat.onbDraft";
interface Draft {
  nativeLang?: LangCode;
  lang?: LangCode | null;
  level?: Cefr | null;
  target?: Cefr | null;
  typing?: boolean;
  blockSize?: number;
  goalId?: string | null;
  script?: ScriptLevel | null;
  latin?: boolean | null;
  autoplay?: boolean;
}
function readDraft(): Draft {
  try {
    return JSON.parse(sessionStorage.getItem(DRAFT_KEY) ?? "{}") as Draft;
  } catch {
    return {};
  }
}

/** Kurze Einführung für neue Nutzer: Konto/Gast, Lernsprache, aktueller Stand, passende Lernpfade. */
export function OnboardingPage() {
  const { user, token, connect, updateProfile, collections } = useSession();
  const { cards } = useGoals();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [draft] = useState(readDraft);
  useEffect(() => sessionStorage.removeItem(DRAFT_KEY), []);
  // Ohne eigene Wahl ist die Muttersprache die Oberflächensprache (session.tsx).
  const [nativeLang, setNativeLang] = useState<LangCode>(draft.nativeLang ?? user.nativeLang);
  const [nativeChosen, setNativeChosen] = useState(!!draft.nativeLang);
  const [lang, setLang] = useState<LangCode | null>(draft.lang ?? null);
  const [level, setLevel] = useState<Cefr | null>(draft.level ?? null);
  const [target, setTarget] = useState<Cefr | null>(draft.target ?? null);
  const [typing, setTyping] = useState(() => draft.typing ?? readLearning().typing);
  const [blockSize, setBlockSize] = useState(() => draft.blockSize ?? readLearning().blockSize);
  const [goalId, setGoalId] = useState<string | null>(draft.goalId ?? null);
  // null = noch nicht selbst gewählt, dann folgt die Vorgabe dem Stand bzw. der Schriftkenntnis.
  const [scriptChoice, setScript] = useState<ScriptLevel | null>(draft.script ?? null);
  const [latinChoice, setLatin] = useState<boolean | null>(draft.latin ?? null);
  const [autoplay, setAutoplay] = useState(() => draft.autoplay ?? readDisplay().autoplay);
  const [recs, setRecs] = useState<Rec[] | null>(null);
  const [recError, setRecError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAuth, setShowAuth] = useState(false);

  const options = useMemo(() => (lang ? levelOptions(lang) : []), [lang]);
  const maxLevel = options[options.length - 1]?.value ?? "C2";
  const defaultTarget = (l: Cefr | null): Cefr => {
    const next = l ? CEFR_LEVELS[Math.min(cefrIndex(l) + 1, CEFR_LEVELS.length - 1)] : "A2";
    return cefrIndex(next) > cefrIndex(maxLevel) ? maxLevel : next;
  };
  const effectiveTarget = target ?? defaultTarget(level);
  const hasScript = !!lang && hasGlyphLearning(lang);
  const script = scriptChoice ?? defaultScript(level);
  // Persische Schrift lässt kurze Vokale weg: Dort hilft die Umschrift auch, wenn man schon liest.
  const latin = latinChoice ?? (lang === "ja" ? script !== "yes" : true);

  const markDone = () => {
    prefs.set(ONBOARDED_KEY, "1");
    // Sonst gälte nach der Einführung wieder die Vorgabe für Bestandsnutzer (Deutsch), siehe lib/i18n.
    prefs.set("vochat.uiLang", uiLang());
  };
  const saveDraft = () => {
    const next: Draft = { nativeLang: nativeChosen ? nativeLang : undefined, lang, level, target, typing, blockSize, goalId, script: scriptChoice, latin: latinChoice, autoplay };
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(next));
    return true;
  };
  const skip = () => {
    markDone();
    navigate("/", { replace: true });
  };

  // Empfehlungen erst laden, wenn Sprache und Stand feststehen.
  useEffect(() => {
    // Alte Empfehlungen verwerfen, sonst blitzen sie nach geänderten Angaben kurz auf.
    setRecs(null);
    if (step !== 4 || !lang) return;
    let alive = true;
    setRecError(false);
    Promise.all([dict.roadmap(lang, nativeLang).catch(() => null), dict.paths(lang, nativeLang).catch(() => null)]).then(([roadmap, paths]) => {
      if (!alive) return;
      if (!roadmap && !paths) {
        setRecError(true);
        return;
      }
      setRecs(recommend(lang, level, roadmap ?? [], paths ?? [], script));
    });
    return () => {
      alive = false;
    };
  }, [step, lang, level, nativeLang, script]);

  const finish = async (to: string) => {
    if (!lang) return;
    setBusy(true);
    setError(null);
    try {
      const others = user.learnLangs.filter((l) => l.lang !== lang && l.lang !== nativeLang);
      await updateProfile({ nativeLang, learnLangs: [...others, { lang, targetCefr: effectiveTarget, level }] });
      setActiveLang(lang);
      // Hier schon angeboten: danach nicht noch einmal als Dialog fragen.
      postponeOffer(lang);
      writeLearning({ ...readLearning(), typing, ...(typing ? {} : { drawing: false }), blockSize });
      writeDisplay({ ...readDisplay(), autoplay, ...(lang === "ja" ? { romaji: latin } : hasScript ? { pronunciation: latin } : {}) });
      if (hasScript) writeScriptKnown(lang, script === "yes");
      const tpl = START_GOALS.find((g) => g.id === goalId);
      if (tpl) createGoal(collections, cards, draftFromTemplate(tpl, lang));
      markDone();
      navigate(to, { replace: true });
    } catch {
      setError(t("Speichern fehlgeschlagen – mit Konto brauchst du dafür eine Verbindung. Als Gast klappt es auch offline."));
      setBusy(false);
    }
  };

  const onAuthenticated = async (token: string, u: Parameters<typeof connect>[1]) => {
    await connect(token, u);
    if (u.learnLangs.length > 0) skip();
    else setStep(1);
  };

  const back = () => setStep(step - 1);

  return (
    <div className="onb">
      <div className="onb-card card stack">
        <header className="onb-head">
          <Logo size={32} />
          <b className="onb-brand">VoChat</b>
          <span className="spacer" />
          <button type="button" className="link small" onClick={skip}>{t("Überspringen")}</button>
        </header>
        <div className="onb-progress" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} aria-label={t("Schritt {step} von {total}: {name}", { step: step + 1, total: STEPS.length, name: STEPS[step]! })}>
          {STEPS.map((s, i) => (
            <span key={s} className={`onb-dot ${i <= step ? "on" : ""}`} />
          ))}
        </div>
        <div className="muted small">{t("Schritt {step} von {total}", { step: step + 1, total: STEPS.length })}</div>

        {step === 0 && (
          <div className="onb-step">
            <UiLangSwitch beforeSwitch={saveDraft} />
            <h1 className="onb-title">{t("Willkommen bei VoChat")}</h1>
            <div className="onb-scroll stack">
            <p>
              {t("Lerne Wörter mit Karteikarten, die sich deinem Rhythmus anpassen – mit Lernpfaden, Fotos zum Scannen, Aussprache und Chats mit Freunden.")}
            </p>
            <p className="muted small">
              {t("Alles funktioniert ohne Konto, auch offline. Deine Daten bleiben auf diesem Gerät. Ein Konto brauchst du nur, um zwischen Geräten zu synchronisieren und bei Challenges mit Freunden mitzumachen.")}
            </p>
            {!showAuth ? (
              <div className="stack">
                <button type="button" className="primary" onClick={() => setStep(1)}>{t("Als Gast starten")}</button>
                <button type="button" onClick={() => setShowAuth(true)}>{t("Anmelden / Konto erstellen")}</button>
              </div>
            ) : (
              <div className="stack">
                <AuthForm langSwitch={false} onAuthenticated={(token, u) => void onAuthenticated(token, u)} />
                <button type="button" className="link small" onClick={() => setShowAuth(false)}>{t("Doch lieber als Gast starten")}</button>
              </div>
            )}
            {token && <div className="small">{tx("Angemeldet als {email}.", { email: <b dir="ltr">{user.email}</b> })}</div>}
            </div>
          </div>
        )}

        {step === 1 && (
          <div className="onb-step">
            <h1 className="onb-title">{t("Was möchtest du lernen?")}</h1>
            <div className="onb-langs onb-scroll">
              {LANG_CODES.filter((l) => l !== nativeLang).map((l) => (
                <button key={l} type="button" className={`onb-lang ${lang === l ? "on" : ""}`} aria-pressed={lang === l} onClick={() => { setLang(l); setLevel(null); setTarget(null); setScript(null); setLatin(null); }}>
                  <span className="onb-lang-native" lang={l} dir={LANGUAGES[l].dir}>{LANGUAGES[l].nativeName}</span>
                  <span className="onb-lang-name">{langName(l)}</span>
                </button>
              ))}
            </div>
            <label className="small">
              {t("Meine Muttersprache (Übersetzungen und Erklärungen)")}
              <select
                value={nativeLang}
                onChange={(e) => {
                  const next = e.target.value as LangCode;
                  setNativeLang(next);
                  setNativeChosen(true);
                  if (lang === next) setLang(null);
                }}
              >
                {LANG_CODES.map((l) => (
                  <option key={l} value={l}>{LANGUAGES[l].nativeName}</option>
                ))}
              </select>
            </label>
            <div className="muted small">{t("Weitere Sprachen kannst du später im Profil hinzufügen.")}</div>
          </div>
        )}

        {step === 2 && lang && (
          <div className="onb-step">
            <h1 className="onb-title">{t("Wie gut kannst du {lang} schon?", { lang: langName(lang) })}</h1>
            <div className="onb-levels onb-scroll" role="radiogroup" aria-label={t("Aktueller Stand")} ref={showSelected}>
              <button type="button" role="radio" aria-checked={level === null} className={`onb-level ${level === null ? "on" : ""}`} onClick={() => setLevel(null)}>
                <b>{t("Ganz neu")}</b>
                <span className="muted small">{t("noch keine Vorkenntnisse")}</span>
              </button>
              {options.map((o) => (
                <button key={o.value} type="button" role="radio" aria-checked={level === o.value} className={`onb-level ${level === o.value ? "on" : ""}`} onClick={() => setLevel(o.value)}>
                  <b>{o.label}</b>
                  <span className="muted small">{LEVEL_HINT[o.value]}</span>
                </button>
              ))}
            </div>
            <label>
              {t("Mein Ziel")}
              <select value={effectiveTarget} onChange={(e) => setTarget(e.target.value as Cefr)}>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
            <div className="muted small">{t("Du kannst beides jederzeit im Profil ändern.")}</div>
          </div>
        )}

        {step === 3 && lang && (
          <div className="onb-step">
            <h1 className="onb-title">{t("Wie lernst du am liebsten?")}</h1>
            <div className="onb-scroll stack">
            {hasScript && (
              <div className="stack-tight" data-onb="script">
                <b>{lang === "ja" ? t("Kannst du Hiragana und Katakana lesen?") : t("Kannst du die persische Schrift lesen?")}</b>
                <div className="segmented three" role="radiogroup" aria-label={t("Schrift lesen")}>
                  {SCRIPT_LEVELS.map(([id, label]) => (
                    <button key={id} type="button" role="radio" aria-checked={script === id} className={script === id ? "on" : ""} onClick={() => { setScript(id); setLatin(null); }}>{label}</button>
                  ))}
                </div>
                <span className="muted small">{script === "yes" ? t("Dann überspringen wir die Schrift im Lernpfad.") : t("Dann üben wir die Schrift Schritt für Schritt mit.")}</span>
              </div>
            )}
            <div className="stack-tight">
              {hasScript && (
                <label className="inline onb-toggle">
                  <input type="checkbox" checked={latin} onChange={(e) => setLatin(e.target.checked)} />
                  <span>{lang === "ja" ? t("Romaji anzeigen (lateinische Umschrift)") : t("Aussprache in lateinischer Schrift anzeigen")}</span>
                </label>
              )}
              <label className="inline onb-toggle">
                <input type="checkbox" checked={autoplay} onChange={(e) => setAutoplay(e.target.checked)} />
                <span>{t("Beim Lernen automatisch vorlesen")}</span>
              </label>
            </div>
            <div className="onb-levels" role="radiogroup" aria-label={t("Bevorzugte Lernart")}>
              <button type="button" role="radio" aria-checked={typing} className={`onb-level ${typing ? "on" : ""}`} onClick={() => setTyping(true)}>
                <b>{t("Antwort tippen")}</b>
                <span className="muted small">{t("Prägt sich besser ein und übt die Schreibweise – dauert aber etwas länger.")}</span>
              </button>
              <button type="button" role="radio" aria-checked={!typing} className={`onb-level ${!typing ? "on" : ""}`} onClick={() => setTyping(false)}>
                <b>{t("Karte umdrehen")}</b>
                <span className="muted small">{t("Aufdecken und selbst bewerten: schnell und entspannt, aber du musst ehrlich zu dir sein.")}</span>
              </button>
            </div>
            <div className="stack-tight">
              <b>{t("Wie viele Wörter am Stück?")}</b>
              <div className="chips" role="radiogroup" aria-label={t("Wörter pro Lernblock")}>
                {BLOCK_SIZES.map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={blockSize === n} className={`chip ${blockSize === n ? "on" : ""}`} onClick={() => setBlockSize(n)}>{num(n)}</button>
                ))}
              </div>
            </div>
            <div className="stack-tight">
              <b>{t("Erstes Ziel")} <span className="muted small">{t("(optional)")}</span></b>
              <div className="onb-levels" role="radiogroup" aria-label={t("Erstes Ziel")}>
                <button type="button" role="radio" aria-checked={goalId === null} className={`onb-level ${goalId === null ? "on" : ""}`} onClick={() => setGoalId(null)}>
                  <b>{t("Kein Ziel")}</b>
                </button>
                {START_GOALS.map((g) => (
                  <button key={g.id} type="button" role="radio" aria-checked={goalId === g.id} className={`onb-level ${goalId === g.id ? "on" : ""}`} onClick={() => setGoalId(g.id)}>
                    <b>{t(g.title)}</b>
                    <span className="muted small">{t(g.description)}</span>
                  </button>
                ))}
              </div>
            </div>
            </div>
          </div>
        )}

        {step === 4 && lang && (
          <div className="onb-step">
            <h1 className="onb-title">{t("Dein Einstieg in {lang}", { lang: langName(lang) })}</h1>
            <p className="muted small">
              {level ? t("Passend zu deinem Stand ({level}) empfehlen wir:", { level: levelLabel(lang, level) }) : t("Für den Anfang empfehlen wir, in dieser Reihenfolge vorzugehen:")}
            </p>
            <div className="onb-scroll stack">
            <PackOnboarding lang={lang} native={nativeLang} />
            {recs === null && !recError && <div className="muted">{t("Lade Empfehlungen …")}</div>}
            {recError && (
              <div className="stack">
                <p className="muted small">{t("Offline gerade keine Empfehlungen. Im Lernpfad findest du sie, sobald du verbunden bist.")}</p>
                <button type="button" className="primary" disabled={busy} onClick={() => void finish("/paths")}>{t("Zum Lernpfad")}</button>
              </div>
            )}
            {recs && recs.length === 0 && (
              <div className="stack">
                <p className="muted small">{t("Dafür gibt es noch keine fertigen Pfade. Stöbere in den Sammlungen oder scanne einen Text.")}</p>
                <button type="button" className="primary" disabled={busy} onClick={() => void finish("/collections")}>{t("Zu den Sammlungen")}</button>
              </div>
            )}
            <div className="stack">
              {recs?.map((r) => (
                <div key={r.key} className="onb-rec">
                  <div className="stack-tight">
                    <b>{r.title}</b>
                    <div className="row">
                      {r.level && <CefrBadge level={r.level} lang={lang} />}
                      {r.count !== null && <span className="muted small">{tn(r.count, "{n} Wörter", "{n} Wörter")}</span>}
                    </div>
                    {r.description && <div className="muted small">{r.description}</div>}
                  </div>
                  <button type="button" className="primary small-btn" disabled={busy} onClick={() => void finish(r.to)}>{t("Starten")}</button>
                </div>
              ))}
            </div>
            </div>
            {error && <div className="error" role="alert">{error}</div>}
            <button type="button" className="link small" disabled={busy} onClick={() => void finish("/")}>{t("Später, zur Startseite")}</button>
          </div>
        )}

        <footer className="onb-nav">
          {step > 0 && <button type="button" onClick={back} disabled={busy}>{t("Zurück")}</button>}
          <span className="spacer" />
          {step === 1 && (
            <button type="button" className="primary" disabled={!lang} onClick={() => setStep(2)}>{t("Weiter")}</button>
          )}
          {(step === 2 || step === 3) && (
            <button type="button" className="primary" onClick={() => setStep(step + 1)}>{t("Weiter")}</button>
          )}
        </footer>
      </div>
    </div>
  );
}
