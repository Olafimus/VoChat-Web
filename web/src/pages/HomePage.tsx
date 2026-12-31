import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { type ChallengeDetail, type ChallengeSummary, type LangCode } from "@vochat/shared";
import { challenges, notifications, social, type NotificationView } from "../api/client";
import { useSession } from "../session";
import { useActiveLang } from "../lib/lang";
import { langName, num, t, tn, translateMessage, tx, uiLocale } from "../lib/i18n";
import { prefs } from "../lib/prefs";
import { useAppNews } from "../lib/appNews";
import { applyUpdate, usePacks } from "../lib/dict";
import type { CardRow } from "../local/collections";
import { LangCard, useLangPlans } from "../components/LangCard";
import { Empty } from "../components/ui";
import { useConversations } from "../lib/useChats";
import { InstallApp } from "../components/PwaBanner";
import { useGoals } from "../lib/goals";
import { GoalCard } from "./GoalsPage";
import { IconBell, IconCards, IconChats, IconCheck, IconEdit, IconScan, IconStats, IconStreak, IconTarget, IconTrophy } from "../components/icons";

const SEEN_KEY = "vochat.notificationsSeen";
const daysLeft = (end: number) => Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60_000);
  if (m < 60) return t("vor {n} Min.", { n: Math.max(1, m) });
  if (m < 24 * 60) return t("vor {n} Std.", { n: Math.round(m / 60) });
  return tn(Math.round(m / 1440), "vor {n} Tagen", "vor {n} Tagen");
};

/** Startseite: heutige Lernblöcke, offene Challenges und Neuigkeiten auf einen Blick. */
export function HomePage() {
  const { collections, user, token } = useSession();
  const [, , learning] = useActiveLang();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];

  const perLang = useLangPlans(learning);
  const streak = Math.max(0, ...perLang.map((p) => p.stats.streakDays));
  const todayCount = perLang.reduce((n, p) => n + p.stats.today.reviews, 0);

  return (
    <div className="stack home">
      <section className="hero">
        <div className="hero-text">
          <span className="eyebrow">{new Date().toLocaleDateString(uiLocale(), { weekday: "long", day: "numeric", month: "long" })}</span>
          <h1>
            {user.name ? t("Hallo, {name}", { name: user.name }) : t("Hallo")}<span className="hero-dot">.</span>
          </h1>
          <div className="hero-chips">
            <span className={`streak-chip ${streak > 0 ? "on" : ""}`}>
              <IconStreak size={16} /> {streak > 0 ? tn(streak, "{n} Tag Serie", "{n} Tage Serie") : t("Starte heute eine Serie")}
            </span>
            {todayCount > 0 && (
              <span className="soft-chip">
                <IconCheck size={15} aria-hidden /> {tn(todayCount, "heute {n} Antworten", "heute {n} Antworten")}
              </span>
            )}
          </div>
        </div>
        <div className="quick">
          <Link to="/scan" className="quick-tile">
            <span className="qt-icon qt-coral"><IconScan size={20} /></span>
            {t("Foto scannen")}
          </Link>
          <Link to="/chat" className="quick-tile">
            <span className="qt-icon qt-violet"><IconChats size={20} /></span>
            {t("Chats")}
          </Link>
          <Link to="/stats" className="quick-tile">
            <span className="qt-icon qt-lime"><IconStats size={20} /></span>
            {t("Statistik")}
          </Link>
          <InstallApp compact />
        </div>
      </section>

      <section className="stack">
        <h2 className="section-title"><IconCards size={20} aria-hidden /> {t("Heute lernen")}</h2>
        {perLang.length === 0 && (
          <Empty>
            <div className="stack">
              <span>{t("Wähle eine Sprache, die du lernen willst – in wenigen Schritten richten wir dir einen passenden Einstieg ein.")}</span>
              <Link to="/welcome" className="button primary">{t("Einrichtung starten")}</Link>
            </div>
          </Empty>
        )}
        <div className="home-grid">
          {perLang.map((p) => <LangCard key={p.lang} data={p} />)}
        </div>
      </section>

      <GoalsSection />

      {(() => {
        const n = cards.filter((c) => !c.deleted && c.pendingUpdate).length;
        return n > 0 ? (
          <Link to="/vocab" className="card notice-link">
            <span className="qt-icon qt-coral"><IconEdit size={18} /></span>
            <span>
              {tx(n === 1 ? "{words} in deiner Sammlung wurde im Wörterbuch korrigiert – ansehen und entscheiden" : "{words} in deiner Sammlung wurden im Wörterbuch korrigiert – ansehen und entscheiden", { words: <b>{tn(n, "{n} Wort", "{n} Wörter")}</b> })}
            </span>
          </Link>
        ) : null;
      })()}

      {token && <ChatSection token={token} />}

      {!token && <NewsSection news={[]} seen={0} />}
      {token ? <SocialSection token={token} /> : (
        <section className="card small">
          {tx("Mit einem {account} kannst du Challenges mit Freunden spielen, Fortschritt synchronisieren und Neuigkeiten sehen.", { account: <Link to="/profile">{t("Konto")}</Link> })}
        </section>
      )}
    </div>
  );
}

