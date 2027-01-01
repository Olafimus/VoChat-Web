import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import {
  answerVariants,
  buildPlan,
  hasGlyphLearning,
  directionStats,
  dueForms,
  focusEntries,
  formsActive,
  judgeAnswer,
  mixForms,
  needsIntro,
  shuffleSession,
  unlockable,
  type FormItem,
  type GrammarSlot,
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
  type PlannerSettings,
  wordRomaji,
  wordStage,
} from "@vochat/shared";
import { useSession } from "../session";
import { GRAMMAR_LESSONS, setActiveLang, useActiveLang } from "../lib/lang";
import { addGloss, allGlosses, cardGlossLang, learnGlosses, foreignGlossLang, markIntroduced, markKnown, recordAnswer, setIgnored } from "../lib/cards";
import { sourceOf } from "../lib/activity";
import { createFocus, readFocus, saveFocus } from "../lib/focus";
import { dropRound, readRound, saveRound } from "../lib/round";
import { ResumeBar } from "../components/ResumeBar";
import { langName, num, t, tn, tx, uiLocale } from "../lib/i18n";
import { IntroTask } from "../components/IntroTask";
import { addCardOf } from "../components/WordList";
import { CardExtras } from "../components/CardExtras";
import { answerMode, answerPatch, formatDays, historyOf, plannerSettings, readLearning, scheduleFor, startOfToday, toPlannerCard, useLearningSettings, writeLearning, type LearningSettings } from "../lib/learning";
import { AutoAdvanceSelect } from "../components/AutoAdvanceSelect";
import { StarButton } from "../components/StarButton";
import { WordDetails } from "../components/WordDetails";
import { WordOptions } from "../components/WordOptions";
import type { CardRow, ReviewRow } from "../local/collections";
import { CefrBadge, Empty, GlossLangTag, Romaji } from "../components/ui";
import { WordView } from "../components/WordView";
import { WordDraw, type WordDrawResult } from "../components/glyphs/WordDraw";
import { useDisplay, writeDisplay } from "../lib/display";
import { playPronunciation } from "../lib/audio";
import { judgeWord, kanaReading } from "../lib/kana";
import { otherRightWord } from "../lib/synonyms";
import { IconBack, IconCheck, IconMore, IconFlame, IconLanguages, IconReset, IconSettings, IconStats } from "../components/icons";
import { NextSteps } from "../components/NextSteps";
import { PageHeader } from "../components/PageHeader";
import { IconCards } from "../components/icons";
import { FormTask } from "../components/forms/FormTask";
import { introduceForm, prefetchCandidates, recordFormAnswer, slotsFor, toFormCard, useDueForms, useFormRows } from "../lib/forms";

const DIR_HINT: Record<DirectionPref, string> = {
  auto: t("Neue Wörter erst erkennen, bei Wiederholungen auch andersherum – je nachdem, welche Richtung schwächer ist"),
  recognize: t("Fremdwort sehen, Bedeutung nennen"),
  produce: t("Bedeutung sehen, Fremdwort nennen"),
};

/** Modus, wie er protokolliert wird – aus Richtung und Antwortart. */
const modeFor = (direction: Direction, typing: boolean): Mode =>
  direction === "recognize" ? (typing ? "type_meaning" : "flip") : typing ? "type" : "reverse";

const GRADES: { grade: Grade; label: string; hint: string }[] = [
  { grade: "again", label: t("Nochmal"), hint: t("falsch") },
  { grade: "hard", label: t("Schwer"), hint: t("richtig, mühsam") },
  { grade: "good", label: t("Gut"), hint: t("richtig") },
  { grade: "easy", label: t("Leicht"), hint: t("sehr sicher") },
];

const KIND_LABEL: Record<PlanItem["kind"], string> = { relearn: t("festigen"), review: t("wiederholen"), new: t("neu") };

/** Was gerade abgefragt wird: ein Grundwort oder eine seiner Formen. */
type Entry = { id: string; card: CardRow; form?: FormItem; slot?: GrammarSlot };

/**
 * Lernseite: drei Formate. Was drankommt, entscheidet der Planer (Gedächtnismodell + Wichtigkeit);
 * jede Karte zeigt auf Wunsch, warum sie jetzt dran ist.
 * Mit `?list=<id>` läuft stattdessen genau die gewählte Liste (lib/focus.ts), ohne Tageslimit; ist sie nicht mehr da,
 * wird das gesagt – nie still etwas anderes gezeigt. `?mode=intro` stellt nur vor, `?mode=forms` fragt nur Formen ab.
 */
