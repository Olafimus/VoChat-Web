import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { GLYPH_LANGS, buildPlan, computeStats, hasGlyphLearning, needsIntro, type ChallengeDetail, type ChallengeSummary, type Cefr, type LangCode } from "@vochat/shared";
import { challenges, notifications, social, type NotificationView } from "../api/client";
import { useSession } from "../session";
import { useActiveLang } from "../lib/lang";
import { langName, num, t, tn, translateMessage, tx, uiLocale } from "../lib/i18n";
import { prefs } from "../lib/prefs";
import { useAppNews } from "../lib/appNews";
import { applyUpdate, usePacks } from "../lib/dict";
import type { CardRow, ReviewRow } from "../local/collections";
import { plannerSettings, startOfToday, toPlannerCard, toStatsCard, toStatsReview, useLearningSettings } from "../lib/learning";
import { Empty } from "../components/ui";
import { useConversations } from "../lib/useChats";
import { InstallApp } from "../components/PwaBanner";
import { useGoals } from "../lib/goals";
import { GoalCard } from "./GoalsPage";
import { IconBell, IconCards, IconChats, IconCheck, IconDone, IconEdit, IconPlay, IconScan, IconStats, IconStreak, IconTarget, IconTimer, IconTrophy } from "../components/icons";

const SEEN_KEY = "vochat.notificationsSeen";
const daysLeft = (end: number) => Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60_000);
  if (m < 60) return t("vor {n} Min.", { n: Math.max(1, m) });
  if (m < 24 * 60) return t("vor {n} Std.", { n: Math.round(m / 60) });
  return tn(Math.round(m / 1440), "vor {n} Tagen", "vor {n} Tagen");
};
/** Sprachen mit Grammatik-Lektionen. */
const GRAMMAR_LESSONS: LangCode[] = ["de", "ja", "fa"];

