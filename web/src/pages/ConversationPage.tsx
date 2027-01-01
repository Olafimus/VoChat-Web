import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useVirtualizer } from "@tanstack/react-virtual";
import { detectLang, findTodo, wordStage, type LangCode, type LexemeSummary } from "@vochat/shared";
import { ApiError, chat, type ChatMessage, type ConversationView } from "../api/client";
import { useSession } from "../session";
import { num, t, tn, translateMessage, uiLocale } from "../lib/i18n";
import { setActiveLang, useActiveLang } from "../lib/lang";
import { onChatEvent } from "../lib/events";
import {
  chatMessages,
  discardFailed,
  closeConversation,
  loadNewer,
  loadOlder,
  loadUntil,
  recentMessages,
  openConversation,
  patchMessage,
  refreshMessages,
  retry,
  sendMedia,
  sendText,
  showLatest,
  useConversationState,
  cachedConversations,
  type LocalMessage,
} from "../lib/chatStore";
import { eq } from "@tanstack/db";
import { prepareImage } from "../lib/images";
import { canRecord, startRecording, type ActiveRecorder } from "../lib/recorder";
import { addCardFromLexeme, findCard } from "../lib/cards";
import { foreignLangs } from "../lib/chatLang";
import { useWordClass } from "../lib/chatWords";
import { prefs } from "../lib/prefs";
import { addTodo, addWanted, useTodos } from "../lib/todos";
import { useLiveQuery } from "@tanstack/react-db";
import type { CardRow } from "../local/collections";
import { Avatar } from "../components/Avatar";
import { EmojiPicker } from "../components/chat/EmojiPicker";
import { MessageBubble, type BubbleActions } from "../components/chat/MessageBubble";
import { MessageDetails } from "../components/chat/MessageDetails";
import { ChatMenu } from "../components/chat/ChatMenu";
import { GroupInfo } from "../components/chat/GroupInfo";
import { MessageWords } from "../components/chat/MessageWords";
import { Modal } from "../components/Modal";
import { PeekContext } from "../components/TapWords";
import { WordSearch } from "../components/WordSearch";
import { ResumeBar } from "../components/ResumeBar";
import { DiffText as DiffPreview } from "../components/DiffText";
import { IconAttach, IconBack, IconCheck, IconClose, IconDown, IconEmoji, IconMic, IconMore, IconSearch, IconSend } from "../components/icons";
import "../components/chat/chat.css";

const MAX_VOICE_MS = 120_000;
/** So viele der letzten Nachrichten wertet „Neue Wörter in diesem Chat“ aus. */
const WORDS_FROM = 100;
/** Fester Platz über der ersten Nachricht für „Lade ältere …“ und „Anfang des Chats“: Nichts verrutscht, wenn der Hinweis wechselt. */
const TOP_SPACE = 48;
/** So weit vor dem oberen Rand wird die nächste Seite geholt, damit man sie beim Scrollen nicht bemerkt. */
const LOAD_AHEAD = 2500;
/** Der Hinweis „gedrückt halten“ wurde geschlossen oder ist nicht mehr nötig. */
const HINT_KEY = "vochat.chatHint";
const dayLabel = (at: number) => {
  const d = new Date(at);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86_400_000);
  if (d.toDateString() === today.toDateString()) return t("Heute");
  if (d.toDateString() === yesterday.toDateString()) return t("Gestern");
  return d.toLocaleDateString(uiLocale(), { weekday: "short", day: "numeric", month: "long", year: d.getFullYear() === today.getFullYear() ? undefined : "numeric" });
};

/** Geschätzte Höhe einer noch nicht gemessenen Zeile: je näher dran, desto ruhiger scrollt es nach oben. */
function estimate(row: Row | undefined, width: number): number {
  if (row?.type !== "msg") return 40;
  const { m } = row;
  if (m.deleted) return 46;
  // Werte an echten Blasen gemessen. Im Zweifel eine Zeile weniger: Zu hoch geschätzt ruckt beim Hochscrollen gegen die Richtung.
  const perLine = Math.max(14, (Math.min(width * 0.82, 560) - 26) / 7 - 1);
  const lines = (text: string) => (text ? text.split("\n").reduce((n, l) => n + Math.max(1, Math.ceil(l.length / perLine)), 0) : 0);
  // Die Uhrzeit steht nur neben einer einzelnen kurzen Zeile, sonst darunter.
  const meta = m.body && !m.correction && lines(m.body) === 1 && m.body.length <= perLine - 7 ? 0 : 13;
  const media = m.kind === "image" ? Math.min(360, Math.min(280, width * 0.6) * (m.media?.width && m.media.height ? m.media.height / m.media.width : 0.75)) + 6 : m.kind === "voice" ? 40 : 0;
  const correction = m.correction ? 36 + lines(m.correction.body) * 24.4 : 0;
  return 18.4 + lines(m.body) * 24.4 + meta + media + correction + (m.replyTo ? 30 : 0) + (m.reactions.length ? 17 : 0) + (row.showAuthor ? 20 : 0) + (row.follow ? -3 : 0);
}

