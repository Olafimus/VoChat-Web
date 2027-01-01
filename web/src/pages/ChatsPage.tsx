import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { chat, social, type ConversationView, type PersonRef } from "../api/client";
import { useSession } from "../session";
import { num, t, translateMessage, tx, uiLocale } from "../lib/i18n";
import { useOpenChat, usePeopleSearch } from "../lib/people";
import { useConversations } from "../lib/useChats";
import { chatPreview as preview } from "../lib/chatPreview";
import type { MessageRow } from "../local/collections";
import { Avatar } from "../components/Avatar";
import { Modal } from "../components/Modal";
import { PageHeader } from "../components/PageHeader";
import { ResumeBar } from "../components/ResumeBar";
import { PushHint } from "../components/PushSettings";
import { IconBack, IconChats, IconDictionary, IconGroup, IconPlus, IconVocab } from "../components/icons";
import "../components/chat/chat.css";
import "../components/chat/chats.css";

/** Ab so vielen Unterhaltungen lohnt sich das Suchfeld über der Liste. */
const SEARCH_FROM = 7;

const when = (at: number) => {
  const d = new Date(at);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString(uiLocale(), { hour: "2-digit", minute: "2-digit" });
  if (Date.now() - at < 6 * 86_400_000) return d.toLocaleDateString(uiLocale(), { weekday: "short" });
  return d.toLocaleDateString(uiLocale(), { day: "2-digit", month: "2-digit" });
};

/** Eine Zeile der Liste: für Menschen, Gruppen und das Wörterbuch gleich hoch und in gleichen Spalten. */
function ChatItem({ to, avatar, name, preview: text, at, unread = 0 }: { to: string; avatar: ReactNode; name: string; preview: string; at: number | null; unread?: number }) {
  return (
    <li>
      <Link to={to} className={`chat-item ${unread ? "unread" : ""}`}>
        {avatar}
        <span className="chat-item-main">
          <b className="chat-item-name" dir="auto">{name}</b>
          <span className="chat-item-time">{at ? when(at) : ""}</span>
          <span className="chat-item-preview" dir="auto">{text}</span>
          <span className="chat-item-unread">
            {unread > 0 && <span className="unread-badge" aria-label={t("{n} ungelesen", { n: unread })}>{unread > 99 ? `${num(99)}+` : num(unread)}</span>}
          </span>
        </span>
      </Link>
    </li>
  );
}

