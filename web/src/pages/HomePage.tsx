import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import type { ChallengeDetail, ChallengeSummary, LangCode } from "@vochat/shared";
import { challenges } from "../api/client";
import { useSession } from "../session";
import { useActiveLang } from "../lib/lang";
import { langName, num, t, tn, tx, uiLocale } from "../lib/i18n";
import { useNav } from "../lib/nav";
import type { CardRow } from "../local/collections";
import { LangCard, useLangPlans } from "../components/LangCard";
import { Empty } from "../components/ui";
import { NewsList, useNews, type NewsKinds } from "../components/NotificationBell";
import { UnreadChats } from "../components/UnreadChats";
import { useConversations } from "../lib/useChats";
import { InstallApp } from "../components/PwaBanner";
import { useGoals } from "../lib/goals";
import { GoalCard } from "./GoalsPage";
import { useLearnSessions } from "../lib/history";
import { ResumeBar } from "../components/ResumeBar";
import { SessionLine } from "../components/SessionRow";
import { IconBell, IconCards, IconChats, IconCheck, IconClock, IconEdit, IconScan, IconStats, IconStreak, IconTarget, IconTrophy } from "../components/icons";

const daysLeft = (end: number) => Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));

/** Startseite: heutige Lernblöcke, offene Challenges und Neuigkeiten auf einen Blick. */
export function HomePage() {
  const { collections, user, token } = useSession();
  const [, , learning] = useActiveLang();
  const nav = useNav();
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
        <ResumeBar />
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

      <HistorySection />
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

      {token && !(nav.bell && nav.bellChats) && <ChatSection token={token} />}
      <NewsSection kinds={{ community: !(nav.bell && nav.bellCommunity), app: !(nav.bell && nav.bellApp) }} />
      {token ? <SocialSection token={token} /> : (
        <section className="card small">
          {tx("Mit einem {account} kannst du Challenges mit Freunden spielen, Fortschritt synchronisieren und Neuigkeiten sehen.", { account: <Link to="/profile">{t("Konto")}</Link> })}
        </section>
      )}
    </div>
  );
}

/** Die letzten Lernrunden, mit Weg zum ganzen Verlauf. */
function HistorySection() {
  const sessions = useLearnSessions();
  if (sessions.length === 0) return null;
  return (
    <section className="stack">
      <div className="row">
        <h2 className="section-title"><IconClock size={20} aria-hidden /> {t("Zuletzt gelernt")}</h2>
        <span className="spacer" />
        <Link to="/history" className="small">{t("Verlauf")}</Link>
      </div>
      <ul className="hist-list">
        {sessions.slice(0, 3).map((s) => <li key={s.id}><Link to="/history" state={{ open: s.id }} className="hist-row"><SessionLine session={s} withDay /></Link></li>)}
      </ul>
    </section>
  );
}

function ChatSection({ token }: { token: string }) {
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
        <UnreadChats list={unread.slice(0, 4)} />
      )}
    </section>
  );
}

function SocialSection({ token }: { token: string }) {
  const navigate = useNavigate();
  const [list, setList] = useState<ChallengeSummary[] | null>(null);
  const [details, setDetails] = useState<Record<string, ChallengeDetail>>({});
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
  };
  useEffect(load, [token]);
  const respond = async (id: string, action: "accept" | "decline") => {
    await challenges.act(token, id, action).catch(() => undefined);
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
          <Link to="/community?tab=challenges" className="small">{t("alle")}</Link>
        </div>
        {error && <div className="muted small">{t("Offline – Challenges und Neuigkeiten erscheinen, sobald du verbunden bist.")}</div>}
        {list && invites.length + active.length === 0 && (
          <div className="card small">
            {tx("Gerade keine laufende Challenge. {join} oder einem Freund ein Arbeitsbuch schicken.", { join: <Link to="/community?tab=challenges">{t("Wochen-Challenge mitmachen")}</Link> })}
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
    </>
  );
}

/** Neuigkeiten auf der Startseite: nur, was nicht schon die Glocke meldet (Profil → Navigation). */
function NewsSection({ kinds }: { kinds: NewsKinds }) {
  const news = useNews(kinds);
  const seen = useRef(news.markSeen);
  seen.current = news.markSeen;
  // Beim Verlassen gelten Neuigkeiten als gesehen.
  useEffect(() => () => seen.current(), []);
  if (!kinds.community && !kinds.app) return null;
  return (
    <section className="stack">
      <h2 className="section-title">
        <IconBell size={20} aria-hidden /> {t("Neuigkeiten")} {news.unread > 0 && <span className="badge">{t("{n} neu", { n: news.unread })}</span>}
      </h2>
      {news.list.length + news.app.length + news.updates.length === 0 ? <div className="card small muted">{t("Noch nichts Neues.")}</div> : <NewsList news={news} />}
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