type Row =
  | { type: "day"; key: string; label: string }
  | { type: "unread"; key: string }
  /** `follow`: gleiche Person wie direkt darüber, dann enger. */
  | { type: "msg"; key: string; m: LocalMessage; showAuthor: boolean; follow: boolean };

/** Je Chat eine eigene Ansicht: Springt man aus einem offenen Chat in den anderen (Mitteilung, Einblendung), bleibt nichts vom alten. */
export function ConversationPage() {
  const { id = "" } = useParams();
  return <Conversation key={id} id={id} />;
}

function Conversation({ id }: { id: string }) {
  const { token, user } = useSession();
  const state = useConversationState(id);
  // Nachrichten live aus der lokalen Collection (IndexedDB) – sofort da, auch offline
  const { data: live } = useLiveQuery((q) =>
    q
      .from({ m: chatMessages })
      .where(({ m }) => eq(m.conversationId, id))
      .orderBy(({ m }) => m.sort, "asc"),
  );
  const messages = (live ?? []) as LocalMessage[];
  const [conv, setConv] = useState<ConversationView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<LocalMessage | null>(null);
  const [editing, setEditing] = useState<LocalMessage | null>(null);
  const [correcting, setCorrecting] = useState<LocalMessage | null>(null);
  /** Nachrichten, deren Wörter gerade gezeigt werden; `whole`: aus dem ganzen Chat. */
  const [learning, setLearning] = useState<{ messages: Pick<ChatMessage, "body" | "lang">[]; whole?: boolean } | null>(null);
  const native = user.nativeLang;
  const langKey = [...user.learnLangs.map((l) => l.lang), native].join();
  const prefer = useMemo(() => langKey.split(","), [langKey]);
  const [lightbox, setLightbox] = useState<string | null>(null);
  /** Nachricht, deren Detailfenster offen ist. */
  const [details, setDetails] = useState<LocalMessage | null>(null);
  const [menu, setMenu] = useState(false);
  const [info, setInfo] = useState(false);
  const [hint, setHint] = useState(() => !prefs.get(HINT_KEY));
  const dismissHint = useCallback(() => {
    prefs.set(HINT_KEY, "1");
    setHint(false);
  }, []);
  /** Der erste Abgleich dieses Chats ist durch (auch wenn er offline scheiterte). */
  const [synced, setSynced] = useState(false);
  /** Angesprungene Nachricht, kurz hervorgehoben. */
  const [flash, setFlash] = useState<number | null>(null);
  useEffect(() => {
    if (flash === null) return;
    const timer = setTimeout(() => setFlash(null), 2500);
    return () => clearTimeout(timer);
  }, [flash]);
  const { collections } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const firstUnread = useRef<number | null>(null);
  const me = user.id;
  /** Man ist weiter oben im Verlauf; Stand der zuletzt gezeigten Ansicht. */
  const hasNewer = useRef(false);
  /** Neues unten, das man noch nicht sieht. */
  const [showJump, setShowJump] = useState(false);

  const loadConv = useCallback(async () => {
    if (!token) return;
    try {
      const list = await chat.conversations(token);
      const found = list.find((c) => c.id === id) ?? null;
      setConv(found);
      if (found && firstUnread.current === null) {
        const mine = found.members.find((m) => m.id === me);
        firstUnread.current = found.unread > 0 && mine ? mine.lastReadId : -1;
      }
      if (!found) setError(t("Chat nicht gefunden."));
      else setNotice(null);
    } catch (e) {
      // Offline: Name und Mitglieder aus der zwischengespeicherten Chat-Liste
      const cached = (await cachedConversations())?.find((c) => c.id === id) ?? null;
      if (cached) setConv((cur) => cur ?? cached);
      setNotice(e instanceof ApiError && e.status === 0 ? t("Offline – du siehst die gespeicherten Nachrichten.") : t("Chat konnte nicht aktualisiert werden."));
    }
  }, [token, id, me]);

  useEffect(() => {
    if (!token) return;
    void loadConv();
    setSynced(false);
    void openConversation(token, id)
      .catch(() => setNotice(t("Offline – du siehst die gespeicherten Nachrichten.")))
      .finally(() => setSynced(true));
    return () => closeConversation(id);
  }, [token, id, loadConv]);

  // Echtzeit: Mitglieder und Lesestand; die Nachrichten selbst holt der Abgleich in chatStore.ts
  useEffect(() => {
    if (!token) return;
    return onChatEvent((e) => {
      if (e.type === "reconnected") {
        void loadConv();
        void openConversation(token, id).catch(() => undefined);
        return;
      }
      if (!("conversationId" in e) || e.conversationId !== id) return;
      if (e.type === "message") {
        void loadConv(); // eine Antwort kann das Schreiben wieder erlauben
        if (hasNewer.current) setShowJump(true);
      }
      else if (e.type === "read")
        setConv((c) => (c ? { ...c, members: c.members.map((m) => (m.id === e.userId ? { ...m, lastReadId: Math.max(m.lastReadId, e.messageId) } : m)) } : c));
    });
  }, [token, id, loadConv]);

  const names = useMemo(() => new Map((conv?.members ?? []).map((m) => [m.id, m.name])), [conv]);
  const othersRead = useMemo(() => Math.min(...(conv?.members.filter((m) => m.id !== me).map((m) => m.lastReadId) ?? [0])), [conv, me]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    /** Bis wann der zuletzt begonnene Tag geht: So braucht nicht jede Nachricht ein eigenes Datum. */
    let dayStart = 0;
    let dayEnd = 0;
    let lastAuthor: string | null | undefined;
    let unreadPlaced = false;
    for (const m of messages) {
      if (m.createdAt < dayStart || m.createdAt >= dayEnd) {
        const day = new Date(m.createdAt);
        dayStart = day.setHours(0, 0, 0, 0);
        dayEnd = day.setDate(day.getDate() + 1);
        // Weicht die Uhr eines Geräts ab, kann ein Tag zweimal vorkommen: Der Schlüssel hängt an der Nachricht.
        // Ganz oben erst, wenn feststeht, dass der Tag wirklich hier beginnt; sonst verschwände die Zeile beim Nachladen wieder.
        if (out.length > 0 || !state.hasMore) out.push({ type: "day", key: `d${m.key}`, label: dayLabel(m.createdAt) });
        lastAuthor = undefined;
      }
      if (!unreadPlaced && (out.length > 0 || !state.hasMore) && firstUnread.current !== null && firstUnread.current >= 0 && m.id > firstUnread.current && m.authorId !== me) {
        out.push({ type: "unread", key: "unread" });
        unreadPlaced = true;
      }
      const follow = out.at(-1)?.type === "msg" && m.authorId === lastAuthor;
      out.push({ type: "msg", key: m.key, m, showAuthor: conv?.kind === "group" && m.authorId !== lastAuthor, follow });
      lastAuthor = m.authorId;
    }
    return out;
  }, [messages, conv?.kind, me, state.hasMore]);

  // ---- Virtualisierung ----------------------------------------------------
  // Am Ende verankert: Kommt oben etwas dazu oder wird eine Zeile gemessen, bleibt das Gelesene stehen, auch mitten im Scrollen;
  // unten angekommen folgt die Ansicht neuen Nachrichten.
  const scrollRef = useRef<HTMLDivElement>(null);
  const getItemKey = useCallback((i: number) => rows[i]?.key ?? i, [rows]);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => estimate(rows[i], scrollRef.current?.clientWidth ?? 360),
    getItemKey,
    overscan: 10,
    anchorTo: "end",
    followOnAppend: !state.hasNewer && !hasNewer.current,
    scrollEndThreshold: 120,
    paddingStart: TOP_SPACE,
    paddingEnd: 6,
  });
  const atBottom = useRef(true);
  /** Weit oben im Verlauf: Knopf zurück ans Ende. */
  const [far, setFar] = useState(false);
  const initialScrollDone = useRef(false);

  // Erstes Laden: ans Ende springen
  useLayoutEffect(() => {
    if (initialScrollDone.current || rows.length === 0) return;
    initialScrollDone.current = true;
    virtualizer.scrollToEnd();
  }, [rows.length, virtualizer]);

  /** Zitierte Nachricht, die erst noch geladen wurde. */
  const [jump, setJump] = useState<number | null>(null);
  const showMessageRef = useRef<(index: number, messageId: number) => void>(() => undefined);
  useEffect(() => {
    if (jump === null) return;
    const idx = rows.findIndex((r) => r.type === "msg" && r.m.id === jump);
    if (idx < 0) return;
    setJump(null);
    showMessageRef.current(idx, jump);
  }, [jump, rows]);

  // Neue Nachricht unten: zur eigenen immer hin, bei fremden nur Bescheid geben, wenn man weiter oben liest
  const prevLast = useRef<string | undefined>(undefined);
  const prevLatest = useRef(state.latest);
  useLayoutEffect(() => {
    const last = rows[rows.length - 1];
    const live = !state.hasNewer && !hasNewer.current; // sonst ist die letzte Zeile nur der Rand des Ausschnitts
    if (state.latest !== prevLatest.current) virtualizer.scrollToEnd();
    else if (live && prevLast.current && last?.type === "msg" && last.key !== prevLast.current && !atBottom.current) {
      if (last.m.authorId === me) virtualizer.scrollToEnd();
      else setShowJump(true);
    }
    prevLast.current = last?.key;
    prevLatest.current = state.latest;
    hasNewer.current = state.hasNewer;
  }, [rows, virtualizer, me, state.hasNewer, state.latest]);

  /** Nächste Seite holen, sobald der Rand des geladenen Ausschnitts näher kommt. */
  const loadAhead = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !token || !initialScrollDone.current || !state.loaded || state.loading) return;
    if (state.hasMore && el.scrollTop < LOAD_AHEAD) void loadOlder(token, id);
    else if (state.hasNewer && el.scrollHeight - el.scrollTop - el.clientHeight < LOAD_AHEAD) void loadNewer(id);
  }, [token, id, state]);
  // Auch ohne weiteres Scrollen: wenn man schneller war als das Laden oder die Seite noch nicht füllt
  useEffect(loadAhead, [loadAhead, rows]);
  const latestLoadAhead = useRef(loadAhead);
  latestLoadAhead.current = loadAhead;
  // Tastatur auf oder zu, Eingabe wächst: War man unten, bleibt das Ende sichtbar, sonst die gelesene Stelle.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      if (el.clientHeight === height) return;
      height = el.clientHeight;
      if (atBottom.current) virtualizer.scrollToEnd();
      latestLoadAhead.current();
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [virtualizer, token]);
  /** Jede Eingabe hat Vorrang vor einem laufenden Nachführen. */
  const takeOver = () => virtualizer.cancelScroll();

  const onScroll = () => {
    const el = scrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    atBottom.current = distance < 120 && !state.hasNewer;
    if (atBottom.current) setShowJump(false);
    setFar(state.hasNewer || distance > 2 * el.clientHeight);
    loadAhead();
  };

  // Gelesen melden, wenn das Ende sichtbar ist
  const lastReadSent = useRef(0);
  useEffect(() => {
    if (!token) return;
    const newest = [...messages].reverse().find((m) => m.id > 0);
    if (!newest || newest.id <= lastReadSent.current) return;
    const timer = setTimeout(() => {
      if (atBottom.current && document.visibilityState === "visible") {
        lastReadSent.current = newest.id;
        void chat.read(token, id, newest.id).catch(() => undefined);
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [messages, token, id, showJump]);

  // ---- Aktionen ------------------------------------------------------------
  const showMessage = useCallback(
    (index: number, messageId: number) => {
      atBottom.current = false;
      setFlash(messageId);
      virtualizer.scrollToIndex(index, { align: "center" });
    },
    [virtualizer],
  );
  showMessageRef.current = showMessage;
  const actions: BubbleActions = useMemo(
    () => ({
      details: (m) => {
        // Auf Touch-Geräten nicht mit offener Tastatur hinein: Der Dialog gäbe den Fokus sonst zurück und holte sie wieder.
        const active = document.activeElement as HTMLElement | null;
        if (active?.matches("input, textarea") && window.matchMedia("(pointer: coarse)").matches) active.blur();
        dismissHint();
        setDetails(m);
      },
      reply: (m) => {
        setEditing(null);
        setReplyTo(m);
      },
      react: (m, emoji) => {
        if (!token) return;
        patchMessage(m, (x) => {
          const has = x.reactions.find((r) => r.emoji === emoji);
          const reactions = has
            ? has.mine
              ? x.reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count - 1, mine: false } : r)).filter((r) => r.count > 0)
              : x.reactions.map((r) => (r.emoji === emoji ? { ...r, count: r.count + 1, mine: true } : r))
            : [...x.reactions, { emoji, count: 1, mine: true }];
          return { ...x, reactions };
        });
        void chat.react(token, m.id, emoji).catch(() => void refreshMessages(token, id, [m.id]));
      },
      edit: (m) => {
        setReplyTo(null);
        setEditing(m);
      },
      remove: (m) => {
        if (!token || !window.confirm(t("Nachricht für alle löschen?"))) return;
        patchMessage(m, (x) => ({ ...x, deleted: true }));
        void chat.remove(token, m.id).catch(() => void refreshMessages(token, id, [m.id]));
      },
      correct: (m) => setCorrecting(m),
      // In der korrigierten Fassung stehen die richtigen Wörter.
      learn: (m) => setLearning({ messages: [{ body: m.correction?.body ?? m.body, lang: m.lang }] }),
      accept: (m) => {
        if (!token || !m.correction) return;
        const { body } = m.correction;
        patchMessage(m, (x) => ({ ...x, body, correction: null, editedAt: Date.now() }));
        void chat.edit(token, m.id, body).catch(() => {
          patchMessage(m, () => m);
          setNotice(t("Bearbeiten fehlgeschlagen."));
        });
      },
      setLang: (m, lang) => {
        if (!token) return;
        patchMessage(m, (x) => ({ ...x, lang: lang ?? detectLang(x.body, prefer), langManual: !!lang }));
        void chat.setLang(token, m.id, lang).catch(() => {
          patchMessage(m, () => m);
          setNotice(t("Speichern fehlgeschlagen."));
        });
      },
      openImage: (url) => setLightbox(url),
      retry: (m) => token && retry(token, m),
      jumpTo: (messageId) => {
        const idx = rows.findIndex((r) => r.type === "msg" && r.m.id === messageId);
        const unreachable = () => setNotice(t("Diese Nachricht ist gerade nicht erreichbar."));
        if (idx >= 0) showMessage(idx, messageId);
        else if (token) void loadUntil(token, id, messageId).then((ok) => (ok ? setJump(messageId) : unreachable())).catch(unreachable);
      },
    }),
    [token, id, rows, showMessage, prefer, dismissHint],
  );

  // Aus Notiz oder Wortliste: /chat/<id>?m=<Nachricht> springt dorthin, sobald der Verlauf da ist.
  const [params, setParams] = useSearchParams();
  const target = Number(params.get("m")) || null;
  useEffect(() => {
    if (target === null || !synced || rows.length === 0) return;
    setParams((p) => (p.delete("m"), p), { replace: true });
    actions.jumpTo(target);
  }, [target, synced, rows.length, actions, setParams]);

  // Hervorgehoben wird nur, was gerade gerendert ist; so bleibt auch ein sehr langer Chat flüssig.
  const items = virtualizer.getVirtualItems();
  const range = `${items[0]?.index}:${items.at(-1)?.index}`;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const visible = useMemo(() => items.flatMap((v) => (rows[v.index]?.type === "msg" ? [(rows[v.index] as Row & { type: "msg" }).m] : [])), [rows, range]);
  const classFor = useWordClass(visible, cards, prefer, native);

  if (!token) return <div className="card">{t("Chats brauchen ein Konto.")} <Link to="/profile">{t("Jetzt anlegen")}</Link></div>;

  const others = conv?.members.filter((m) => m.id !== me) ?? [];
  const opened = details && (messages.find((m) => m.key === details.key) ?? details);
  const failed = messages.filter((m) => m.pending === "failed");
  const correctorName = (m: LocalMessage) => (m.correction?.byId ? (names.get(m.correction.byId) ?? null) : null);
  return (
    <div className="conv-page">
      <header className="conv-head">
        <Link to="/chat" className="conv-back" aria-label={t("Zurück zu den Chats")}>
          <IconBack size={20} className="flip-rtl" />
        </Link>
        {conv?.kind === "group" ? (
          <button type="button" className="conv-who" aria-haspopup="dialog" aria-label={t("Gruppeninfo zu {name}", { name: conv.title })} onClick={() => setInfo(true)}>
            <Avatar name={conv.title} url={null} size={36} />
            <span className="conv-title">
              <b>{conv.title}</b>
              <span className="muted small">{tn(conv.members.length, "{n} Mitglieder", "{n} Mitglieder")}</span>
            </span>
          </button>
        ) : others[0] ? (
          <Link to={`/users/${others[0].id}`} className="conv-who" aria-label={t("Profil von {name}", { name: others[0].name })}>
            <Avatar name={others[0].name} url={others[0].avatarUrl} size={36} />
            <span className="conv-title"><b>{conv?.title}</b></span>
          </Link>
        ) : (
          <div className="conv-who"><span className="conv-title"><b>{conv?.title ?? "…"}</b></span></div>
        )}
        {conv && (
          <button type="button" className="conv-back conv-menu" aria-haspopup="dialog" aria-label={t("Chat-Menü")} title={t("Chat-Menü")} onClick={() => setMenu(true)}>
            <IconMore size={20} />
          </button>
        )}
      </header>
      <ResumeBar inChat />

      <div className="conv-body">
        <div className="chat-scroll" ref={scrollRef} onScroll={onScroll} onTouchStart={takeOver} onWheel={takeOver} onPointerDown={takeOver} onKeyDown={takeOver} role="log" aria-live="polite" aria-label={t("Nachrichten")}>
          <div className="chat-list" style={{ height: virtualizer.getTotalSize() }}>
            {state.loaded && (state.hasMore ? state.loading && <div className="muted small chat-top">{t("Lade ältere Nachrichten …")}</div> : <div className="muted small chat-top chat-start">{t("Anfang des Chats")}</div>)}
            {items.map((v) => {
              const row = rows[v.index];
              return (
                <div
                  key={v.key}
                  data-index={v.index}
                  ref={virtualizer.measureElement}
                  className={`chat-row ${row.type === "msg" && row.follow ? "follow" : ""}`}
                  style={{ position: "absolute", top: 0, insetInlineStart: 0, width: "100%", transform: `translateY(${v.start}px)` }}
                >
                  {row.type === "day" ? (
                    <div className="day-sep"><span>{row.label}</span></div>
                  ) : row.type === "unread" ? (
                    <div className="unread-sep"><span>{t("Neue Nachrichten")}</span></div>
                  ) : (
                    <MessageBubble
                      m={row.m}
                      mine={row.m.authorId === me}
                      authorName={names.get(row.m.authorId ?? "") ?? "?"}
                      showAuthor={row.showAuthor}
                      read={row.m.id > 0 && row.m.id <= othersRead}
                      flash={row.m.id === flash}
                      correctorName={correctorName(row.m)}
                      prefer={prefer}
                      native={native}
                      classFor={classFor}
                      actions={actions}
                    />
                  )}
                </div>
              );
            })}
          </div>
          {state.loaded && messages.length === 0 && <div className="muted center chat-empty">{t("Noch keine Nachrichten. Sag hallo!")}</div>}
        </div>
        {/* Hinweise liegen über dem Verlauf: Sie verschieben weder ihn noch die Eingabe. */}
        <div className="conv-notes">
          {error && <div className="error small">{error}</div>}
          {notice && <div className="offline-note small">{notice}</div>}
          {failed.length > 0 && (
            <div className="conv-note small">
              <span>{t("Einige Nachrichten wurden nicht gesendet.")}</span>
              <button type="button" className="link small" onClick={() => failed.forEach((m) => discardFailed(m))}>{t("Verwerfen")}</button>
            </div>
          )}
          {hint && state.loaded && messages.length > 0 && (
            <div className="conv-note small" role="note">
              <span>{t("Nachricht gedrückt halten für Details, Wort antippen für die Übersetzung.")}</span>
              <button type="button" className="icon-btn" onClick={dismissHint} aria-label={t("Hinweis schließen")}><IconClose size={16} aria-hidden /></button>
            </div>
          )}
        </div>
        {(showJump || far) && (
          <button type="button" className={`jump-latest ${showJump ? "" : "far"}`} onClick={() => (void showLatest(id), setShowJump(false))} aria-label={showJump ? t("Zu neuen Nachrichten") : t("Zum Ende des Chats")}>
            <IconDown size={15} aria-hidden /> {showJump && t("Neue Nachrichten")}
          </button>
        )}
      </div>

      {conv?.canWrite === false ? (
        <div className="composer-bar muted small" role="note">{t("{name} nimmt nur Nachrichten von Freunden an.", { name: conv.title })}</div>
      ) : <Composer
        convId={id}
        me={me}
        replyTo={replyTo}
        editing={editing}
        names={names}
        messages={messages}
        prefer={prefer}
        onDone={() => {
          setReplyTo(null);
          setEditing(null);
        }}
      />}

      {opened && !opened.deleted && (
        <MessageDetails
          m={opened}
          mine={opened.authorId === me}
          authorName={names.get(opened.authorId ?? "") ?? "?"}
          correctorName={correctorName(opened)}
          read={opened.id > 0 && opened.id <= othersRead}
          prefer={prefer}
          native={native}
          classFor={classFor}
          actions={actions}
          convId={id}
          convTitle={conv?.title ?? t("Chat")}
          onClose={() => setDetails(null)}
        />
      )}
      {info && conv && <GroupInfo title={conv.title} members={conv.members} me={me} onClose={() => setInfo(false)} />}
      {menu && conv && (
        <ChatMenu
          convId={conv.id}
          title={conv.title}
          onWords={() => void recentMessages(id, WORDS_FROM).catch(() => messages.slice(-WORDS_FROM)).then((list) => setLearning({ messages: list.filter((m) => m.body && !m.deleted).map((m) => ({ body: m.correction?.body ?? m.body, lang: m.lang })), whole: true }))}
          onClose={() => setMenu(false)}
        />
      )}
      {correcting && <CorrectDialog m={correcting} onClose={() => setCorrecting(null)} />}
      {learning && <MessageWords {...learning} onClose={() => setLearning(null)} />}
      {lightbox && (
        <div className="lightbox" role="dialog" aria-label={t("Bild")} onClick={() => setLightbox(null)} onKeyDown={(e) => e.key === "Escape" && setLightbox(null)} tabIndex={-1}>
          <img src={lightbox} alt="" />
        </div>
      )}
    </div>
  );
}

