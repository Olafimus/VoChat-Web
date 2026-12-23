import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CEFR_LEVELS, GOAL_TEMPLATES, LANGUAGES, LANG_CODES, cefrIndex, levelLabel, levelOptions, type Cefr, type CatalogCollection, type GlyphScript, type LangCode, type RoadmapStation } from "@vochat/shared";
import { api } from "../api/client";
import { Logo } from "../components/Logo";
import { CefrBadge } from "../components/ui";
import { useSession } from "../session";
import { setActiveLang } from "../lib/lang";
import { ONBOARDED_KEY, prefs } from "../lib/prefs";
import { readLearning, writeLearning } from "../lib/learning";
import { createGoal, draftFromTemplate, useGoals } from "../lib/goals";
import { AuthForm } from "./AuthPage";

const STEPS = ["Willkommen", "Sprache", "Stand", "Lerneinstellungen", "Empfehlung"];
const BLOCK_SIZES = [10, 20, 30, 50];
/** Einsteigerziele ohne Parameter, die es beim Einrichten noch nicht gibt (keine Sammlung, keine Checkliste). */
const START_GOALS = ["words-50-30", "streak-7", "reviews-200-14", "words-300-90"]
  .map((id) => GOAL_TEMPLATES.find((t) => t.id === id))
  .filter((t): t is NonNullable<typeof t> => !!t);

const LEVEL_HINT: Record<Cefr, string> = {
  A1: "einfache Sätze, Begrüßen, Zahlen",
  A2: "Alltag: einkaufen, Familie, nach dem Weg fragen",
  B1: "Gespräche führen, von Erlebnissen erzählen",
  B2: "flüssig sprechen, Zeitungstexte verstehen",
  C1: "fast mühelos, auch Fachliches und Feines",
  C2: "nahezu wie eine Muttersprache",
};

