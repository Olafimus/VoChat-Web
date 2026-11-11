import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { connectEvents } from "../lib/events";
import { PwaUpdateBanner } from "./PwaBanner";
import { useConversations } from "../lib/useChats";
import { useSession, useSyncStatus } from "../session";
import { useDictionaryLinker } from "../lib/useDictionaryLinker";
import { useScheduleMigration } from "../lib/useScheduleMigration";
import { Logo } from "./Logo";
import { Avatar } from "./Avatar";
import { LangFocus } from "./LangFocus";
import {
  IconCards,
  IconChats,
  IconChecklist,
  IconClose,
  IconCollections,
  IconCommunity,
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
  { to: "/", label: "Start", short: "Start", Icon: IconHome },
  { to: "/chat", label: "Chats", short: "Chats", Icon: IconChats },
  { to: "/vocab", label: "Wortschatz", short: "Wörter", Icon: IconVocab },
  { to: "/learn", label: "Lernen", short: "Lernen", Icon: IconCards },
  { to: "/paths", label: "Lernpfad", short: "Pfad", Icon: IconPaths },
  { to: "/collections", label: "Sammlungen", short: "Sammlungen", Icon: IconCollections },
  { to: "/community", label: "Community", short: "Leute", Icon: IconCommunity },
  { to: "/profile", label: "Profil", short: "Profil", Icon: IconProfile },
];

/** Mobil: unten nur die Kernfunktionen (Reihenfolge nach Wichtigkeit), der Rest im Seitenmenü. */
const MOBILE_CORE = ["/", "/learn", "/chat", "/collections"];

/** Weitere Seiten, die mobil nur über das Seitenmenü erreichbar sind. */
const MORE = [
  { to: "/scan", label: "Foto scannen", Icon: IconScan },
  { to: "/glyphs", label: "Zeichen lernen", Icon: IconLanguages },
  { to: "/stats", label: "Statistik & Einstellungen", Icon: IconStats },
  { to: "/goals", label: "Ziele", Icon: IconTarget },
  { to: "/notes", label: "Notizen", Icon: IconNotes },
  { to: "/about", label: "Quellen & Lizenzen", Icon: IconInfo },
];

export function SyncIndicator() {
  const status = useSyncStatus();
  const label = !status.enabled
    ? status.pending > 0
      ? `lokal · ${status.pending} ungesendet`
      : "lokal"
    : !status.online
      ? "offline"
      : status.syncing
      ? "synchronisiert…"
      : status.pending > 0
        ? `${status.pending} ausstehend`
        : "synchron";
  const tone = !status.enabled ? "local" : !status.online ? "warn" : status.error ? "error" : status.pending > 0 ? "pending" : "ok";
  return (
    <span className={`sync sync-${tone}`} title={status.error ?? undefined}>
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
        <NavLink to="/" className="brand" end aria-label="VoChat – Start">
          <Logo />
          <span>VoChat</span>
        </NavLink>
        <nav className="tabs-desktop">
          {TABS.map((t) => (
            <NavLink key={t.to} to={t.to} end={t.to === "/"} title={t.label} className={({ isActive }) => (isActive ? "active" : undefined)}>
              <t.Icon size={17} strokeWidth={2} aria-hidden />
              <span className="tab-label">{t.label}</span>
              {t.to === "/chat" && unread > 0 && <span className="nav-badge">{unread > 99 ? "99+" : unread}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="topbar-right">
          <LangFocus />
          <NavLink to="/notes" className="scan-link hide-sm" aria-label="Notizen" title="Notizen">
            <IconNotes size={20} strokeWidth={2} />
          </NavLink>
          {canReview && (
            <NavLink to="/review" className="scan-link hide-sm" aria-label="Review" title="Review">
              <IconChecklist size={20} strokeWidth={2} />
            </NavLink>
          )}
          {token && user.roles?.some((r) => r.role === "admin") && (
            <NavLink to="/admin" className="scan-link hide-sm" aria-label="Verwaltung" title="Verwaltung">
              <IconShield size={20} strokeWidth={2} />
            </NavLink>
          )}
          <NavLink to="/scan" className="scan-link" aria-label="Foto scannen" title="Foto → Vokabeln">
            <IconScan size={20} strokeWidth={2} />
          </NavLink>
          <SyncIndicator />
          <NavLink to="/profile" className="me-link hide-sm" title={token ? user.name : "Gast"}>
            <Avatar name={token ? user.name : "Gast"} url={token ? (user.avatarUrl ?? null) : null} size={30} />
          </NavLink>
        </div>
      </header>
      <PwaUpdateBanner />
      <main className={`content ${inConversation ? "content-chat" : ""}`}>
        <Outlet />
      </main>
      <nav className="tabs-mobile" aria-label="Hauptnavigation">
        {MOBILE_CORE.map((to) => TABS.find((t) => t.to === to)!).map((t) => (
          <NavLink key={t.to} to={t.to} end={t.to === "/"} className={({ isActive }) => (isActive ? "active" : undefined)}>
            <span aria-hidden className="nav-icon">
              <t.Icon size={21} strokeWidth={2} />
              {t.to === "/chat" && unread > 0 && <span className="nav-badge">{unread > 99 ? "99+" : unread}</span>}
            </span>
            <span>{t.short}</span>
          </NavLink>
        ))}
        <button type="button" className={drawerOpen ? "active" : undefined} onClick={() => setDrawerOpen(true)} aria-expanded={drawerOpen} aria-controls="side-drawer">
          <span aria-hidden className="nav-icon"><IconMenu size={21} strokeWidth={2} /></span>
          <span>Mehr</span>
        </button>
      </nav>
      {drawerOpen && (
        <div className="drawer-backdrop" onClick={() => setDrawerOpen(false)}>
          <aside id="side-drawer" className="side-drawer" role="dialog" aria-modal="true" aria-label="Menü" onClick={(e) => e.stopPropagation()}>
            <div className="row">
              <Avatar name={token ? user.name : "Gast"} url={token ? (user.avatarUrl ?? null) : null} size={34} />
              <b>{token ? user.name : "Gast"}</b>
              <span className="spacer" />
              <button type="button" className="icon-btn" onClick={() => setDrawerOpen(false)} aria-label="Menü schließen"><IconClose size={20} /></button>
            </div>
            <nav className="drawer-links">
              {TABS.filter((t) => !MOBILE_CORE.includes(t.to)).map((t) => (
                <NavLink key={t.to} to={t.to} className={({ isActive }) => (isActive ? "active" : undefined)}>
                  <t.Icon size={20} strokeWidth={2} aria-hidden /> {t.label}
                </NavLink>
              ))}
              <hr />
              {MORE.map((t) => (
                <NavLink key={t.to} to={t.to} className={({ isActive }) => (isActive ? "active" : undefined)}>
                  <t.Icon size={20} strokeWidth={2} aria-hidden /> {t.label}
                </NavLink>
              ))}
              {canReview && (
                <NavLink to="/review" className={({ isActive }) => (isActive ? "active" : undefined)}>
                  <IconChecklist size={20} strokeWidth={2} aria-hidden /> Review
                </NavLink>
              )}
              {token && user.roles?.some((r) => r.role === "admin") && (
                <NavLink to="/admin" className={({ isActive }) => (isActive ? "active" : undefined)}>
                  <IconShield size={20} strokeWidth={2} aria-hidden /> Verwaltung
                </NavLink>
              )}
            </nav>
          </aside>
        </div>
      )}
    </div>
  );
}