export function LearnPage() {
  const { collections, user } = useSession();
  const settings = useLearningSettings();
  const [activeLang, , learning] = useActiveLang();
  const [params] = useSearchParams();
  const listId = params.get("list");
  const navigate = useNavigate();
  const location = useLocation();
  const focus = readFocus(listId);
  const missing = !!listId && !focus;
  // Die Sprache der Liste gilt; so ist auch im ersten Bild nie etwas aus der anderen Sprache zu sehen.
  const lang = focus?.lang ?? activeLang;
  // Beim Öffnen die Kopfzeile auf die Sprache der Liste stellen. Wählt man dort danach eine andere, die Liste verlassen.
  const seenLang = useRef<{ list: string; active: LangCode } | null>(null);
  useEffect(() => {
    if (!focus) {
      seenLang.current = null;
      return;
    }
    if (seenLang.current?.list !== focus.id) {
      seenLang.current = { list: focus.id, active: activeLang };
      if (activeLang !== focus.lang && learning.includes(focus.lang)) setActiveLang(focus.lang);
    } else if (seenLang.current.active !== activeLang) {
      seenLang.current.active = activeLang;
      if (activeLang !== focus.lang) navigate("/learn", { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.id, activeLang]);
  const formsMode = !listId && params.get("mode") === "forms";
  // Reine Kennenlern-Runde: nur vorstellen, nichts abfragen.
  const introOnly = focus ? focus.mode === "intro" : !listId && params.get("mode") === "intro";
  /** In dieser Sitzung übersprungene Karten bzw. Formen: beim nächsten Block zuletzt. */
  const skippedIds = useRef(new Set<string>());
  const deferSkipped = <T,>(list: T[], id: (x: T) => string): T[] =>
    [...list].sort((a, b) => Number(skippedIds.current.has(id(a))) - Number(skippedIds.current.has(id(b))));
  /** In dieser Runde kennengelernte Karten. */
  const [introduced, setIntroduced] = useState<string[]>([]);
  /** Kennung des Listenworts je Karte dieser Runde. */
  const focusKeys = useRef(new Map<string, string>());
  const cards = (useLiveQuery((q) => collections.cards).data ?? []) as CardRow[];
  const reviews = (useLiveQuery((q) => collections.reviews).data ?? []) as ReviewRow[];

  // Hier umgestellt heißt gemerkt: dieselben Werte wie in den Lern-Einstellungen (Statistik).
  const { typing, scope } = settings;
  const answer = answerMode(settings, lang);
  // Malen heißt immer: Bedeutung sehen, Wort schreiben. Die gewählte Richtung bleibt für die anderen Antwortarten gemerkt.
  const dirPref: DirectionPref = answer === "draw" ? "produce" : settings.direction;
  const change = (patch: Partial<LearningSettings>) => writeLearning({ ...readLearning(), ...patch });
  const [showSettings, setShowSettings] = useState(false);
  // Richtige Tipp-Antwort: Bestätigung kurz zeigen, danach weiter (Dauer einstellbar, 0 = erst auf „Weiter“).
  const correctTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [autoRunning, setAutoRunning] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const pendingCorrect = useRef<(() => void) | null>(null);
  // Antwortzeit der getippten Antwort (für „Als richtig werten“ nach der Prüfung).
  const answerMs = useRef(0);
  // Wer während der Bestätigung weggeht, hat trotzdem richtig geantwortet.
  useEffect(() => () => {
    if (correctTimer.current) clearTimeout(correctTimer.current);
    pendingCorrect.current?.();
    pendingCorrect.current = null;
  }, []);
  const [queue, setQueue] = useState<string[]>([]);
  const [planInfo, setPlanInfo] = useState<Record<string, PlanItem>>({});
  const [planNotes, setPlanNotes] = useState<string[]>([]);
  const [showWhy, setShowWhy] = useState(false);
  const shownAt = useRef(Date.now());
  const [revealed, setRevealed] = useState(false);
  const [typed, setTyped] = useState("");
  /** Malen: Ergebnis des gemalten Worts; `null`, solange gemalt wird oder aufgegeben wurde. */
  const [drawn, setDrawn] = useState<WordDrawResult | null>(null);
  /** Karte ohne Strichdaten: hier wird getippt. */
  const [undrawable, setUndrawable] = useState<string | null>(null);
  const [judgement, setJudgement] = useState<Judgement | null>(null);
  // Getippte Wörter, die zur gezeigten Bedeutung auch passen, hier aber nicht gesucht sind.
  const [synonyms, setSynonyms] = useState<string[]>([]);
  const [checking, setChecking] = useState(false);
  /** Offener Optionen-Dialog; `peeked`: vor der Antwort geöffnet, die Lösung war also zu sehen. */
  const [options, setOptions] = useState<{ cardId: string; peeked: boolean } | null>(null);
  /** Zählt mit jeder neuen Karte hoch; eine späte Wörterbuch-Antwort gilt nur für die Karte, zu der sie gehört. */
  const attempt = useRef(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const [score, setScore] = useState({ right: 0, wrong: 0 });
  /** Übersprungen: weder gewertet noch gespeichert. */
  const [skipped, setSkipped] = useState(0);
  /** Bei welcher Karte die Lösung schon zu sehen ist (dann gibt es nichts mehr zu überspringen). */
  const [solvedAt, setSolvedAt] = useState(-1);
  const [streak, setStreak] = useState(0);
  const [bestStreak, setBestStreak] = useState(0);
  const [total, setTotal] = useState(0);
  const [feedback, setFeedback] = useState<"right" | "wrong" | null>(null);
  const [sessionKey, setSessionKey] = useState(0);
  // Welche Runde aufgebaut ist: bis dahin kein Abschlussbildschirm der vorigen (oder leeren) Runde.
  const roundId = `${lang}|${focus?.id}|${introOnly}|${formsMode}|${sessionKey}`;
  const [built, setBuilt] = useState("");
  /** Unter diesem Schlüssel ist die angefangene Runde gemerkt (lib/round.ts). */
  const roundKey = `${lang}|${focus?.id ?? ""}|${introOnly}|${formsMode}`;
  // Wunsch für die nächste Runde: weitere neue Wörter über das Tageslimit hinaus oder (wenn nichts fällig ist) Wiederholungen vorziehen.
  const nextRound = useRef<"more" | "ahead" | null>(null);
  // Von der Startseite, obwohl nichts fällig ist: erst die Auswahl zeigen, auch wenn noch Formen anstehen.
  const [choosing, setChoosing] = useState(!!(location.state as { choose?: boolean } | null)?.choose);
  const startRound = (round: "more" | "ahead") => {
    nextRound.current = round;
    setChoosing(false);
    setSessionKey((k) => k + 1);
  };
  // Zählt jede beantwortete Karte: neue Karte auch dann, wenn dieselbe noch einmal drankommt.
  const [turn, setTurn] = useState(0);
  // Formen in der Warteschlange, nach Zeilen-ID; alle anderen Einträge sind Karten-IDs.
  const [formItems, setFormItems] = useState<Record<string, FormItem>>({});
  const [formsPending, setFormsPending] = useState(false);
  /** Formentraining: Neue Formen ließen sich nicht abrufen. */
  const [formsFailed, setFormsFailed] = useState(false);
  const formRows = useFormRows(lang);
  const formStats = useDueForms(lang);

  const langCards = useMemo(() => cards.filter((c) => !c.deleted && c.lang === lang), [cards, lang]);
  const freshLeft = useMemo(() => langCards.filter((c) => !c.ignored && (c.status === "new" || !c.lastReviewAt)).length, [langCards]);

  // Aktueller Stand für das Nachladen der Formen (läuft, während schon gelernt wird).
  const latest = useRef({ cards: langCards, rows: formRows, queue, done: 0 });
  latest.current = { cards: langCards, rows: formRows, queue, done: score.right + score.wrong + skipped };

  // Warteschlange nur bei Wechsel von Sprache oder Umfang neu aufbauen (nicht bei jeder Änderung).
  useEffect(() => {
    const now = Date.now();
    if (missing) return;
    // Zurück in eine angefangene Runde: genau dort weiter. Ein ausdrücklicher Neubeginn zählt `sessionKey` hoch.
    if (sessionKey === 0 && resumeRound()) return;
    if (focus) return startFocusRound(now);
    if (formsMode) return startFormsRound(now);
    const ids = new Set(langCards.map((c) => c.id));
    const targetCefr = (user.learnLangs.find((l) => l.lang === lang)?.targetCefr ?? null) as Cefr | null;
    const activeOrigins = [...new Set(langCards.map((c) => c.origin).filter((o): o is string => !!o?.startsWith("challenge:")))];
    const plan = (extra: Partial<PlannerSettings> = {}) =>
      buildPlan(
        langCards.map(toPlannerCard),
        reviews.filter((r) => ids.has(r.cardId)),
        plannerSettings(settings, { targetCefr, activeOrigins, ...extra }),
        now,
        startOfToday(now),
      );
    const base = plan();
    const request = nextRound.current;
    nextRound.current = null;
    let items = scope === "block" ? deferSkipped(base.items, (i) => i.cardId).slice(0, settings.blockSize) : base.items;
    let notes = base.notes;
    if (introOnly) {
      // Ausdrücklich gewählt: die wichtigsten noch nie gesehenen Wörter, ohne Tageslimit und Rückstandsbremse.
      const unmet = new Set(langCards.filter(needsIntro).map((c) => c.id));
      const all = plan({ newPerDay: Number.MAX_SAFE_INTEGER, maxReviewsPerDay: Number.MAX_SAFE_INTEGER });
      items = deferSkipped(all.items.filter((i) => i.kind === "new" && unmet.has(i.cardId)), (i) => i.cardId).slice(0, settings.blockSize);
      notes = [];
    } else if (request === "more") {
      // Ausdrücklich gewünscht: ein weiterer Block neuer Wörter, ohne Tageslimit und Rückstandsbremse.
      const more = plan({ newPerDay: base.newIntroducedToday + settings.blockSize, maxReviewsPerDay: Number.MAX_SAFE_INTEGER });
      items = deferSkipped(more.items.filter((i) => i.kind === "new"), (i) => i.cardId).slice(0, settings.blockSize);
      notes = [t("{n} zusätzliche neue Wörter – über dein Tageslimit hinaus.", { n: items.length })];
    } else if (request === "ahead" && items.length === 0) {
      // Nichts fällig: die Wörter vorziehen, die als Nächstes fällig würden.
      items = deferSkipped(
        langCards.filter((c) => !c.ignored && c.status !== "new" && c.lastReviewAt).sort((a, b) => a.dueAt - b.dueAt),
        (c) => c.id,
      )
        .slice(0, settings.blockSize)
        .map((c) => ({
          cardId: c.id,
          kind: "review" as const,
          recallNow: null,
          score: 0,
          reasons: [t("vorgezogen – regulär fällig in {time}", { time: formatDays(Math.max(0, (c.dueAt - now) / 86_400_000)) })],
        }));
      notes = items.length ? [t("Nichts fällig – diese Wörter kämen als Nächstes dran und werden vorgezogen.")] : [];
    }
    // Erst die ausgewählte Portion mischen, damit man nicht die Reihenfolge lernt.
    items = shuffleSession(items);
    // Formen sitzender Wörter einstreuen; nicht beim ausdrücklichen Wunsch nach neuen Wörtern oder beim Kennenlernen.
    // (Listen-Runden zweigen oben ab: dort kommt nur, was in der Liste steht.)
    const withForms = settings.forms && !introOnly && request !== "more" && slotsFor(lang).length > 0;
    const size = scope === "block" ? settings.blockSize : Number.POSITIVE_INFINITY;
    const newWords = new Set(items.filter((i) => i.kind === "new").map((i) => i.cardId));
    const due = withForms ? deferSkipped(dueForms(langCards.map(toFormCard), formRows, now), (f) => f.id) : [];
    const first = mixForms(items.map((i) => i.cardId), due.map((f) => f.id), size, (id) => newWords.has(id));
    setQueue(first);
    setFormItems(Object.fromEntries(due.map((f) => [f.id, f])));
    setTurn((n) => n + 1);
    setFormsPending(withForms && settings.newFormsPerDay > 0);
    let alive = true;
    // Neue Formen: ihre Schreibung kommt aus dem Wörterbuch und trifft etwas später ein.
    if (withForms && settings.newFormsPerDay > 0) {
      void prefetchCandidates(langCards, formRows, user.nativeLang as LangCode).then((found) => {
        if (!alive) return;
        setFormsPending(false);
        const { cards: nowCards, rows, queue: open, done } = latest.current;
        // Die Runde ist schon geschafft: nichts mehr nachschieben.
        if (done > 0 && open.length === 0) return;
        const fresh = unlockable(nowCards.map(toFormCard), rows, slotsFor(lang), found, {
          newPerDay: settings.newFormsPerDay,
          today: startOfToday(),
        }).filter((f) => !open.includes(f.id) && !skippedIds.current.has(f.id));
        if (fresh.length === 0) return;
        const known = new Set([...due, ...fresh].map((f) => f.id));
        const mixed = mixForms(
          open.filter((id) => !known.has(id)),
          [...open.filter((id) => known.has(id)), ...fresh.map((f) => f.id)],
          size - done,
          (id) => newWords.has(id),
        );
        // Die Karte, die gerade vor einem liegt, bleibt vorne.
        const next = open.length && mixed.includes(open[0]) ? [open[0], ...mixed.filter((id) => id !== open[0])] : mixed;
        setFormItems((all) => ({ ...all, ...Object.fromEntries(fresh.map((f) => [f.id, f])) }));
        setQueue(next);
        setTotal(done + next.length);
      });
    }
    beginRound(items, notes, first.length);
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, focus ? null : scope, focus?.id, introOnly, formsMode, missing, sessionKey]);

  /** Angefangene Runde wiederherstellen; was inzwischen (auch auf einem anderen Gerät) beantwortet wurde, entfällt. */
  function resumeRound(): boolean {
    const saved = readRound(roundKey);
    if (!saved || (!focus && saved.scope !== scope)) return false;
    const byId = new Map((collections.cards.toArray as CardRow[]).filter((c) => !c.deleted && !c.ignored).map((c) => [c.id, c]));
    const open = saved.queue.filter((id) => byId.has(saved.formItems[id]?.cardId ?? id));
    const queue = open.filter((id) => saved.formItems[id] || (byId.get(id)!.lastReviewAt ?? 0) <= saved.at);
    if (queue.length === 0) return false;
    focusKeys.current = new Map(saved.focusKeys);
    setChoosing(false);
    setFormItems(saved.formItems);
    setFormsPending(false);
    setQueue(queue);
    setTurn((n) => n + 1);
    beginRound(Object.values(saved.planInfo), saved.planNotes, saved.total);
    setScore({ ...saved.score, right: saved.score.right + open.length - queue.length });
    setSkipped(saved.skipped);
    setStreak(saved.streak);
    setBestStreak(saved.bestStreak);
    setIntroduced(saved.introduced);
    return true;
  }

  function beginRound(items: PlanItem[], notes: string[], size: number) {
    setPlanInfo(Object.fromEntries(items.map((i) => [i.cardId, i])));
    setPlanNotes(notes);
    setTotal(size);
    setScore({ right: 0, wrong: 0 });
    setSkipped(0);
    setStreak(0);
    setBestStreak(0);
    setFeedback(null);
    setIntroduced([]);
    setBuilt(roundId);
    resetCard();
  }

  /** Runde aus der gewählten Liste; Wörter, die noch nicht in der Lernliste stehen, kommen dabei dazu. */
  function startFocusRound(now: number) {
    if (!focus) return;
    // Direkt aus dem Speicher statt aus der Anzeige: Beim doppelten Effekt-Lauf (StrictMode) sind neue Karten schon da.
    const current = (collections.cards.toArray as CardRow[]).filter((c) => c.lang === lang);
    const passed = focus.skipped ?? [];
    const entries = focusEntries(focus.items, current, now, new Set(focus.done), focus.stage)
      .filter((e) => !introOnly || !e.card || needsIntro(e.card))
      // Übersprungene zuletzt, damit der nächste Block nicht dieselben sofort wieder bringt.
      .sort((a, b) => passed.indexOf(a.key) - passed.indexOf(b.key))
      .slice(0, focus.block ?? undefined);
    focusKeys.current = new Map();
    // Die Portion ist in Listenreihenfolge geschnitten, abgefragt wird gemischt.
    const items = shuffleSession(entries.map((e): PlanItem => {
      const cardId = e.card?.id ?? addCardOf(collections, e.item, user.nativeLang as LangCode, focus.origin);
      focusKeys.current.set(cardId, e.key);
      const reasons = [t("aus „{title}“ – von dir gewählt", { title: focus.title })];
      if (e.kind === "ahead") reasons.push(t("regulär erst fällig in {time}", { time: formatDays((e.card!.dueAt - now) / 86_400_000) }));
      return { cardId, kind: e.kind === "new" ? "new" : "review", recallNow: null, score: 0, reasons };
    }));
    setFormItems({});
    setFormsPending(false);
    setQueue(items.map((i) => i.cardId));
    setTurn((n) => n + 1);
    beginRound(items, [], items.length);
  }

  /** Ausdrücklich gewähltes Formentraining: erst fällige, dann neue, ohne Tageslimit – auch wenn „Formen mitlernen“ aus ist. */
  function startFormsRound(now: number) {
    const size = settings.blockSize;
    const due = deferSkipped(dueForms(langCards.map(toFormCard), formRows, now), (f) => f.id).slice(0, size);
    const search = due.length < size && slotsFor(lang).length > 0;
    setFormItems(Object.fromEntries(due.map((f) => [f.id, f])));
    setQueue(due.map((f) => f.id));
    setTurn((n) => n + 1);
    setFormsPending(search);
    setFormsFailed(false);
    beginRound([], [], due.length);
    if (!search) return;
    let alive = true;
    void prefetchCandidates(langCards, formRows, user.nativeLang as LangCode, {
      ready: formsActive,
      maxFetch: size,
      onError: () => alive && setFormsFailed(true),
    }).then((found) => {
      if (!alive) return;
      setFormsPending(false);
      const { cards: nowCards, rows } = latest.current;
      const unlocked = unlockable(nowCards.map(toFormCard), rows, slotsFor(lang), found, { newPerDay: Number.MAX_SAFE_INTEGER, today: startOfToday(), ready: formsActive });
      const fresh = deferSkipped(unlocked.filter((f) => !due.some((d) => d.id === f.id)), (f) => f.id).slice(0, size - due.length);
      setFormItems((all) => ({ ...all, ...Object.fromEntries(fresh.map((f) => [f.id, f])) }));
      setQueue((q) => [...q, ...fresh.map((f) => f.id)]);
      setTotal((n) => n + fresh.length);
    });
    return () => {
      alive = false;
    };
  }

  /** Wort der gewählten Liste als geübt merken, damit der nächste Block andere bringt. */
  const markPractised = (id: string) => {
    const key = focusKeys.current.get(id);
    if (focus && key && !focus.done.includes(key)) saveFocus({ ...focus, done: [...focus.done, key] });
  };
  const nextFocusRound = (restart: boolean) => {
    if (focus && restart) saveFocus({ ...focus, done: [], skipped: [] });
    setSessionKey((k) => k + 1);
  };
  const focusLeft = focus
    ? focusEntries(focus.items, langCards, Date.now(), new Set(focus.done), focus.stage).filter((e) => !introOnly || !e.card || needsIntro(e.card)).length
    : 0;
  /** Noch nie gesehene Wörter der Sprache. */
  const unmetCount = langCards.filter(needsIntro).length;
  /** Nur kennengelernt, noch nie abgefragt. */
  const met = langCards.filter((c) => wordStage(c) === "met");

  useEffect(() => {
    setTotal((n) => Math.max(n, queue.length + score.right + score.wrong + skipped));
  }, [queue.length, score.right, score.wrong, skipped]);

  // Nach jeder Karte merken, damit man jederzeit weggehen und weitermachen kann.
  useEffect(() => {
    if (built !== roundId) return;
    if (queue.length === 0) return dropRound(roundKey);
    saveRound({
      key: roundKey,
      lang,
      url: focus ? `/learn?list=${focus.id}` : formsMode ? "/learn?mode=forms" : introOnly ? "/learn?mode=intro" : "/learn",
      title: focus ? focus.title : formsMode ? t("Formen lernen") : introOnly ? t("Neue Wörter kennenlernen") : null,
      at: Date.now(),
      touched: score.right + score.wrong + skipped + introduced.length > 0,
      scope, queue, total, score, skipped, streak, bestStreak, introduced, planInfo, planNotes, formItems,
      focusKeys: [...focusKeys.current],
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [built, queue, score, skipped, introduced, formItems, total]);

  const entryFor = (id: string): Entry | null => {
    const form = formItems[id];
    const card = langCards.find((c) => c.id === (form ? form.cardId : id));
    if (!card) return null;
    if (!form) return { id, card };
    const slot = slotsFor(lang).find((s) => s.id === form.slot);
    // Nie in Listen- oder Kennenlern-Runden; im Formentraining auch bei ausgeschaltetem „Formen mitlernen“.
    const wanted = !focus && !introOnly && (formsMode || settings.forms);
    return slot && wanted && formsActive(toFormCard(card)) ? { id, card, form, slot } : null;
  };
  const entry = queue.reduce<Entry | null>((found, id) => found ?? entryFor(id), null);
  const current = entry && !entry.form ? entry.card : undefined;
  const introducing = !!current && (introOnly || settings.intro) && needsIntro(current);
  // Wird das Grundwort vergessen (oder ignoriert), pausieren seine Formen.
  useEffect(() => {
    const paused = queue.filter((id) => formItems[id] && !entryFor(id));
    if (paused.length === 0) return;
    setQueue((q) => q.filter((id) => !paused.includes(id)));
    setTotal((n) => n - paused.length);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, langCards]);
  // Richtung je Karte: fest eingestellt oder (Auto) nach bisherigen Antworten in beide Richtungen.
  // Bewusst nur beim Kartenwechsel neu bestimmen, nicht wenn die eigene Antwort gespeichert wird.
  const history = useMemo(() => (current ? historyOf(current, reviews) : []), [current?.id, turn]); // eslint-disable-line react-hooks/exhaustive-deps
  // Ohne echte Bedeutung (nur ein Beispielsatz) lässt sich das Wort nicht aus der Bedeutung abrufen – dann nur erkennen.
  const noMeaning = !!current && learnGlosses(current).length === 0;
  const pick = useMemo(
    () => (noMeaning ? { direction: "recognize" as const, reason: t("keine eigene Bedeutung gespeichert – nur erkennen") } : pickDirection(history, dirPref)),
    [history, dirPref, noMeaning],
  );
  const direction = pick.direction;
  const format = modeFor(direction, typing);
  const recognize = direction === "recognize";
  const drawing = answer === "draw" && !recognize && !!current && undrawable !== current.id;
  const dirStats = useMemo(() => directionStats(history), [history]);
  useEffect(() => resetCard(), [dirPref, answer]); // eslint-disable-line react-hooks/exhaustive-deps

  const display = useDisplay();
  // Vorlesen, sobald das Wort in der Zielsprache sichtbar wird.
  const targetVisible = !!current && !introducing && (recognize || (format === "reverse" && revealed) || (format === "type" && !!judgement));
  useEffect(() => {
    if (!display.autoplay || !targetVisible || !current) return;
    void playPronunciation({ lang: current.lang as LangCode, text: current.lemma, lexemeId: current.lexemeId, mode: display.voice });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [display.autoplay, targetVisible, current?.id, turn]);


  useEffect(() => {
    shownAt.current = Date.now();
    setShowWhy(false);
    setShowDetails(false);
  }, [entry?.id, turn]);

  const resetCard = () => {
    attempt.current++;
    setRevealed(false);
    setTyped("");
    setDrawn(null);
    setJudgement(null);
    setSynonyms([]);
    setChecking(false);
    setSolvedAt(-1);
  };

  const dropCurrent = () => {
    if (!current) return;
    markPractised(current.id);
    setQueue((q) => q.filter((id) => id !== current.id));
    setTurn((n) => n + 1);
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
    recordAnswer(collections, current, { mode: format, grade, typed: typedValue, responseMs, list: sourceOf(focus) });
    settle(current.id, grade);
  };

  /** Stelle `id` `gap` Karten weiter hinten noch einmal an (ohne `gap` entfällt sie). */
  const later = (q: string[], id: string, gap: number | null) => {
    // Genau die beantwortete Karte entfernen (nicht blind die erste ID – die kann inzwischen gelöscht sein).
    const at = q.indexOf(id);
    const rest = at >= 0 ? [...q.slice(0, at), ...q.slice(at + 1)] : q;
    if (gap === null) return rest;
    const to = Math.min(gap, rest.length);
    return [...rest.slice(0, to), id, ...rest.slice(to)];
  };

  /** Zählt eine Antwort und rückt weiter (gleich für Wörter und Formen). */
  const settle = (id: string, grade: Grade) => {
    const wrong = grade === "again";
    if (!wrong) markPractised(id);
    setScore((s) => ({ right: s.right + (wrong ? 0 : 1), wrong: s.wrong + (wrong ? 1 : 0) }));
    setStreak((n) => {
      const next = wrong ? 0 : n + 1;
      setBestStreak((b) => Math.max(b, next));
      return next;
    });
    setFeedback(wrong ? "wrong" : "right");
    // Falsche Karte kommt nach ein paar anderen Karten noch einmal dran.
    const gap = wrong ? randomBetween(3, 6) : null;
    setQueue((q) => later(q, id, gap));
    setTurn((n) => n + 1);
    resetCard();
  };

  /** Kennengelernt: keine Lernantwort, die erste Abfrage folgt ein paar Karten später (außer in der reinen Kennenlern-Runde). */
  const finishIntro = () => {
    if (!current) return;
    const id = current.id;
    markIntroduced(collections, current);
    setIntroduced((list) => [...list.filter((x) => x !== id), id]);
    if (introOnly) markPractised(id);
    const gap = introOnly ? null : randomBetween(4, 7);
    setQueue((q) => later(q, id, gap));
    setTurn((n) => n + 1);
    resetCard();
  };

  /** Genau diese Karten abfragen (als eigene Liste). */
  const quiz = (chosen: CardRow[], title: string, block: number | null) => {
    const items = chosen.map((c) => ({ lang: c.lang as LangCode, lemma: c.lemma, lexemeId: c.lexemeId, gloss: c.gloss, glossLang: c.glossLang, pronunciation: c.pronunciation, cefr: c.cefr, rank: c.rank }));
    const next = createFocus({ title, lang, items, block, origin: focus?.origin ?? "manual", back: focus?.back ?? "/" });
    navigate(`/learn?list=${next.id}`);
  };
  const quizIntroduced = () =>
    quiz(introduced.flatMap((id) => langCards.find((x) => x.id === id) ?? []), focus?.title ?? t("Gerade kennengelernt"), null);
  const quizMet = () => quiz(met, t("Kennengelernte Wörter"), met.length > settings.blockSize ? settings.blockSize : null);

  const startForms = () => {
    setChoosing(false);
    navigate("/learn?mode=forms", { state: { back: "/learn" } });
  };

  const startIntro = () => {
    setChoosing(false);
    navigate("/learn?mode=intro");
  };

  /** Wort fertig gemalt (oder aufgegeben: `null`): dieselbe Rückmeldung wie beim Tippen, die Bewertung folgt aus Fehlern und Hilfen. */
  const finishDrawing = (result: WordDrawResult | null) => {
    if (!current || judgement) return;
    const ms = Date.now() - shownAt.current;
    answerMs.current = ms;
    setDrawn(result);
    setRevealed(true);
    const verdict = result?.grade === "good" ? "correct" : result?.grade === "hard" ? "typo" : "wrong";
    setJudgement({ verdict, expected: current.lemma, distance: 0 });
    if (verdict === "correct") confirmCorrect(() => finish("good", null, ms));
  };

  /** Richtig: kurz bestätigen („Richtig!“ mit Animation), dann je nach Einstellung automatisch weiter – Enter geht sofort weiter. */
  const confirmCorrect = (run: () => void) => {
    pendingCorrect.current = run;
    if (settings.autoAdvanceMs > 0) {
      correctTimer.current = setTimeout(advanceCorrect, settings.autoAdvanceMs);
      setAutoRunning(true);
    }
  };

  const submitTyped = async () => {
    if (!current || judgement || checking) return;
    // Richtig, aber sehr langsam (> 20 s) zählt als „schwer“.
    const ms = Date.now() - shownAt.current;
    answerMs.current = ms;
    // Bedeutung eintippen: jede gespeicherte Bedeutung zählt.
    let result = recognize ? judgeAnswer(allGlosses(current).flatMap(answerVariants), typed) : judgeWord(current, typed);
    if (!recognize && result.verdict === "wrong") {
      // Vielleicht ein anderes Wort mit derselben Bedeutung („danke“: mersi, mamnun …)? Dann ist es kein Fehler.
      const mine = attempt.current;
      setChecking(true);
      const other = await otherRightWord(current, typed, langCards, user.nativeLang);
      if (attempt.current !== mine) return;
      setChecking(false);
      if (other === "same") result = { verdict: "correct", expected: current.lemma, distance: 0 };
      else if (other) {
        setSynonyms((list) => [...list.filter((x) => x !== other), other]);
        setTyped("");
        shownAt.current = Date.now();
        requestAnimationFrame(() => inputRef.current?.focus());
        return;
      }
    }
    setJudgement(result);
    setRevealed(true);
    if (result.verdict === "correct") {
      const grade: Grade = ms > 20_000 ? "hard" : "good";
      const value = typed;
      confirmCorrect(() => finish(grade, value, ms));
    }
    // Tippfehler: Korrektur zeigen, Nutzer bestätigt mit "Weiter" (wird als richtig gewertet)
  };

  function pauseAuto() {
    if (correctTimer.current) clearTimeout(correctTimer.current);
    correctTimer.current = null;
    setAutoRunning(false);
  }

  function advanceCorrect() {
    pauseAuto();
    const run = pendingCorrect.current;
    pendingCorrect.current = null;
    run?.();
  }

  /** Details zum Wort: hält „automatisch weiter“ an; nach dem Schließen liegt der Fokus wieder auf dem Weiter-Knopf. */
  const openDetails = () => {
    pauseAuto();
    setShowDetails(true);
  };
  const closeDetails = () => {
    setShowDetails(false);
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".flashcard [data-next]")?.focus());
  };
  /** Weder richtig noch falsch: nichts protokollieren, in dieser Runde später noch einmal fragen. */
  const askLater = (id = current?.id) => {
    if (!id) return;
    setQueue((q) => later(q, id, randomBetween(4, 7)));
    setTurn((n) => n + 1);
    resetCard();
  };

  /** Nicht werten, nichts speichern, in dieser Runde nicht mehr: Der Termin bleibt. */
  const skip = () => {
    if (!entry) return;
    pauseAuto();
    pendingCorrect.current = null;
    const id = entry.id;
    skippedIds.current.add(id);
    const key = focusKeys.current.get(id);
    if (focus && key) saveFocus({ ...focus, skipped: [...(focus.skipped ?? []).filter((k) => k !== key), key] });
    setSkipped((n) => n + 1);
    setFeedback(null);
    setQueue((q) => q.filter((x) => x !== id));
    setTurn((n) => n + 1);
    resetCard();
  };

  const openOptions = () => {
    if (!entry) return;
    pauseAuto();
    setOptions({ cardId: entry.card.id, peeked: !!current && !introducing && !revealed });
  };
  const closeOptions = () => {
    const card = cards.find((c) => c.id === options?.cardId);
    const same = !!current && card?.id === current.id;
    setOptions(null);
    if (same && (card.ignored || card.deleted)) dropCurrent();
    else if (same && options?.peeked) askLater();
    else requestAnimationFrame(() => document.querySelector<HTMLElement>(".flashcard [data-next]")?.focus());
  };
  const optionsButton = (
    <button className="learn-options" type="button" onClick={openOptions} aria-label={t("Optionen zum Wort")} title={t("Optionen zum Wort")} aria-haspopup="dialog">
      <IconMore size={20} aria-hidden />
    </button>
  );
  /** Stern und Optionen in den oberen Ecken jeder Lernkarte. */
  const cardCorners = entry && (
    <>
      <StarButton card={entry.card} className="learn-star" />
      {optionsButton}
    </>
  );
  const optionsCard = options && cards.find((c) => c.id === options.cardId && !c.deleted);

  const detailsButton = (
    <button className="small-btn wide" type="button" onClick={openDetails}>{t("Details zum Wort")}</button>
  );

  /** Ein passendes anderes Wort war schon genannt: Lösung zeigen, ohne die Antwort als Fehler zu werten. */
  const showSolution = () => {
    if (!current) return;
    setJudgement({ verdict: "wrong", expected: current.lemma, distance: Number.POSITIVE_INFINITY });
    setRevealed(true);
  };
  const excused = synonyms.length > 0 && judgement?.verdict === "wrong";

  const continueAfterTypo = () => {
    if (!current || !judgement) return;
    if (judgement.verdict === "correct") return advanceCorrect();
    if (excused) return askLater();
    // Tippfehler: richtig, aber unsicher → „schwer“ (kleinerer Zuwachs als „gut“).
    finish(judgement.verdict === "typo" ? "hard" : "again", drawing ? null : typed, drawing ? answerMs.current : undefined);
  };

  /** „Als richtig werten“: wie eine richtige Tipp-Antwort (gut, bei sehr langsamer Antwort schwer). Optional die Eingabe als Übersetzung merken. */
  const acceptTyped = (saveAsGloss: boolean) => {
    if (!current || !judgement || judgement.verdict === "correct") return;
    if (saveAsGloss) addGloss(collections, current, typed, user.nativeLang); // bei voller Liste: nur bewerten
    // Malen dauert von sich aus lange: dort zählt die Zeit nicht.
    finish(!drawing && answerMs.current > 20_000 ? "hard" : "good", drawing ? null : typed, answerMs.current);
  };

  const glyphLink = hasGlyphLearning(lang) && (
    <Link to="/glyphs" className="small icon-line"><IconLanguages size={15} aria-hidden /> {lang === "ja" ? t("Zeichen lernen (Kana & Kanji)") : t("Buchstaben lernen")}</Link>
  );

  /** Kopf der Detailansichten: Zurück-Pfeil und was hier gelernt wird. */
  const head = (back: string, title: ReactNode, tooltip?: string) => (
    <div className="learn-head">
      <Link to={back} className="learn-back" aria-label={t("Zurück")} title={t("Zurück")}><IconBack size={20} className="flip-rtl" aria-hidden /></Link>
      <span className="learn-focus-title" title={tooltip}>{title}</span>
    </div>
  );

  if (missing) {
    return (
      <div className="learn">
        {head("/", <b>{t("Lernen")}</b>)}
        <div className="card center-card">
          <h2>{t("Diese Liste ist nicht mehr da")}</h2>
          <p className="muted">{t("Öffne sie noch einmal dort, wo du sie gestartet hast.")}</p>
          <div className="row center-row">
            <Link to="/collections" className="button primary">{t("Zu den Sammlungen")}</Link>
            <Link to="/paths" className="button">{t("Lernpfad")}</Link>
            <Link to="/learn" className="button">{t("Normal weiterlernen")}</Link>
          </div>
        </div>
      </div>
    );
  }

  if (langCards.length === 0 && !focus && !formsMode) {
    return (
      <div className="learn">
        <PageHeader icon={<IconCards size={22} />} title={t("Lernen")} subtitle={t("Der Planer wählt, was jetzt am meisten bringt")} />
        <Empty>
          {tx("Noch keine Wörter auf {lang}. Starte mit dem {path}, wähle eine {collection} oder füge im Chat Wörter hinzu.", {
            lang: langName(lang),
            path: <Link to="/paths">{t("Lernpfad")}</Link>,
            collection: <Link to="/collections">{t("Sammlung")}</Link>,
          })}
        </Empty>
        {glyphLink && <p className="text-center">{glyphLink}</p>}
      </div>
    );
  }

  const target = langName(lang);
  const native = langName(user.nativeLang);
  // Sprache der Bedeutung dieser Karte (bei älteren Karten die Muttersprache); sie bestimmt Beschriftung und Eingabesprache.
  const glossCode = current ? cardGlossLang(current, user.nativeLang) : user.nativeLang;
  const glossName = langName(glossCode);
  const foreign = current ? foreignGlossLang(current, user.nativeLang) : null;
  const glossTag = foreign && <><GlossLangTag lang={foreign} />{" "}</>;
  const glossText = current ? learnGlosses(current).join(" · ") : "";
  // Anzeige der Lösung beim Tippen: saubere Hauptform, die übrigen Bedeutungen gedämpft darunter.
  const shownGlosses = current ? learnGlosses(current).flatMap((g) => splitAnswers(g).map((a) => answerVariants(a)[0] ?? a)) : [];
  const mainGloss = shownGlosses[0] ?? "";
  const otherGlosses = [...new Set(shownGlosses.slice(1))].filter((g) => g !== mainGloss);
  const nativeCode = user.nativeLang.toUpperCase();

  const answered = score.right + score.wrong;
  const choose = choosing && !formsMode;
  const canSkip = built === roundId && !!entry && (!choose || !!focus || introOnly) && solvedAt !== turn && !revealed && !judgement;
  const skippedLine = skipped > 0 && <p className="muted">{t("{n} übersprungen", { n: skipped })}</p>;

  return (
    <div className="learn">
      {focus && head(focus.back, tx("Nur aus: {title}", { title: <b>{focus.title}</b> }), focus.title)}
      {!focus && introOnly && head("/", <b>{t("Neue Wörter kennenlernen")}</b>)}
      {formsMode && head((location.state as { back?: string } | null)?.back ?? "/", <b>{t("Formen lernen")}</b>)}
      <ResumeBar except={roundKey} />
      {/* Kompakt: eine Zeile mit der aktuellen Einstellung, Details erst auf Tipp. */}
      <div className="learn-toolbar">
        {!introOnly && <button className="learn-summary" onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings}>
          <span>
            {dirPref === "auto" ? t("Auto-Richtung") : dirPref === "recognize" ? `${lang.toUpperCase()} → ${nativeCode}` : `${nativeCode} → ${lang.toUpperCase()}`}
            {" · "}{answer === "draw" ? t("Malen") : typing ? t("Tippen") : t("Karteikarte")}{" · "}{focus ? (focus.block ? t("Block {n}", { n: focus.block }) : t("alle Wörter der Liste")) : formsMode || scope === "block" ? t("Block {n}", { n: settings.blockSize }) : t("alles für heute")}
          </span>
          <IconSettings size={16} aria-hidden />
        </button>}
        <button type="button" className="learn-skip" onClick={skip} style={canSkip ? undefined : { visibility: "hidden" }}>{t("Überspringen")}</button>
      </div>
      {!introOnly && showSettings && <div className="learn-controls">
        {answer !== "draw" && <div className="segmented three" role="group" aria-label={t("Richtung")}>
          {(["auto", "recognize", "produce"] as const).map((d) => (
            <button key={d} className={dirPref === d ? "on" : ""} onClick={() => change({ direction: d })} title={DIR_HINT[d]}>
              {d === "auto" ? t("Auto") : d === "recognize" ? `${lang.toUpperCase()} → ${nativeCode}` : `${nativeCode} → ${lang.toUpperCase()}`}
            </button>
          ))}
        </div>}
        <div className={`segmented ${hasGlyphLearning(lang) ? "three" : ""}`} role="group" aria-label={t("Antwort")}>
          <button className={answer === "card" ? "on" : ""} onClick={() => change(answerPatch("card"))} title={t("Antwort aufdecken und selbst bewerten")}>{t("Karteikarte")}</button>
          <button className={answer === "type" ? "on" : ""} onClick={() => change(answerPatch("type"))} title={t("Antwort eintippen, die App prüft")}>{t("Tippen")}</button>
          {hasGlyphLearning(lang) && (
            <button className={answer === "draw" ? "on" : ""} onClick={() => change(answerPatch("draw"))} title={t("Das Wort Zeichen für Zeichen aus dem Gedächtnis schreiben")}>{t("Malen")}</button>
          )}
        </div>
        {answer === "draw" && <p className="muted small">{t("Der schwerste Modus: Du siehst die Bedeutung und schreibst das Wort Zeichen für Zeichen selbst. Wortformen tippst du weiterhin ein.")}</p>}
        {!focus && !formsMode && <div className="segmented">
          <button className={scope === "block" ? "on" : ""} onClick={() => change({ scope: "block" })} title={t("Die wichtigsten Karten jetzt")}>
            {t("Lernblock ({n})", { n: settings.blockSize })}
          </button>
          <button className={scope === "all" ? "on" : ""} onClick={() => change({ scope: "all" })} title={t("Alles, was heute dran ist")}>
            {t("Alles für heute")}
          </button>
        </div>}
        <label className="inline small">
          <input type="checkbox" checked={settings.intro} onChange={(e) => change({ intro: e.target.checked })} />
          {t("Neue Wörter erst kennenlernen")}
        </label>
        {lang === "ja" && (
          <label className="inline small">
            <input type="checkbox" checked={display.furigana} onChange={(e) => writeDisplay({ ...display, furigana: e.target.checked })} />
            {t("Furigana anzeigen (kleine Hiragana über den Kanji)")}
          </label>
        )}
        {lang === "ja" && (
          <label className="inline small">
            <input type="checkbox" checked={display.romaji} onChange={(e) => writeDisplay({ ...display, romaji: e.target.checked })} />
            {t("Romaji anzeigen (lateinische Umschrift)")}
          </label>
        )}
        {typing && (
          <label className="inline small">
            {t("Bei richtiger Antwort")}
            <AutoAdvanceSelect value={settings.autoAdvanceMs} onChange={(autoAdvanceMs) => change({ autoAdvanceMs })} />
          </label>
        )}
        <button type="button" className="small-btn" onClick={() => { dropRound(roundKey); setShowSettings(false); setSessionKey((k) => k + 1); }}><IconReset size={15} aria-hidden /> {t("Runde neu beginnen")}</button>
        <Link to="/stats" className="small icon-line"><IconStats size={15} aria-hidden /> {t("Statistik & weitere Einstellungen")}</Link>
        {glyphLink}
      </div>}
      {planNotes.length > 0 && <div className="muted small" role="status">{planNotes.join(" ")}</div>}

      <div className="pack-stats" aria-live="polite">
        <div className="pack-bar" aria-label={t("{done} von {total} erledigt", { done: total - queue.length, total })}>
          <span style={{ width: `${total ? Math.round(((total - queue.length) / total) * 100) : 0}%` }} />
        </div>
        <div className="pack-numbers">
          <span>{tx("noch {n} von {total}", { n: <b>{num(queue.length)}</b>, total: num(total) })}</span>
          {!introOnly && <>
            <span>
              {score.right + score.wrong > 0 ? t("{n} % richtig", { n: Math.round((score.right / (score.right + score.wrong)) * 100) }) : t("– % richtig")}
            </span>
            <span key={streak} className={`streak ${streak >= 3 ? "hot" : ""} ${streak > 0 ? "pop" : ""}`}>
              <IconFlame size={16} aria-hidden /> {num(streak)} <span className="muted small">{t("(Serie {n})", { n: bestStreak })}</span>
            </span>
          </>}
        </div>
      </div>

      {built !== roundId ? (
        <div className="card flashcard" role="status"><span className="muted">{t("Wörter werden vorbereitet …")}</span></div>
      ) : introOnly && !entry && queue.length === 0 ? (
        <div className="card center-card celebrate">
          {introduced.length > 0 && <Confetti />}
          <h2>{introduced.length > 0 ? tn(introduced.length, "{n} Wort kennengelernt", "{n} Wörter kennengelernt") : skipped > 0 ? t("Alles übersprungen") : total > 0 ? t("Geschafft!") : t("Keine neuen Wörter zum Kennenlernen")}</h2>
          {skippedLine}
          <div className="row center-row">
            {introduced.length > 0 && <button className="primary" autoFocus onClick={quizIntroduced}>{t("Jetzt abfragen")}</button>}
            {(focus ? focusLeft : unmetCount) > 0 && <button onClick={() => setSessionKey((k) => k + 1)}>{t("Weitere kennenlernen")}</button>}
            <Link to={focus?.back ?? "/"} className="button">{focus ? t("Zurück zur Liste") : t("Zur Startseite")}</Link>
          </div>
        </div>
      ) : focus && !entry && answered === 0 && queue.length > 0 ? (
        <div className="card flashcard" role="status"><span className="muted">{t("Wörter werden vorbereitet …")}</span></div>
      ) : focus && !entry ? (
        <div className="card center-card celebrate">
          {score.right + score.wrong > 0 && <Confetti />}
          <h2>{answered === 0 && skipped > 0 ? t("Alles übersprungen") : focusLeft > 0 ? t("Block geschafft!") : t("Alle Wörter geübt!")}</h2>
          {answered > 0 && <p className="muted">{t("{right} richtig · {wrong} falsch · beste Serie {best}", { right: score.right, wrong: score.wrong, best: bestStreak })}</p>}
          {skippedLine}
          <p className="muted">{focusLeft > 0 ? t("Noch {n} Wörter aus „{title}“.", { n: focusLeft, title: focus.title }) : t("Du hast alle Wörter aus „{title}“ geübt.", { title: focus.title })}</p>
          <div className="row center-row">
            {focusLeft > 0 ? (
              <button className="primary" autoFocus onClick={() => nextFocusRound(false)}>{t("Nächster Block ({n})", { n: Math.min(focus.block ?? focusLeft, focusLeft) })}</button>
            ) : (
              <button className="primary" autoFocus onClick={() => nextFocusRound(true)}>{t("Noch einmal")}</button>
            )}
            <Link to={focus.back} className="button">{t("Zurück zur Liste")}</Link>
          </div>
        </div>
      ) : formsMode && !entry ? (
        formsPending ? (
          <div className="card flashcard" role="status"><span className="muted">{t("Formen werden gesucht …")}</span></div>
        ) : (
          <div className="card center-card celebrate">
            {answered > 0 && <Confetti />}
            <h2>{answered > 0 ? t("Geschafft!") : skipped > 0 ? t("Alles übersprungen") : t("Keine Form zu üben")}</h2>
            {answered > 0 && <p className="muted">{t("{right} richtig · {wrong} falsch · beste Serie {best}", { right: score.right, wrong: score.wrong, best: bestStreak })}</p>}
            {skippedLine}
            {answered + skipped === 0 && (
              <p className="muted">
                {slotsFor(lang).length === 0
                  ? t("Für {lang} gibt es noch kein Formentraining.", { lang: target })
                  : !langCards.some((c) => formsActive(toFormCard(c)))
                    ? t("Formen gibt es zu Wörtern, die schon sitzen. Lerne erst ein paar Wörter – dann geht es hier weiter.")
                    : t("Gerade ist keine Form dran. Neue folgen, sobald die bisherigen sitzen oder weitere Wörter dazukommen.")}
              </p>
            )}
            {formsFailed && <p className="muted" role="status">{t("Neue Formen konnten nicht geladen werden. Bist du offline?")}</p>}
            <div className="row center-row">
              {answered + skipped > 0 && <button className="primary" autoFocus onClick={() => setSessionKey((k) => k + 1)}>{t("Weitere Formen")}</button>}
              <Link to="/learn" className={answered + skipped > 0 ? "button" : "button primary"}>{t("Normal weiterlernen")}</Link>
              {unmetCount > 0 && <button onClick={startIntro}>{t("Neue Wörter kennenlernen ({n})", { n: unmetCount })}</button>}
              <Link to="/paths" className="button">{t("Lernpfad")}</Link>
              <Link to="/collections" className="button">{t("Zu den Sammlungen")}</Link>
              {GRAMMAR_LESSONS.includes(lang) && <Link to="/grammar" className="button">{t("Grammatik üben")}</Link>}
            </div>
          </div>
        )
      ) : !choose && !entry && formsPending && answered + skipped === 0 ? (
        <div className="card flashcard" role="status"><span className="muted">{t("Lernblock wird vorbereitet …")}</span></div>
      ) : choose || !entry ? (
        <div className="card center-card celebrate">
          {answered > 0 && <Confetti />}
          <h2>{answered > 0 ? t("Geschafft!") : skipped > 0 ? t("Alles übersprungen") : t("Gerade nichts dran")}</h2>
          {skippedLine}
          <p className="muted">
            {answered > 0
              ? t("{right} richtig · {wrong} falsch · beste Serie {best} · {pct} % richtig.", { right: score.right, wrong: score.wrong, best: bestStreak, pct: Math.round((score.right / answered) * 100) })
              : skipped > 0
              ? t("Die übersprungenen Wörter kommen in einer späteren Runde wieder.")
              : freshLeft > 0
                ? t("Alle fälligen Wörter sitzen, und das Tageslimit für neue Wörter ist erreicht – du kannst trotzdem weitermachen.")
                : t("Alle fälligen Wörter sitzen. Hol dir neue Wörter aus dem Lernpfad oder übe Wiederholungen vorgezogen.")}
          </p>
          <div className="row center-row">
            {langCards.length > freshLeft && (
              <button className="primary" autoFocus onClick={() => startRound("ahead")}>
                {answered + skipped > 0 ? t("Nochmal starten") : t("Wiederholungen vorziehen")}
              </button>
            )}
            {freshLeft > 0 && (
              <button onClick={() => startRound("more")} title={t("Über das Tageslimit hinaus")}>
                {t("+{n} neue Wörter", { n: Math.min(settings.blockSize, freshLeft) })}
              </button>
            )}
            {unmetCount > 0 && (
              <button onClick={startIntro}>{t("Neue Wörter kennenlernen ({n})", { n: unmetCount })}</button>
            )}
            {met.length > 0 && <button onClick={quizMet}>{t("Kennengelernte abfragen ({n})", { n: met.length })}</button>}
            {formStats.available && (
              <button onClick={startForms}>{formStats.due > 0 ? t("Formen lernen ({n} fällig)", { n: formStats.due }) : t("Formen lernen")}</button>
            )}
          </div>
          <NextSteps lang={lang} cardCount={langCards.length} freshLeft={freshLeft} forms={false} />
        </div>
      ) : entry.form ? (
        <div className={`flip-scene ${feedback ? `fb-${feedback}` : ""}`} key={`${entry.id}-${turn}-${dirPref}-${typing}`} onAnimationEnd={() => setFeedback(null)}>
          {cardCorners}
          <FormTask
            card={entry.card}
            item={entry.form}
            slot={entry.slot!}
            row={formRows.find((r) => r.id === entry.id)}
            direction={dirPref}
            typing={typing}
            onIntroduced={() => {
              introduceForm(collections, entry.form!);
              const gap = randomBetween(3, 6);
              setQueue((q) => later(q, entry.id, gap));
              setTurn((n) => n + 1);
            }}
            onAnswer={(grade) => {
              recordFormAnswer(collections, entry.id, grade);
              settle(entry.id, grade);
            }}
            onLater={() => askLater(entry.id)}
            onResolved={() => setSolvedAt(turn)}
            onDetails={openDetails}
          />
        </div>
      ) : current && introducing ? (
        <div className="flip-scene" key={`${current.id}-${turn}`}>
          {cardCorners}
          <IntroTask card={current} onDone={finishIntro} onResolved={() => setSolvedAt(turn)} onKnown={() => { markKnown(collections, current); dropCurrent(); }} />
        </div>
      ) : current && (
        <div className={`flip-scene ${feedback ? `fb-${feedback}` : ""}`} key={`${current.id}-${turn}`} onAnimationEnd={() => setFeedback(null)}>
        {cardCorners}
        <div className="card flashcard">
          <div className="row center-row">
            {planInfo[current.id] && (
              <button className="badge subtle why" onClick={() => setShowWhy((v) => !v)} aria-expanded={showWhy} title={t("Warum jetzt?")}>
                {t("{kind} · warum?", { kind: KIND_LABEL[planInfo[current.id].kind] })}
              </button>
            )}
            <span className="badge subtle" title={pick.reason}>{recognize ? t("{from} → {to}", { from: target, to: glossName }) : t("{from} → {to}", { from: glossName, to: target })}</span>
          </div>
          {showWhy && planInfo[current.id] && (
            <ul className="why-list small">
              {planInfo[current.id].reasons.map((r) => (
                <li key={r}>{r}</li>
              ))}
              <li>{t("Richtung: {reason}", { reason: pick.reason })}</li>
              <li>
                {t("{from} → {to}", { from: target, to: native })}: {t("{right} richtig · {wrong} falsch", { right: dirStats.recognize.right, wrong: dirStats.recognize.n - dirStats.recognize.right })}
                {" · "}
                {t("{from} → {to}", { from: native, to: target })}: {t("{right} richtig · {wrong} falsch", { right: dirStats.produce.right, wrong: dirStats.produce.n - dirStats.produce.right })}
              </li>
              {current.stability ? <li>{t("Stabilität {time} · Schwierigkeit {value}/10", { time: formatDays(current.stability), value: uiLocale() === "fa-IR" ? (current.difficulty ?? 5).toLocaleString("fa-IR", { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : (current.difficulty ?? 5).toFixed(1) })}</li> : null}
              <li className="row">
                <button className="link small" onClick={() => { markKnown(collections, current); dropCurrent(); }}>{t("Kenne ich schon")}</button>
                <button className="link small danger" onClick={() => { setIgnored(collections, current, true); dropCurrent(); }}>{t("Ignorieren")}</button>
              </li>
            </ul>
          )}

          {recognize ? <PromptWord card={current} /> : <PromptMeaning card={current} />}

          {!typing && (
            <>
              {!revealed ? (
                <button className="primary wide" autoFocus data-next onClick={() => setRevealed(true)}>
                  {recognize ? t("Bedeutung zeigen") : t("Wort zeigen")}
                </button>
              ) : (
                <>
                  <div className="answer reveal" key="answer">
                    {recognize ? (
                      glossText ? <>{glossTag}{glossText}</> : <span className="muted">{t("(keine eigene Bedeutung – siehe Beispiele)")}</span>
                    ) : (
                      <WordView lexemeId={current.lexemeId} lemma={current.lemma} lang={current.lang as LangCode} pronunciation={current.pronunciation} large />
                    )}
                  </div>
                  <CardExtras card={current} />
                  {detailsButton}
                  <div className="grades">
                    {GRADES.map((g) => (
                      <button key={g.grade} className={`grade grade-${g.grade}`} autoFocus={g.grade === "good"} data-next={g.grade === "good" || undefined} onClick={() => finish(g.grade, null)}>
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
                else void submitTyped();
              }}
            >
              {synonyms.length > 0 && !judgement && (
                <div className="verdict verdict-synonym" role="status">
                  <b>{t("Richtig – hier ist aber ein anderes Wort gesucht.")}</b>
                  <span className="small">
                    {tx("{words} passt auch. Das gesuchte Wort beginnt mit {letter} und hat {n} Zeichen. Kein Punktabzug.", {
                      words: <bdi lang={current.lang}>{synonyms.join(" · ")}</bdi>,
                      letter: <b><bdi lang={current.lang}>{[...current.lemma][0]}</bdi></b>,
                      n: num([...current.lemma].length),
                    })}
                  </span>
                </div>
              )}
              {drawing ? !judgement && (
                <WordDraw
                  word={current.lemma}
                  lang={current.lang as LangCode}
                  onDone={finishDrawing}
                  onGiveUp={() => finishDrawing(null)}
                  onUnavailable={() => setUndrawable(current.id)}
                />
              ) : <input
                ref={inputRef}
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                placeholder={recognize ? t("Bedeutung auf {lang} eintippen …", { lang: glossName }) : lang === "ja" ? t("Wort eintippen, auch in Romaji …") : t("Wort eintippen …")}
                aria-label={t("Antwort")}
                autoFocus
                disabled={judgement !== null}
                readOnly={checking}
                dir={!recognize && current.lang === "fa" ? "rtl" : "ltr"}
                lang={recognize ? glossCode : current.lang}
              />}
              {judgement && (
                <div className={`verdict verdict-${excused ? "synonym" : judgement.verdict}`} role="status">
                  {judgement.verdict === "correct" && (
                    <span className="verdict-ok">
                      <span className="verdict-check" aria-hidden><IconCheck size={20} strokeWidth={3} /></span> {t("Richtig!")}
                    </span>
                  )}
                  {!recognize && judgement.verdict !== "wrong" && <WordView lexemeId={current.lexemeId} lemma={current.lemma} lang={current.lang as LangCode} pronunciation={current.pronunciation} />}
                  {recognize && judgement.verdict === "correct" && glossText && <span className="small">{glossTag}{glossText}</span>}
                  {judgement.verdict === "correct" && autoRunning && <span className="verdict-timer" aria-hidden style={{ animationDuration: `${settings.autoAdvanceMs}ms` }} />}
                  {drawing && judgement.verdict !== "correct"
                    ? drawn
                      ? judgement.verdict === "typo"
                        ? t("Geschafft, aber noch unsicher: {mistakes} Fehler, {hints} Hilfen.", { mistakes: drawn.mistakes, hints: drawn.hints })
                        : t("Das sitzt noch nicht: {mistakes} Fehler, {hints} Hilfen. Richtig ist „{word}“.", { mistakes: drawn.mistakes, hints: drawn.hints, word: current.lemma })
                      : t("Richtig ist „{word}“.", { word: current.lemma })
                    : judgement.verdict === "typo"
                    ? t("Fast – richtig ist „{word}“ (ein Tippfehler ist erlaubt).", { word: judgement.expected })
                    : judgement.verdict === "correct"
                      ? null
                      : excused
                        ? t("Gesucht war „{word}“. Dein anderes Wort passte auch, deshalb zählt das nicht als Fehler.", { word: kanaReading(current) ? `${current.lemma} (${kanaReading(current)})` : current.lemma })
                      : recognize
                        ? t("Leider falsch. Richtig wäre „{word}“.", { word: mainGloss })
                        : kanaReading(current)
                          ? t("Leider falsch. Richtig wäre „{word}“ ({reading}).", { word: current.lemma, reading: kanaReading(current)! })
                          : t("Leider falsch. Richtig wäre „{word}“.", { word: current.lemma })}
                  {!recognize && judgement.verdict === "wrong" && current.lang === "ja" && <> <Romaji text={wordRomaji(current.lemma, kanaReading(current))} /></>}
                  {recognize && judgement.verdict === "wrong" && otherGlosses.length > 0 && (
                    <span className="small muted"> {t("Weitere Bedeutungen: {list}", { list: otherGlosses.join(" · ") })}</span>
                  )}
                </div>
              )}
              {!judgement ? !drawing && (
                <>
                  <button className="primary wide" type="submit" disabled={!typed.trim() || checking}>{t("Prüfen")}</button>
                  {synonyms.length > 0 && <button className="small-btn wide" type="button" onClick={showSolution}>{t("Lösung zeigen")}</button>}
                </>
              ) : (
                <>
                  <button className="primary wide" type="submit" autoFocus data-next>{t("Weiter")}</button>
                  {judgement.verdict !== "correct" && !excused && !(drawing && !drawn) && (
                    <button className="small-btn wide" type="button" onClick={() => acceptTyped(false)}>{t("Als richtig werten")}</button>
                  )}
                  {judgement.verdict === "wrong" && recognize && (
                    <button className="small-btn wide" type="button" onClick={() => acceptTyped(true)}>
                      {t("Als richtig werten und als Übersetzung übernehmen")}
                    </button>
                  )}
                  {detailsButton}
                </>
              )}
            </form>
          )}
          <CefrBadge level={current.cefr} lang={current.lang} />
        </div>
        </div>
      )}
      {options && optionsCard && (
        <WordOptions card={optionsCard} hint={options.peeked ? t("Das Wort kommt später noch einmal, ohne Wertung.") : undefined} onClose={closeOptions} />
      )}
      {showDetails && entry && <WordDetails card={entry.card} onClose={closeDetails} />}
    </div>
  );
}

/** Ganze Zahl von `min` bis `max` (beide eingeschlossen). */
const randomBetween = (min: number, max: number) => min + Math.floor(Math.random() * (max - min + 1));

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
            background: ["var(--coral)", "var(--accent)", "var(--lime)", "var(--accent-2)", "var(--ok)"][i % 5],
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
  const { user } = useSession();
  const foreign = foreignGlossLang(card, user.nativeLang);
  const all = learnGlosses(card).flatMap(splitAnswers);
  return (
    <div className="answer">
      {all.length ? <>{foreign && <><GlossLangTag lang={foreign} />{" "}</>}{[...new Set(all)].join(" · ")}</> : <span className="muted">{t("(keine Bedeutung)")}</span>}
    </div>
  );
}

