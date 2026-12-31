import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { LANG_CODES, type LangCode, type LexemeSummary } from "@vochat/shared";
import { api, ApiError, community, type CommunityRow } from "../api/client";
import { useSession } from "../session";
import { langName, num, t, translateMessage, tx } from "../lib/i18n";
import { useActiveLang } from "../lib/lang";
import { CefrBadge, Empty, Lemma } from "../components/ui";
import { FilterMenu } from "../components/FilterMenu";
import { Modal } from "../components/Modal";
import { IconCheck, IconChecklist, IconPlus } from "../components/icons";

const KIND_LABEL: Record<CommunityRow["kind"], string> = {
  pronunciation: t("Aussprache"),
  lexeme: t("Neues Wort"),
  sense: t("Bedeutung"),
  example: t("Beispielsatz"),
  translation: t("Übersetzung (alt)"),
  retract: t("Widerruf"),
};

const STATUS_LABEL: Record<CommunityRow["status"], string> = {
  pending: t("offen"),
  verified: t("verifiziert"),
  rejected: t("abgelehnt"),
  revoked: t("widerrufen"),
};

/** Mitmachen: Beiträge vorschlagen, andere verifizieren oder falsifizieren, Rollen einsehen. */
export function CommunityPage() {
  const { token, user } = useSession();
  const [suggesting, setSuggesting] = useState(false);
  if (!token) {
    return (
      <div className="card stack">
        <h2>{t("Mitmachen")}</h2>
        <p className="muted">
          {tx("Für Beiträge und Abstimmungen brauchst du ein Konto. Lege es unter {profile} an – deine lokalen Daten bleiben erhalten.", { profile: <b>{t("Profil")}</b> })}
        </p>
      </div>
    );
  }
  return (
    <div className="stack">
      <ReviewQueue
        token={token}
        actions={
          <>
            <button className="primary" onClick={() => setSuggesting(true)}><IconPlus size={16} aria-hidden /> {t("Vorschlag")}</button>
            {user.roles?.some((r) => r.role === "admin" || r.role === "expert") && (
              <Link to="/review" className="button"><IconChecklist size={16} aria-hidden /> {t("Expertenprüfung")}</Link>
            )}
          </>
        }
      />
      <Fold title={t("Meine Beiträge")}><MyContributions token={token} /></Fold>
      <Fold title={t("Rollen")}><Roles token={token} /></Fold>
      {suggesting && <Modal label={t("Vorschlagen")} onClose={() => setSuggesting(false)}><Suggest token={token} nativeLang={user.nativeLang} /></Modal>}
    </div>
  );
}

/** Zugeklappter Abschnitt; der Inhalt wird erst beim Öffnen geladen. */
function Fold({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="card fold" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary>{title}</summary>
      {open && <div className="stack">{children}</div>}
    </details>
  );
}