// ---- Eingabe -----------------------------------------------------------------

function Composer({
  convId,
  me,
  replyTo,
  editing,
  names,
  messages,
  prefer,
  onDone,
}: {
  convId: string;
  me: string;
  replyTo: LocalMessage | null;
  editing: LocalMessage | null;
  names: Map<string, string>;
  messages: LocalMessage[];
  prefer: readonly string[];
  onDone: () => void;
}) {
  const { token, collections, user } = useSession();
  const native = user.nativeLang;
  const [activeLang] = useActiveLang();
  const peek = useContext(PeekContext);
  /** Suche offen: Stelle im Text, an der das Wort landen soll, und womit sie beginnt. */
  const [search, setSearch] = useState<{ from: number; to: number; initial: string; langs: LangCode[]; lang: LangCode } | null>(null);
  /** Zuletzt eingefügtes Wort: gleich lernen oder für später notieren. */
  const [picked, setPicked] = useState<{ lexeme: LexemeSummary; lang: LangCode } | null>(null);
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const todos = useTodos();
  const [text, setText] = useState("");
  const [emoji, setEmoji] = useState(false);
  const [rec, setRec] = useState<ActiveRecorder | null>(null);
  const [recMs, setRecMs] = useState(0);
  const [msg, setMsg] = useState<string | null>(null);
  const [noted, setNoted] = useState<{ word: string; lang: LangCode } | null>(null);
  useEffect(() => {
    if (!noted) return;
    const timer = setTimeout(() => setNoted(null), 6000);
    return () => clearTimeout(timer);
  }, [noted]);
  const area = useRef<HTMLTextAreaElement>(null);
  const cancelRec = useRef(false);

  // Nur wenn wirklich bearbeitet oder geantwortet wird: Beim Betreten klappt sonst auf dem Handy die Tastatur auf.
  useEffect(() => {
    if (editing) setText(editing.body);
    if (editing || replyTo) area.current?.focus();
  }, [editing, replyTo]);
  // Mit Maus und Tastatur darf man gleich lostippen.
  useEffect(() => {
    if (window.matchMedia("(pointer: fine)").matches) area.current?.focus({ preventScroll: true });
  }, [convId]);

  // Höhe automatisch anpassen (max. 6 Zeilen)
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [text]);

  if (!token) return null;

  const pickedCard = picked ? findCard(cards, picked.lang, picked.lexeme.lemma, picked.lexeme.id) : undefined;
  const pickedTodo = !!picked && !!findTodo(todos, picked.lang, { lemma: picked.lexeme.lemma, lexemeId: picked.lexeme.id });

  /**
   * Gesucht wird in der Sprache, in der gerade geschrieben wird; bei leerem Feld in der des Gesprächs. Markierter Text ist der
   * Suchbegriff und wird durch das gefundene Wort ersetzt.
   */
  const openSearch = () => {
    const el = area.current;
    const from = el?.selectionStart ?? text.length;
    const to = el?.selectionEnd ?? from;
    const learning = user.learnLangs.map((l) => l.lang).filter((l) => l !== native);
    const draft = detectLang(text, prefer);
    const spoken = foreignLangs(messages.slice(-20), prefer, native);
    const langs = [...new Set([...learning, ...(draft && draft !== native ? [draft] : []), ...spoken, ...(learning.length ? [] : [activeLang])])].filter((l) => l !== native);
    const lang = draft && draft !== native ? draft : (spoken[0] ?? (langs.includes(activeLang) ? activeLang : langs[0]) ?? activeLang);
    setEmoji(false);
    setSearch({ from, to, initial: text.slice(from, to).trim(), langs, lang });
  };
  const insertWord = (lexeme: LexemeSummary, lang: LangCode) => {
    if (!search) return;
    // Leerzeichen zum Nachbarwort ergänzen; Japanisch schreibt ohne.
    const gap = lang === "ja" ? "" : " ";
    const before = text.slice(0, search.from);
    const after = text.slice(search.to);
    const word = `${before && !/\s$/.test(before) ? gap : ""}${lexeme.lemma}${/^[\s.,;:!?،؛؟]/.test(after) ? "" : gap}`;
    setText(before + word + after);
    setSearch(null);
    setPicked({ lexeme, lang });
    const pos = before.length + word.length;
    setTimeout(() => {
      area.current?.focus();
      area.current?.setSelectionRange(pos, pos);
    }, 30);
  };

  const submit = () => {
    const body = text.trim();
    if (!body) return;
    if (body.length > 4000) return setMsg(t("Höchstens 4000 Zeichen."));
    if (editing) {
      if (body !== editing.body) {
        const before = editing;
        patchMessage(editing, (m) => ({ ...m, body, correction: null, lang: m.langManual ? m.lang : null, editedAt: Date.now() }));
        void chat.edit(token, editing.id, body).catch(() => {
          patchMessage(before, () => before);
          setMsg(t("Bearbeiten fehlgeschlagen."));
        });
      }
    } else sendText(token, convId, me, body, replyTo);
    setText("");
    setMsg(null);
    setPicked(null);
    onDone();
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    // Enter sendet (auf Geräten mit Tastatur), Umschalt+Enter = neue Zeile
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && window.matchMedia("(pointer: fine)").matches) {
      e.preventDefault();
      submit();
    }
    if (e.key === "Escape") onDone();
  };

  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      const img = await prepareImage(file);
      sendMedia(token, convId, me, img.blob, { kind: "image", caption: text.trim() || undefined, width: img.width, height: img.height });
      setText("");
      onDone();
    } catch (e) {
      setMsg(e instanceof Error ? translateMessage(e.message) : t("Bild konnte nicht gesendet werden."));
    }
  };

  const record = async () => {
    setMsg(null);
    try {
      cancelRec.current = false;
      const r = await startRecording(MAX_VOICE_MS, setRecMs, 24_000);
      setRec(r);
      const result = await r.done;
      if (!cancelRec.current) sendMedia(token, convId, me, result.blob, { kind: "voice", durationMs: result.durationMs });
      else URL.revokeObjectURL(result.url);
    } catch (e) {
      setMsg(e instanceof DOMException && e.name === "NotAllowedError" ? t("Mikrofon nicht erlaubt.") : t("Aufnahme nicht möglich."));
    } finally {
      setRec(null);
      setRecMs(0);
    }
  };

  if (rec) {
    const s = Math.floor(recMs / 1000);
    return (
      <div className="composer-bar recording-bar">
        <span className="rec-dot" aria-hidden /> <span>{`${num(Math.floor(s / 60))}:${new Intl.NumberFormat(uiLocale(), { minimumIntegerDigits: 2 }).format(s % 60)}`}</span>
        <span className="muted small">{t("max. 2:00")}</span>
        <span className="spacer" />
        <button type="button" className="small-btn" onClick={() => ((cancelRec.current = true), rec.stop())}>{t("Abbrechen")}</button>
        <button type="button" className="small-btn primary" onClick={() => rec.stop()}>{t("Senden")}</button>
      </div>
    );
  }

  return (
    <div className="composer-wrap">
      {(replyTo || editing) && (
        <div className="composer-context">
          <span className="small">
            {editing ? t("Bearbeiten") : t("Antwort an {name}", { name: names.get(replyTo!.authorId ?? "") ?? "?" })}: <span className="muted" dir="auto">{(editing ?? replyTo)!.body.slice(0, 80) || t("Medium")}</span>
          </span>
          <button type="button" className="link small" onClick={() => (setText(""), onDone())} aria-label={t("Abbrechen")}><IconClose size={16} /></button>
        </div>
      )}
      {msg && <div className="error small">{msg}</div>}
      {picked && wordStage(pickedCard) === "new" && (
        <div className="composer-picked" role="group" aria-label={t("Was möchtest du mit „{word}“ machen?", { word: picked.lexeme.lemma })}>
          <div className="composer-picked-word small"><bdi lang={picked.lang}><b>{picked.lexeme.lemma}</b></bdi> <span className="muted" dir="auto">{picked.lexeme.gloss}</span></div>
          <button type="button" className="icon-btn" aria-label={t("Schließen")} onClick={() => setPicked(null)}><IconClose size={16} aria-hidden /></button>
          <div className="composer-picked-actions">
            <button type="button" onClick={() => { peek?.({ lang: picked.lang, word: picked.lexeme.lemma, parts: [{ text: picked.lexeme.lemma }], lexeme: picked.lexeme, meet: true }); setPicked(null); }}>{t("Kennenlernen")}</button>
            <button type="button" disabled={!!pickedCard} onClick={() => { addCardFromLexeme(collections, picked.lexeme, picked.lang, "chat", native); setPicked(null); }}>{t("Lernliste")}</button>
            <button type="button" disabled={!!pickedCard || pickedTodo} onClick={() => { addTodo(collections, picked.lang, picked.lexeme, native, text); setPicked(null); }}>{t("Merkliste")}</button>
          </div>
        </div>
      )}
      {noted && <div className="muted small" role="status">{t("„{word}“ steht auf der Merkliste.", { word: noted.word })} <Link to="/vocab?tab=todo" onClick={() => setActiveLang(noted.lang)}>{t("Ansehen")}</Link></div>}
      {emoji && (
        <EmojiPicker
          onPick={(e) => {
            const el = area.current;
            const pos = el?.selectionStart ?? text.length;
            setText((cur) => cur.slice(0, pos) + e + cur.slice(pos));
            requestAnimationFrame(() => el?.setSelectionRange(pos + e.length, pos + e.length));
          }}
          onClose={() => setEmoji(false)}
        />
      )}
      <div className="composer-bar">
        <button type="button" className="icon-btn" onClick={() => setEmoji((v) => !v)} aria-label={t("Emoji")} aria-expanded={emoji}><IconEmoji size={20} /></button>
        {!editing && (
          <label className="icon-btn" aria-label={t("Bild senden")} title={t("Bild senden")}>
            <IconAttach size={19} />
            <input type="file" accept="image/*" hidden onChange={(e) => (void pickImage(e.target.files?.[0]), (e.target.value = ""))} />
          </label>
        )}
        <div className="composer-field">
        <textarea
          ref={area}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={onKey}
          placeholder={t("Nachricht")}
          aria-label={t("Nachricht schreiben")}
          dir="auto"
          maxLength={4000}
        />
        <button type="button" className="composer-search" aria-haspopup="dialog" aria-label={t("Wort suchen")} title={t("Wort suchen")} onClick={openSearch}><IconSearch size={19} aria-hidden /></button>
        </div>
        {text.trim() || editing ? (
          <button type="button" className="icon-btn send" onPointerDown={(e) => e.preventDefault()} onClick={submit} aria-label={editing ? t("Speichern") : t("Senden")}>{editing ? <IconCheck size={20} /> : <IconSend size={19} className="flip-rtl" />}</button>
        ) : canRecord() ? (
          <button type="button" className="icon-btn" onClick={() => void record()} aria-label={t("Sprachnachricht aufnehmen")}><IconMic size={19} /></button>
        ) : null}
      </div>
      {search && (
        <WordSearch
          title={t("Wort suchen")}
          langs={search.langs}
          lang={search.lang}
          initial={search.initial}
          context={text}
          onPick={insertWord}
          onInsert={insertWord}
          onNote={(wanted, lang) => {
            addWanted(collections, lang, wanted, text);
            setSearch(null);
            setMsg(null);
            setNoted({ word: wanted, lang });
          }}
          onClose={() => setSearch(null)}
        />
      )}
    </div>
  );
}

