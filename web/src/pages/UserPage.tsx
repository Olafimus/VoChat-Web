import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, ApiError, people, social, type PublicUserView } from "../api/client";
import type { CatalogCollection } from "@vochat/shared";
import { useSession } from "../session";
import { msg, num, t, tn } from "../lib/i18n";
import { Avatar } from "../components/Avatar";
import { Empty } from "../components/ui";
import { useOpenChat } from "../lib/people";
import { IconChats, IconProfile } from "../components/icons";
import { PageHeader } from "../components/PageHeader";
import "./user.css";

const FRIEND = {
  accepted: msg("Befreundet"),
  outgoing: msg("Anfrage gesendet"),
  incoming: msg("Möchte mit dir befreundet sein"),
  none: msg("Nicht befreundet"),
} as const;

const Fact = ({ label, value }: { label: string; value: number }) => (
  <div>
    <dt>{label}</dt>
    <dd>{num(value)}</dd>
  </div>
);

/** Öffentliches Profil: nur, was der Server für diesen Betrachter freigibt; dazu der Freundschaftsstand und Aktionen. */
export function UserPage() {
  const { id = "" } = useParams();
  const { token, user } = useSession();
  const [loaded, setView] = useState<PublicUserView | null>(null);
  const [collections, setCollections] = useState<CatalogCollection[]>([]);
  const [error, setError] = useState<"offline" | "missing" | "failed" | null>(null);
  const [actionError, setActionError] = useState(false);
  const isSelf = user.id === id;
  const chat = useOpenChat();
  /** Beim Wechsel der Person nie kurz die vorige zeigen. */
  const view = loaded?.id === id ? loaded : null;

  const load = useCallback(() => {
    setError(null);
    people
      .get(id, token)
      .then(setView)
      .catch((e) => setError(e instanceof ApiError && e.status === 0 ? "offline" : e instanceof ApiError && e.status === 404 ? "missing" : "failed"));
    api.publicCollections({ owner: id }, token).then(setCollections).catch(() => setCollections([]));
  }, [id, token]);

  useEffect(() => {
    setCollections([]);
    setActionError(false);
    load();
    window.addEventListener("online", load);
    return () => window.removeEventListener("online", load);
  }, [load]);

  const head = <PageHeader back="/community" icon={<IconProfile size={22} />} title={t("Profil")} />;
  if (!view) {
    return (
      <div className="stack">
        {head}
        <div className="card user-hero" role={error ? "alert" : "status"}>
          {error ? (
            <>
              <span className="muted">
                {error === "offline" ? t("Offline – das Profil lädt, sobald du verbunden bist.") : error === "missing" ? t("Profil nicht gefunden.") : t("Profil konnte nicht geladen werden.")}
              </span>
              {error !== "missing" && <button type="button" onClick={load}>{t("Erneut versuchen")}</button>}
            </>
          ) : (
            <span className="muted">{t("Lade …")}</span>
          )}
        </div>
      </div>
    );
  }

  const act = async (fn: () => Promise<unknown>) => {
    setActionError(false);
    try {
      await fn();
      load();
    } catch {
      setActionError(true);
    }
  };
  const { friend, following } = view.relation;

  return (
    <div className="stack">
      {head}
      <div className="card user-hero">
        <Avatar name={view.name} url={view.avatarUrl} size={112} />
        <h2 dir="auto">{view.name}</h2>
        <div className="user-state">
          {token && !isSelf && <span className={`badge ${friend === "none" ? "subtle" : ""}`}>{t(FRIEND[friend])}</span>}
          {view.isPrivate && <span className="badge subtle">{t("privates Profil")}</span>}
        </div>
        {view.bio && <p className="user-bio" dir="auto">{view.bio}</p>}
        {token && !isSelf && (
          <>
            <div className="user-actions">
              {view.canMessage && <button type="button" className="primary wide" onClick={() => void chat.open(id)}><IconChats size={17} aria-hidden /> {t("Nachricht")}</button>}
              {friend === "none" && <button type="button" onClick={() => void act(() => social.befriend(token, id))}>{t("Freundschaftsanfrage")}</button>}
              {friend === "incoming" && <button type="button" className="primary" onClick={() => void act(() => social.friendRespond(token, id, "accept"))}>{t("Anfrage annehmen")}</button>}
              {following === "none" && <button type="button" onClick={() => void act(() => social.follow(token, id))}>{t("Folgen")}</button>}
              {following === "requested" && <button type="button" disabled>{t("Follow angefragt")}</button>}
            </div>
            <div className="user-quiet">
              {following === "accepted" && <button type="button" className="link-btn" onClick={() => void act(() => social.unfollow(token, id))}>{t("Entfolgen")}</button>}
              {friend === "accepted" && <button type="button" className="link-btn" onClick={() => void act(() => social.unfriend(token, id))}>{t("Freundschaft beenden")}</button>}
            </div>
          </>
        )}
        {token && !isSelf && !view.canMessage && <div className="muted small">{t("Diese Person nimmt nur Nachrichten von Freunden an.")}</div>}
        {chat.error && <div className="warn-box small" role="alert">{chat.error}</div>}
        {actionError && <div className="warn-box small" role="alert">{t("Das hat nicht geklappt. Versuch es noch einmal.")}</div>}
      </div>
      {view.stats && (
        <dl className="user-facts">
          <Fact label={t("Follower")} value={view.stats.followers} />
          <Fact label={t("Folgt")} value={view.stats.following} />
          <Fact label={t("Sammlungen")} value={view.stats.publicCollections} />
          <Fact label={t("Beiträge")} value={view.stats.verifiedContributions} />
          {typeof view.score === "number" && <Fact label={t("Punkte")} value={view.score} />}
          {view.progress && <Fact label={t("bekannt")} value={view.progress.known} />}
          {view.progress && <Fact label={t("in Arbeit")} value={view.progress.learning} />}
        </dl>
      )}
      {!view.stats && view.progress && (
        <dl className="user-facts">
          <Fact label={t("bekannt")} value={view.progress.known} />
          <Fact label={t("in Arbeit")} value={view.progress.learning} />
        </dl>
      )}
      {!isSelf && view.isPrivate && following !== "accepted" && <Empty>{t("Dieses Profil ist privat. Folge dieser Person, um mehr zu sehen.")}</Empty>}
      {collections.length > 0 && (
        <section className="stack">
          <h2>{t("Geteilte Sammlungen")}</h2>
          <ul className="list">
            {collections.map((c) => (
              <li key={c.id} className="card row-card">
                <b>{c.title}</b> <span className="muted small">{c.kind === "path" ? t("Lernpfad") : t("Medium")} · {tn(c.itemCount, "{n} Wörter", "{n} Wörter")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
