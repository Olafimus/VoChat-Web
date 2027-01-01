import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { connectEvents } from "../lib/events";
import { PwaUpdateBanner } from "./PwaBanner";
import { LanguagePackHost, PackProgress } from "./LanguagePack";
import { useConversations } from "../lib/useChats";
import { useSession, useSyncStatus } from "../session";
import { useDictionaryLinker } from "../lib/useDictionaryLinker";
import { useScheduleMigration } from "../lib/useScheduleMigration";
import { Logo } from "./Logo";
import { Avatar } from "./Avatar";
import { LangFocus } from "./LangFocus";
import { num, t, translateMessage } from "../lib/i18n";
import { useNav } from "../lib/nav";
import { syncChats } from "../lib/chatStore";
import { resyncPush } from "../lib/push";
import { fullscreenSupported, toggleFullscreen, useFullscreen } from "../lib/fullscreen";
import {
  IconChecklist,
  IconClose,
  IconFullscreen,
  IconFullscreenExit,
  IconMenu,
  IconNotes,
  IconScan,
  IconSearch,
  IconShield,
} from "./icons";
import { MORE, navItem, TABS } from "./navItems";
import { CountBadge, NotificationBell } from "./NotificationBell";
import { QuickSearch } from "./QuickSearch";
import { Toaster } from "./Toaster";
import { useChatToasts } from "../lib/chatToasts";
import { isDetail, useHasDetailView } from "../lib/detail";

export function SyncIndicator() {
  const status = useSyncStatus();
  const label = !status.enabled
    ? status.pending > 0
      ? t("lokal · {n} ungesendet", { n: status.pending })
      : t("lokal")
    : !status.online
      ? t("offline")
      : status.syncing
      ? t("synchronisiert…")
      : status.pending > 0
        ? t("{n} ausstehend", { n: status.pending })
        : t("synchron");
  const tone = !status.enabled ? "local" : !status.online ? "warn" : status.error ? "error" : status.pending > 0 ? "pending" : "ok";
  return (
    <span className={`sync sync-${tone}`} title={status.error ? translateMessage(status.error) : undefined}>
      <span className="dot" /> <span className="sync-label">{label}</span>
    </span>
  );
}

