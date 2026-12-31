import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { api, people, social, type PublicUserView } from "../api/client";
import type { CatalogCollection } from "@vochat/shared";
import { useSession } from "../session";
import { t, tn } from "../lib/i18n";
import { Avatar } from "../components/Avatar";
import { Empty } from "../components/ui";
import { useOpenChat } from "../lib/people";
import { IconChats, IconStar } from "../components/icons";

/** Öffentliches Profil: Bio, Statistik, Lernfortschritt (für Freunde), öffentliche Sammlungen, Follow/Freundschaft. */
export function UserPage() {
  const { id = "" } = useParams();
  const { token, user } = useSession();
  const [view, setView] = useState<PublicUserView | null>(null);
  const [collections, setCollections] = useState<CatalogCollection[]>([]);
  const [error, setError] = useState<string | null>(null);
  const isSelf = user.id === id;
  const chat = useOpenChat();

  const load = () =>
    people
      .get(id, token)
      .then(setView)
      .catch(() => setError(t("Profil nicht gefunden.")));

  useEffect(() => {
    void load();
    api.publicCollections({ owner: id }, token).then(setCollections).catch(() => setCollections([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token]);

  if (error) return <Empty>{error}</Empty>;
  if (!view) return <div className="muted">{t("Lade …")}</div>;

  const act = async (fn: () => Promise<unknown>) => {
    await fn();
    await load();
  };

  return (
    <div className="stack">
      <div className="card stack">
        <div className="row">
          <Avatar name={view.name} url={view.avatarUrl} size={72} />
          <div className="stack" style={{ gap: "0.2rem" }}>
            <h2>{view.name}</h2>
            {view.isPrivate && <span className="badge subtle">{t("privates Profil")}</span>}
          </div>
        </div>
        {view.bio && <p>{view.bio}</p>}
        {view.stats && (
          <div className="row muted small">
            <span>{tn(view.stats.followers, "{n} Follower", "{n} Follower")}</span>
            <span>· {t("{n} folgt", { n: view.stats.following })}</span>
            <span>· {tn(view.stats.publicCollections, "{n} geteilte Sammlungen", "{n} geteilte Sammlungen")}</span>
            <span>· {tn(view.stats.verifiedContributions, "{n} verifizierte Beiträge", "{n} verifizierte Beiträge")}</span>
            {typeof view.score === "number" && <span className="icon-line">· <IconStar size={14} aria-hidden /> {tn(view.score, "{n} Punkte", "{n} Punkte")}</span>}
          </div>
        )}
        {view.progress && (
          <div className="small">{t("Lernfortschritt: {known} bekannt · {learning} in Arbeit", { known: view.progress.known, learning: view.progress.learning })}</div>
        )}
        {token && !isSelf && (
          <div className="row">
            {view.canMessage && <button className="primary" onClick={() => void chat.open(id)}><IconChats size={17} aria-hidden /> {t("Nachricht")}</button>}
            {view.relation.following === "accepted" ? (
              <button onClick={() => act(() => social.unfollow(token, id))}>{t("Entfolgen")}</button>
            ) : view.relation.following === "requested" ? (
              <button disabled>{t("Follow angefragt")}</button>
            ) : (
              <button onClick={() => act(() => social.follow(token, id))}>{t("Folgen")}</button>
            )}
            {view.relation.friend === "accepted" && <button onClick={() => act(() => social.unfriend(token, id))}>{t("Freundschaft beenden")}</button>}
            {view.relation.friend === "none" && <button onClick={() => act(() => social.befriend(token, id))}>{t("Freundschaftsanfrage")}</button>}
            {view.relation.friend === "outgoing" && <button disabled>{t("Anfrage gesendet")}</button>}
            {view.relation.friend === "incoming" && <button className="primary" onClick={() => act(() => social.friendRespond(token, id, "accept"))}>{t("Anfrage annehmen")}</button>}
          </div>
        )}
        {token && !isSelf && !view.canMessage && <div className="muted small">{t("Diese Person nimmt nur Nachrichten von Freunden an.")}</div>}
        {chat.error && <div className="warn-box small" role="alert">{chat.error}</div>}
      </div>
      {!isSelf && view.isPrivate && view.relation.following !== "accepted" && <Empty>{t("Dieses Profil ist privat. Folge dieser Person, um mehr zu sehen.")}</Empty>}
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
