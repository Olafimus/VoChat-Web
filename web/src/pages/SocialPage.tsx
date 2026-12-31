import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { social, type FeedItem, type PersonRef } from "../api/client";
import { useSession } from "../session";
import { t, translateMessage } from "../lib/i18n";
import { useOpenChat, usePeopleSearch } from "../lib/people";
import { Avatar } from "../components/Avatar";
import { Empty } from "../components/ui";
import { IconAddFriend, IconChats } from "../components/icons";

/** Leute: Suche, offene Anfragen, Freunde und Neues von ihnen – alles untereinander auf einer Seite. */
export function SocialPage() {
  const { token } = useSession();
  const [q, setQ] = useState("");
  const [friends, setFriends] = useState<PersonRef[] | null>(null);
  const [requests, setRequests] = useState<{ friends: PersonRef[]; follows: PersonRef[] } | null>(null);
  const chat = useOpenChat();
  const load = useCallback(() => {
    if (!token) return;
    social.friends(token).then(setFriends).catch(() => setFriends([]));
    social.requests(token).then(setRequests).catch(() => setRequests(null));
  }, [token]);
  useEffect(load, [load]);

  if (!token) return <Empty>{t("Für Freunde und Follower brauchst du ein Konto (Profil → Konto).")}</Empty>;
  const answer = (done: Promise<unknown>) => void done.catch(() => undefined).then(load);
  const message = (p: PersonRef) => p.canMessage && (
    <button type="button" className="icon-btn" onClick={() => void chat.open(p.id)} aria-label={t("{name} schreiben", { name: p.name })} title={t("Nachricht")}>
      <IconChats size={19} aria-hidden />
    </button>
  );

  return (
    <div className="stack">
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Leute suchen …")} aria-label={t("Personen suchen")} />
      {chat.error && <div className="warn-box small" role="alert">{chat.error}</div>}
      {q.trim().length >= 2 ? <Results q={q} token={token} friends={friends ?? []} message={message} /> : (
        <>
          {requests && requests.friends.length + requests.follows.length > 0 && (
            <section className="stack">
              <h2>{t("Anfragen")}</h2>
              <ul className="list">
                {requests.friends.map((p) => (
                  <PersonRow key={`f-${p.id}`} p={p} note={t("möchte mit dir befreundet sein")}>
                    <button className="small-btn primary" onClick={() => answer(social.friendRespond(token, p.id, "accept"))}>{t("Annehmen")}</button>
                    <button className="small-btn" onClick={() => answer(social.friendRespond(token, p.id, "decline"))}>{t("Ablehnen")}</button>
                  </PersonRow>
                ))}
                {requests.follows.map((p) => (
                  <PersonRow key={`o-${p.id}`} p={p} note={t("möchte dir folgen")}>
                    <button className="small-btn primary" onClick={() => answer(social.followRespond(token, p.id, "accept"))}>{t("Zulassen")}</button>
                    <button className="small-btn" onClick={() => answer(social.followRespond(token, p.id, "decline"))}>{t("Ablehnen")}</button>
                  </PersonRow>
                ))}
              </ul>
            </section>
          )}
          <section className="stack">
            <h2>{t("Freunde")}</h2>
            {friends === null && <div className="muted">{t("Lade …")}</div>}
            {friends?.length === 0 && <div className="card small muted">{t("Noch keine Freunde. Suche oben nach Leuten und sende eine Anfrage.")}</div>}
            {friends && friends.length > 0 && <ul className="list">{friends.map((p) => <PersonRow key={p.id} p={p}>{message(p)}</PersonRow>)}</ul>}
          </section>
          <Feed token={token} />
        </>
      )}
    </div>
  );
}

/** Name führt zum Profil (dort: folgen, Freundschaft beenden); rechts stehen die Knöpfe immer an derselben Stelle. */
function PersonRow({ p, note, children }: { p: PersonRef; note?: string; children?: ReactNode }) {
  return (
    <li className="card row-card person-card">
      <Avatar name={p.name} url={p.avatarUrl} />
      <div className="person-text">
        <Link to={`/users/${p.id}`} className="person-name">{p.name}</Link>
        {(note || p.isPrivate) && <span className="muted small">{note ?? t("privates Profil")}</span>}
      </div>
      <div className="person-actions">{children}</div>
    </li>
  );
}

function Results({ q, token, friends, message }: { q: string; token: string; friends: PersonRef[]; message: (p: PersonRef) => ReactNode }) {
  const results = usePeopleSearch(q);
  const [asked, setAsked] = useState<Record<string, string>>({});
  if (results === null) return <div className="muted">{t("Lade …")}</div>;
  if (results.length === 0) return <Empty>{t("Niemand gefunden. Nur öffentliche Profile sind sichtbar.")}</Empty>;
  const befriend = async (p: PersonRef) => {
    const r = await social.befriend(token, p.id).catch(() => null);
    if (r) setAsked((s) => ({ ...s, [p.id]: r.state }));
  };
  return (
    <ul className="list">
      {results.map((p) => {
        const state = asked[p.id] ?? (friends.some((f) => f.id === p.id) ? "accepted" : null);
        return (
          <PersonRow key={p.id} p={p} note={state === "accepted" ? t("Freund") : state ? t("Anfrage gesendet") : undefined}>
            {!state && (
              <button type="button" className="icon-btn" onClick={() => void befriend(p)} aria-label={t("{name} als Freund hinzufügen", { name: p.name })} title={t("Freundschaftsanfrage")}>
                <IconAddFriend size={19} aria-hidden />
              </button>
            )}
            {message(p)}
          </PersonRow>
        );
      })}
    </ul>
  );
}

function Feed({ token }: { token: string }) {
  const [items, setItems] = useState<FeedItem[] | null>(null);
  useEffect(() => {
    social.feed(token).then(setItems).catch(() => setItems([]));
  }, [token]);
  if (items === null) return null;
  return (
    <section className="stack">
      <h2>{t("Neues von deinen Leuten")}</h2>
      {items.length === 0 && <div className="card small muted">{t("Noch nichts Neues. Folge Leuten oder füge Freunde hinzu.")}</div>}
      <ul className="list">
        {items.map((i, idx) => (
          <li key={`${i.type}-${idx}-${i.at}`} className="card row-card">
            <div className="row">
              <Link to={`/users/${i.userId}`} className="person-name">{i.userName}</Link>
              <span className="muted small">{i.type === "collection" ? t("hat geteilt") : t("hat etwas beigetragen")}</span>
            </div>
            <div><b>{i.title}</b> <span className="muted small">{i.type === "collection" ? translateMessage(i.detail) : i.detail}</span></div>
          </li>
        ))}
      </ul>
    </section>
  );
}