const GLYPH_TITLE: Record<GlyphScript, { title: string; description: string }> = {
  hiragana: { title: "Hiragana – die Grundschrift", description: "46 Zeichen, mit denen sich jedes japanische Wort schreiben lässt." },
  katakana: { title: "Katakana – Lehnwörter", description: "Die zweite Silbenschrift, z. B. für コーヒー (Kaffee)." },
  kanji: { title: "Erste Kanji", description: "Die 79 Kanji der Stufe N5 mit Bedeutung und Strichreihenfolge." },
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
const collectionRec = (c: CatalogCollection, description = c.description): Rec => ({ key: c.id, title: c.title, description, level: c.level, count: c.itemCount, to: pathLink(c) });

/** Empfehlungen aus Lernpfad-Stationen und Pfad-Liste: Einsteiger bekommen den Anfang des Lernpfads, Fortgeschrittene passende Niveaus. */
export function recommend(lang: LangCode, level: Cefr | null, roadmap: RoadmapStation[], paths: CatalogCollection[]): Rec[] {
  const fromStation = (s: RoadmapStation): Rec =>
    s.kind === "glyphs"
      ? { key: `glyphs:${s.script}`, title: GLYPH_TITLE[s.script].title, description: GLYPH_TITLE[s.script].description, level: null, count: null, to: `/glyphs?script=${s.script}` }
      : s.kind === "words"
        ? collectionRec(s.path)
        : collectionRec(s.collection, s.note || s.collection.description);

  if (cefrIndex(level) <= 0) {
    const first = roadmap.slice(0, 4).map(fromStation);
    if (first.length > 0) return first;
  }
  const min = Math.max(0, cefrIndex(level));
  const startPaths = (c: CatalogCollection) => c.id.startsWith(`builtin:${lang}:start`);
  const seen = new Set<string>();
  const pool = [...paths, ...roadmap.flatMap((s) => (s.kind === "words" ? [s.path] : s.kind === "collection" ? [s.collection] : []))].filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
  const fitting = pool
    .filter((c) => (c.level ? cefrIndex(c.level) >= min : cefrIndex(level) <= 0) && (min === 0 || !startPaths(c)))
    .sort((a, b) => cefrIndex(a.level) - cefrIndex(b.level) || (a.step ?? 0) - (b.step ?? 0) || b.itemCount - a.itemCount);
  return fitting.slice(0, 5).map((c) => collectionRec(c));
}

/** Kurze Einführung für neue Nutzer: Konto/Gast, Lernsprache, aktueller Stand, passende Lernpfade. */
export function OnboardingPage() {
  const { user, token, connect, updateProfile, collections } = useSession();
  const { cards } = useGoals();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [nativeLang, setNativeLang] = useState<LangCode>(user.nativeLang);
  const [lang, setLang] = useState<LangCode | null>(null);
  const [level, setLevel] = useState<Cefr | null>(null);
  const [target, setTarget] = useState<Cefr | null>(null);
  const [typing, setTyping] = useState(() => readLearning().typing);
  const [blockSize, setBlockSize] = useState(() => readLearning().blockSize);
  const [goalId, setGoalId] = useState<string | null>(null);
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

  const markDone = () => prefs.set(ONBOARDED_KEY, "1");
  const skip = () => {
    markDone();
    navigate("/", { replace: true });
  };

  // Empfehlungen erst laden, wenn Sprache und Stand feststehen.
  useEffect(() => {
    if (step !== 4 || !lang) return;
    let alive = true;
    setRecs(null);
    setRecError(false);
    Promise.all([api.roadmap(lang).catch(() => null), api.paths(lang).catch(() => null)]).then(([roadmap, paths]) => {
      if (!alive) return;
      if (!roadmap && !paths) {
        setRecError(true);
        return;
      }
      setRecs(recommend(lang, level, roadmap ?? [], paths ?? []));
    });
    return () => {
      alive = false;
    };
  }, [step, lang, level]);

  const finish = async (to: string) => {
    if (!lang) return;
    setBusy(true);
    setError(null);
    try {
      const others = user.learnLangs.filter((l) => l.lang !== lang && l.lang !== nativeLang);
      await updateProfile({ nativeLang, learnLangs: [...others, { lang, targetCefr: effectiveTarget, level }] });
      setActiveLang(lang);
      writeLearning({ ...readLearning(), typing, blockSize });
      const tpl = START_GOALS.find((t) => t.id === goalId);
      if (tpl) createGoal(collections, cards, draftFromTemplate(tpl, lang));
      markDone();
      navigate(to, { replace: true });
    } catch {
      setError("Speichern fehlgeschlagen – mit Konto brauchst du dafür eine Verbindung. Als Gast klappt es auch offline.");
      setBusy(false);
    }
  };

  const onAuthenticated = async (t: string, u: Parameters<typeof connect>[1]) => {
    await connect(t, u);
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
          <button type="button" className="link small" onClick={skip}>Überspringen</button>
        </header>
        <div className="onb-progress" role="progressbar" aria-valuemin={1} aria-valuemax={STEPS.length} aria-valuenow={step + 1} aria-label={`Schritt ${step + 1} von ${STEPS.length}: ${STEPS[step]}`}>
          {STEPS.map((s, i) => (
            <span key={s} className={`onb-dot ${i <= step ? "on" : ""}`} />
          ))}
        </div>
        <div className="muted small">Schritt {step + 1} von {STEPS.length}</div>

        {step === 0 && (
          <div className="stack">
            <h1 className="onb-title">Willkommen bei VoChat</h1>
            <p>
              Lerne Wörter mit Karteikarten, die sich deinem Rhythmus anpassen – mit Lernpfaden, Fotos zum Scannen, Aussprache und Chats mit Freunden.
            </p>
            <p className="muted small">
              Alles funktioniert ohne Konto, auch offline. Deine Daten bleiben auf diesem Gerät. Ein Konto brauchst du nur, um zwischen Geräten zu synchronisieren und bei Challenges mit Freunden mitzumachen.
            </p>
            {!showAuth ? (
              <div className="stack">
                <button type="button" className="primary" onClick={() => setStep(1)}>Als Gast starten</button>
                <button type="button" onClick={() => setShowAuth(true)}>Anmelden / Konto erstellen</button>
              </div>
            ) : (
              <div className="stack">
                <AuthForm onAuthenticated={(t, u) => void onAuthenticated(t, u)} />
                <button type="button" className="link small" onClick={() => setShowAuth(false)}>Doch lieber als Gast starten</button>
              </div>
            )}
            {token && <div className="small">Angemeldet als <b>{user.email}</b>.</div>}
          </div>
        )}

        {step === 1 && (
          <div className="stack">
            <h1 className="onb-title">Was möchtest du lernen?</h1>
            <div className="onb-langs">
              {LANG_CODES.filter((l) => l !== nativeLang).map((l) => (
                <button key={l} type="button" className={`onb-lang ${lang === l ? "on" : ""}`} aria-pressed={lang === l} onClick={() => { setLang(l); setLevel(null); setTarget(null); }}>
                  <span className="onb-lang-native" lang={l} dir={LANGUAGES[l].dir}>{LANGUAGES[l].nativeName}</span>
                  <span className="onb-lang-name">{LANGUAGES[l].name}</span>
                </button>
              ))}
            </div>
            <label className="small">
              Meine Muttersprache
              <select
                value={nativeLang}
                onChange={(e) => {
                  const next = e.target.value as LangCode;
                  setNativeLang(next);
                  if (lang === next) setLang(null);
                }}
              >
                {LANG_CODES.map((l) => (
                  <option key={l} value={l}>{LANGUAGES[l].nativeName}</option>
                ))}
              </select>
            </label>
            <div className="muted small">Weitere Sprachen kannst du später im Profil hinzufügen.</div>
          </div>
        )}

        {step === 2 && lang && (
          <div className="stack">
            <h1 className="onb-title">Wie gut kannst du {LANGUAGES[lang].name} schon?</h1>
            <div className="onb-levels" role="radiogroup" aria-label="Aktueller Stand">
              <button type="button" role="radio" aria-checked={level === null} className={`onb-level ${level === null ? "on" : ""}`} onClick={() => setLevel(null)}>
                <b>Ganz neu</b>
                <span className="muted small">noch keine Vorkenntnisse</span>
              </button>
              {options.map((o) => (
                <button key={o.value} type="button" role="radio" aria-checked={level === o.value} className={`onb-level ${level === o.value ? "on" : ""}`} onClick={() => setLevel(o.value)}>
                  <b>{o.label}</b>
                  <span className="muted small">{LEVEL_HINT[o.value]}</span>
                </button>
              ))}
            </div>
            <label>
              Mein Ziel
              <select value={effectiveTarget} onChange={(e) => setTarget(e.target.value as Cefr)}>
                {options.map((o) => (
                  <option key={o.value} value={o.value}>{o.label}</option>
                ))}
              </select>
            </label>
            <div className="muted small">Du kannst beides jederzeit im Profil ändern.</div>
          </div>
        )}

        {step === 3 && lang && (
          <div className="stack">
            <h1 className="onb-title">Wie lernst du am liebsten?</h1>
            <div className="onb-levels" role="radiogroup" aria-label="Bevorzugte Lernart">
              <button type="button" role="radio" aria-checked={typing} className={`onb-level ${typing ? "on" : ""}`} onClick={() => setTyping(true)}>
                <b>Antwort tippen</b>
                <span className="muted small">Prägt sich besser ein und übt die Schreibweise – dauert aber etwas länger.</span>
              </button>
              <button type="button" role="radio" aria-checked={!typing} className={`onb-level ${!typing ? "on" : ""}`} onClick={() => setTyping(false)}>
                <b>Karte umdrehen</b>
                <span className="muted small">Aufdecken und selbst bewerten: schnell und entspannt, aber du musst ehrlich zu dir sein.</span>
              </button>
            </div>
            <div className="stack-tight">
              <b>Wie viele Wörter am Stück?</b>
              <div className="chips" role="radiogroup" aria-label="Wörter pro Lernblock">
                {BLOCK_SIZES.map((n) => (
                  <button key={n} type="button" role="radio" aria-checked={blockSize === n} className={`chip ${blockSize === n ? "on" : ""}`} onClick={() => setBlockSize(n)}>{n}</button>
                ))}
              </div>
            </div>
            <div className="stack-tight">
              <b>Erstes Ziel <span className="muted small">(optional)</span></b>
              <div className="onb-levels" role="radiogroup" aria-label="Erstes Ziel">
                <button type="button" role="radio" aria-checked={goalId === null} className={`onb-level ${goalId === null ? "on" : ""}`} onClick={() => setGoalId(null)}>
                  <b>Kein Ziel</b>
                </button>
                {START_GOALS.map((t) => (
                  <button key={t.id} type="button" role="radio" aria-checked={goalId === t.id} className={`onb-level ${goalId === t.id ? "on" : ""}`} onClick={() => setGoalId(t.id)}>
                    <b>{t.title}</b>
                    <span className="muted small">{t.description}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {step === 4 && lang && (
          <div className="stack">
            <h1 className="onb-title">Dein Einstieg in {LANGUAGES[lang].name}</h1>
            <p className="muted small">
              {level ? `Passend zu deinem Stand (${levelLabel(lang, level)}) empfehlen wir:` : "Für den Anfang empfehlen wir, in dieser Reihenfolge vorzugehen:"}
            </p>
            {recs === null && !recError && <div className="muted">Lade Empfehlungen …</div>}
            {recError && (
              <div className="stack">
                <p className="muted small">Offline gerade keine Empfehlungen. Im Lernpfad findest du sie, sobald du verbunden bist.</p>
                <button type="button" className="primary" disabled={busy} onClick={() => void finish("/paths")}>Zum Lernpfad</button>
              </div>
            )}
            {recs && recs.length === 0 && (
              <div className="stack">
                <p className="muted small">Dafür gibt es noch keine fertigen Pfade. Stöbere in den Sammlungen oder scanne einen Text.</p>
                <button type="button" className="primary" disabled={busy} onClick={() => void finish("/collections")}>Zu den Sammlungen</button>
              </div>
            )}
            <div className="stack">
              {recs?.map((r) => (
                <div key={r.key} className="onb-rec">
                  <div className="stack-tight">
                    <b>{r.title}</b>
                    <div className="row">
                      {r.level && <CefrBadge level={r.level} lang={lang} />}
                      {r.count !== null && <span className="muted small">{r.count} Wörter</span>}
                    </div>
                    {r.description && <div className="muted small">{r.description}</div>}
                  </div>
                  <button type="button" className="primary small-btn" disabled={busy} onClick={() => void finish(r.to)}>Starten</button>
                </div>
              ))}
            </div>
            {error && <div className="error" role="alert">{error}</div>}
            <button type="button" className="link small" disabled={busy} onClick={() => void finish("/")}>Später, zur Startseite</button>
          </div>
        )}

        <footer className="onb-nav">
          {step > 0 && <button type="button" onClick={back} disabled={busy}>Zurück</button>}
          <span className="spacer" />
          {step === 1 && (
            <button type="button" className="primary" disabled={!lang} onClick={() => setStep(2)}>Weiter</button>
          )}
          {(step === 2 || step === 3) && (
            <button type="button" className="primary" onClick={() => setStep(step + 1)}>Weiter</button>
          )}
        </footer>
      </div>
    </div>
  );
}
