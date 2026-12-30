import { useEffect, useMemo, useState, type ReactNode } from "react";
import { LANGUAGES, levelLabel, type ContentReview as Verdict, type Exercise, type LangCode, type Lesson, type LocalText } from "@vochat/shared";
import { review } from "../../api/client";
import { explainIn, useLessons } from "../../lib/grammar";
import { glyphLang, loadGlyphIndex, loadStrokes, type GlyphInfo } from "../../lib/glyphs";
import { num, t, tx, uiLocale } from "../../lib/i18n";
import { GlyphAnimation } from "../glyphs/GlyphAnimation";
import { GlyphFacts, GlyphWordForms } from "../glyphs/GlyphSession";
import { LessonBlocks } from "../grammar/LessonBlocks";
import { Rich, Target } from "../grammar/parts";
import { IconAlert, IconCheck } from "../icons";
import { Empty } from "../ui";

type Kind = Verdict["kind"];
type Status = "open" | "approved" | "needs_fix";

interface Item {
  id: string;
  title: ReactNode;
  tag: string;
  hash: string;
  body: ReactNode;
}

const STATUS: Record<Status, string> = { open: t("ungeprüft"), approved: t("geprüft"), needs_fix: t("Fehler gemeldet") };
const FILTERS: { key: Status | "all"; label: string }[] = [
  { key: "open", label: t("Offen") },
  { key: "needs_fix", label: t("Mit Fehler") },
  { key: "approved", label: t("Geprüft") },
  { key: "all", label: t("Alle") },
];
/** Selbst erstellte Schriftdaten gibt es nur für Persisch; Kana und Kanji kommen aus KanjiVG. */
const GLYPH_REVIEW: LangCode[] = ["fa"];