/** Chats: je Gesprächspartner ein Eintrag, auch das Wörterbuch; sortiert nach der letzten Nachricht. */
export function ChatsPage() {
  const { token, user, collections } = useSession();
  const { list, error } = useConversations(token);
  const messages = (useLiveQuery(() => collections.messages).data ?? []) as MessageRow[];
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState("");

  const last = messages.reduce<MessageRow | null>((a, m) => (m.deleted || (a && a.createdAt >= m.createdAt) ? a : m), null);
  const dictName = t("Wörterbuch");
  const lineOf = (c: ConversationView) => {
    const m = c.lastMessage;
    if (!m) return t("Noch keine Nachrichten");
    if (m.authorId === user.id) return t("Du: {text}", { text: preview(m.preview) });
    return `${c.kind === "group" ? `${c.members.find((x) => x.id === m.authorId)?.name ?? "?"}: ` : ""}${preview(m.preview)}`;
  };

  const searchable = (list?.length ?? 0) >= SEARCH_FROM;
  const term = searchable ? q.trim().toLocaleLowerCase() : "";
  const entries = [
    // Nie benutzt steht das Wörterbuch ganz unten.
    {
      at: last?.createdAt ?? -1,
      name: dictName,
      row: (
        <ChatItem
          key="assistant" to="/chat/assistant" name={dictName} at={last?.createdAt ?? null}
          avatar={<span className="avatar assistant chat-item-avatar" aria-hidden><IconDictionary size={24} /></span>}
          preview={!last ? t("Wörter nachschlagen") : last.role === "user" ? t("Du: {text}", { text: last.body }) : translateMessage(last.body)}
        />
      ),
    },
    ...(list ?? []).map((c) => ({
      at: c.lastMessage?.at ?? c.lastMessageAt,
      name: c.title,
      row: (
        <ChatItem
          key={c.id} to={`/chat/${c.id}`} name={c.title} at={c.lastMessage?.at ?? null} preview={lineOf(c)} unread={c.unread}
          avatar={<Avatar name={c.title} url={c.kind === "group" ? null : (c.members.find((m) => m.id !== user.id)?.avatarUrl ?? null)} size={48} />}
        />
      ),
    })),
  ]
    .filter((e) => !term || e.name.toLocaleLowerCase().includes(term))
    .sort((a, b) => b.at - a.at);

  return (
    <div className="stack chats">
      <PageHeader
        icon={<IconChats size={22} />}
        title={t("Chats")}
        actions={
          token && (
            <>
              <Link to="/usage/unknown" className="icon-btn chats-action" aria-label={t("Unbekannte Wörter aus deinen Chats")} title={t("Unbekannte Wörter aus deinen Chats")}>
                <IconVocab size={20} aria-hidden />
              </Link>
              <button type="button" className="icon-btn chats-action" aria-haspopup="dialog" aria-label={t("Neuer Chat")} title={t("Neuer Chat")} onClick={() => setCreating(true)}>
                <IconPlus size={20} aria-hidden />
              </button>
            </>
          )
        }
      />
      {creating && <NewChat onClose={() => setCreating(false)} />}
      {searchable && <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Chats durchsuchen …")} aria-label={t("Chats durchsuchen")} enterKeyHint="search" autoComplete="off" />}
      {error && <div className="muted small">{t("Offline – die Chat-Liste wird geladen, sobald du verbunden bist.")}</div>}

      <ResumeBar />
      <ul className="chat-items">{entries.map((e) => e.row)}</ul>
      {term && entries.length === 0 && <div className="muted small center">{t("Kein Chat mit diesem Namen.")}</div>}

      {token && list?.length === 0 && (
        <div className="chats-empty">
          <span className="muted">{t("Noch keine Chats.")}</span>
          <button type="button" className="primary" onClick={() => setCreating(true)}><IconPlus size={16} aria-hidden /> {t("Neuer Chat")}</button>
        </div>
      )}
      {!token && (
        <div className="card small">
          {tx("Chats mit Freunden brauchen ein {account}. Das Wörterbuch funktioniert auch ohne.", { account: <Link to="/profile">{t("Konto")}</Link> })}
        </div>
      )}
      <PushHint />
    </div>
  );
}

/** Neuer Chat: Suche steht fest, darunter „Neue Gruppe“, Freunde und gefundene Leute. */
function NewChat({ onClose }: { onClose: () => void }) {
  const { token } = useSession();
  const navigate = useNavigate();
  const [group, setGroup] = useState(false);
  const [friends, setFriends] = useState<PersonRef[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState("");
  const [q, setQ] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Auf Touch-Geräten soll die Tastatur erst nach Antippen aufgehen.
  const [fine] = useState(() => window.matchMedia("(pointer: fine)").matches);
  useEffect(() => {
    if (token) social.friends(token).then(setFriends).catch(() => setFriends([]));
  }, [token]);
  const found = usePeopleSearch(group ? "" : q);
  const { open, error: openError } = useOpenChat();
  if (!token) return null;
  const term = q.trim().toLocaleLowerCase();
  const matching = (friends ?? []).filter((f) => !term || f.name.toLocaleLowerCase().includes(term));
  // Nach den Freunden alle anderen, die Nachrichten erlauben.
  const others = group ? [] : (found ?? []).filter((p) => p.canMessage && !(friends ?? []).some((f) => f.id === p.id));
  const createGroup = async () => {
    try {
      const { id } = await chat.createGroup(token, title.trim(), [...picked]);
      navigate(`/chat/${id}`);
    } catch {
      setError(t("Gruppe konnte nicht erstellt werden."));
    }
  };
  const toggle = (id: string) => setPicked((p) => (p.has(id) ? new Set([...p].filter((x) => x !== id)) : new Set([...p, id])));
  const person = (f: PersonRef) => (
    <li key={f.id}>
      {group ? (
        <label className="new-chat-row">
          <input type="checkbox" checked={picked.has(f.id)} onChange={() => toggle(f.id)} />
          <Avatar name={f.name} url={f.avatarUrl} size={40} /> <span dir="auto">{f.name}</span>
        </label>
      ) : (
        <button type="button" className="new-chat-row" onClick={() => void open(f.id)}>
          <Avatar name={f.name} url={f.avatarUrl} size={40} /> <span dir="auto">{f.name}</span>
        </button>
      )}
    </li>
  );

  return (
    <Modal
      size="lg"
      label={group ? t("Neue Gruppe") : t("Neuer Chat")}
      className="quick-search new-chat"
      onClose={onClose}
      actions={group && <button type="button" className="icon-btn chats-action" onClick={() => (setGroup(false), setQ(""))} aria-label={t("Zurück")} title={t("Zurück")}><IconBack size={18} className="flip-rtl" aria-hidden /></button>}
      footer={group && (
        <button type="button" className="primary" disabled={!title.trim() || picked.size === 0} onClick={() => void createGroup()}>
          {t("Gruppe erstellen ({n})", { n: picked.size })}
        </button>
      )}
    >
      <div className="quick-search-bar">
        {group && <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("Name der Gruppe")} maxLength={80} aria-label={t("Name der Gruppe")} />}
        <input type="search" autoFocus={fine} value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Leute suchen …")} aria-label={t("Personen suchen")} enterKeyHint="search" autoComplete="off" />
      </div>
      <div className="ws-scroll">
        {(error ?? openError) && <div className="error small" role="alert">{error ?? openError}</div>}
        <ul className="new-chat-list">
          {!group && !term && (
            <li>
              <button type="button" className="new-chat-row" onClick={() => setGroup(true)}>
                <span className="avatar assistant new-chat-icon" aria-hidden><IconGroup size={20} /></span> <span>{t("Neue Gruppe")}</span>
              </button>
            </li>
          )}
          {matching.map(person)}
          {others.map(person)}
        </ul>
        {!group && found && matching.length + others.length === 0 && <div className="muted small">{t("Niemand gefunden, der Nachrichten annimmt.")}</div>}
        {friends?.length === 0 && !term && (
          <div className="muted small">
            {t("Du hast noch keine Freunde.")} <Link to="/community?tab=freunde">{t("Freunde finden")}</Link>
          </div>
        )}
      </div>
    </Modal>
  );
}
