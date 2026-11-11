import { useCallback, useEffect, useRef, useState } from "react";
import { LANG_CODES, LANGUAGES, levelLabel, levelOptions, type LangCode, type ReviewLexeme, type ReviewSummary } from "@vochat/shared";
import { apiUrl, community, review, type HistoryEntry, type ReviewEntry } from "../api/client";
import { useSession } from "../session";
import { useActiveLang } from "../lib/lang";
import { CommentThread } from "../components/CommentThread";
import { Empty, Lemma } from "../components/ui";
import { SpeakButton } from "../components/SpeakButton";
import { IconAlert, IconCheck, IconPlay } from "../components/icons";

type Filter = "open" | "suspicious" | "needs_fix" | "approved" | "recordings";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "open", label: "Offen" },
  { key: "suspicious", label: "Verdächtig" },
  { key: "needs_fix", label: "Mit Fehler" },
  { key: "approved", label: "Geprüft" },
  { key: "recordings", label: "Aufnahmen" },
];
const STATUS: Record<ReviewEntry["status"], string> = { unreviewed: "ungeprüft", approved: "geprüft", needs_fix: "Fehler gemeldet" };

const ACTION_LABEL: Record<string, string> = {
  "review.approve": "als geprüft markiert",
  "review.flag": "Fehler gemeldet",
  "sense.edit": "Bedeutung korrigiert",
  "sense.hide": "Bedeutung entfernt",
  "sense.add": "Bedeutung ergänzt",
  "translation.add": "Übersetzung ergänzt",
  "translation.hide": "Übersetzung entfernt",
  "pronunciation.set": "Aussprache gesetzt",
  "recording.add": "Aufnahme hochgeladen",
  "recording.approve": "Aufnahme freigegeben",
  "recording.hide": "Aufnahme entfernt",
  "recording.delete": "Aufnahme gelöscht",
  "contribution.verified": "Community-Beitrag verifiziert",
  "contribution.rejected": "Community-Beitrag abgelehnt",
  "contribution.revoked": "Community-Beitrag widerrufen",
};

/**
 * Expertenprüfung: „Alle Vokabeln“ zum Durchsuchen, Bewerten und Korrigieren einer Sprache (paarweise mit der
 * Prüfsprache) und die „Warteschlange“ mit verdächtigen Einträgen. Jede Aktion ist im Verlauf sichtbar.
 */
