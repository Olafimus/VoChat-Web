import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import { useLiveQuery } from "@tanstack/react-db";
import { LANGUAGES, type ExtractResult, type LangCode, type LexemeSummary } from "@vochat/shared";
import { ApiError, extract } from "../api/client";
import { useSession, useSyncStatus } from "../session";
import { langName, msg, t, translateMessage, tx } from "../lib/i18n";
import { useActiveLang } from "../lib/lang";
import { dict, usePacks } from "../lib/dict";
import { addCardFromLexeme, addOwnWord, hasCardFor, hasCardWord } from "../lib/cards";
import { newId } from "../lib/ids";
import { LexemeInfo } from "../components/LexemeInfo";
import { LexemeStar } from "../components/StarButton";
import { WordView } from "../components/WordView";
import type { MessageRow, CardRow } from "../local/collections";
import { IconBack, IconCheck, IconDictionary } from "../components/icons";
import { LangFocus } from "../components/LangFocus";
import "../components/chat/chat.css";

interface LookupPayload {
  query: string;
  results: LexemeSummary[];
  /** Sprache der Suche; fehlt bei älteren Nachrichten. */
  lang?: LangCode;
}

/** Gespeichert wird immer der deutsche Text; übersetzt wird erst bei der Anzeige. */
const FOUND = msg("Treffer für „{query}“ ({language})");
const NOT_FOUND = msg("Kein Eintrag für „{query}“ in {language} gefunden.");
const germanText = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (all, key: string) => values[key] ?? all);

