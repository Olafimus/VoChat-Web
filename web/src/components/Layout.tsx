import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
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
import { fullscreenSupported, toggleFullscreen, useFullscreen } from "../lib/fullscreen";
import {
  IconCards,
  IconChats,
  IconChecklist,
  IconClose,
  IconCollections,
  IconCommunity,
  IconFullscreen,
  IconFullscreenExit,
  IconGrammar,
  IconHome,
  IconInfo,
  IconLanguages,
  IconMenu,
  IconNotes,
  IconPaths,
  IconProfile,
  IconScan,
  IconShield,
  IconStats,
  IconTarget,
  IconVocab,
} from "./icons";

const TABS = [
  { to: "/", label: t("Start"), short: t("Start"), Icon: IconHome },
  { to: "/chat", label: t("Chats"), short: t("Chats"), Icon: IconChats },
  { to: "/vocab", label: t("Wortschatz"), short: t("Wörter"), Icon: IconVocab },
  { to: "/learn", label: t("Lernen"), short: t("Lernen"), Icon: IconCards },
  { to: "/grammar", label: t("Grammatik"), short: t("Grammatik"), Icon: IconGrammar },
  { to: "/paths", label: t("Lernpfad"), short: t("Pfad"), Icon: IconPaths },
  { to: "/collections", label: t("Sammlungen"), short: t("Sammlungen"), Icon: IconCollections },
  { to: "/community", label: t("Community"), short: t("Leute"), Icon: IconCommunity },
  { to: "/profile", label: t("Profil"), short: t("Profil"), Icon: IconProfile },
];

/** Mobil: unten nur die Kernfunktionen (Reihenfolge nach Wichtigkeit), der Rest im Seitenmenü. */
const MOBILE_CORE = ["/", "/learn", "/chat", "/collections"];

/** Weitere Seiten, die mobil nur über das Seitenmenü erreichbar sind. */
const MORE = [
  { to: "/scan", label: t("Foto scannen"), Icon: IconScan },
  { to: "/glyphs", label: t("Zeichen lernen"), Icon: IconLanguages },
  { to: "/stats", label: t("Statistik & Einstellungen"), Icon: IconStats },
  { to: "/goals", label: t("Ziele"), Icon: IconTarget },
  { to: "/notes", label: t("Notizen"), Icon: IconNotes },
  { to: "/about", label: t("Quellen & Lizenzen"), Icon: IconInfo },
];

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
  const { list } = useConversations(token);
  const unread = list?.reduce((n, c) => n + c.unread, 0) ?? 0;
  // Review-Seite: nur für Admins und Experten.
  const canReview = !!token && !!user.roles?.some((r) => r.role === "admin" || r.role === "expert");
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
  useEffect(() => {
    document.title = unread > 0 ? `(${unread}) VoChat` : "VoChat";
  }, [unread]);
  return (
    <div className="app">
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
          <NavLink to="/scan" className="scan-link" aria-label={t("Foto scannen")} title={t("Foto → Vokabeln")}>
            <IconScan size={20} strokeWidth={2} />
          </NavLink>
          <SyncIndicator />
          <NavLink to="/profile" className="me-link hide-sm" title={token ? user.name : t("Gast")}>
            <Avatar name={token ? user.name : t("Gast")} url={token ? (user.avatarUrl ?? null) : null} size={30} />
          </NavLink>
        </div>
      </header>
      <PwaUpdateBanner />
      <LanguagePackHost />
      <main className={`content ${inConversation ? "content-chat" : ""}`}>
        <Outlet />
      </main>
      <nav className="tabs-mobile" aria-label={t("Hauptnavigation")}>
        {MOBILE_CORE.map((to) => TABS.find((tab) => tab.to === to)!).map((tab) => (
          <NavLink key={tab.to} to={tab.to} end={tab.to === "/"} className={({ isActive }) => (isActive ? "active" : undefined)}>
            <span aria-hidden className="nav-icon">
              <tab.Icon size={21} strokeWidth={2} />
              {tab.to === "/chat" && unread > 0 && <span className="nav-badge">{unread > 99 ? "99+" : num(unread)}</span>}
            </span>
            <span>{tab.short}</span>
          </NavLink>
        ))}
        <button type="button" className={drawerOpen ? "active" : undefined} onClick={() => setDrawerOpen(true)} aria-expanded={drawerOpen} aria-controls="side-drawer">
          <span aria-hidden className="nav-icon"><IconMenu size={21} strokeWidth={2} /></span>
          <span>{t("Mehr")}</span>
        </button>
      </nav>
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
              {TABS.filter((tab) => !MOBILE_CORE.includes(tab.to)).map((tab) => (
                <NavLink key={tab.to} to={tab.to} className={({ isActive }) => (isActive ? "active" : undefined)}>
                  <tab.Icon size={20} strokeWidth={2} aria-hidden /> {tab.label}
                </NavLink>
              ))}
              <hr />
              {MORE.map((entry) => (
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
