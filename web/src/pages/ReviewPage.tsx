import { useCallback, useEffect, useRef, useState } from "react";
import { LANG_CODES, levelLabel, levelOptions, type LangCode, type ReviewLexeme, type ReviewSummary } from "@vochat/shared";
import { apiUrl, community, review, type HistoryEntry, type ReviewEntry } from "../api/client";
import { useSession } from "../session";
import { useActiveLang } from "../lib/lang";
import { langName, num, t, tn, translateMessage, tx, uiLocale } from "../lib/i18n";
import { ContentReview, GLYPH_REVIEW } from "../components/review/ContentReview";
import { CommentThread } from "../components/CommentThread";
import { Empty, Lemma } from "../components/ui";
import { SpeakButton } from "../components/SpeakButton";
import { IconAlert, IconCheck, IconPlay } from "../components/icons";

type Filter = "open" | "suspicious" | "needs_fix" | "approved" | "recordings";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "open", label: t("Offen") },
  { key: "suspicious", label: t("Verdächtig") },
  { key: "needs_fix", label: t("Mit Fehler") },
  { key: "approved", label: t("Geprüft") },
  { key: "recordings", label: t("Aufnahmen") },
];
const STATUS: Record<ReviewEntry["status"], string> = { unreviewed: t("ungeprüft"), approved: t("geprüft"), needs_fix: t("Fehler gemeldet") };
/** Zahl ohne Tausendertrennung, in den Ziffern der Oberflächensprache (Ränge, kleine Zähler). */
const plain = (n: number) => n.toLocaleString(uiLocale(), { useGrouping: false });

const ACTION_LABEL: Record<string, string> = {
  "review.approve": t("als geprüft markiert"),
  "review.flag": t("Fehler gemeldet"),
  "sense.edit": t("Bedeutung korrigiert"),
  "sense.hide": t("Bedeutung entfernt"),
  "sense.add": t("Bedeutung ergänzt"),
  "translation.add": t("Übersetzung ergänzt"), // nur noch in alten Protokolleinträgen
  "translation.hide": t("Übersetzung entfernt"), // nur noch in alten Protokolleinträgen
  "pronunciation.set": t("Aussprache gesetzt"),
  "recording.add": t("Aufnahme hochgeladen"),
  "recording.approve": t("Aufnahme freigegeben"),
  "recording.hide": t("Aufnahme entfernt"),
  "recording.delete": t("Aufnahme gelöscht"),
  "contribution.verified": t("Community-Beitrag verifiziert"),
  "contribution.rejected": t("Community-Beitrag abgelehnt"),
  "contribution.revoked": t("Community-Beitrag widerrufen"),
};

/**
 * Expertenprüfung: „Alle Vokabeln“ zum Durchsuchen, Bewerten und Korrigieren einer Sprache (paarweise mit der
 * Prüfsprache), die „Warteschlange“ mit verdächtigen Einträgen und „Lektionen“ für Grammatik und Buchstaben. Jede Aktion ist im Verlauf sichtbar.
 */