/** Kurze Prüfsumme einer Fassung (FNV-1a, zweifach): erkennt, dass sich ein geprüfter Inhalt geändert hat. */
function fingerprint(value: unknown): string {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (const ch of JSON.stringify(value)) {
    const code = ch.codePointAt(0)!;
    a = Math.imul(a ^ code, 0x01000193) >>> 0;
    b = Math.imul(b ^ code, 0x5bd1e995) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/**
 * Prüfansicht für Inhalte außerhalb des Wörterbuchs: Lektionen mit allen Aufgaben und Lösungen, bei Persisch auch
 * Buchstaben, verbundene Formen und Ziffern mit Strichfolge. Erklärungen stehen in der gewählten Prüfsprache.
 */
export function ContentReview({ token, lang, glossLang }: { token: string; lang: LangCode; glossLang: LangCode }) {
  const [kind, setKind] = useState<Kind>("lesson");
  const [filter, setFilter] = useState<Status | "all">("open");
  const [verdicts, setVerdicts] = useState<Map<string, Verdict> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const lessons = useLessonItems(lang, glossLang);
  const glyphs = useGlyphItems(lang);
  const items = kind === "lesson" ? lessons : glyphs;

  useEffect(() => {
    review
      .content(token, lang, glossLang)
      .then((rows) => setVerdicts(new Map(rows.map((r) => [`${r.kind}:${r.itemId}`, r]))))
      .catch(() => setError(t("Der Prüfstand konnte nicht geladen werden.")));
  }, [token, lang, glossLang]);

  const verdictOf = (item: Item) => verdicts?.get(`${kind}:${item.id}`);
  const statusOf = (item: Item): Status => verdictOf(item)?.status ?? "open";
  // Geändert seit der Prüfung zählt wieder als offen, behält aber sein Ergebnis.
  const changed = (item: Item) => !!verdictOf(item) && verdictOf(item)!.hash !== item.hash;
  const shown = (items ?? []).filter((i) => filter === "all" || (filter === "open" ? statusOf(i) === "open" || changed(i) : statusOf(i) === filter) || i.id === open);
  const done = (items ?? []).filter((i) => statusOf(i) === "approved" && !changed(i)).length;

  const save = async (item: Item, status: "approved" | "needs_fix", note: string | null) => {
    setError(null);
    try {
      await review.setContent(token, { kind, lang, itemId: item.id, glossLang, status, note, hash: item.hash });
      const row: Verdict = { kind, itemId: item.id, status, note, hash: item.hash, reviewedBy: null, reviewedAt: Date.now() };
      setVerdicts((cur) => new Map(cur).set(`${kind}:${item.id}`, row));
      setOpen(null);
    } catch {
      setError(t("Aktion fehlgeschlagen."));
    }
  };

  return (
    <div className="stack">
      {GLYPH_REVIEW.includes(lang) && (
        <div className="segmented" role="tablist" aria-label={t("Inhalt")}>
          {(["lesson", "glyph"] as Kind[]).map((k) => (
            <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? "on" : ""} onClick={() => { setKind(k); setOpen(null); }}>
              {k === "lesson" ? t("Grammatik") : t("Buchstaben")}
            </button>
          ))}
        </div>
      )}
      <div className="chips">
        {FILTERS.map((f) => (
          <button key={f.key} className={`chip ${filter === f.key ? "on" : ""}`} aria-pressed={filter === f.key} onClick={() => setFilter(f.key)}>{f.label}</button>
        ))}
      </div>
      {items && <div className="muted small">{tx("{done} von {total} geprüft", { done: <b>{num(done)}</b>, total: num(items.length) })}</div>}
      {error && <div className="warn-box small" role="alert">{error}</div>}
      {items === null || (verdicts === null && !error) ? (
        <div className="muted small" role="status">{t("Lade …")}</div>
      ) : shown.length === 0 ? (
        <Empty>{t("Keine Einträge für diese Auswahl.")}</Empty>
      ) : (
        <ul className="list">
          {shown.map((item) => (
            <Row key={item.id} item={item} verdict={verdictOf(item)} changed={changed(item)} open={open === item.id} onToggle={() => setOpen(open === item.id ? null : item.id)} onSave={(s, n) => save(item, s, n)} />
          ))}
        </ul>
      )}
    </div>
  );
}

function Row({ item, verdict, changed, open, onToggle, onSave }: { item: Item; verdict?: Verdict; changed: boolean; open: boolean; onToggle: () => void; onSave: (status: "approved" | "needs_fix", note: string | null) => Promise<void> }) {
  const [note, setNote] = useState(verdict?.note ?? "");
  const [busy, setBusy] = useState(false);
  const status = verdict?.status ?? "open";
  const send = (s: "approved" | "needs_fix") => {
    setBusy(true);
    void onSave(s, s === "needs_fix" ? note.trim() : null).finally(() => setBusy(false));
  };
  return (
    <li className="card stack review-row" data-content={item.id}>
      <button type="button" className="review-content-head" aria-expanded={open} onClick={onToggle}>
        <span className="review-content-title">{item.title}</span>
        <span className="badge subtle">{item.tag}</span>
        <span className={`badge status-${status === "open" ? "unreviewed" : status}`}>{STATUS[status]}</span>
        {changed && <span className="badge subtle">{t("geändert seit Prüfung")}</span>}
        <span className="link small">{open ? t("Schließen") : t("Ansehen")}</span>
      </button>
      {verdict?.status === "needs_fix" && verdict.note && <div className="muted small" dir="auto">{t("Fehler: {note}", { note: verdict.note })}</div>}
      {verdict?.reviewedBy && open && (
        <div className="muted small">{t("Geprüft von {name} am {date}", { name: verdict.reviewedBy, date: new Date(verdict.reviewedAt).toLocaleDateString(uiLocale()) })}</div>
      )}
      {open && (
        <div className="stack review-editor">
          {item.body}
          <label className="stack-tight">
            <span className="small">{t("Was ist falsch? (nur bei Fehlern)")}</span>
            <textarea rows={3} maxLength={1000} dir="auto" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t("Stelle und richtige Fassung, z. B. „Aufgabe 3: …“")} />
          </label>
          <div className="row">
            <button className="primary" disabled={busy} onClick={() => send("approved")}><IconCheck size={15} aria-hidden /> {t("Passt")}</button>
            <button disabled={busy || !note.trim()} onClick={() => send("needs_fix")}><IconAlert size={15} aria-hidden /> {t("Fehler melden")}</button>
          </div>
        </div>
      )}
    </li>
  );
}