/** Startseite: heutige Lernblöcke, offene Challenges und Neuigkeiten auf einen Blick. */
export function HomePage() {
  const { collections, user, token } = useSession();
  const [focus, setLang, learning] = useActiveLang();
  const multi = learning.length > 1;
  const settings = useLearningSettings();
  const navigate = useNavigate();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const reviews = (useLiveQuery(() => collections.reviews).data ?? []) as ReviewRow[];

  const perLang = useMemo(() => {
    const now = Date.now();
    const today = startOfToday(now);
    return learning.map((lang) => {
      const langCards = cards.filter((c) => !c.deleted && c.lang === lang);
      const ids = new Set(langCards.map((c) => c.id));
      const langReviews = reviews.filter((r) => !r.deleted && ids.has(r.cardId));
      const targetCefr = (user.learnLangs.find((l) => l.lang === lang)?.targetCefr ?? null) as Cefr | null;
      const plan = buildPlan(langCards.map(toPlannerCard), langReviews, plannerSettings(settings, { targetCefr }), now, today);
      const stats = computeStats(langCards.map(toStatsCard), langReviews.map(toStatsReview), now, today);
      return { lang: lang as LangCode, plan, stats, total: langCards.length, unmet: langCards.filter(needsIntro).length };
    });
  }, [cards, reviews, learning, settings, user.learnLangs]);

  const streak = Math.max(0, ...perLang.map((p) => p.stats.streakDays));
  const todayCount = perLang.reduce((n, p) => n + p.stats.today.reviews, 0);
  /** `choose`: nichts fällig – erst fragen, womit es weitergehen soll. */
  const start = (lang: LangCode, choose = false) => {
    setLang(lang);
    navigate("/learn", { state: { choose } });
  };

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
          {perLang.map(({ lang, plan, total, stats, unmet }) => {
            const reviewsDue = plan.due + plan.relearn;
            const nothing = reviewsDue + plan.newAllowed === 0;
            const done = stats.today.reviews;
            const goal = done + reviewsDue + plan.newAllowed;
            const isFocus = lang === focus;
            return (
              <div
                key={lang}
                // Die ganze Karte ist Klickfläche; Tastatur und Vorlesehilfen nutzen den Knopf darin.
                onClick={(e) => { if (total > 0 && !(e.target as HTMLElement).closest("a, button")) start(lang, nothing); }}
                className={`card block-card ${total > 0 ? "clickable" : ""} ${multi && isFocus ? "focus" : ""}`}
              >
                <ProgressRing value={total === 0 ? 0 : goal ? done / goal : 1} label={total === 0 ? t("neu") : nothing ? t("fertig") : t("{n} %", { n: Math.round((goal ? done / goal : 1) * 100) })} />
                <div className="stack block-body">
                  <div className="row">
                    <b className="block-lang">{langName(lang)}</b>
                    {multi && isFocus && <span className="badge">{t("Fokus")}</span>}
                    <span className="spacer" />
                    {GRAMMAR_LESSONS.includes(lang) && <Link to="/grammar" className="small" onClick={() => setLang(lang)}>{t("Grammatik")}</Link>}
                    <span className="muted small">{tn(total, "{n} Wörter", "{n} Wörter")}</span>
                  </div>
                  {total === 0 ? (
                    <>
                    {hasGlyphLearning(lang) && <Link to={`/glyphs?script=${GLYPH_LANGS[lang]![0]}`} className="icon-line" onClick={() => setLang(lang)}><b>{lang === "fa" ? t("Zuerst das Alphabet lernen") : t("Zuerst die Schrift lernen")}</b></Link>}
                    <p className="muted small">{tx("Noch keine Wörter. {path} oder {scan}.", { path: <Link to="/paths" onClick={() => setLang(lang)}>{t("Lernpfad wählen")}</Link>, scan: <Link to="/scan" onClick={() => setLang(lang)}>{t("Text scannen")}</Link> })}</p>
                    </>
                  ) : nothing ? (
                    <p className="small icon-line"><IconDone size={16} aria-hidden /> {t("Alles erledigt. Morgen fällig: {n}.", { n: plan.forecast[1] ?? 0 })}</p>
                  ) : (
                    <>
                      <div className="block-numbers">
                        <span>{tx("{n} wiederholen", { n: <b>{num(reviewsDue)}</b> })}</span>
                        <span>{tx("{n} neu", { n: <b>{num(plan.newAllowed)}</b> })}</span>
                        <span className="icon-line"><IconTimer size={14} aria-hidden /> <span>{tx("{n} Min.", { n: <b>{num(plan.minutes)}</b> })}</span></span>
                      </div>
                      {plan.notes[0] && <p className="muted small">{plan.notes[0]}</p>}
                    </>
                  )}
                </div>
                {/* Aktionen über die volle Kartenbreite – neben dem Ring wäre die Spalte zu schmal. */}
                {(total > 0 || (multi && !isFocus)) && (
                  <div className="block-actions">
                    {total > 0 && nothing && <button onClick={() => start(lang, true)}>{t("Weiter lernen")}</button>}
                    {total > 0 && !nothing && (
                      <button className="primary" onClick={() => start(lang)}>
                        <IconPlay size={16} fill="currentColor" aria-hidden /> {t("Lernblock starten · {n}", { n: Math.min(settings.blockSize, plan.items.length) })}
                      </button>
                    )}
                    {unmet > 0 && (
                      <button className="small-btn" onClick={() => { setLang(lang); navigate("/learn?mode=intro"); }}>
                        {t("Neue Wörter kennenlernen ({n})", { n: unmet })}
                      </button>
                    )}
                    {multi && !isFocus && <button className="small-btn" onClick={() => setLang(lang)}>{t("Fokus setzen")}</button>}
                  </div>
                )}
              </div>
            );
          })}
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

/** Fortschrittsring (heute erledigt von geplant) mit Verlauf. */
function ProgressRing({ value, label }: { value: number; label: string }) {
  const r = 30;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <svg className="ring" width="76" height="76" viewBox="0 0 76 76" role="img" aria-label={t("Heute erledigt: {value}", { value: label })}>
      <defs>
        <linearGradient id="ring-g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--coral)" />
        </linearGradient>
      </defs>
      <circle cx="38" cy="38" r={r} className="ring-track" />
      {v > 0 && <circle cx="38" cy="38" r={r} className="ring-value" stroke="url(#ring-g)" strokeDasharray={`${c * v} ${c}`} transform="rotate(-90 38 38)" />}
      <text x="38" y="43" textAnchor="middle" className="ring-label">{label}</text>
    </svg>
  );
}

/** Aktive Ziele mit Stand – die nächsten Fristen zuerst. */
function GoalsSection() {
  const { active } = useGoals();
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