function ReviewQueue({ token, actions }: { token: string; actions: ReactNode }) {
  const [rows, setRows] = useState<CommunityRow[] | null>(null);
  const [focusLang, , learning] = useActiveLang();
  // Filter startet mit der Fokussprache (leer = alle), bleibt aber änderbar.
  const preset = learning.length ? focusLang : "";
  const [lang, setLang] = useState<string>(preset);
  const [error, setError] = useState<string | null>(null);

  const load = () =>
    community
      .list(token, { status: "pending", lang: lang || undefined })
      .then((r) => {
        setRows(r);
        setError(null);
      })
      .catch(() => setError(t("Beiträge konnten nicht geladen werden.")));

  useEffect(() => {
    setRows(null);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, token]);

  const act = async (id: number, vote: "verify" | "reject") => {
    try {
      await community.vote(token, id, vote);
      await load();
    } catch (err) {
      setError(err instanceof ApiError && err.status === 403 ? t("Du kannst deinen eigenen Beitrag nicht bewerten.") : t("Abstimmen fehlgeschlagen."));
    }
  };

  return (
    <div className="stack">
      <div className="row">
        {actions}
        <span className="spacer" />
        <FilterMenu active={lang === preset ? 0 : 1} onReset={() => setLang(preset)}>
          <label>
            {t("Sprache")}
            <select value={lang} onChange={(e) => setLang(e.target.value)}>
              <option value="">{t("alle")}</option>
              {LANG_CODES.map((l) => (
                <option key={l} value={l}>{langName(l)}</option>
              ))}
            </select>
          </label>
        </FilterMenu>
      </div>
      <div className="stack-tight">
        <h2>{t("Vorschläge prüfen")}</h2>
        <span className="muted small">{lang ? langName(lang) : t("Alle Sprachen")} · {t("Experten entscheiden sofort. Sonst entscheiden übereinstimmende Stimmen.")}</span>
      </div>
      {error && <div className="error">{error}</div>}
      {rows?.length === 0 && <Empty>{t("Keine offenen Beiträge. Schau später wieder vorbei.")}</Empty>}
      <ul className="list">
        {rows?.map((r) => (
          <li key={r.id} className="card stack">
            <div className="row">
              <span className="badge subtle">{KIND_LABEL[r.kind]}</span>
              <span className="badge">{langName(r.lang)}</span>
              <span className="muted small">{t("von {author}", { author: r.author })}</span>
            </div>
            <ContributionBody row={r} />
            <div className="row">
              <button className="primary small-btn" onClick={() => act(r.id, "verify")}><IconCheck size={15} aria-hidden /> {t("Richtig")}</button>
              <button className="danger small-btn" onClick={() => act(r.id, "reject")}>✗ {t("Falsch")}</button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ContributionBody({ row }: { row: CommunityRow }) {
  const p = row.payload as Record<string, string | number | null>;
  const lang = row.lang as LangCode;
  switch (row.kind) {
    case "pronunciation":
      return <div>{t("Aussprache für Lexem #{id}:", { id: String(p.lexemeId) })} <b dir="auto">[{String(p.romanization)}]</b></div>;
    case "lexeme":
      return <div><Lemma lang={lang}>{String(p.lemma)}</Lemma> <span className="gloss">= {String(p.gloss)}</span> {p.cefr && <CefrBadge level={String(p.cefr)} lang={lang} />}</div>;
    case "sense":
      return <div>{p.glossLang ? t("Bedeutung ({language}) zu Lexem #{id}:", { language: String(p.glossLang), id: String(p.lexemeId) }) : t("Bedeutung zu Lexem #{id}:", { id: String(p.lexemeId) })} <b dir="auto">{String(p.gloss)}</b></div>;
    case "example":
      return <div><Lemma lang={lang}>{String(p.text)}</Lemma>{p.translation && <div className="muted small">{String(p.translation)}</div>}</div>;
    case "translation":
      // Früher gespeicherte Übersetzungsvorschläge; beim Verifizieren entsteht eine Bedeutung in der Zielsprache.
      return <div>{t("Bedeutung ({language}) zu Lexem #{id}:", { language: String(p.targetLang), id: String(p.lexemeId) })} <b dir="auto">{String(p.targetLemma)}</b></div>;
    case "retract":
      return <div>{t("Widerruf von {target} #{id}:", { target: String(p.target), id: String(p.targetId) })} <i dir="auto">{String(p.reason)}</i></div>;
  }
}

/** Vorschlagsarten, die neu eingereicht werden können („translation“ nur noch als Altbestand). */
type SuggestKind = Exclude<CommunityRow["kind"], "translation">;

function Suggest({ token, nativeLang }: { token: string; nativeLang: LangCode }) {
  const [kind, setKind] = useState<SuggestKind>("sense");
  const [glossLang, setGlossLang] = useState<LangCode>(nativeLang);
  const [lang, setLang] = useState<LangCode>("fa");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<LexemeSummary[]>([]);
  const [target, setTarget] = useState<LexemeSummary | null>(null);
  const [text, setText] = useState({ lemma: "", pos: "", gloss: "", example: "", translation: "", reason: "" });
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    if (kind === "lexeme") return;
    const timer = setTimeout(() => {
      if (query.trim().length < 1) return setHits([]);
      api.search(lang, query, nativeLang).then(setHits).catch(() => setHits([]));
    }, 200);
    return () => clearTimeout(timer);
  }, [query, lang, kind, nativeLang]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    const base = { lexemeId: target?.id ?? 0 };
    const payloads: Record<SuggestKind, unknown> = {
      pronunciation: { kind: "pronunciation", lexemeId: target?.id ?? 0, romanization: text.gloss },
      lexeme: { kind: "lexeme", lang, lemma: text.lemma, pos: text.pos, glossLang: nativeLang, gloss: text.gloss },
      sense: { kind: "sense", lexemeId: base.lexemeId, glossLang, gloss: text.gloss },
      example: { kind: "example", lexemeId: base.lexemeId, text: text.example, translation: text.translation || null, translationLang: text.translation ? nativeLang : null },
      retract: { kind: "retract", target: "sense", targetId: base.lexemeId, reason: text.reason },
    };
    try {
      await community.submit(token, payloads[kind]);
      setMsg(t("Danke! Dein Vorschlag wartet auf Prüfung."));
      setText({ ...text, gloss: "", example: "", translation: "", reason: "", lemma: "", pos: "" });
    } catch (err) {
      setMsg(err instanceof ApiError && err.status === 429 ? t("Du hast schon sehr viele offene Vorschläge.") : t("Der Vorschlag konnte nicht gespeichert werden."));
    }
  };

  const needsTarget = kind !== "lexeme";

  return (
    <form className="stack" onSubmit={submit}>
      <label>
        {t("Was möchtest du ergänzen?")}
        <select value={kind} onChange={(e) => setKind(e.target.value as SuggestKind)}>
          {(Object.keys(KIND_LABEL) as CommunityRow["kind"][]).filter((k): k is SuggestKind => k !== "translation").map((k) => (
            <option key={k} value={k}>{KIND_LABEL[k]}</option>
          ))}
        </select>
      </label>
      <label>
        {t("Sprache")}
        <select value={lang} onChange={(e) => setLang(e.target.value as LangCode)}>
          {LANG_CODES.filter((l) => l !== nativeLang).map((l) => (
            <option key={l} value={l}>{langName(l)}</option>
          ))}
        </select>
      </label>

      {needsTarget && kind !== "retract" && (
        <div className="stack">
          <label>
            {t("Wort suchen")}
            <input value={query} onChange={(e) => { setQuery(e.target.value); setTarget(null); }} placeholder={t("Wort eintippen …")} />
          </label>
          {!target && hits.map((h) => (
            <button key={h.id} type="button" className="lookup-pick" onClick={() => setTarget(h)}>
              <Lemma lang={lang}>{h.lemma}</Lemma> <span className="muted small">{h.gloss ?? ""}</span>
            </button>
          ))}
          {target && <div className="row">{t("Ausgewählt:")} <Lemma lang={lang}>{target.lemma}</Lemma> <button type="button" className="small-btn" onClick={() => setTarget(null)}>{t("ändern")}</button></div>}
        </div>
      )}

      {kind === "lexeme" && (
        <>
          <label>{t("Wort")}<input required value={text.lemma} onChange={(e) => setText({ ...text, lemma: e.target.value })} dir={lang === "fa" ? "rtl" : "ltr"} /></label>
          <label>{t("Wortart (optional)")}<input value={text.pos} onChange={(e) => setText({ ...text, pos: e.target.value })} placeholder="noun, verb …" /></label>
          <label>{t("Bedeutung ({language})", { language: langName(nativeLang) })}<input required value={text.gloss} onChange={(e) => setText({ ...text, gloss: e.target.value })} /></label>
        </>
      )}
      {kind === "sense" && (
        <>
          <label>{t("Sprache der Bedeutung")}
            <select value={glossLang} onChange={(e) => setGlossLang(e.target.value as LangCode)}>
              {LANG_CODES.filter((l) => l !== lang).map((l) => <option key={l} value={l}>{langName(l)}</option>)}
            </select>
          </label>
          <label>{t("Weitere Bedeutung ({language})", { language: langName(glossLang) })}<input required disabled={!target} value={text.gloss} onChange={(e) => setText({ ...text, gloss: e.target.value })} /></label>
        </>
      )}
      {kind === "example" && (
        <>
          <label>{t("Beispielsatz")}<input required disabled={!target} value={text.example} onChange={(e) => setText({ ...text, example: e.target.value })} dir={lang === "fa" ? "rtl" : "ltr"} /></label>
          <label>{t("Übersetzung (optional)")}<input disabled={!target} value={text.translation} onChange={(e) => setText({ ...text, translation: e.target.value })} /></label>
        </>
      )}
      {kind === "retract" && (
        <>
          <label>{t("Lexem-ID der falschen Angabe")}<input required type="number" value={target?.id ?? ""} onChange={(e) => setTarget({ id: Number(e.target.value), lemma: "", lang, pos: null, gender: null, cefr: null, frequencyRank: null, gloss: null, glossLang: null, romanization: null })} /></label>
          <label>{t("Begründung")}<input required minLength={3} value={text.reason} onChange={(e) => setText({ ...text, reason: e.target.value })} /></label>
        </>
      )}

      {msg && <div className="muted small" role="status">{msg}</div>}
      <button className="primary" disabled={needsTarget && kind !== "retract" && !target}>{t("Vorschlag abschicken")}</button>
      <div className="muted small">{t("Vorschläge werden erst nach Prüfung im Wörterbuch sichtbar.")}</div>
    </form>
  );
}

function MyContributions({ token }: { token: string }) {
  const [rows, setRows] = useState<CommunityRow[] | null>(null);
  useEffect(() => {
    community.list(token, { mine: true }).then(setRows).catch(() => setRows([]));
  }, [token]);
  if (rows === null) return <div className="muted">{t("Lade …")}</div>;
  if (rows.length === 0) return <Empty>{t("Du hast noch nichts vorgeschlagen.")}</Empty>;
  return (
    <ul className="list">
      {rows.map((r) => (
        <li key={r.id} className="card row-card">
          <div className="row">
            <span className="badge subtle">{KIND_LABEL[r.kind]}</span>
            <span className="badge">{langName(r.lang)}</span>
            <span className={`badge status-${r.status}`}>{STATUS_LABEL[r.status]}</span>
          </div>
          <ContributionBody row={r} />
          {r.decisionReason && <div className="muted small">{translateMessage(r.decisionReason)}</div>}
        </li>
      ))}
    </ul>
  );
}

function Roles({ token }: { token: string }) {
  const [roles, setRoles] = useState<{ role: string; lang: string }[] | null>(null);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"expert" | "admin">("expert");
  const [lang, setLang] = useState<LangCode>("fa");
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    community.me(token).then((m) => {
      setRoles(m.roles);
      setCounts(m.contributions);
    });
  }, [token]);

  const isAdmin = roles?.some((r) => r.role === "admin") ?? false;
  const grant = async (e: FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await community.grant(token, email, role, role === "expert" ? lang : null);
      setMsg(t("Rolle an {email} vergeben.", { email }));
      setEmail("");
    } catch (err) {
      setMsg(err instanceof ApiError && err.status === 404 ? t("Diese E-Mail ist nicht registriert.") : t("Vergeben fehlgeschlagen."));
    }
  };

  return (
    <div className="stack">
      <div className="card stack">
        <h2>{t("Deine Rollen")}</h2>
        {roles === null ? <div className="muted">{t("Lade …")}</div> : roles.length === 0 ? (
          <div className="muted">{t("Du bist Mitglied der Community. Experten werden für jede Sprache von Admins ernannt.")}</div>
        ) : (
          <div className="chips">
            {roles.map((r) => (
              <span key={`${r.role}-${r.lang}`} className="badge">
                {r.role === "admin" ? t("Admin") : t("Experte {language}", { language: langName(r.lang) })}
              </span>
            ))}
          </div>
        )}
        <div className="muted small">
          {t("Deine Beiträge:")} {Object.entries(counts).map(([k, v]) => `${STATUS_LABEL[k as CommunityRow["status"]] ?? k} ${num(v)}`).join(" · ") || t("keine")}
        </div>
      </div>
      {isAdmin && (
        <form className="card stack" onSubmit={grant}>
          <h2>{t("Rolle vergeben")}</h2>
          <label>{t("E-Mail")}<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label>{t("Rolle")}
            <select value={role} onChange={(e) => setRole(e.target.value as "expert" | "admin")}>
              <option value="expert">{t("Experte")}</option>
              <option value="admin">{t("Admin")}</option>
            </select>
          </label>
          {role === "expert" && (
            <label>{t("Sprache")}
              <select value={lang} onChange={(e) => setLang(e.target.value as LangCode)}>
                {LANG_CODES.map((l) => <option key={l} value={l}>{langName(l)}</option>)}
              </select>
            </label>
          )}
          {msg && <div className="muted small" role="status">{msg}</div>}
          <button className="primary">{t("Vergeben")}</button>
        </form>
      )}
    </div>
  );
}