export function Layout() {
  const { user, token } = useSession();
  useDictionaryLinker();
  useScheduleMigration();
  useEffect(() => connectEvents(token), [token]);
  useEffect(() => (token ? syncChats(token) : undefined), [token]);
  useEffect(() => void (token && resyncPush(token)), [token]);
  // Angetippte Mitteilung: Der Service Worker nennt die Seite, die aufgehen soll.
  const navigate = useNavigate();
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const onMessage = (e: MessageEvent) => {
      const m = e.data as { type?: string; url?: string } | null;
      if (m?.type === "open" && m.url?.startsWith("/")) navigate(m.url);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [navigate]);
  const { list } = useConversations(token);
  const unread = list?.reduce((n, c) => n + c.unread, 0) ?? 0;
  // Review-Seite: nur für Admins und Experten.
  const canReview = !!token && !!user.roles?.some((r) => r.role === "admin" || r.role === "expert");
  const nav = useNav();
  const bar = nav.bar.map(navItem).filter((i) => !!i);
  const [searching, setSearching] = useState(false);
  // Ungelesenes muss mobil irgendwo zu sehen sein: in der Leiste, an der Glocke oder sonst an „Mehr“.
  const moreBadge = nav.bar.includes("/chat") || (nav.bell && nav.bellChats) ? 0 : unread;
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const fullscreen = useFullscreen();
  // Seitenmenü schließt beim Seitenwechsel und mit Escape.
  useEffect(() => setDrawerOpen(false), [location.pathname, location.search]);
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawerOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen]);
  const inConversation = /^\/chat\/(?!assistant)[^/]+$/.test(location.pathname);
  // Detailseiten haben auf dem Handy keine untere Leiste; Chats füllen dort den ganzen Bildschirm.
  const detailView = useHasDetailView();
  const detail = isDetail(location.pathname, location.search) || detailView;
  const inChat = /^\/chat\/[^/]+$/.test(location.pathname);
  useChatToasts(list, user.id, location.pathname, nav.chatToasts);
  useEffect(() => {
    document.title = unread > 0 ? `(${unread}) VoChat` : "VoChat";
  }, [unread]);
  return (
    <div className={`app ${detail ? "no-tabs" : ""} ${inChat ? "in-chat" : ""}`}>
      <header className="topbar">
        <NavLink to="/" className="brand" end aria-label={t("VoChat – Start")}>
          <Logo />
          <span>VoChat</span>
        </NavLink>
        <nav className="tabs-desktop">
          {TABS.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end={tab.to === "/"} title={tab.label} className={({ isActive }) => (isActive ? "active" : undefined)}>
              <tab.Icon size={17} strokeWidth={2} aria-hidden />
              {/* Bei mittlerer Breite ersetzt die Kurzform lange Namen (index.css). */}
              <span className={`tab-label tab-full ${tab.short === tab.label ? "" : "has-short"}`}>{tab.label}</span>
              {tab.short !== tab.label && <span className="tab-label tab-short">{tab.short}</span>}
              {tab.to === "/chat" && unread > 0 && <span className="nav-badge">{unread > 99 ? "99+" : num(unread)}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="topbar-right">
          <PackProgress />
          <LangFocus />
          {nav.search && (
            <button type="button" className="scan-link" aria-haspopup="dialog" aria-label={t("Wort suchen")} title={t("Wort suchen")} onClick={() => setSearching(true)}>
              <IconSearch size={20} strokeWidth={2} />
            </button>
          )}
          {nav.bell && <NotificationBell conversations={list} />}
          <NavLink to="/notes" className="scan-link hide-sm" aria-label={t("Notizen")} title={t("Notizen")}>
            <IconNotes size={20} strokeWidth={2} />
          </NavLink>
          {canReview && (
            <NavLink to="/review" className="scan-link hide-sm" aria-label={t("Review")} title={t("Review")}>
              <IconChecklist size={20} strokeWidth={2} />
            </NavLink>
          )}
          {token && user.roles?.some((r) => r.role === "admin") && (
            <NavLink to="/admin" className="scan-link hide-sm" aria-label={t("Verwaltung")} title={t("Verwaltung")}>
              <IconShield size={20} strokeWidth={2} />
            </NavLink>
          )}
          {nav.scan && (
            <NavLink to="/scan" className="scan-link" aria-label={t("Foto scannen")} title={t("Foto → Vokabeln")}>
              <IconScan size={20} strokeWidth={2} />
            </NavLink>
          )}
          <SyncIndicator />
          <NavLink to="/profile" className="me-link hide-sm" title={token ? user.name : t("Gast")}>
            <Avatar name={token ? user.name : t("Gast")} url={token ? (user.avatarUrl ?? null) : null} size={30} />
          </NavLink>
        </div>
      </header>
      {searching && <QuickSearch onClose={() => setSearching(false)} />}
      <PwaUpdateBanner />
      <LanguagePackHost />
      <main className={`content ${inConversation ? "content-chat" : ""}`}>
        <Outlet />
      </main>
      {!detail && (
        <nav className="tabs-mobile" aria-label={t("Hauptnavigation")}>
          {bar.map((tab) => (
            <NavLink key={tab.to} to={tab.to} end={tab.to === "/"} className={({ isActive }) => (isActive ? "active" : undefined)}>
              <span aria-hidden className="nav-icon">
                <tab.Icon size={21} strokeWidth={2} />
                {tab.to === "/chat" && unread > 0 && <span className="nav-badge">{unread > 99 ? "99+" : num(unread)}</span>}
              </span>
              <span>{tab.short}</span>
            </NavLink>
          ))}
          <button type="button" className={drawerOpen ? "active" : undefined} onClick={() => setDrawerOpen(true)} aria-expanded={drawerOpen} aria-controls="side-drawer">
            <span aria-hidden className="nav-icon"><IconMenu size={21} strokeWidth={2} /><CountBadge n={moreBadge} /></span>
            <span>{t("Mehr")}</span>
          </button>
        </nav>
      )}
      <Toaster />
      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <aside id="side-drawer" className="side-drawer" role="dialog" aria-modal="true" aria-label={t("Menü")} onClick={(e) => e.stopPropagation()}>
            <div className="row">
              <Avatar name={token ? user.name : t("Gast")} url={token ? (user.avatarUrl ?? null) : null} size={34} />
              <b>{token ? user.name : t("Gast")}</b>
              <span className="spacer" />
              <button type="button" className="icon-btn" onClick={() => setDrawerOpen(false)} aria-label={t("Menü schließen")}><IconClose size={20} /></button>
            </div>
            <nav className="drawer-links">
              {TABS.filter((tab) => !nav.bar.includes(tab.to)).map((tab) => (
                <NavLink key={tab.to} to={tab.to} className={({ isActive }) => (isActive ? "active" : undefined)}>
                  <tab.Icon size={20} strokeWidth={2} aria-hidden /> {tab.label}
                  {tab.to === "/chat" && <CountBadge n={unread} />}
                </NavLink>
              ))}
              <hr />
              {MORE.filter((entry) => !nav.bar.includes(entry.to)).map((entry) => (
                <NavLink key={entry.to} to={entry.to} className={({ isActive }) => (isActive ? "active" : undefined)}>
                  <entry.Icon size={20} strokeWidth={2} aria-hidden /> {entry.label}
                </NavLink>
              ))}
              {canReview && (
                <NavLink to="/review" className={({ isActive }) => (isActive ? "active" : undefined)}>
                  <IconChecklist size={20} strokeWidth={2} aria-hidden /> {t("Review")}
                </NavLink>
              )}
              {token && user.roles?.some((r) => r.role === "admin") && (
                <NavLink to="/admin" className={({ isActive }) => (isActive ? "active" : undefined)}>
                  <IconShield size={20} strokeWidth={2} aria-hidden /> {t("Verwaltung")}
                </NavLink>
              )}
              {fullscreenSupported && (
                <>
                  <hr />
                  <button type="button" onClick={() => { void toggleFullscreen(); setDrawerOpen(false); }}>
                    {fullscreen ? <IconFullscreenExit size={20} aria-hidden /> : <IconFullscreen size={20} aria-hidden />} {fullscreen ? t("Vollbild beenden") : t("Vollbild")}
                  </button>
                </>
              )}
            </nav>
          </aside>
        </div>
      )}
    </div>
  );
}