export function ReviewPage() {
  const { token, user } = useSession();
  const [active] = useActiveLang();
  const [langs, setLangs] = useState<LangCode[] | null>(null);
  const [lang, setLang] = useState<LangCode | null>(null);
  const [glossPick, setGlossPick] = useState<LangCode>(user.nativeLang);
  const [view, setView] = useState<"all" | "queue" | "lesson" | "glyph">("all");

  useEffect(() => {
    if (!token) return;
    community.me(token).then((me) => {
      const admin = me.roles.some((r) => r.role === "admin");
      const list = admin ? LANG_CODES : (me.roles.filter((r) => r.role === "expert").map((r) => r.lang) as LangCode[]);
      setLangs(list);
      setLang((cur) => cur ?? (list.includes(active) ? active : (list[0] ?? null)));
    });
  }, [token, active]);

  if (!token) return <Empty>{t("Die Expertenprüfung braucht ein Konto.")}</Empty>;
  if (langs === null) return <div className="muted">{t("Lade …")}</div>;
  if (langs.length === 0 || !lang) return <Empty>{t("Diese Seite ist für Experten einer Sprache. Experten werden von Admins ernannt.")}</Empty>;

  const letters = GLYPH_REVIEW.includes(lang);
  // Die Prüfsprache darf nicht die geprüfte Sprache selbst sein.
  const glossLang: LangCode = glossPick !== lang ? glossPick : user.nativeLang !== lang ? user.nativeLang : "en";

  return (
    <div className="stack">
      <div className={`segmented ${letters ? "four" : "three"}`} role="tablist" aria-label={t("Ansicht")}>
        <button role="tab" aria-selected={view === "all"} className={view === "all" ? "on" : ""} onClick={() => setView("all")}>{t("Alle Vokabeln")}</button>
        <button role="tab" aria-selected={view === "queue"} className={view === "queue" ? "on" : ""} onClick={() => setView("queue")}>{t("Warteschlange")}</button>
        <button role="tab" aria-selected={view === "lesson"} className={view === "lesson" ? "on" : ""} onClick={() => setView("lesson")}>{t("Lektionen")}</button>
        {letters && <button role="tab" aria-selected={view === "glyph"} className={view === "glyph" ? "on" : ""} onClick={() => setView("glyph")}>{t("Buchstaben")}</button>}
      </div>
      <div className="review-toolbar">
        {langs.length > 1 && (
          <select value={lang} onChange={(e) => setLang(e.target.value as LangCode)} aria-label={t("Sprache")}>
            {langs.map((l) => (
              <option key={l} value={l}>{langName(l)}</option>
            ))}
          </select>
        )}
        <label className="inline">
          <span className="muted small">{t("Übersetzungen in:")}</span>
          <select value={glossLang} onChange={(e) => setGlossPick(e.target.value as LangCode)} aria-label={t("Übersetzungen in")}>
            {LANG_CODES.filter((l) => l !== lang).map((l) => (
              <option key={l} value={l}>{langName(l)}</option>
            ))}
          </select>
        </label>
      </div>
      {view === "all" || (view === "glyph" && !letters) ? (
        <AllView key={`${lang}-${glossLang}`} token={token} lang={lang} glossLang={glossLang} />
      ) : view !== "queue" ? (
        <ContentReview key={`${lang}-${glossLang}-${view}`} kind={view === "glyph" ? "glyph" : "lesson"} token={token} lang={lang} glossLang={glossLang} />
      ) : (
        <QueueView key={`${lang}-${glossLang}`} token={token} lang={lang} glossLang={glossLang} />
      )}
    </div>
  );
}

/* ---------- Alle Vokabeln ---------- */

const PAGE_ALL = 50;
const nf = (n: number) => num(n);

