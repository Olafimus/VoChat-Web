import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { coverage, type ChallengeDetail, type ChallengeSummary, type LangCode } from "@vochat/shared";
import { ApiError, challenges, social, type PersonRef } from "../api/client";
import { useCollectionTree } from "../lib/collections";
import { useSession } from "../session";
import { useActiveLang } from "../lib/lang";
import { langName, num, t, tn, translateMessage, uiLocale } from "../lib/i18n";
import { Coverage, LearnNow } from "../components/WordList";
import { useDetailView } from "../lib/detail";
import { PageHeader } from "../components/PageHeader";
import type { CardRow } from "../local/collections";
import { Avatar } from "../components/Avatar";
import { CommentThread } from "../components/CommentThread";
import { Empty } from "../components/ui";
import { WordView } from "../components/WordView";
import { IconTrophy } from "../components/icons";

const fmtDate = (ms: number) => new Date(ms).toLocaleDateString(uiLocale(), { day: "2-digit", month: "2-digit" });
const daysLeft = (end: number) => Math.max(0, Math.ceil((end - Date.now()) / 86_400_000));
const KIND: Record<ChallengeSummary["kind"], string> = { duel: t("Duell"), group: t("Gruppe"), weekly: t("Wochen-Challenge") };
/** Die Titel der Wochen-Challenges erzeugt der Server auf Deutsch, alle anderen stammen von Nutzern. */
const titleOf = (c: ChallengeSummary) => (c.kind === "weekly" ? translateMessage(c.title) : c.title);
const timeLeft = (end: number) => (end > Date.now() ? tn(daysLeft(end), "noch {n} Tage", "noch {n} Tage") : t("beendet"));

/** Gemeinsam lernen: Wochen-Challenges, Duelle und Gruppen mit Freunden, Rangliste und Vergleich. */
export function ChallengesPage({ initialOpen = null }: { initialOpen?: string | null }) {
  const { token } = useSession();
  const [open, setOpen] = useState<string | null>(initialOpen);
  const [creating, setCreating] = useState(false);
  const [params, setParams] = useSearchParams();
  const back = () => {
    setOpen(null);
    // Aus der Adresse nehmen, sonst gälte die Übersicht weiter als Detailseite.
    if (!params.has("challenge")) return;
    const next = new URLSearchParams(params);
    next.delete("challenge");
    next.set("tab", "challenges");
    setParams(next, { replace: true });
  };
  if (!token) return <Empty>{t("Für Challenges brauchst du ein Konto (Profil → Konto).")}</Empty>;
  if (open) return <ChallengeView id={open} onBack={back} />;
  if (creating) return <CreateChallenge onDone={(id) => { setCreating(false); if (id) setOpen(id); }} />;
  return <ChallengeOverview onOpen={setOpen} onCreate={() => setCreating(true)} />;
}