// ---- Korrigieren ---------------------------------------------------------------

function CorrectDialog({ m, onClose }: { m: LocalMessage; onClose: () => void }) {
  const { token } = useSession();
  const [text, setText] = useState(m.correction?.body ?? m.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const unchanged = text.trim() === m.body.trim();
  /** Leerer Text entfernt die Korrektur. */
  const send = async (body: string) => {
    if (!token || busy) return;
    setBusy(true);
    setError(null);
    try {
      await chat.correct(token, m.id, body);
      onClose();
    } catch (e) {
      setError(e instanceof ApiError && e.status === 0 ? t("Offline – die Korrektur wurde nicht gesendet.") : t("Die Korrektur konnte nicht gesendet werden."));
      setBusy(false);
    }
  };
  return (
    <Modal
      label={t("Nachricht korrigieren")}
      onClose={onClose}
      footer={
        <>
          {m.correction && <button type="button" disabled={busy} onClick={() => void send("")}>{t("Korrektur entfernen")}</button>}
          <button type="button" className="primary" disabled={busy || !text.trim() || unchanged} onClick={() => void send(text.trim())}>{t("Korrektur senden")}</button>
        </>
      }
    >
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={4000} aria-label={t("Korrigierter Text")} dir="auto" />
      <div className="small">
        {t("Vorschau:")} <span className="diff-preview" dir="auto">{!unchanged ? <DiffPreview before={m.body} after={text} /> : <span className="muted">{t("keine Änderung")}</span>}</span>
      </div>
      {error && <div className="error small" role="alert">{error}</div>}
    </Modal>
  );
}