/** Alle Vokabeln einer Sprache durchsuchen, bewerten und korrigieren (paarweise: Sprache → Prüfsprache). */
function AllView({ token, lang, glossLang }: { token: string; lang: LangCode; glossLang: LangCode }) {
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [gloss, setGloss] = useState("any");
  const [moreFilters, setMoreFilters] = useState(false);
  const [origin, setOrigin] = useState("any");
  const [level, setLevel] = useState("");
  const [sort, setSort] = useState("rank");
  const [items, setItems] = useState<ReviewLexeme[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const run = useRef(0);

  // Suche verzögert übernehmen (Enter sofort).
  useEffect(() => {
    const timer = setTimeout(() => setQ(qInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [qInput]);

  const params = useCallback(
    (offset: number, limit: number) => ({ lang, glossLang, q: q || undefined, status, gloss, origin, level: level || undefined, sort, offset, limit }),
    [lang, glossLang, q, status, gloss, origin, level, sort],
  );

  const loadSummary = useCallback(() => {
    review.summary(token, lang, glossLang).then(setSummary).catch(() => undefined);
  }, [token, lang, glossLang]);
  useEffect(loadSummary, [loadSummary]);

  // Neue Filter: Liste von vorn laden; veraltete Antworten verwerfen.
  useEffect(() => {
    const id = ++run.current;
    setLoading(true);
    setError(null);
    setOpen(null);
    review
      .lexemes(token, params(0, PAGE_ALL))
      .then((r) => {
        if (id !== run.current) return;
        setItems(r.items);
        setTotal(r.total);
      })
      .catch(() => {
        if (id === run.current) setError(t("Die Vokabeln konnten nicht geladen werden."));
      })
      .finally(() => {
        if (id === run.current) setLoading(false);
      });
  }, [token, params]);

  const more = () => {
    const id = run.current;
    setLoading(true);
    review
      .lexemes(token, params(items.length, PAGE_ALL))
      .then((r) => {
        if (id !== run.current) return;
        setItems((cur) => [...cur, ...r.items.filter((x) => !cur.some((c) => c.id === x.id))]);
        setTotal(r.total);
      })
      .catch(() => setError(t("Weitere Vokabeln konnten nicht geladen werden.")))
      .finally(() => setLoading(false));
  };

  /** Zeile an Ort und Stelle aktualisieren: Status sofort, Inhalt durch Nachladen des Abschnitts mit der Zeile. */
  const act = async (item: ReviewLexeme, body: Record<string, unknown>) => {
    try {
      const r = await review.act(token, item.id, body);
      setMsg(savedText(r.suspicious));
      if (body.action === "approve" || body.action === "flag") {
        const next: ReviewLexeme["status"] = body.action === "approve" ? "approved" : "needs_fix";
        const note = typeof body.note === "string" ? body.note : null;
        setItems((cur) => cur.map((x) => (x.id === item.id ? { ...x, status: next, note, reviewedAt: Date.now() } : x)));
      } else {
        const index = items.findIndex((x) => x.id === item.id);
        const offset = Math.floor(Math.max(index, 0) / PAGE_ALL) * PAGE_ALL;
        const fresh = await review.lexemes(token, params(offset, PAGE_ALL));
        setItems((cur) => cur.map((x) => fresh.items.find((f) => f.id === x.id) ?? x));
      }
      loadSummary();
    } catch {
      setMsg(t("Aktion fehlgeschlagen."));
    }
  };

  const flag = (item: ReviewLexeme) => {
    const note = window.prompt(t("Was ist falsch?"), item.status === "needs_fix" ? (item.note ?? "") : "");
    if (note?.trim()) void act(item, { action: "flag", glossLang, note: note.trim() });
  };

  const glossName = langName(glossLang);
  const pct = (n: number) => (summary && summary.total > 0 ? (n / summary.total) * 100 : 0);

  return (
    <div className="stack">
      {summary && (
        <div className="stack" style={{ gap: "0.4rem" }}>
          <div className="small">
            {tx("{approved} von {total} geprüft · {needsFix} mit Fehler · {missing} ohne Bedeutung ({lang})", {
              approved: <b>{nf(summary.approved)}</b>,
              total: nf(summary.total),
              needsFix: nf(summary.needsFix),
              missing: nf(summary.missingGloss),
              lang: glossName,
            })}
          </div>
          <div className="review-progress" role="progressbar" aria-valuemin={0} aria-valuemax={summary.total} aria-valuenow={summary.approved} aria-label={t("Fortschritt der Prüfung")}>
            <span className="ok" style={{ width: `${pct(summary.approved)}%` }} />
            <span className="bad" style={{ width: `${pct(summary.needsFix)}%` }} />
          </div>
        </div>
      )}
      <form
        className="review-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setQ(qInput.trim());
        }}
      >
        <input type="search" value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder={t("Suchen: Wort, Aussprache oder Bedeutung")} aria-label={t("Suchen")} className="review-search" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t("Status")}>
          <option value="all">{t("Alle Status")}</option>
          <option value="unreviewed">{t("Ungeprüft")}</option>
          <option value="approved">{t("Geprüft")}</option>
          <option value="needs_fix">{t("Mit Fehler")}</option>
        </select>
        <select value={origin} onChange={(e) => setOrigin(e.target.value)} aria-label={t("Herkunft")}>
          <option value="any">{t("Herkunft: alle")}</option>
          <option value="ai">{t("Maschinell erstellt")}</option>
        </select>
        <button type="button" className="review-more small-btn" aria-expanded={moreFilters} onClick={() => setMoreFilters(!moreFilters)}>{moreFilters ? t("Weniger Filter") : t("Mehr Filter")}</button>
        <div className={`review-filters ${moreFilters ? "on" : ""}`}>
        <select value={gloss} onChange={(e) => setGloss(e.target.value)} aria-label={t("Bedeutung ({lang})", { lang: glossName })}>
          <option value="any">{t("Bedeutung: alle")}</option>
          <option value="missing">{t("Bedeutung fehlt")}</option>
          <option value="present">{t("Bedeutung vorhanden")}</option>
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label={t("Niveau")}>
          <option value="">{t("Alle Niveaus")}</option>
          {levelOptions(lang).map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label={t("Sortierung")}>
          <option value="rank">{t("Nach Häufigkeit")}</option>
          <option value="alpha">{t("Alphabetisch")}</option>
        </select>
        </div>
      </form>
      {msg && <div className="muted small" role="status">{msg}</div>}
      {error && <div className="warn-box small" role="alert">{error}</div>}
      {!loading && !error && items.length === 0 && <Empty>{t("Keine Einträge für diese Auswahl.")}</Empty>}
      <ul className="list">
        {items.map((it) => (
          <li key={it.id} className="card stack review-row">
            <div className="review-row-head">
              <div className="review-row-main">
                <Lemma lang={it.lang}><span className="big-ish">{it.lemma}</span></Lemma>
                <SpeakButton lang={it.lang} text={it.lemma} lexemeId={it.id} />
                {it.romanization && <span className="muted small">{it.romanization}</span>}
                {it.pos && <span className="muted small">{it.pos}</span>}
                {it.cefr && <span className="badge subtle">{levelLabel(it.lang, it.cefr)}</span>}
                <span className={`badge status-${it.status}`}>{STATUS[it.status]}</span>
                {it.frequencyRank && <span className="muted small">{t("Rang {n}", { n: plain(it.frequencyRank) })}</span>}
              </div>
              <div className="review-chips">
                {it.senses.length === 0 && <span className="badge danger-badge">{t("Bedeutung fehlt ({lang})", { lang: glossName })}</span>}
                {it.senses.map((s) => (
                  <span key={s.id} className="chip" title={`${s.glossLang} · ${s.source}`}>
                    {s.glossLang !== glossLang && <span className="muted small">({s.glossLang}) </span>}
                    {s.gloss}
                  </span>
                ))}
              </div>
              {it.examples.length > 0 && (
                <ul className="examples small">
                  {it.examples.map((x) => (
                    <li key={x.id} title={x.source}><Lemma lang={it.lang}>{x.text}</Lemma>{x.translation && <span className="muted"> – <bdi>{x.translation}</bdi></span>}</li>
                  ))}
                </ul>
              )}
              {it.status === "needs_fix" && it.note && <div className="muted small">{t("Fehler: {note}", { note: it.note })}</div>}
            </div>
            <div className="row">
              <button className="small-btn primary" onClick={() => act(it, { action: "approve", glossLang })} disabled={it.status === "approved"}>
                <IconCheck size={15} aria-hidden /> {t("Passt")}
              </button>
              <button className="small-btn" onClick={() => flag(it)}>
                <IconAlert size={15} aria-hidden /> {t("Fehler melden")}
              </button>
              <span className="spacer" />
              <button className="link small" aria-expanded={open === it.id} onClick={() => setOpen(open === it.id ? null : it.id)}>
                {open === it.id ? t("Schließen") : t("Bearbeiten")}
              </button>
            </div>
            {open === it.id && (
              <div className="stack review-editor">
                <EntryEditor
                  lang={it.lang}
                  romanization={it.romanization}
                  senses={it.senses}
                  addGlossLang={glossLang}
                  onAct={(body) => act(it, body)}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      {loading && <div className="muted small" role="status">{t("Lade …")}</div>}
      {!error && items.length > 0 && (
        <div className="row review-paging">
          <span className="muted small">{t("{from}–{to} von {total}", { from: nf(1), to: nf(items.length), total: nf(total) })}</span>
          <span className="spacer" />
          {items.length < total && <button onClick={more} disabled={loading}>{t("Mehr laden")}</button>}
        </div>
      )}
    </div>
  );
}

/* ---------- Warteschlange ---------- */

/** Verdächtige Einträge – ähnlich zu kürzlich korrigierten – stehen oben. Status und Verdacht gelten für das gewählte Sprachpaar. */
function QueueView({ token, lang, glossLang }: { token: string; lang: LangCode; glossLang: LangCode }) {
  const [filter, setFilter] = useState<Filter>("open");
  const [data, setData] = useState<{ stats: { approved: number; needsFix: number; suspicious: number }; entries: ReviewEntry[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pages, setPages] = useState(1);
  const PAGE = 15;
  const load = () => {
    // Nach einer Aktion neu laden, ohne die bereits geöffneten Seiten zu verlieren.
    review.queue(token, lang, glossLang, filter, 0, PAGE * pages).then(setData).catch(() => setMsg(t("Warteschlange konnte nicht geladen werden.")));
  };
  useEffect(load, [token, lang, glossLang, filter, pages]);
  useEffect(() => setPages(1), [lang, filter]);

  const act = async (lexemeId: number, body: Record<string, unknown>) => {
    try {
      const r = await review.act(token, lexemeId, body);
      setMsg(savedText(r.suspicious));
      load();
    } catch {
      setMsg(t("Aktion fehlgeschlagen."));
    }
  };

  return (
    <div className="stack">
      <div className="toolbar">
        <div className="chips">
          {FILTERS.map((f) => (
            <button key={f.key} className={`chip ${filter === f.key ? "on" : ""}`} onClick={() => setFilter(f.key)}>{f.label}</button>
          ))}
        </div>
      </div>
      {data && (
        <div className="muted small">
          {t("{approved} geprüft · {needsFix} mit Fehler · {suspicious} verdächtig · alles andere ungeprüft", {
            approved: plain(data.stats.approved),
            needsFix: plain(data.stats.needsFix),
            suspicious: plain(data.stats.suspicious),
          })}
        </div>
      )}
      {msg && <div className="muted small" role="status">{msg}</div>}
      {data?.entries.length === 0 && <Empty>{t("Nichts zu prüfen in dieser Ansicht.")}</Empty>}
      <ul className="list">
        {data?.entries.map((e) => (
          <ReviewCard key={e.id} entry={e} glossLang={glossLang} onAct={(body) => act(e.id, body)} />
        ))}
      </ul>
      {data && data.entries.length >= PAGE * pages && PAGE * pages < 50 && (
        <button onClick={() => setPages((p) => p + 1)}>{t("Mehr laden")}</button>
      )}
    </div>
  );
}

/** Rückmeldung nach einer Expertenaktion. */
function savedText(suspicious: number): string {
  if (suspicious <= 0) return t("Gespeichert.");
  return tn(suspicious, "Gespeichert. {n} ähnliche Einträge wurden zur Prüfung vorgezogen.", "Gespeichert. {n} ähnliche Einträge wurden zur Prüfung vorgezogen.", { n: plain(suspicious) });
}

/** Aussprache und Bedeutungen eines Eintrags bearbeiten – gemeinsam für Warteschlange und Gesamtliste. */
function EntryEditor({
  lang,
  romanization,
  senses,
  addGlossLang,
  onAct,
}: {
  lang: LangCode;
  romanization: string | null;
  senses: { id: number; glossLang: string; gloss: string; source: string }[];
  addGlossLang: LangCode;
  onAct: (body: Record<string, unknown>) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [newSense, setNewSense] = useState("");
  const [pron, setPron] = useState(romanization ?? "");
  // Nach dem Speichern bzw. Nachladen die Aussprache aus den Daten übernehmen.
  useEffect(() => setPron(romanization ?? ""), [romanization]);

  return (
    <>
      <div className="row">
        <input value={pron} onChange={(e) => setPron(e.target.value)} placeholder={t("Aussprache, z. B. āb")} aria-label={t("Aussprache")} style={{ flex: 1, minWidth: 0 }} />
        <button className="small-btn" disabled={pron === (romanization ?? "")} onClick={() => onAct({ action: "setPronunciation", romanization: pron || null })}>{t("Speichern")}</button>
      </div>
      <div className="stack" style={{ gap: "0.3rem" }}>
        <b className="small">{t("Bedeutungen")}</b>
        {senses.length === 0 && <span className="muted small">{t("keine")}</span>}
        {senses.map((s) => (
          <div key={s.id} className="row">
            {editing === s.id ? (
              <>
                <input value={editText} onChange={(e) => setEditText(e.target.value)} style={{ flex: 1 }} aria-label={t("Bedeutung korrigieren")} />
                <button className="small-btn primary" disabled={!editText.trim()} onClick={() => { onAct({ action: "editSense", senseId: s.id, gloss: editText.trim() }); setEditing(null); }}>{t("Speichern")}</button>
                <button className="small-btn" onClick={() => setEditing(null)}>{t("Abbrechen")}</button>
              </>
            ) : (
              <div className="review-line">
                <span className="review-text">{s.gloss} <span className="muted small">{s.glossLang} · {s.source}</span></span>
                <span className="review-actions">
                  <button className="link small" onClick={() => { setEditing(s.id); setEditText(s.gloss); }}>{t("Korrigieren")}</button>
                  <button className="link small danger" onClick={() => onAct({ action: "hideSense", senseId: s.id })}>{t("Entfernen")}</button>
                </span>
              </div>
            )}
          </div>
        ))}
        <div className="row">
          <input value={newSense} onChange={(e) => setNewSense(e.target.value)} placeholder={t("Bedeutung ergänzen ({lang})", { lang: addGlossLang })} style={{ flex: 1 }} aria-label={t("Bedeutung ergänzen")} />
          <button className="small-btn" disabled={!newSense.trim()} onClick={() => { onAct({ action: "addSense", glossLang: addGlossLang, gloss: newSense.trim() }); setNewSense(""); }}>{t("Hinzufügen")}</button>
        </div>
      </div>
    </>
  );
}

function ReviewCard({ entry, glossLang, onAct }: { entry: ReviewEntry; glossLang: LangCode; onAct: (body: Record<string, unknown>) => void }) {
  const [panel, setPanel] = useState<"none" | "history" | "comments">("none");
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);

  useEffect(() => {
    if (panel === "history") review.history(entry.id).then(setHistory).catch(() => setHistory([]));
  }, [panel, entry.id]);

  return (
    <li className="card stack review-card">
      <div className="row">
        <Lemma lang={entry.lang}><span className="big-ish">{entry.lemma}</span></Lemma>
        <SpeakButton lang={entry.lang} text={entry.lemma} lexemeId={entry.id} />
        {entry.pos && <span className="muted small">{entry.pos}</span>}
        <span className={`badge status-${entry.status}`}>{STATUS[entry.status]}</span>
        {entry.reviewedBy && <span className="muted small">{t("von {name}", { name: entry.reviewedBy })}</span>}
        {entry.frequencyRank && <span className="muted small">{t("Rang {n}", { n: plain(entry.frequencyRank) })}</span>}
      </div>
      {entry.suspicions.length > 0 && (
        <div className="warn-box small">
          {entry.suspicions.map((s) => (
            <div key={s.reason} className="icon-line"><IconAlert size={14} aria-hidden /> {translateMessage(s.reason)}</div>
          ))}
        </div>
      )}
      <EntryEditor
        lang={entry.lang}
        romanization={entry.romanization}
        senses={entry.senses}
        addGlossLang={glossLang}
        onAct={onAct}
      />
      {entry.recordings.length > 0 && (
        <div className="stack" style={{ gap: "0.3rem" }}>
          <b className="small">{t("Aufnahmen")}</b>
          {entry.recordings.map((r) => (
            <div key={r.id} className="review-line">
              <span className="review-text">
                <button className="small-btn" onClick={() => void new Audio(apiUrl(r.url)).play()}><IconPlay size={13} aria-hidden /> {r.speaker ?? "?"}</button>{" "}
                {r.status === "pending" ? <span className="badge subtle">{t("wartet")}</span> : <span className="muted small">{t("freigegeben")}</span>}
              </span>
              <span className="review-actions">
                {r.status === "pending" && (
                  <button className="link small" onClick={() => onAct({ action: "approveRecording", recordingId: r.id })}>{t("Freigeben")}</button>
                )}
                <button className="link small danger" onClick={() => onAct({ action: "hideRecording", recordingId: r.id })}>{t("Entfernen")}</button>
              </span>
            </div>
          ))}
        </div>
      )}
      {entry.examples.length > 0 && (
        <ul className="examples small">
          {entry.examples.map((x) => (
            <li key={x.id}><Lemma lang={entry.lang}>{x.text}</Lemma>{x.translation ? ` – ${x.translation}` : ""}</li>
          ))}
        </ul>
      )}
      <div className="row">
        <button className="small-btn primary" onClick={() => onAct({ action: "approve", glossLang })}><IconCheck size={15} aria-hidden /> {t("Geprüft")}</button>
        <button
          className="small-btn"
          onClick={() => {
            const note = window.prompt(t("Was ist falsch?"));
            if (note?.trim()) onAct({ action: "flag", glossLang, note: note.trim() });
          }}
        >
          <IconAlert size={15} aria-hidden /> {t("Fehler melden")}
        </button>
        <span className="spacer" />
        <button className="link small" onClick={() => setPanel(panel === "history" ? "none" : "history")}>{t("Verlauf")}</button>
        <button className="link small" onClick={() => setPanel(panel === "comments" ? "none" : "comments")}>{t("Diskussion")}</button>
      </div>
      {panel === "history" && (
        <ul className="history small">
          {history === null && <li className="muted">{t("Lade …")}</li>}
          {history?.length === 0 && <li className="muted">{t("Noch keine Änderungen.")}</li>}
          {history?.map((h) => (
            <li key={h.id}>
              <span className="muted">{new Date(h.at).toLocaleString(uiLocale(), { dateStyle: "short", timeStyle: "short" })}</span>{" "}
              <b>{h.actor?.name ?? t("System")}</b> {ACTION_LABEL[h.action] ?? h.action}
              {h.details && typeof h.details.glossLang === "string" && h.action.startsWith("review.") ? ` (${h.details.glossLang})` : ""}
              {h.details && "from" in h.details ? ` ${t("(„{from}“ → „{to}“)", { from: String(h.details.from ?? "–"), to: String(h.details.to ?? "–") })}` : ""}
              {h.details && "note" in h.details && h.details.note ? `: ${String(h.details.note)}` : ""}
            </li>
          ))}
        </ul>
      )}
      {panel === "comments" && <CommentThread target={`lexeme:${entry.id}`} />}
    </li>
  );
}