/* ---------- Lektionen ---------- */

function useLessonItems(lang: LangCode, glossLang: LangCode): Item[] | null {
  const levels = useLessons(lang);
  return useMemo(
    () =>
      levels?.flatMap(({ level, lessons }) =>
        lessons.map((lesson) => ({
          id: lesson.id,
          title: explainIn(lesson.title, glossLang),
          tag: levelLabel(lang, level),
          hash: fingerprint(lesson),
          body: <LessonBody lang={lang} glossLang={glossLang} lesson={lesson} />,
        })),
      ) ?? null,
    [levels, lang, glossLang],
  );
}

function LessonBody({ lang, glossLang, lesson }: { lang: LangCode; glossLang: LangCode; lesson: Lesson }) {
  // Ohne Fassung in der Prüfsprache steht dort Englisch.
  const shownLang: LangCode = glossLang in lesson.title ? glossLang : "en";
  const dir = LANGUAGES[shownLang].dir;
  const say = (text: LocalText) => <bdi lang={shownLang} dir={dir}><Rich text={explainIn(text, glossLang)} /></bdi>;
  const shown = (value: string | LocalText) => (typeof value === "string" ? <Target lang={lang}>{value}</Target> : say(value));
  const solution = (e: Exercise): ReactNode => {
    if (e.type === "choice") {
      return e.options.map((o, i) => (
        <span key={i} className={`chip ${i === e.answer ? "on" : ""}`}>
          {i === e.answer && <IconCheck size={13} aria-label={t("richtig")} />} {shown(o)}
        </span>
      ));
    }
    if (e.type === "type") return e.answers.map((a) => <span key={a} className="chip on"><Target lang={lang}>{a}</Target></span>);
    const joiner = lang === "ja" ? "" : " ";
    const orders = [e.parts, ...(e.also ?? []).map((order) => order.map((i) => e.parts[i] ?? ""))];
    return orders.map((parts, i) => <span key={i} className="chip on"><Target lang={lang}>{parts.join(joiner)}</Target></span>);
  };
  return (
    <>
      <p className="muted" dir={dir}>{say(lesson.summary)}</p>
      <LessonBlocks lang={lang} blocks={lesson.blocks} explainLang={glossLang} />
      <h3>{t("Aufgaben und Lösungen")}</h3>
      <ol className="review-exercises">
        {lesson.exercises.map((e, i) => (
          <li key={i}>
            {e.type !== "order" && <div>{shown(e.q)}</div>}
            {e.tr && <div className="muted small" dir={dir}>{say(e.tr)}</div>}
            <div className="review-chips">{solution(e)}</div>
            {e.why && <div className="small" dir={dir}>{say(e.why)}</div>}
          </li>
        ))}
      </ol>
    </>
  );
}

/* ---------- Buchstaben ---------- */

function useGlyphItems(lang: LangCode): Item[] | null {
  const [glyphs, setGlyphs] = useState<{ glyph: GlyphInfo; strokes: string[] }[] | null>(null);
  useEffect(() => {
    if (!GLYPH_REVIEW.includes(lang)) return;
    let alive = true;
    void loadGlyphIndex(lang)
      .then((index) => Promise.all(index.glyphs.map(async (glyph) => ({ glyph, strokes: await loadStrokes(lang, glyph) }))))
      .then((list) => alive && setGlyphs(list), () => alive && setGlyphs([]));
    return () => {
      alive = false;
    };
  }, [lang]);
  return useMemo(
    () =>
      glyphs?.map(({ glyph, strokes }) => ({
        id: glyph.c,
        title: <span className="review-glyph" lang={glyphLang(glyph)} dir={LANGUAGES[lang].dir}>{glyph.c}</span>,
        tag: glyph.name ?? glyph.romaji ?? "",
        hash: fingerprint([glyph, strokes]),
        body: (
          <div className="review-glyph-body">
            <GlyphAnimation strokes={strokes} size={200} />
            <div className="stack">
              <GlyphFacts glyph={glyph} />
              <GlyphWordForms glyph={glyph} />
            </div>
          </div>
        ),
      })) ?? null,
    [glyphs, lang],
  );
}
