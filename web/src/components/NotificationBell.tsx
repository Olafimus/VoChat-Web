import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import type { LangCode } from "@vochat/shared";
import { notifications, social, type ConversationView, type NotificationView } from "../api/client";
import { markAppNewsRead, useAppNews } from "../lib/appNews";
import { usePacks, applyUpdate } from "../lib/dict";
import { onChatEvent } from "../lib/events";
import { langName, num, t, tn, translateMessage } from "../lib/i18n";
import { useActiveLang } from "../lib/lang";
import { useNav } from "../lib/nav";
import { prefs } from "../lib/prefs";
import { useSession } from "../session";
import { UnreadChats } from "./UnreadChats";
import { IconBell } from "./icons";
import { Modal } from "./Modal";
import { Empty } from "./ui";

const SEEN_KEY = "vochat.notificationsSeen";
const REFRESH_MS = 5 * 60_000;

const ago = (at: number) => {
  const m = Math.round((Date.now() - at) / 60_000);
  if (m < 60) return t("vor {n} Min.", { n: Math.max(1, m) });
  if (m < 24 * 60) return t("vor {n} Std.", { n: Math.round(m / 60) });
  return tn(Math.round(m / 1440), "vor {n} Tagen", "vor {n} Tagen");
};

/** Welche Meldungen gezeigt werden. */
export interface NewsKinds {
  community: boolean;
  app: boolean;
}

/** Meldungen aus Community, App und Sprachdaten; `markSeen` merkt sich, dass sie angesehen wurden. */
export function useNews(kinds: NewsKinds) {
  const { token, user } = useSession();
  const [, , learning] = useActiveLang();
  const allApp = useAppNews(learning as LangCode[]);
  const packs = usePacks();
  const [list, setList] = useState<NotificationView[]>([]);
  const [seen, setSeen] = useState(() => Number(prefs.get(SEEN_KEY) ?? 0));
  const wanted = kinds.community ? token : null;

  const load = useCallback(() => {
    if (!wanted) return setList([]);
    notifications.list(wanted).then(setList).catch(() => undefined); // offline: der letzte Stand bleibt stehen
  }, [wanted]);
  useEffect(() => {
    load();
    const visible = () => document.visibilityState === "visible" && load();
    const timer = setInterval(visible, REFRESH_MS);
    document.addEventListener("visibilitychange", visible);
    const off = onChatEvent((e) => e.type === "reconnected" && load());
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
      off();
    };
  }, [load]);

  const app = kinds.app ? allApp : [];
  const updates = kinds.app ? Object.values(packs.metas).filter((m) => m.native === user.nativeLang && m.update && !packs.busy[`${m.lang}:${m.native}`]) : [];
  const unread = list.filter((n) => n.at > seen).length + app.filter((n) => n.unread).length + updates.length;
  const markSeen = () => {
    const now = Date.now();
    if (kinds.community) {
      prefs.set(SEEN_KEY, String(now));
      setSeen(now);
    }
    if (kinds.app) markAppNewsRead();
  };
  return { list, app, updates, seen, unread, load, markSeen };
}

/** Liste der Meldungen, Ungelesenes zuerst. `onNavigate` läuft, bevor eine Meldung ihre Seite öffnet. */
export function NewsList({ news, onNavigate }: { news: ReturnType<typeof useNews>; onNavigate?: () => void }) {
  const { token } = useSession();
  const [, setLang] = useActiveLang();
  const navigate = useNavigate();
  const { list, app, updates, seen, load } = news;

  const openTarget = (n: NotificationView) => {
    if (!n.target) return;
    const [type, id] = n.target.split(/:(.*)/s);
    onNavigate?.();
    if (type === "challenge") navigate(`/community?challenge=${encodeURIComponent(id!)}`);
    else if (type === "user") navigate(`/users/${id}`);
    else navigate("/community?tab=mitmachen");
  };
  const friend = async (userId: string, accept: boolean) => {
    await social.friendRespond(token!, userId, accept ? "accept" : "decline").catch(() => undefined);
    load();
  };
  const community = (rows: NotificationView[]) =>
    rows.map((n, i) => (
      <li key={`${n.kind}-${n.at}-${i}`} className={n.at > seen ? "unread" : ""}>
        <button className="link news-item" onClick={() => openTarget(n)}>
          {n.actor && <b>{n.actor.name} </b>}
          {translateMessage(n.text)}
          <span className="muted small"> · {ago(n.at)}</span>
        </button>
        {n.kind === "friend_request" && n.actor && (
          <span className="row">
            <button className="small-btn primary" onClick={() => friend(n.actor!.id, true)}>{t("Annehmen")}</button>
            <button className="small-btn" onClick={() => friend(n.actor!.id, false)}>{t("Ablehnen")}</button>
          </span>
        )}
      </li>
    ));
  if (list.length + app.length + updates.length === 0) return null;
  return (
    <ul className="card news-list">
      {updates.map((m) => (
        <li key={`pack-${m.lang}`} className="unread">
          <span className="news-item">{t("Neue Wörter und Inhalte für {lang} zum Herunterladen", { lang: langName(m.lang) })}</span>
          <button className="small-btn primary" onClick={() => void applyUpdate(m.lang, m.native)}>{t("Aktualisieren")}</button>
        </li>
      ))}
      {community(list.filter((n) => n.at > seen))}
      {[...app].sort((a, b) => Number(b.unread) - Number(a.unread)).map((n) => (
        <li key={n.id} className={n.unread ? "unread" : ""}>
          <Link className="news-item" to={n.to} onClick={() => { if (n.lang) setLang(n.lang); onNavigate?.(); }}>{n.text}</Link>
        </li>
      ))}
      {community(list.filter((n) => n.at <= seen))}
    </ul>
  );
}

export const CountBadge = ({ n }: { n: number }): ReactNode => (n > 0 ? <span className="nav-badge" aria-hidden>{n > 99 ? "99+" : num(n)}</span> : null);

/** Glocke in der Kopfzeile: ungelesene Chats und Meldungen an einer Stelle. Was sie zeigt, steht im Profil. */
export function NotificationBell({ conversations }: { conversations: ConversationView[] | null }) {
  const nav = useNav();
  const news = useNews({ community: nav.bellCommunity, app: nav.bellApp });
  const [open, setOpen] = useState(false);
  const chats = nav.bellChats ? (conversations ?? []).filter((c) => c.unread > 0) : [];
  const total = news.unread + chats.reduce((n, c) => n + c.unread, 0);
  const close = () => {
    setOpen(false);
    news.markSeen();
  };
  const label = total > 0 ? t("Benachrichtigungen ({n} neu)", { n: total }) : t("Benachrichtigungen");
  return (
    <>
      <button type="button" className="scan-link bell" aria-haspopup="dialog" aria-label={label} title={label} onClick={() => { news.load(); setOpen(true); }}>
        <IconBell size={20} strokeWidth={2} />
        <CountBadge n={total} />
      </button>
      {open && (
        <Modal label={t("Benachrichtigungen")} onClose={close} footer={<><Link className="button" to="/profile#navigation" onClick={close}>{t("Einstellen, was hier erscheint")}</Link><Link className="button" to="/profile#push" onClick={close}>{t("Mitteilungen aufs Gerät")}</Link></>}>
          {chats.length > 0 && <UnreadChats list={chats} onNavigate={close} />}
          <NewsList news={news} onNavigate={close} />
          {chats.length === 0 && news.list.length + news.app.length + news.updates.length === 0 && <Empty>{t("Noch nichts Neues.")}</Empty>}
        </Modal>
      )}
    </>
  );
}