function ChallengeOverview({ onOpen, onCreate }: { onOpen: (id: string) => void; onCreate: () => void }) {
  const { token } = useSession();
  const [, , learning] = useActiveLang();
  const [weekly, setWeekly] = useState<ChallengeDetail[]>([]);
  const [mine, setMine] = useState<ChallengeSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    try {
      const [list, ...weeks] = await Promise.all([challenges.list(token!), ...learning.map((l) => challenges.weekly(token!, l))]);
      setMine(list.filter((c) => c.kind !== "weekly" || c.myStatus === "accepted"));
      setWeekly(weeks.filter((w): w is ChallengeDetail => !!w));
    } catch (err) {
      setError(err instanceof ApiError && err.status === 0 ? t("Offline – Challenges brauchen eine Verbindung.") : t("Laden fehlgeschlagen."));
    }
  };
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [token, learning.join(",")]);

  const respond = async (id: string, action: "accept" | "decline" | "join") => {
    await challenges.act(token!, id, action);
    await load();
  };

  return (
    <div className="stack">
      {error && <div className="error">{error}</div>}
      <section className="stack">
        <h2>{t("Diese Woche")}</h2>
        {weekly.length === 0 && <Empty>{t("Für deine Lernsprachen gibt es diese Woche noch keine Challenge.")}</Empty>}
        {weekly.map((w) => (
          <div key={w.id} className="card row-card">
            <div className="row">
              <b>{langName(w.lang)}</b>
              <span className="muted small">{tn(w.itemCount, "{n} Wörter", "{n} Wörter")} · {t("bis {date}", { date: fmtDate(w.endsAt) })} · {t("{n} dabei", { n: w.members })}</span>
              <span className="spacer" />
              {w.myStatus === "accepted" ? (
                <button className="small-btn" onClick={() => onOpen(w.id)}>{t("Öffnen")}</button>
              ) : (
                <button className="small-btn primary" onClick={() => respond(w.id, "join").then(() => onOpen(w.id))}>{t("Mitmachen")}</button>
              )}
            </div>
          </div>
        ))}
      </section>

      <section className="stack">
        <div className="row">
          <h2>{t("Mit Freunden")}</h2>
          <span className="spacer" />
          <button className="small-btn primary" onClick={onCreate}>{t("+ Arbeitsbuch schicken")}</button>
        </div>
        {mine === null && !error && <div className="muted">{t("Lade …")}</div>}
        {mine?.filter((c) => c.kind !== "weekly").length === 0 && <Empty>{t("Schick Freunden ein Arbeitsbuch und lernt um die Wette.")}</Empty>}
        <ul className="list">
          {mine?.filter((c) => c.kind !== "weekly").map((c) => (
            <li key={c.id} className="card row-card">
              <div className="row">
                <button className="link" onClick={() => onOpen(c.id)}>{titleOf(c)}</button>
                <span className="badge subtle">{KIND[c.kind]}</span>
                <span className="muted small">{tn(c.itemCount, "{n} Wörter", "{n} Wörter")} · {timeLeft(c.endsAt)}</span>
                <span className="spacer" />
                {c.myStatus === "invited" ? (
                  <>
                    <span className="muted small">{t("von {author}", { author: String(c.creatorName) })}</span>
                    <button className="small-btn primary" onClick={() => respond(c.id, "accept")}>{t("Annehmen")}</button>
                    <button className="small-btn" onClick={() => respond(c.id, "decline")}>{t("Ablehnen")}</button>
                  </>
                ) : (
                  <span className="muted small">{t("{n} dabei", { n: c.members })}</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function ChallengeView({ id, onBack }: { id: string; onBack: () => void }) {
  const { token, collections } = useSession();
  const cards = (useLiveQuery((q) => collections.cards).data ?? []) as CardRow[];
  const [detail, setDetail] = useState<ChallengeDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  useDetailView();
  const load = () =>
    challenges
      .get(token!, id)
      .then(setDetail)
      .catch(() => setError(t("Challenge nicht verfügbar.")));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  if (error || !detail)
    return (
      <div className="stack">
        <PageHeader icon={<IconTrophy size={22} />} tone="qt-coral" title={t("Challenges")} back={onBack} />
        {error ? <div className="error">{error}</div> : <div className="muted">{t("Lade …")}</div>}
      </div>
    );
  const cov = coverage(detail.items, cards);
  const lang = detail.lang as LangCode;

  return (
    <div className="stack">
      <PageHeader icon={<IconTrophy size={22} />} tone="qt-coral" title={titleOf(detail)} back={onBack} />
      <div className="card stack">
        <div><span className="badge subtle">{KIND[detail.kind]}</span></div>
        <div className="muted small">
          {langName(lang)} · {fmtDate(detail.startsAt)}–{fmtDate(detail.endsAt)} · {timeLeft(detail.endsAt)}
        </div>
        <div className="muted small">{t("Punkte: bekanntes Challenge-Wort 10, richtige Antwort zu einem Challenge-Wort 1. Teilnehmende sehen den Fortschritt bei diesen Wörtern.")}</div>
        <Coverage {...cov} />
        <div className="row">
          <LearnNow items={detail.items} lang={lang} title={detail.title} origin={`challenge:${detail.id}`} className="small-btn primary" />
          <button className="small-btn" onClick={() => challenges.act(token!, id, "leave").then(onBack)}>{t("Verlassen")}</button>
        </div>
      </div>
      <section className="card stack">
        <h2>{t("Rangliste")}</h2>
        <table className="board">
          <thead>
            <tr><th>#</th><th>{t("Name")}</th><th title={t("bekannte Challenge-Wörter")}>{t("Wörter")}</th><th title={t("richtige Antworten")}>{t("Richtig")}</th><th title={t("Punkte")}>{t("Pkt.")}</th></tr>
          </thead>
          <tbody>
            {detail.leaderboard.map((e, i) => (
              <tr key={`${e.userId ?? "anon"}-${i}`} className={e.isMe ? "me" : ""}>
                <td>{num(i + 1)}</td>
                <td><span className="row"><Avatar name={e.name} url={e.avatarUrl} size={24} />{e.name}</span></td>
                <td>{num(e.known)}/{num(detail.itemCount)}</td>
                <td>{num(e.correct)}</td>
                <td><b>{num(e.points)}</b></td>
              </tr>
            ))}
          </tbody>
        </table>
        {detail.invited.length > 0 && <div className="muted small">{t("Eingeladen: {names}", { names: detail.invited.map((p) => p.name).join(", ") })}</div>}
      </section>
      <section className="card stack">
        <h2>{t("Wörter")}</h2>
        <ul className="list">
          {detail.items.map((i) => (
            <li key={`${i.lemma}-${i.lexemeId ?? ""}`} className="row card-line">
              <WordView lexemeId={i.lexemeId} lemma={i.lemma} lang={lang} pronunciation={i.pronunciation} gloss={i.gloss} glossLang={i.glossLang} cefr={i.cefr} />
            </li>
          ))}
        </ul>
      </section>
      <section className="card stack">
        <h2>{t("Kommentare")}</h2>
        <CommentThread target={`challenge:${id}`} />
      </section>
    </div>
  );
}

function CreateChallenge({ onDone }: { onDone: (id: string | null) => void }) {
  const { token, user } = useSession();
  const tree = useCollectionTree();
  // Eine Sammlung zählt samt ihren Teilen (Buch mit allen Seiten).
  const own = useMemo(
    () => tree.roots.flatMap((r) => tree.branch(r.id)).map((c) => ({ ...c, label: tree.label(c.id), items: tree.words(c.id) })).filter((c) => c.items.length > 0),
    [tree],
  );
  const [friends, setFriends] = useState<PersonRef[] | null>(null);
  const [collectionId, setCollectionId] = useState<string>("");
  const [invite, setInvite] = useState<string[]>([]);
  const [days, setDays] = useState(7);
  const [title, setTitle] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    social.friends(token!).then(setFriends).catch(() => setFriends([]));
  }, [token]);

  const chosen = own.find((c) => c.id === collectionId);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!chosen || invite.length === 0) return;
    try {
      const res = await challenges.create(token!, {
        kind: invite.length === 1 ? "duel" : "group",
        title: title.trim() || chosen.title,
        lang: chosen.lang,
        days,
        invite,
        items: chosen.items.map((i) => ({ lemma: i.lemma, lang: i.lang as LangCode, lexemeId: i.lexemeId, gloss: i.gloss, glossLang: i.gloss ? (i.glossLang ?? chosen.glossLang ?? user.nativeLang) as LangCode : null, pronunciation: i.pronunciation ?? null, cefr: (i.cefr as never) ?? null })),
      });
      onDone(res.id);
    } catch (err) {
      setError(err instanceof ApiError && err.status === 403 ? t("Nur Freunde können eingeladen werden.") : t("Challenge konnte nicht erstellt werden."));
    }
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>{t("Arbeitsbuch schicken")}</h2>
      {own.length === 0 && <div className="muted">{t("Lege zuerst unter „Lernpfade → Meine“ eine Sammlung an.")}</div>}
      <label>
        {t("Arbeitsbuch (eigene Sammlung)")}
        <select value={collectionId} onChange={(e) => setCollectionId(e.target.value)} required>
          <option value="">{t("– auswählen –")}</option>
          {own.map((c) => (
            <option key={c.id} value={c.id} disabled={c.items.length > 500}>{c.label} ({tn(c.items.length, "{n} Wörter", "{n} Wörter")}, {langName(c.lang)}{c.items.length > 500 && `, ${t("zu groß: höchstens 500")}`})</option>
          ))}
        </select>
      </label>
      <label>
        {t("Titel (optional)")}
        <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder={chosen?.title ?? ""} />
      </label>
      <fieldset>
        <legend>{t("Freunde einladen")}</legend>
        {friends === null && <div className="muted small">{t("Lade …")}</div>}
        {friends?.length === 0 && <div className="muted small">{t("Noch keine Freunde. Füge unter „Freunde“ welche hinzu.")}</div>}
        {friends?.map((f) => (
          <label key={f.id} className="inline">
            <input type="checkbox" checked={invite.includes(f.id)} onChange={(e) => setInvite((v) => (e.target.checked ? [...v, f.id] : v.filter((x) => x !== f.id)))} />
            {f.name}
          </label>
        ))}
      </fieldset>
      <label>
        {t("Dauer")}
        <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
          {[3, 7, 14, 30].map((d) => (
            <option key={d} value={d}>{tn(d, "{n} Tage", "{n} Tage")}</option>
          ))}
        </select>
      </label>
      {error && <div className="error">{error}</div>}
      <div className="row">
        <button className="primary" disabled={!chosen || invite.length === 0}>{invite.length > 1 ? t("Gruppe starten") : t("Duell starten")}</button>
        <button type="button" onClick={() => onDone(null)}>{t("Abbrechen")}</button>
      </div>
    </form>
  );
}