export function ReviewPage() {
  const { token, user } = useSession();
  const [active] = useActiveLang();
  const [langs, setLangs] = useState<LangCode[] | null>(null);
  const [lang, setLang] = useState<LangCode | null>(null);
  const [glossPick, setGlossPick] = useState<LangCode>(user.nativeLang);
  const [view, setView] = useState<"all" | "queue">("all");

  useEffect(() => {
    if (!token) return;
    community.me(token).then((me) => {
      const admin = me.roles.some((r) => r.role === "admin");
      const list = admin ? LANG_CODES : (me.roles.filter((r) => r.role === "expert").map((r) => r.lang) as LangCode[]);
      setLangs(list);
      setLang((cur) => cur ?? (list.includes(active) ? active : (list[0] ?? null)));
    });
  }, [token, active]);

  if (!token) return <Empty>Die Expertenprüfung braucht ein Konto.</Empty>;
  if (langs === null) return <div className="muted">Lade …</div>;
  if (langs.length === 0 || !lang) return <Empty>Diese Seite ist für Experten einer Sprache. Experten werden von Admins ernannt.</Empty>;

  // Die Prüfsprache darf nicht die geprüfte Sprache selbst sein.
  const glossLang: LangCode = glossPick !== lang ? glossPick : user.nativeLang !== lang ? user.nativeLang : "en";

  return (
    <div className="stack">
      <div className="segmented" role="tablist" aria-label="Ansicht">
        <button role="tab" aria-selected={view === "all"} className={view === "all" ? "on" : ""} onClick={() => setView("all")}>Alle Vokabeln</button>
        <button role="tab" aria-selected={view === "queue"} className={view === "queue" ? "on" : ""} onClick={() => setView("queue")}>Warteschlange</button>
      </div>
      <div className="review-toolbar">
        {langs.length > 1 && (
          <select value={lang} onChange={(e) => setLang(e.target.value as LangCode)} aria-label="Sprache">
            {langs.map((l) => (
              <option key={l} value={l}>{LANGUAGES[l].name}</option>
            ))}
          </select>
        )}
        {view === "all" && (
          <label className="row small" style={{ gap: "0.4rem" }}>
            <span className="muted">Übersetzungen in:</span>
            <select value={glossLang} onChange={(e) => setGlossPick(e.target.value as LangCode)} aria-label="Übersetzungen in">
              {LANG_CODES.filter((l) => l !== lang).map((l) => (
                <option key={l} value={l}>{LANGUAGES[l].name}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {view === "all" ? <AllView key={`${lang}-${glossLang}`} token={token} lang={lang} glossLang={glossLang} /> : <QueueView key={lang} token={token} lang={lang} />}
    </div>
  );
}

/* ---------- Alle Vokabeln ---------- */

const PAGE_ALL = 50;
const nf = (n: number) => n.toLocaleString("de-DE");

/** Alle Vokabeln einer Sprache durchsuchen, bewerten und korrigieren (paarweise: Sprache → Prüfsprache). */
function AllView({ token, lang, glossLang }: { token: string; lang: LangCode; glossLang: LangCode }) {
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [gloss, setGloss] = useState("any");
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
    const t = setTimeout(() => setQ(qInput.trim()), 300);
    return () => clearTimeout(t);
  }, [qInput]);

  const params = useCallback(
    (offset: number, limit: number) => ({ lang, glossLang, q: q || undefined, status, gloss, level: level || undefined, sort, offset, limit }),
    [lang, glossLang, q, status, gloss, level, sort],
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
        if (id === run.current) setError("Die Vokabeln konnten nicht geladen werden.");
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
      .catch(() => setError("Weitere Vokabeln konnten nicht geladen werden."))
      .finally(() => setLoading(false));
  };

  /** Zeile an Ort und Stelle aktualisieren: Status sofort, Inhalt durch Nachladen des Abschnitts mit der Zeile. */
  const act = async (item: ReviewLexeme, body: Record<string, unknown>) => {
    try {
      const r = await review.act(token, item.id, body);
      setMsg(r.suspicious > 0 ? `Gespeichert. ${r.suspicious} ähnliche Einträge wurden zur Prüfung vorgezogen.` : "Gespeichert.");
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
      setMsg("Aktion fehlgeschlagen.");
    }
  };

  const flag = (item: ReviewLexeme) => {
    const note = window.prompt("Was ist falsch?", item.status === "needs_fix" ? (item.note ?? "") : "");
    if (note?.trim()) void act(item, { action: "flag", note: note.trim() });
  };

  const glossName = LANGUAGES[glossLang].name;
  const pct = (n: number) => (summary && summary.total > 0 ? (n / summary.total) * 100 : 0);

  return (
    <div className="stack">
      {summary && (
        <div className="stack" style={{ gap: "0.4rem" }}>
          <div className="small">
            <b>{nf(summary.approved)}</b> von {nf(summary.total)} geprüft · {nf(summary.needsFix)} mit Fehler · {nf(summary.missingGloss)} ohne Bedeutung ({glossName})
          </div>
          <div className="review-progress" role="progressbar" aria-valuemin={0} aria-valuemax={summary.total} aria-valuenow={summary.approved} aria-label="Fortschritt der Prüfung">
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
        <input type="search" value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Suchen: Wort, Aussprache oder Bedeutung" aria-label="Suchen" className="review-search" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="all">Alle Status</option>
          <option value="unreviewed">Ungeprüft</option>
          <option value="approved">Geprüft</option>
          <option value="needs_fix">Mit Fehler</option>
        </select>
        <select value={gloss} onChange={(e) => setGloss(e.target.value)} aria-label={`Bedeutung (${glossName})`}>
          <option value="any">Bedeutung: alle</option>
          <option value="missing">Bedeutung fehlt</option>
          <option value="present">Bedeutung vorhanden</option>
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Niveau">
          <option value="">Alle Niveaus</option>
          {levelOptions(lang).map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sortierung">
          <option value="rank">Nach Häufigkeit</option>
          <option value="alpha">Alphabetisch</option>
        </select>
      </form>
      {msg && <div className="muted small" role="status">{msg}</div>}
      {error && <div className="warn-box small" role="alert">{error}</div>}
      {!loading && !error && items.length === 0 && <Empty>Keine Einträge für diese Auswahl.</Empty>}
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
                {it.frequencyRank && <span className="muted small">Rang {it.frequencyRank}</span>}
              </div>
              <div className="review-chips">
                {it.senses.length === 0 && <span className="badge danger-badge">Bedeutung fehlt ({glossName})</span>}
                {it.senses.map((s) => (
                  <span key={s.id} className="chip" title={`${s.glossLang} · ${s.source}`}>
                    {s.glossLang !== glossLang && <span className="muted small">({s.glossLang}) </span>}
                    {s.gloss}
                  </span>
                ))}
              </div>
              {it.status === "needs_fix" && it.note && <div className="muted small">Fehler: {it.note}</div>}
            </div>
            <div className="row">
              <button className="small-btn primary" onClick={() => act(it, { action: "approve" })} disabled={it.status === "approved"}>
                <IconCheck size={15} aria-hidden /> Passt
              </button>
              <button className="small-btn" onClick={() => flag(it)}>
                <IconAlert size={15} aria-hidden /> Fehler melden
              </button>
              <span className="spacer" />
              <button className="link small" aria-expanded={open === it.id} onClick={() => setOpen(open === it.id ? null : it.id)}>
                {open === it.id ? "Schließen" : "Bearbeiten"}
              </button>
            </div>
            {open === it.id && (
              <div className="stack review-editor">
                <EntryEditor
                  lang={it.lang}
                  romanization={it.romanization}
                  senses={it.senses}
                  translations={it.translations}
                  addGlossLang={glossLang}
                  defaultTrLang={glossLang}
                  onAct={(body) => act(it, body)}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
      {loading && <div className="muted small" role="status">Lade …</div>}
      {!error && items.length > 0 && (
        <div className="row review-paging">
          <span className="muted small">1–{nf(items.length)} von {nf(total)}</span>
          <span className="spacer" />
          {items.length < total && <button onClick={more} disabled={loading}>Mehr laden</button>}
        </div>
      )}
    </div>
  );
}

/* ---------- Warteschlange ---------- */

/** Verdächtige Einträge – ähnlich zu kürzlich korrigierten – stehen oben. */
function QueueView({ token, lang }: { token: string; lang: LangCode }) {
  const { user } = useSession();
  const [filter, setFilter] = useState<Filter>("open");
  const [data, setData] = useState<{ stats: { approved: number; needsFix: number; suspicious: number }; entries: ReviewEntry[] } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [pages, setPages] = useState(1);
  const PAGE = 15;
  const load = () => {
    // Nach einer Aktion neu laden, ohne die bereits geöffneten Seiten zu verlieren.
    review.queue(token, lang, filter, 0, PAGE * pages).then(setData).catch(() => setMsg("Warteschlange konnte nicht geladen werden."));
  };
  useEffect(load, [token, lang, filter, pages]);
  useEffect(() => setPages(1), [lang, filter]);

  const act = async (lexemeId: number, body: Record<string, unknown>) => {
    try {
      const r = await review.act(token, lexemeId, body);
      setMsg(r.suspicious > 0 ? `Gespeichert. ${r.suspicious} ähnliche Einträge wurden zur Prüfung vorgezogen.` : "Gespeichert.");
      load();
    } catch {
      setMsg("Aktion fehlgeschlagen.");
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
          {data.stats.approved} geprüft · {data.stats.needsFix} mit Fehler · {data.stats.suspicious} verdächtig · alles andere ungeprüft
        </div>
      )}
      {msg && <div className="muted small" role="status">{msg}</div>}
      {data?.entries.length === 0 && <Empty>Nichts zu prüfen in dieser Ansicht.</Empty>}
      <ul className="list">
        {data?.entries.map((e) => (
          <ReviewCard key={e.id} entry={e} nativeLang={user.nativeLang} onAct={(body) => act(e.id, body)} />
        ))}
      </ul>
      {data && data.entries.length >= PAGE * pages && PAGE * pages < 50 && (
        <button onClick={() => setPages((p) => p + 1)}>Mehr laden</button>
      )}
    </div>
  );
}

/** Aussprache, Bedeutungen und Übersetzungen eines Eintrags bearbeiten – gemeinsam für Warteschlange und Gesamtliste. */
function EntryEditor({
  lang,
  romanization,
  senses,
  translations,
  addGlossLang,
  defaultTrLang,
  onAct,
}: {
  lang: LangCode;
  romanization: string | null;
  senses: { id: number; glossLang: string; gloss: string; source: string }[];
  translations: { id: number; targetLang: string; targetLemma: string; source: string }[];
  addGlossLang: LangCode;
  defaultTrLang: LangCode;
  onAct: (body: Record<string, unknown>) => void;
}) {
  const [editing, setEditing] = useState<number | null>(null);
  const [editText, setEditText] = useState("");
  const [newSense, setNewSense] = useState("");
  const [newTr, setNewTr] = useState({ lang: defaultTrLang, lemma: "" });
  const [pron, setPron] = useState(romanization ?? "");
  // Nach dem Speichern bzw. Nachladen die Aussprache aus den Daten übernehmen.
  useEffect(() => setPron(romanization ?? ""), [romanization]);

  return (
    <>
      <div className="row">
        <input value={pron} onChange={(e) => setPron(e.target.value)} placeholder="Aussprache, z. B. āb" aria-label="Aussprache" style={{ flex: 1, minWidth: 0 }} />
        <button className="small-btn" disabled={pron === (romanization ?? "")} onClick={() => onAct({ action: "setPronunciation", romanization: pron || null })}>Speichern</button>
      </div>
      <div className="stack" style={{ gap: "0.3rem" }}>
        <b className="small">Bedeutungen</b>
        {senses.length === 0 && <span className="muted small">keine</span>}
        {senses.map((s) => (
          <div key={s.id} className="row">
            {editing === s.id ? (
              <>
                <input value={editText} onChange={(e) => setEditText(e.target.value)} style={{ flex: 1 }} aria-label="Bedeutung korrigieren" />
                <button className="small-btn primary" disabled={!editText.trim()} onClick={() => { onAct({ action: "editSense", senseId: s.id, gloss: editText.trim() }); setEditing(null); }}>Speichern</button>
                <button className="small-btn" onClick={() => setEditing(null)}>Abbrechen</button>
              </>
            ) : (
              <div className="review-line">
                <span className="review-text">{s.gloss} <span className="muted small">{s.glossLang} · {s.source}</span></span>
                <span className="review-actions">
                  <button className="link small" onClick={() => { setEditing(s.id); setEditText(s.gloss); }}>Korrigieren</button>
                  <button className="link small danger" onClick={() => onAct({ action: "hideSense", senseId: s.id })}>Entfernen</button>
                </span>
              </div>
            )}
          </div>
        ))}
        <div className="row">
          <input value={newSense} onChange={(e) => setNewSense(e.target.value)} placeholder={`Bedeutung ergänzen (${addGlossLang})`} style={{ flex: 1 }} aria-label="Bedeutung ergänzen" />
          <button className="small-btn" disabled={!newSense.trim()} onClick={() => { onAct({ action: "addSense", glossLang: addGlossLang, gloss: newSense.trim() }); setNewSense(""); }}>Hinzufügen</button>
        </div>
      </div>
      <div className="stack" style={{ gap: "0.3rem" }}>
        <b className="small">Übersetzungen</b>
        {translations.length === 0 && <span className="muted small">keine</span>}
        {translations.map((t) => (
          <div key={t.id} className="review-line">
            <span className="review-text">{t.targetLemma} <span className="muted small">{t.targetLang} · {t.source}</span></span>
            <span className="review-actions">
              <button className="link small danger" onClick={() => onAct({ action: "hideTranslation", translationId: t.id })}>Entfernen</button>
            </span>
          </div>
        ))}
        <div className="row">
          <select value={newTr.lang} onChange={(e) => setNewTr({ ...newTr, lang: e.target.value as LangCode })} aria-label="Zielsprache" style={{ width: "auto" }}>
            {LANG_CODES.filter((l) => l !== lang).map((l) => (
              <option key={l} value={l}>{l}</option>
            ))}
          </select>
          <input value={newTr.lemma} onChange={(e) => setNewTr({ ...newTr, lemma: e.target.value })} placeholder="Übersetzung ergänzen" style={{ flex: 1 }} aria-label="Übersetzung ergänzen" />
          <button className="small-btn" disabled={!newTr.lemma.trim()} onClick={() => { onAct({ action: "addTranslation", targetLang: newTr.lang, targetLemma: newTr.lemma.trim() }); setNewTr({ ...newTr, lemma: "" }); }}>Hinzufügen</button>
        </div>
      </div>
    </>
  );
}

function ReviewCard({ entry, nativeLang, onAct }: { entry: ReviewEntry; nativeLang: LangCode; onAct: (body: Record<string, unknown>) => void }) {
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
        {entry.reviewedBy && <span className="muted small">von {entry.reviewedBy}</span>}
        {entry.frequencyRank && <span className="muted small">Rang {entry.frequencyRank}</span>}
      </div>
      {entry.suspicions.length > 0 && (
        <div className="warn-box small">
          {entry.suspicions.map((s) => (
            <div key={s.reason} className="icon-line"><IconAlert size={14} aria-hidden /> {s.reason}</div>
          ))}
        </div>
      )}
      <EntryEditor
        lang={entry.lang}
        romanization={entry.romanization}
        senses={entry.senses}
        translations={entry.translations}
        addGlossLang={nativeLang}
        defaultTrLang="en"
        onAct={onAct}
      />
      {entry.recordings.length > 0 && (
        <div className="stack" style={{ gap: "0.3rem" }}>
          <b className="small">Aufnahmen</b>
          {entry.recordings.map((r) => (
            <div key={r.id} className="review-line">
              <span className="review-text">
                <button className="small-btn" onClick={() => void new Audio(apiUrl(r.url)).play()}><IconPlay size={13} aria-hidden /> {r.speaker ?? "?"}</button>{" "}
                {r.status === "pending" ? <span className="badge subtle">wartet</span> : <span className="muted small">freigegeben</span>}
              </span>
              <span className="review-actions">
                {r.status === "pending" && (
                  <button className="link small" onClick={() => onAct({ action: "approveRecording", recordingId: r.id })}>Freigeben</button>
                )}
                <button className="link small danger" onClick={() => onAct({ action: "hideRecording", recordingId: r.id })}>Entfernen</button>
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
        <button className="small-btn primary" onClick={() => onAct({ action: "approve" })}><IconCheck size={15} aria-hidden /> Geprüft</button>
        <button
          className="small-btn"
          onClick={() => {
            const note = window.prompt("Was ist falsch?");
            if (note?.trim()) onAct({ action: "flag", note: note.trim() });
          }}
        >
          <IconAlert size={15} aria-hidden /> Fehler melden
        </button>
        <span className="spacer" />
        <button className="link small" onClick={() => setPanel(panel === "history" ? "none" : "history")}>Verlauf</button>
        <button className="link small" onClick={() => setPanel(panel === "comments" ? "none" : "comments")}>Diskussion</button>
      </div>
      {panel === "history" && (
        <ul className="history small">
          {history === null && <li className="muted">Lade …</li>}
          {history?.length === 0 && <li className="muted">Noch keine Änderungen.</li>}
          {history?.map((h) => (
            <li key={h.id}>
              <span className="muted">{new Date(h.at).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" })}</span>{" "}
              <b>{h.actor?.name ?? "System"}</b> {ACTION_LABEL[h.action] ?? h.action}
              {h.details && "from" in h.details ? ` („${String(h.details.from ?? "–")}“ → „${String(h.details.to ?? "–")}“)` : ""}
              {h.details && "note" in h.details && h.details.note ? `: ${String(h.details.note)}` : ""}
            </li>
          ))}
        </ul>
      )}
      {panel === "comments" && <CommentThread target={`lexeme:${entry.id}`} />}
    </li>
  );
}