/** Chat: Wort oder Wendung nachschlagen, eigene Nachrichten korrigieren, Vokabeln aus Text extrahieren. */
export function ChatPage() {
  const { token, collections, user } = useSession();
  const status = useSyncStatus();
  const [lang, , learning] = useActiveLang();
  const onDevice = !!usePacks().metas[`${lang}:${user.nativeLang}`]?.done.includes(0);
  const messages = (useLiveQuery((q) => collections.messages).data ?? []) as MessageRow[];
  const cards = (useLiveQuery((q) => collections.cards).data ?? []) as CardRow[];
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  // Tastatur auf oder zu: War man unten, bleibt das Ende sichtbar.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (atBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [learning.length]);

  const sorted = messages.filter((m) => !m.deleted).sort((a, b) => a.createdAt - b.createdAt);

  // Virtualisiert: nur sichtbare Nachrichten im DOM – bleibt auch bei tausenden Einträgen flüssig.
  const virtualizer = useVirtualizer({
    count: sorted.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (sorted[i]?.kind === "lookup" ? 220 : 64),
    getItemKey: (i) => sorted[i]?.id ?? i,
    overscan: 6,
  });
  useLayoutEffect(() => {
    if (sorted.length === 0) return;
    virtualizer.scrollToIndex(sorted.length - 1, { align: "end" });
    const frame = requestAnimationFrame(() => {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sorted.length]);

  const post = (row: { role: MessageRow["role"]; kind: MessageRow["kind"]; body: string; payload: unknown }) => {
    const now = Date.now();
    void collections.messages.insert({
      id: newId(),
      updatedAt: now,
      deleted: false,
      createdAt: now,
      editedAt: null,
      ...row,
    });
  };

  const offlineHint = () =>
    post({ role: "assistant", kind: "system", body: msg("Du bist offline. Nachschlagen braucht eine Verbindung – deine Wortliste funktioniert trotzdem."), payload: null });

  const lookup = async (query: string, targetLang: LangCode) => {
    if (!status.online && !onDevice) return offlineHint();
    setBusy(true);
    try {
      const results = await dict.search(targetLang, query, user.nativeLang);
      const payload: LookupPayload = { query, results: results.slice(0, 8), lang: targetLang };
      post({
        role: "assistant",
        kind: "lookup",
        body: germanText(results.length ? FOUND : NOT_FOUND, { query, language: LANGUAGES[targetLang].name }),
        payload,
      });
    } catch (err) {
      post({
        role: "assistant",
        kind: "system",
        body: err instanceof ApiError && err.status === 0 ? msg("Keine Verbindung – versuch es gleich nochmal.") : msg("Die Suche ist fehlgeschlagen."),
        payload: null,
      });
    } finally {
      setBusy(false);
    }
  };

  const send = async (e: FormEvent) => {
    e.preventDefault();
    const query = text.trim();
    if (!query || busy) return;
    setText("");
    post({ role: "user", kind: "text", body: query, payload: null });
    await lookup(query, lang);
  };

  /** Korrektur: Text ändern, markieren, bei Suchen erneut nachschlagen. */
  const saveEdit = async () => {
    if (!editing) return;
    const newBody = editing.text.trim();
    const original = sorted.find((m) => m.id === editing.id);
    setEditing(null);
    if (!original || !newBody || newBody === original.body) return;
    const now = Date.now();
    collections.messages.update(original.id, (d) => {
      d.body = newBody;
      d.editedAt = now;
      d.updatedAt = now;
    });
    post({ role: "assistant", kind: "system", body: germanText(msg("Korrigiert: „{text}“ – neu nachgeschlagen."), { text: newBody }), payload: null });
    await lookup(newBody, lang);
  };

  /** Vokabeln aus einer Nachricht ziehen: Treffer und unbekannte Wörter anzeigen. */
  const extractFrom = async (m: MessageRow) => {
    if (!status.online) return offlineHint();
    setBusy(true);
    try {
      const result: ExtractResult = await extract(lang, m.body, user.nativeLang);
      post({ role: "assistant", kind: "extract", body: germanText(msg("Wörter aus „{text}“"), { text: m.body.slice(0, 60) }), payload: result });
    } catch {
      post({ role: "assistant", kind: "system", body: msg("Die Wortextraktion ist fehlgeschlagen."), payload: null });
    } finally {
      setBusy(false);
    }
  };

  const head = (
    <header className="conv-head">
      <Link to="/chat" className="conv-back" aria-label={t("Zurück zu den Chats")}><IconBack size={20} className="flip-rtl" /></Link>
      <div className="conv-title"><b className="icon-line"><IconDictionary size={18} aria-hidden /> {t("Wörterbuch")}</b></div>
      <span className="spacer" />
      {learning.length > 0 && <span className={`badge ${learning.length > 1 ? "wide-only" : ""}`}>{langName(lang)}</span>}
      {/* Am Handy fehlt im Chat die Kopfzeile der App: Die Fokussprache wird hier gewechselt. */}
      {learning.length > 1 && <LangFocus />}
      {learning.length > 0 && <span className="muted small wide-only">{t("Muttersprache: {code}", { code: user.nativeLang.toUpperCase() })}</span>}
    </header>
  );

  if (learning.length === 0) {
    return (
      <div className="chat">
        {head}
        <div className="card">
          <h2>{t("Noch keine Lernsprache")}</h2>
          <p className="muted">{tx("Wähle unter {profile} mindestens eine Sprache, die du lernen möchtest.", { profile: <b>{t("Profil")}</b> })}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="chat">
      {head}

      <div
        className="messages"
        aria-live="polite"
        ref={scrollRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          atBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        {sorted.length === 0 && (
          <div className="bubble assistant">
            <p>{t("Schick ein Wort oder eine Wendung auf {language}: Du bekommst die Übersetzung und kannst es auf die Lernliste nehmen. Aus einem längeren Text holt „Wörter extrahieren“ die neuen Wörter.", { language: langName(lang) })}</p>
            <p className="muted small">{t("Alles bleibt auf deinem Konto, niemand liest mit.")}</p>
          </div>
        )}
        <div style={{ height: virtualizer.getTotalSize(), position: "relative", width: "100%" }}>
        {virtualizer.getVirtualItems().map((v) => {
          const m = sorted[v.index];
          return (
          <div key={v.key} data-index={v.index} ref={virtualizer.measureElement} className="vrow" style={{ position: "absolute", top: 0, insetInlineStart: 0, width: "100%", transform: `translateY(${v.start}px)` }}>
          <div className={`bubble ${m.role} kind-${m.kind}`}>
            {m.kind === "lookup" && (
              <LookupMessage
                body={m.body}
                payload={m.payload as LookupPayload}
                lang={lang}
                isAdded={(id) => hasCardFor(cards, id)}
                onAdd={(lexeme) => addCardFromLexeme(collections, lexeme, lang, "chat", user.nativeLang)}
                ownExists={hasCardWord(cards, lang, (m.payload as LookupPayload).query)}
                onAddOwn={(word) => addOwnWord(collections, { lang, lemma: word, origin: "chat", native: user.nativeLang })}
              />
            )}
            {m.kind === "extract" && (
              <ExtractMessage
                body={m.body}
                payload={m.payload as ExtractResult}
                lang={lang}
                cards={cards}
                onAdd={(lexeme) => addCardFromLexeme(collections, lexeme, lang, "chat", user.nativeLang)}
              />
            )}
            {(m.kind === "text" || m.kind === "system") && editing?.id !== m.id && <span dir="auto">{m.kind === "system" ? translateMessage(m.body) : m.body}</span>}
            {m.kind === "text" && m.role === "user" && editing?.id === m.id && (
              <div className="stack" style={{ gap: "0.4rem" }}>
                <input
                  value={editing.text}
                  onChange={(e) => setEditing({ id: m.id, text: e.target.value })}
                  aria-label={t("Nachricht korrigieren")}
                  onKeyDown={(e) => e.key === "Enter" && void saveEdit()}
                  dir={lang === "fa" ? "rtl" : "ltr"}
                />
                <div className="row">
                  <button className="small-btn primary" onClick={() => void saveEdit()}>{t("Speichern")}</button>
                  <button className="small-btn" onClick={() => setEditing(null)}>{t("Abbrechen")}</button>
                </div>
              </div>
            )}
            {m.role === "user" && m.kind === "text" && editing?.id !== m.id && (
              <div className="msg-actions">
                {m.editedAt && <span className="muted small">{t("bearbeitet")} · </span>}
                <button className="link small" onClick={() => setEditing({ id: m.id, text: m.body })}>{t("Korrigieren")}</button>
                <button className="link small" onClick={() => void extractFrom(m)} disabled={busy}>{t("Wörter extrahieren")}</button>
              </div>
            )}
          </div>
          </div>
          );
        })}
        </div>
        {busy && <div className="bubble assistant muted">…</div>}
      </div>

      <form className="composer" onSubmit={send}>
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={t("Wort oder Satz auf {language} …", { language: langName(lang) })}
          aria-label={t("Nachricht")}
          dir={lang === "fa" ? "rtl" : "ltr"}
        />
        <button className="primary" disabled={!text.trim() || busy}>{t("Senden")}</button>
      </form>
    </div>
  );
}

function LookupMessage({
  body,
  payload,
  lang,
  isAdded,
  onAdd,
  ownExists,
  onAddOwn,
}: {
  body: string;
  payload: LookupPayload;
  lang: LangCode;
  isAdded: (id: number) => boolean;
  onAdd: (lexeme: LexemeSummary) => void;
  ownExists: boolean;
  onAddOwn: (word: string) => void;
}) {
  const [open, setOpen] = useState<number | null>(payload.results.length === 1 ? payload.results[0].id : null);
  return (
    <div>
      <div className="small muted">
        {payload.lang
          ? t(payload.results.length ? FOUND : NOT_FOUND, { query: payload.query, language: langName(payload.lang) })
          : translateMessage(body)}
      </div>
      {payload.results.length === 0 && (
        <div className="row" style={{ marginTop: "0.4rem" }}>
          {ownExists ? (
            <span className="muted small icon-line"><IconCheck size={14} /> {t("als eigenes Wort gespeichert")}</span>
          ) : (
            <button className="small-btn" onClick={() => onAddOwn(payload.query)}>{t("Als eigenes Wort speichern")}</button>
          )}
          <span className="muted small">{t("Bedeutung kannst du im Wortschatz ergänzen.")}</span>
        </div>
      )}
      {payload.results.map((r) => (
        <div key={r.id} className="lookup-item">
          <div className="row">
            <button className="link" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
              <WordView lexemeId={r.id} lemma={r.lemma} lang={lang} pronunciation={r.romanization} gloss={r.gloss} glossLang={r.glossLang} cefr={r.cefr} pos={r.pos} gender={r.gender} />
            </button>
            <span className="spacer" />
            <LexemeStar lexeme={r} lang={lang} origin="chat" />
            {isAdded(r.id) ? (
              <span className="muted small icon-line"><IconCheck size={14} /> {t("in Liste")}</span>
            ) : (
              <button className="small-btn" onClick={() => onAdd(r)}>{t("+ Lernen")}</button>
            )}
          </div>
          {open === r.id && <LexemeInfo lexemeId={r.id} lang={lang} />}
        </div>
      ))}
    </div>
  );
}

function ExtractMessage({
  body,
  payload,
  lang,
  cards,
  onAdd,
}: {
  body: string;
  payload: ExtractResult;
  lang: LangCode;
  cards: CardRow[];
  onAdd: (lexeme: LexemeSummary) => void;
}) {
  const fresh = payload.matches.filter((m) => !hasCardFor(cards, m.id) && !hasCardWord(cards, lang, m.lemma, m.id));
  return (
    <div className="stack" style={{ gap: "0.4rem" }}>
      <div className="small muted">{translateMessage(body)}</div>
      {payload.matches.length === 0 && <div>{t("Keine bekannten Wörter gefunden.")}</div>}
      {payload.matches.map((m) => (
        <div key={m.id} className="row">
          <WordView lexemeId={m.id} lemma={m.lemma} lang={lang} pronunciation={m.romanization} gloss={m.gloss} glossLang={m.glossLang} cefr={m.cefr} />
          <span className="spacer" />
          <LexemeStar lexeme={m} lang={lang} origin="chat" />
          {fresh.some((f) => f.id === m.id) ? (
            <button className="small-btn" onClick={() => onAdd(m)}>{t("+ Lernen")}</button>
          ) : (
            <span className="muted small"><IconCheck size={14} aria-label={t("gespeichert")} /></span>
          )}
        </div>
      ))}
      {fresh.length > 1 && (
        <button className="small-btn primary" onClick={() => fresh.forEach(onAdd)}>{t("Alle {n} neuen lernen", { n: fresh.length })}</button>
      )}
      {payload.unknown.length > 0 && (
        <div className="muted small">{t("Ohne Eintrag: {words}", { words: `${payload.unknown.slice(0, 30).join(", ")}${payload.unknown.length > 30 ? " …" : ""}` })}</div>
      )}
    </div>
  );
}
