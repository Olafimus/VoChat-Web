import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { chat, social, type PersonRef } from "../api/client";
import { useSession } from "../session";
import { num, t, tx, uiLocale } from "../lib/i18n";
import { useOpenChat, usePeopleSearch } from "../lib/people";
import { useConversations } from "../lib/useChats";
import { chatPreview as preview } from "../lib/chatPreview";
import { Avatar } from "../components/Avatar";
import { PageHeader } from "../components/PageHeader";
import { PushHint } from "../components/PushSettings";
import { IconChats, IconGroup, IconPlus } from "../components/icons";
import { IconClose, IconDictionary } from "../components/icons";

const when = (at: number) => {
  const d = new Date(at);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString(uiLocale(), { hour: "2-digit", minute: "2-digit" });
  if (Date.now() - at < 6 * 86_400_000) return d.toLocaleDateString(uiLocale(), { weekday: "short" });
  return d.toLocaleDateString(uiLocale(), { day: "2-digit", month: "2-digit" });
};

/** Chats: Wörterbuch-Assistent (lokal) und Unterhaltungen mit Freunden und Gruppen. */
export function ChatsPage() {
  const { token, user } = useSession();
  const { list, error } = useConversations(token);
  const [creating, setCreating] = useState<"dm" | "group" | null>(null);

  return (
    <div className="stack chats">
      <PageHeader
        icon={<IconChats size={22} />}
        title={t("Chats")}
        subtitle={t("Mit anderen schreiben, korrigieren, Wörter sammeln")}
        actions={
          token && (
            <>
              <button className="small-btn" onClick={() => setCreating(creating === "dm" ? null : "dm")}><IconPlus size={15} aria-hidden /> {t("Chat")}</button>
              <button className="small-btn" onClick={() => setCreating(creating === "group" ? null : "group")}><IconGroup size={15} aria-hidden /> {t("Gruppe")}</button>
            </>
          )
        }
      />
      <PushHint />
      {creating && <NewChat kind={creating} onClose={() => setCreating(null)} />}

      <ul className="conv-list card">
        <li>
          <Link to="/chat/assistant" className="conv-item">
            <span className="avatar assistant" aria-hidden><IconDictionary size={22} /></span>
            <span className="conv-main">
              <b>{t("Wörterbuch-Assistent")}</b>
              <span className="muted small">{t("Nachschlagen, Texte auswerten, eigene Sätze korrigieren")}</span>
            </span>
          </Link>
        </li>
        {list?.map((c) => {
          const other = c.members.find((m) => m.id !== user.id);
          const mineLast = c.lastMessage?.authorId === user.id;
          return (
            <li key={c.id}>
              <Link to={`/chat/${c.id}`} className={`conv-item ${c.unread ? "unread" : ""}`}>
                <Avatar name={c.title} url={c.kind === "group" ? null : (other?.avatarUrl ?? null)} size={44} />
                <span className="conv-main">
                  <span className="row conv-top">
                    <b className="conv-name">{c.title}</b>
                    <span className="spacer" />
                    {c.lastMessage && <span className="muted small">{when(c.lastMessage.at)}</span>}
                  </span>
                  <span className="row conv-top">
                    <span className="conv-preview muted small">
                      {c.lastMessage
                        ? mineLast
                          ? t("Du: {text}", { text: preview(c.lastMessage.preview) })
                          : `${c.kind === "group" ? `${c.members.find((m) => m.id === c.lastMessage!.authorId)?.name ?? "?"}: ` : ""}${preview(c.lastMessage.preview)}`
                        : t("Noch keine Nachrichten")}
                    </span>
                    <span className="spacer" />
                    {c.unread > 0 && <span className="unread-badge" aria-label={t("{n} ungelesen", { n: c.unread })}>{c.unread > 99 ? `${num(99)}+` : num(c.unread)}</span>}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {!token && (
        <div className="card small">
          {tx("Chats mit Freunden brauchen ein {account}. Der Wörterbuch-Assistent funktioniert auch ohne.", { account: <Link to="/profile">{t("Konto")}</Link> })}
        </div>
      )}
      {error && <div className="muted small">{t("Offline – die Chat-Liste wird geladen, sobald du verbunden bist.")}</div>}
      {list?.length === 0 && token && <div className="muted small">{t("Noch keine Chats. Starte einen über „+ Chat“.")}</div>}
    </div>
  );
}

function NewChat({ kind, onClose }: { kind: "dm" | "group"; onClose: () => void }) {
  const { token } = useSession();
  const navigate = useNavigate();
  const [friends, setFriends] = useState<PersonRef[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (token) social.friends(token).then(setFriends).catch(() => setFriends([]));
  }, [token]);
  const [q, setQ] = useState("");
  const found = usePeopleSearch(kind === "dm" ? q : "");
  const { open, error: openError } = useOpenChat();
  if (!token) return null;
  const term = q.trim().toLocaleLowerCase();
  const matching = (friends ?? []).filter((f) => kind === "group" || !term || f.name.toLocaleLowerCase().includes(term));
  // Nach den Freunden alle anderen, die Nachrichten erlauben.
  const people = [...matching, ...(found ?? []).filter((p) => p.canMessage && !matching.some((f) => f.id === p.id))];
  const createGroup = async () => {
    try {
      const { id } = await chat.createGroup(token, title.trim(), [...picked]);
      navigate(`/chat/${id}`);
    } catch {
      setError(t("Gruppe konnte nicht erstellt werden."));
    }
  };
  return (
    <div className="card stack">
      <div className="row">
        <b>{kind === "dm" ? t("Chat mit …") : t("Neue Gruppe")}</b>
        <span className="spacer" />
        <button className="link small" onClick={onClose} aria-label={t("Schließen")}><IconClose size={16} /></button>
      </div>
      {kind === "group" && <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t("Name der Gruppe")} maxLength={80} aria-label={t("Name der Gruppe")} />}
      {kind === "dm" && <input type="search" autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Leute suchen …")} aria-label={t("Personen suchen")} />}
      {found && people.length === 0 && <div className="muted small">{t("Niemand gefunden, der Nachrichten annimmt.")}</div>}
      {friends?.length === 0 && !term && (
        <div className="muted small">
          {t("Du hast noch keine Freunde.")} <Link to="/community?tab=freunde">{t("Freunde finden")}</Link>
        </div>
      )}
      <ul className="list compact">
        {people.map((f) =>
          kind === "dm" ? (
            <li key={f.id}>
              <button className="person-row" onClick={() => void open(f.id)}>
                <Avatar name={f.name} url={f.avatarUrl} size={32} /> {f.name}
              </button>
            </li>
          ) : (
            <li key={f.id}>
              <label className="inline">
                <input
                  type="checkbox"
                  checked={picked.has(f.id)}
                  onChange={() => setPicked((p) => (p.has(f.id) ? new Set([...p].filter((x) => x !== f.id)) : new Set([...p, f.id])))}
                />
                <Avatar name={f.name} url={f.avatarUrl} size={28} /> {f.name}
              </label>
            </li>
          ),
        )}
      </ul>
      {kind === "group" && (
        <button className="primary" disabled={!title.trim() || picked.size === 0} onClick={() => void createGroup()}>
          {t("Gruppe erstellen ({n})", { n: picked.size })}
        </button>
      )}
      {(error ?? openError) && <div className="error small">{error ?? openError}</div>}
    </div>
  );
}