function ChatSection({ token }: { token: string }) {
  const { user } = useSession();
  const { list } = useConversations(token);
  const unread = (list ?? []).filter((c) => c.unread > 0);
  if (!list) return null;
  return (
    <section className="stack">
      <div className="row">
        <h2 className="section-title"><IconChats size={20} aria-hidden /> {t("Nachrichten")} {unread.length > 0 && <span className="badge">{t("{n} neu", { n: unread.reduce((n, c) => n + c.unread, 0) })}</span>}</h2>
        <span className="spacer" />
        <Link to="/chat" className="small">{t("alle Chats")}</Link>
      </div>
      {unread.length === 0 ? (
        <div className="card small muted">{t("Keine ungelesenen Nachrichten.")}</div>
      ) : (
        <ul className="conv-list card">
          {unread.slice(0, 4).map((c) => (
            <li key={c.id}>
              <Link to={`/chat/${c.id}`} className="conv-item unread">
                <span className="conv-main">
                  <span className="row conv-top">
                    <b className="conv-name">{c.title}</b>
                    <span className="spacer" />
                    <span className="unread-badge">{num(c.unread)}</span>
                  </span>
                  <span className="conv-preview muted small">
                    {c.lastMessage?.authorId === user.id ? `${t("Du:")} ` : ""}
                    {c.lastMessage?.preview}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function SocialSection({ token }: { token: string }) {
  const navigate = useNavigate();
  const [list, setList] = useState<ChallengeSummary[] | null>(null);
  const [details, setDetails] = useState<Record<string, ChallengeDetail>>({});
  const [news, setNews] = useState<NotificationView[] | null>(null);
  const [seen] = useState(() => Number(prefs.get(SEEN_KEY) ?? 0));
  const [error, setError] = useState(false);

  const load = () => {
    challenges
      .list(token)
      .then(async (l) => {
        const now = Date.now();
        const open = l.filter((c) => c.endsAt > now && c.myStatus !== "declined");
        setList(open);
        const active = open.filter((c) => c.myStatus === "accepted").slice(0, 4);
        const ds = await Promise.all(active.map((c) => challenges.get(token, c.id).catch(() => null)));
        setDetails(Object.fromEntries(ds.filter((d): d is ChallengeDetail => !!d).map((d) => [d.id, d])));
      })
      .catch(() => setError(true));
    notifications.list(token).then(setNews).catch(() => setError(true));
  };
  useEffect(load, [token]);
  // Beim Verlassen gelten Neuigkeiten als gesehen.
  useEffect(() => () => prefs.set(SEEN_KEY, String(Date.now())), []);

  const openTarget = (n: NotificationView) => {
    if (!n.target) return;
    const [type, id] = n.target.split(/:(.*)/s);
    if (type === "challenge") navigate(`/community?challenge=${encodeURIComponent(id)}`);
    else if (type === "user") navigate(`/users/${id}`);
    else navigate("/community?tab=mitmachen");
  };
  const respond = async (id: string, action: "accept" | "decline") => {
    await challenges.act(token, id, action).catch(() => undefined);
    load();
  };
  const friend = async (userId: string, accept: boolean) => {
    await social.friendRespond(token, userId, accept ? "accept" : "decline").catch(() => undefined);
    load();
  };

  const invites = list?.filter((c) => c.myStatus === "invited") ?? [];
  const active = list?.filter((c) => c.myStatus === "accepted") ?? [];

  return (
    <>
      <section className="stack">
        <div className="row">
          <h2 className="section-title"><IconTrophy size={20} aria-hidden /> {t("Challenges")}</h2>
          <span className="spacer" />
          <Link to="/community" className="small">{t("alle")}</Link>
        </div>
        {error && <div className="muted small">{t("Offline – Challenges und Neuigkeiten erscheinen, sobald du verbunden bist.")}</div>}
        {list && invites.length + active.length === 0 && (
          <div className="card small">
            {tx("Gerade keine laufende Challenge. {join} oder einem Freund ein Arbeitsbuch schicken.", { join: <Link to="/community">{t("Wochen-Challenge mitmachen")}</Link> })}
          </div>
        )}
        <div className="home-grid">
          {invites.map((c) => (
            <div key={c.id} className="card stack">
              <div><b>{c.title}</b> <span className="badge subtle">{t("Einladung")}</span></div>
              <div className="muted small">{t("von {name}", { name: c.creatorName ?? "?" })} · {tn(c.itemCount, "{n} Wort", "{n} Wörter")} · {tn(daysLeft(c.endsAt), "{n} Tag", "{n} Tage")}</div>
              <div className="row">
                <button className="primary small-btn" onClick={() => respond(c.id, "accept")}>{t("Annehmen")}</button>
                <button className="small-btn" onClick={() => respond(c.id, "decline")}>{t("Ablehnen")}</button>
              </div>
            </div>
          ))}
          {active.map((c) => {
            const d = details[c.id];
            const rank = d ? d.leaderboard.findIndex((e) => e.isMe) + 1 : 0;
            const me = d?.leaderboard.find((e) => e.isMe);
            return (
              <button key={c.id} className="card stack challenge-tile" onClick={() => navigate(`/community?challenge=${encodeURIComponent(c.id)}`)}>
                <b>{c.title}</b>
                <span className="muted small">
                  {langName(c.lang)} · {tn(daysLeft(c.endsAt), "noch {n} Tag", "noch {n} Tage")}
                </span>
                {d && me && (
                  <span className="small">
                    {tx("Platz {rank} von {total}", { rank: <b>{num(rank)}</b>, total: num(d.leaderboard.length) })} · {t("{known}/{total} Wörter", { known: me.known, total: c.itemCount })} · {tn(me.points, "{n} Punkt", "{n} Punkte")}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <NewsSection
        news={news ?? []}
        seen={seen}
        onOpen={openTarget}
        actions={(n) => n.kind === "friend_request" && n.actor && (
          <span className="row">
            <button className="small-btn primary" onClick={() => friend(n.actor!.id, true)}>{t("Annehmen")}</button>
            <button className="small-btn" onClick={() => friend(n.actor!.id, false)}>{t("Ablehnen")}</button>
          </span>
        )}
      />
    </>
  );
}

/** Neuigkeiten: Neues in der App und in den geladenen Sprachen, dazu Meldungen aus der Community. */
function NewsSection({ news, seen, onOpen, actions }: { news: NotificationView[]; seen: number; onOpen?: (n: NotificationView) => void; actions?: (n: NotificationView) => ReactNode }) {
  const { user } = useSession();
  const [, setLang, learning] = useActiveLang();
  const app = useAppNews(learning as LangCode[]);
  const packs = usePacks();
  const updates = Object.values(packs.metas).filter((m) => m.native === user.nativeLang && m.update && !packs.busy[`${m.lang}:${m.native}`]);
  const unread = news.filter((n) => n.at > seen).length + app.filter((n) => n.unread).length + updates.length;
  const empty = news.length + app.length + updates.length === 0;
  const community = (list: NotificationView[]) =>
    list.map((n, i) => (
      <li key={`${n.kind}-${n.at}-${i}`} className={n.at > seen ? "unread" : ""}>
        <button className="link news-item" onClick={() => onOpen?.(n)}>
          {n.actor && <b>{n.actor.name} </b>}
          {translateMessage(n.text)}
          <span className="muted small"> · {ago(n.at)}</span>
        </button>
        {actions?.(n)}
      </li>
    ));
  return (
    <section className="stack">
      <h2 className="section-title">
        <IconBell size={20} aria-hidden /> {t("Neuigkeiten")} {unread > 0 && <span className="badge">{t("{n} neu", { n: unread })}</span>}
      </h2>
      {empty ? <div className="card small muted">{t("Noch nichts Neues.")}</div> : (
        <ul className="card news-list">
          {updates.map((m) => (
            <li key={`pack-${m.lang}`} className="unread">
              <span className="news-item">{t("Neue Wörter und Inhalte für {lang} zum Herunterladen", { lang: langName(m.lang) })}</span>
              <button className="small-btn primary" onClick={() => void applyUpdate(m.lang, m.native)}>{t("Aktualisieren")}</button>
            </li>
          ))}
          {community(news.filter((n) => n.at > seen).slice(0, 8))}
          {app.map((n) => (
            <li key={n.id} className={n.unread ? "unread" : ""}>
              <Link className="news-item" to={n.to} onClick={() => n.lang && setLang(n.lang)}>{n.text}</Link>
            </li>
          ))}
          {community(news.filter((n) => n.at <= seen).slice(0, 8))}
        </ul>
      )}
    </section>
  );
}

/** Aktive Ziele mit Stand – die nächsten Fristen zuerst. Mit `lang` nur die Ziele dieser Sprache. */
export function GoalsSection({ lang }: { lang?: LangCode }) {
  const goals = useGoals().active;
  const active = lang ? goals.filter((v) => v.goal.lang === lang) : goals;
  return (
    <section className="stack">
      <div className="row">
        <h2 className="section-title"><IconTarget size={20} aria-hidden /> {t("Deine Ziele")}</h2>
        <span className="spacer" />
        <Link to="/goals" className="small">{active.length ? t("Alle Ziele") : t("Ziel setzen")}</Link>
      </div>
      {active.length === 0 ? (
        <Link to="/goals" className="card notice-link">
          <span className="qt-icon qt-lime"><IconTarget size={18} /></span>
          <span>{tx("Setz dir ein Ziel – z. B. {example} oder eine Sammlung bis zum Urlaub. Vorlagen von leicht bis ambitioniert.", { example: <b>{t("50 neue Wörter in 30 Tagen")}</b> })}</span>
        </Link>
      ) : (
        <div className="home-grid">
          {active.slice(0, 3).map((v) => (
            <Link key={v.goal.id} to="/goals" className="goal-link">
              <GoalCard view={v} compact />
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
