import { useEffect, useLayoutEffect, useMemo, useState, type FormEvent } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { Link, useSearchParams } from "react-router-dom";
import { CEFR_LEVELS, COLLECTION_GROUPS, coverage, glyphStatus, levelLabel, levelOptions, MEDIA_TYPES, nextPartTitle, translateMessage, type CatalogCollection, type CollectionGroup, type LangCode, type LevelCheck } from "@vochat/shared";
import { api, ApiError } from "../api/client";
import { extract } from "../api/client";
import { dict, usePacks } from "../lib/dict";
import { useSession, useSyncStatus } from "../session";
import { useActiveLang } from "../lib/lang";
import { commonGlossLang, newMediaCollection, parseItemLines, resolveParent, takenCopy, useCollectionTree } from "../lib/collections";
import { useGlyphIndex, useGlyphProgress } from "../lib/glyphs";
import type { CardRow, MediaCollectionRow } from "../local/collections";
import { CefrBadge, Empty, Lemma } from "../components/ui";
import { CatalogDetail, Coverage, Difficulty, FilteredItemList, LearnList, MEDIA_LABEL } from "../components/WordList";
import { IconCheck, IconStar } from "../components/icons";
import { useDetailView } from "../lib/detail";
import { ListStats } from "../components/ListStats";
import { ListProgressBadge } from "../components/ListProgressBadge";
import { cardLookup, type CardLookup } from "../lib/cards";
import { listProgress } from "../lib/listProgress";
import { TakeCollection } from "../components/TakeCollection";
import { NO_PARENT, ParentPicker, type ParentChoice } from "../components/ParentPicker";
import { FilterMenu } from "../components/FilterMenu";
import { PageHeader } from "../components/PageHeader";
import { IconCollections } from "../components/icons";
import { langName, localText, num, t, tn } from "../lib/i18n";
import "./collections.css";

type Tab = "entdecken" | "lernstand" | "meine";
/** Bereiche melden, ob sie gerade eine Detailansicht zeigen: Dann treten Seitenkopf und Reiter zurück. */
type OnDetail = (open: boolean) => void;

function useReportDetail(open: boolean, report: OnDetail): void {
  useLayoutEffect(() => {
    report(open);
    return () => report(false);
  }, [open, report]);
}

/** Beim Verlassen einer Detailansicht auch `?open=` aus der Adresse nehmen, sonst gälte die Liste weiter als Detailseite. */
function useCloseParam(): () => void {
  const [params, setParams] = useSearchParams();
  return () => {
    if (!params.has("open")) return;
    const next = new URLSearchParams(params);
    next.delete("open");
    setParams(next, { replace: true });
  };
}

/**
 * Sammlungen: Themen (Farben, Tiere …), Medien (Lieder, Bücher, Filme), Grundwortschatz-Listen und
 * eigene Sammlungen – jeweils mit Abgleich, was dir noch fehlt. Dazu „Lernstand“: dein Wortschatz
 * gegen ganze Niveaus (z. B. JLPT N5).
 */
export function CollectionsPage() {
  const { collections } = useSession();
  const [params] = useSearchParams();
  const openParam = params.get("open");
  const mine = (useLiveQuery(() => collections.collections).data ?? []) as MediaCollectionRow[];
  const ownOpen = !!openParam && mine.some((c) => c.id === openParam);
  const [tab, setTab] = useState<Tab>(ownOpen ? "meine" : params.get("tab") === "lernstand" ? "lernstand" : "entdecken");
  useEffect(() => {
    if (ownOpen) setTab("meine");
  }, [ownOpen]);
  const [detail, setDetail] = useState(false);
  return (
    <div className="stack">
      {!detail && (
        <>
          <PageHeader icon={<IconCollections size={22} />} tone="qt-coral" title={t("Sammlungen")} subtitle={t("Themen, Lieder, Grundwortschatz – sieh, was dir noch fehlt")} />
          <div className="segmented three" role="tablist">
            <button className={tab === "entdecken" ? "on" : ""} onClick={() => setTab("entdecken")}>{t("Entdecken")}</button>
            <button className={tab === "lernstand" ? "on" : ""} onClick={() => setTab("lernstand")}>{t("Lernstand")}</button>
            <button className={tab === "meine" ? "on" : ""} onClick={() => setTab("meine")}>{t("Meine")}</button>
          </div>
        </>
      )}
      {tab === "entdecken" && <Discover initialOpen={ownOpen ? null : openParam} onDetail={setDetail} />}
      {tab === "lernstand" && <LevelCheckView onDetail={setDetail} />}
      {tab === "meine" && <MyCollections initialOpen={ownOpen ? openParam : null} onDetail={setDetail} />}
    </div>
  );
}

/* ---------- Entdecken: Themen, Medien, Grundwortschatz ---------- */

const BASICS = "basics";

const GROUPS = Object.keys(COLLECTION_GROUPS) as CollectionGroup[];
const groupOrder = (c: CatalogCollection) => {
  const at = GROUPS.indexOf(c.group as CollectionGroup);
  return at < 0 ? GROUPS.length : at;
};
const titleOf = (c: CatalogCollection) => localText(c.titleText ?? c.title);
/** Niveaus der Wörter; ohne Wortniveaus das der Sammlung. */
const levelsOf = (c: CatalogCollection) => c.levels ?? (c.level ? [c.level] : []);

/** Beim Zurückkommen die gewählte Gruppe ins Bild holen. */
const showSelected = (row: HTMLElement | null) => row?.querySelector(".on")?.scrollIntoView({ block: "nearest", inline: "nearest" });

function LevelTags({ c }: { c: CatalogCollection }) {
  return (
    <span className="level-tags">
      {levelsOf(c).map((l) => <CefrBadge key={l} level={l} lang={c.lang} />)}
    </span>
  );
}

function Discover({ initialOpen = null, onDetail }: { initialOpen?: string | null; onDetail: OnDetail }) {
  const { user, collections, token } = useSession();
  const [lang] = useActiveLang();
  const status = useSyncStatus();
  const onDevice = !!usePacks().metas[`${lang}:${user.nativeLang}`]?.catalog;
  const [type, setType] = useState<string>("");
  const [group, setGroup] = useState<string>("");
  const [level, setLevel] = useState<string>("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<"new" | "rating">("rating");
  const [allLangs, setAllLangs] = useState(false);
  const [list, setList] = useState<CatalogCollection[] | null>(null);
  const [open, setOpen] = useState<string | null>(initialOpen);
  const [basics, setBasics] = useState<CatalogCollection[] | null>(null);
  const [openBasic, setOpenBasic] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cards = (useLiveQuery((q) => collections.cards).data ?? []) as CardRow[];

  // Grundwortschatz: eingebaute Listen nach Niveau (ohne die Einstiegsschritte des Lernpfads).
  useEffect(() => {
    if (type !== BASICS) return;
    setBasics(null);
    dict.paths(lang, user.nativeLang).then((p) => setBasics(p.filter((x) => !x.step))).catch(() => setError(t("Laden fehlgeschlagen.")));
  }, [type, lang, user.nativeLang]);

  // Alles auf einmal laden; Suche und Filter wirken dann sofort und auch auf die übersetzten Titel.
  useEffect(() => {
    let alive = true;
    setList(null);
    dict
      .publicCollections({ kind: "media", sort, lang: allLangs ? undefined : lang }, lang, user.nativeLang, token)
      .then((r) => {
        if (!alive) return;
        setList(r);
        setError(null);
      })
      .catch((err) => alive && setError(err instanceof ApiError && err.status === 0 ? t("Offline – geteilte Medien brauchen eine Verbindung.") : t("Laden fehlgeschlagen.")));
    return () => {
      alive = false;
    };
  }, [sort, token, lang, allLangs, user.nativeLang]);

  const groups = useMemo(() => {
    const present = new Set((list ?? []).filter((c) => !type || c.mediaType === type).map((c) => c.group));
    return GROUPS.filter((g) => present.has(g));
  }, [list, type]);
  const activeGroup = groups.includes(group as CollectionGroup) ? group : "";

  const shown = useMemo(() => {
    const needle = q.trim().toLocaleLowerCase();
    const found = (list ?? []).filter(
      (c) =>
        (!type || c.mediaType === type) &&
        (!activeGroup || c.group === activeGroup) &&
        (!level || levelsOf(c).includes(level as (typeof CEFR_LEVELS)[number])) &&
        (!needle || [c.title, titleOf(c), c.titleText?.en ?? ""].some((x) => x.toLocaleLowerCase().includes(needle))),
    );
    if (sort === "new") return found;
    // Gleich bewertete (meist noch unbewertete) nach Gruppe und Titel, damit man etwas wiederfindet.
    return found.sort(
      (a, b) => (b.rating.average ?? 0) - (a.rating.average ?? 0) || b.rating.count - a.rating.count || groupOrder(a) - groupOrder(b) || titleOf(a).localeCompare(titleOf(b)),
    );
  }, [list, type, activeGroup, level, q, sort]);

  const own = (useLiveQuery(() => collections.collections).data ?? []) as MediaCollectionRow[];
  // Mit „Alle Sprachen“ braucht jede Liste die Karten ihrer Sprache.
  const lookups = useMemo(() => new Map([...new Set((list ?? []).map((c) => c.lang))].map((l) => [l, cardLookup(cards, l)])), [cards, list]);

  useReportDetail(!!open || !!openBasic, onDetail);
  const closeParam = useCloseParam();

  if (open) return <MediaDetail key={open} id={open} lang={lang} cards={cards} onBack={() => { setOpen(null); closeParam(); }} />;
  if (openBasic) return <CatalogDetail id={openBasic} lang={lang} native={user.nativeLang} onBack={() => setOpenBasic(null)} cards={cards} />;

  return (
    <div className="stack">
      <div className="dict-toolbar">
        <input type="search" placeholder={t("Thema, Lied, Buch suchen …")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t("Sammlungen suchen")} />
        <FilterMenu
          active={[type !== "", activeGroup !== "", level !== "", sort !== "rating", allLangs].filter(Boolean).length}
          onReset={() => { setType(""); setGroup(""); setLevel(""); setSort("rating"); setAllLangs(false); }}
        >
          <label>
            {t("Art")}
            <select value={type} onChange={(e) => setType(e.target.value)}>
              <option value="">{t("Alle")}</option>
              {MEDIA_TYPES.map((m) => <option key={m} value={m}>{m === "topic" ? t("Themen") : MEDIA_LABEL[m]}</option>)}
              <option value={BASICS}>{t("Grundwortschatz")}</option>
            </select>
          </label>
          <label>
            {t("Gruppe")}
            <select value={activeGroup} onChange={(e) => setGroup(e.target.value)} disabled={type === BASICS || groups.length < 2}>
              <option value="">{t("Alle Gruppen")}</option>
              {groups.map((g) => <option key={g} value={g}>{t(COLLECTION_GROUPS[g])}</option>)}
            </select>
          </label>
          <label>
            {t("Stufe")}
            <select value={level} onChange={(e) => setLevel(e.target.value)} disabled={type === BASICS}>
              <option value="">{t("Alle Stufen")}</option>
              {levelOptions(lang).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          </label>
          <label>
            {t("Sortierung")}
            <select value={sort} onChange={(e) => setSort(e.target.value as "new" | "rating")} disabled={type === BASICS}>
              <option value="rating">{t("Beste Bewertung")}</option>
              <option value="new">{t("Neueste")}</option>
            </select>
          </label>
          <label className="inline small">
            <input type="checkbox" checked={allLangs} onChange={(e) => setAllLangs(e.target.checked)} />
            {t("Alle Sprachen zeigen (sonst nur {lang})", { lang: langName(lang) })}
          </label>
        </FilterMenu>
      </div>
      {/* Auf breiten Bildschirmen zusätzlich als Schnellwahl, mobil nur im Filtermenü. */}
      <div className="chip-scroll wide-only" role="group" aria-label={t("Art")}>
        <button className={`chip ${type === "" ? "on" : ""}`} aria-pressed={type === ""} onClick={() => setType("")}>{t("Alle")}</button>
        {MEDIA_TYPES.map((m) => (
          <button key={m} className={`chip ${type === m ? "on" : ""}`} aria-pressed={type === m} onClick={() => setType(m)}>{m === "topic" ? t("Themen") : MEDIA_LABEL[m]}</button>
        ))}
        <button className={`chip ${type === BASICS ? "on" : ""}`} aria-pressed={type === BASICS} onClick={() => setType(BASICS)}>{t("Grundwortschatz")}</button>
      </div>
      {type !== BASICS && groups.length > 1 && (
        <div className="chip-scroll wide-only" role="group" aria-label={t("Gruppe")} ref={showSelected}>
          <button className={`chip ${activeGroup === "" ? "on" : ""}`} aria-pressed={activeGroup === ""} onClick={() => setGroup("")}>{t("Alle Gruppen")}</button>
          {groups.map((g) => (
            <button key={g} className={`chip ${activeGroup === g ? "on" : ""}`} aria-pressed={activeGroup === g} onClick={() => setGroup(g)}>{t(COLLECTION_GROUPS[g])}</button>
          ))}
        </div>
      )}
      {!status.online && (
        <div className="warn-box">{onDevice ? t("Offline – du siehst die VoChat-Sammlungen auf diesem Gerät.") : t("Offline – geteilte Medien sind gerade nicht erreichbar.")}</div>
      )}
      {error && <div className="error">{error}</div>}
      {type === BASICS && (
        <ul className="list">
          {basics === null && <li className="muted">{t("Lade …")}</li>}
          {basics?.length === 0 && <Empty>{t("Für {lang} gibt es noch keinen Grundwortschatz nach Niveau. Unter „Lernstand“ findest du die Niveau-Listen.", { lang: langName(lang) })}</Empty>}
          {basics?.map((p) => (
            <li key={p.id} className="card row-card">
              <button className="link" onClick={() => setOpenBasic(p.id)}>{titleOf(p)}</button>
              <div className="muted small">{localText(p.descriptionText ?? p.description)}</div>
              {p.level && <CefrBadge level={p.level} lang={lang} />}
            </li>
          ))}
        </ul>
      )}
      {type !== BASICS && (
        <>
          {list === null && !error && <div className="muted">{t("Lade …")}</div>}
          {list && list.length === 0 && !error && <Empty>{t("Hier gibt es noch nichts. Du kannst unter „Meine“ eine eigene Sammlung anlegen und teilen.")}</Empty>}
          {list && list.length > 0 && (
            <div className="muted small" role="status">{tn(shown.length, "{n} Sammlung", "{n} Sammlungen")}</div>
          )}
          {list && list.length > 0 && shown.length === 0 && <Empty>{t("Nichts passt zu Suche und Filtern.")}</Empty>}
          <ul className="list">
            {shown.map((m) => (
              <li key={m.id} className="card row-card">
                <div className="row">
                  <button className="link collection-title" onClick={() => setOpen(m.id)}>{titleOf(m)}</button>
                  {m.mediaType && <span className="badge subtle">{MEDIA_LABEL[m.mediaType as keyof typeof MEDIA_LABEL]}</span>}
                  {allLangs && <span className="badge">{langName(m.lang)}</span>}
                  <span className="spacer" />
                  {m.rating.count > 0 && <Difficulty value={m.rating.average} count={m.rating.count} />}
                </div>
                <div className="row collection-meta">
                  <span className="muted small">{tn(m.itemCount, "{n} Wort", "{n} Wörter")} · {t("von {name}", { name: m.ownerName })}</span>
                  <Progress c={m} own={own} lookup={lookups.get(m.lang)!} />
                  <span className="spacer" />
                  <LevelTags c={m} />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      {user.learnLangs.length === 0 && <div className="muted small">{t("Tipp: Lernsprache im Profil wählen.")}</div>}
    </div>
  );
}

/** In der Liste: schon übernommen, und wie viel davon man schon gelernt hat. */
function Progress({ c, own, lookup }: { c: CatalogCollection; own: MediaCollectionRow[]; lookup: CardLookup }) {
  const taken = useMemo(() => !!takenCopy(own, c), [own, c]);
  const progress = useMemo(() => listProgress(c.words, lookup), [c, lookup]);
  return (
    <>
      <ListProgressBadge progress={progress} />
      {taken && <span className="badge collection-taken"><IconCheck size={12} aria-hidden /> {t("übernommen")}</span>}
    </>
  );
}

function MediaDetail({ id, lang, cards, onBack }: { id: string; lang: LangCode; cards: CardRow[]; onBack: () => void }) {
  const { user, token } = useSession();
  const [detail, setDetail] = useState<(CatalogCollection & { myRating: number | null }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  /** Nur Wörter dieser Stufe zeigen und lernen; "" = alle. */
  const [level, setLevel] = useState("");
  useDetailView();

  const load = () =>
    dict
      .publicCollection(lang, id, user.nativeLang, token)
      .then(setDetail)
      .catch(() => setError(t("Medium nicht verfügbar.")));

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, token, user.nativeLang]);

  if (error || !detail?.items)
    return (
      <div className="stack">
        <PageHeader icon={<IconCollections size={22} />} tone="qt-coral" title={t("Sammlungen")} back={onBack} />
        {error ? <div className="error">{error}</div> : <div className="muted">{t("Lade …")}</div>}
      </div>
    );
  const detailItems = detail.items;
  const title = titleOf(detail);
  const description = localText(detail.descriptionText ?? detail.description);
  const levels = CEFR_LEVELS.map((l) => ({ level: l, count: detailItems.filter((i) => i.cefr === l).length })).filter((l) => l.count > 0);
  const shown = level ? detailItems.filter((i) => i.cefr === level) : detailItems;
  const cov = coverage(shown, cards);
  const missing = cov.missing;

  const rate = async (difficulty: number) => {
    if (!token) return;
    setSaving(true);
    try {
      await api.rate(token, id, difficulty);
      await load();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="stack">
      <PageHeader icon={<IconCollections size={22} />} tone="qt-coral" title={title} back={onBack} />
      <div className="card stack">
        {detail.mediaType && <div><span className="badge subtle">{MEDIA_LABEL[detail.mediaType as keyof typeof MEDIA_LABEL]}</span></div>}
        <p className="muted">{description}</p>
        <div className="muted small">{t("von {name}", { name: detail.ownerName })} · {tn(detail.itemCount, "{n} Wort", "{n} Wörter")}</div>
        {levels.length > 1 && (
          <div className="chip-scroll" role="group" aria-label={t("Stufe")}>
            <button className={`chip ${level === "" ? "on" : ""}`} aria-pressed={level === ""} onClick={() => setLevel("")}>{t("Alle Stufen")}</button>
            {levels.map((l) => (
              <button key={l.level} className={`chip ${level === l.level ? "on" : ""}`} aria-pressed={level === l.level} onClick={() => setLevel(l.level)}>
                {levelLabel(detail.lang, l.level)} <span className="chip-count">{num(l.count)}</span>
              </button>
            ))}
          </div>
        )}
        <Coverage {...cov} />
        <ListStats items={shown} lang={detail.lang} cards={cards} />
        <div className="row">
          <LearnList key={level} items={shown} missing={missing} lang={detail.lang} title={level ? `${title} · ${levelLabel(detail.lang, level)}` : title} back={`/collections?open=${encodeURIComponent(id)}`} />
          <TakeCollection detail={detail} />
        </div>
        <div className="stack">
          <div className="row">
            <span className="muted">{t("Schwierigkeit:")}</span>
            <Difficulty value={detail.rating.average} count={detail.rating.count} />
          </div>
          {token ? (
            <div className="row" role="radiogroup" aria-label={t("Schwierigkeit bewerten")}>
              {[1, 2, 3, 4, 5].map((d) => (
                <button key={d} className={`star ${detail.myRating && d <= detail.myRating ? "on" : ""}`} disabled={saving} onClick={() => rate(d)} aria-label={t("{n} von 5", { n: d })}>
                  <IconStar size={18} fill="currentColor" aria-hidden />
                </button>
              ))}
              <span className="muted small">{detail.myRating ? t("Deine Bewertung: {n}", { n: detail.myRating }) : t("Bewerte die Schwierigkeit")}</span>
            </div>
          ) : (
            <div className="muted small">{t("Zum Bewerten bitte unter Profil ein Konto anlegen.")}</div>
          )}
        </div>
      </div>
      <FilteredItemList items={shown} lang={detail.lang} cards={cards} />
    </div>
  );
}


/* ---------- Meine Sammlungen ---------- */

function MyCollections({ initialOpen = null, onDetail }: { initialOpen?: string | null; onDetail: OnDetail }) {
  const { collections, token, engine } = useSession();
  const [lang] = useActiveLang();
  const cards = (useLiveQuery((q) => collections.cards).data ?? []) as CardRow[];
  const tree = useCollectionTree();
  /** Neue Sammlung anlegen, wahlweise gleich als Teil einer anderen. */
  const [creating, setCreating] = useState<{ parentId: string | null } | null>(null);
  const [openId, setOpenId] = useState<string | null>(initialOpen);
  const visible = [...tree.roots].sort((a, b) => b.createdAt - a.createdAt);
  const open = openId ? tree.get(openId) : null;
  useReportDetail(!!open && !creating, onDetail);
  const closeParam = useCloseParam();
  const show = (id: string | null) => {
    setOpenId(id);
    if (!id) closeParam();
  };

  if (creating) return <CreateCollection onDone={() => setCreating(null)} defaultLang={creating.parentId ? (tree.get(creating.parentId)!.lang as LangCode) : lang} parentId={creating.parentId} />;
  if (open) return <OwnDetail key={open.id} c={open} tree={tree} cards={cards} onOpen={show} onAdd={() => setCreating({ parentId: open.id })} engine={engine} token={token} />;

  return (
    <div className="stack">
      <div className="row">
        <span className="muted small">{tn(visible.length, "{n} eigene Sammlung", "{n} eigene Sammlungen")}{token ? "" : ` ${t("(lokal, ohne Konto)")}`}</span>
        <span className="spacer" />
        <button className="primary" onClick={() => setCreating({ parentId: null })}>{t("+ Neue Sammlung")}</button>
      </div>
      {visible.length === 0 && <Empty>{t("Lege eine Sammlung für ein Lied, Buch oder einen Film an – oder einen eigenen Lernpfad. Ein Buch kann Teile haben, z. B. Kapitel oder Seiten.")}</Empty>}
      <ul className="list">
        {visible.map((c) => <OwnRow key={c.id} c={c} tree={tree} cards={cards} onOpen={setOpenId} />)}
      </ul>
      {!token && visible.some((c) => c.visibility === "public") && (
        <div className="muted small">{t("Geteilte Sammlungen werden erst mit Konto veröffentlicht.")}</div>
      )}
    </div>
  );
}

/** Zeile einer eigenen Sammlung; Wörter und Fortschritt zählen samt allen Teilen. */
function OwnRow({ c, tree, cards, onOpen }: { c: MediaCollectionRow; tree: ReturnType<typeof useCollectionTree>; cards: CardRow[]; onOpen: (id: string) => void }) {
  const cov = useMemo(() => coverage(tree.words(c.id), cards), [tree, c.id, cards]);
  const parts = tree.children(c.id).length;
  return (
    <li className="card row-card">
      <div className="row">
        <button className="link" onClick={() => onOpen(c.id)}>{c.title}</button>
        <span className="badge subtle">{c.kind === "path" ? t("Lernpfad") : MEDIA_LABEL[(c.mediaType ?? "other") as keyof typeof MEDIA_LABEL]}</span>
        {c.visibility === "public" && <span className="badge">{t("geteilt")}</span>}
        <span className="spacer" />
        <span className="muted small">
          {parts > 0 && `${tn(parts, "{n} Teil", "{n} Teile")} · `}{tn(cov.total, "{n} Wort", "{n} Wörter")} · {t("{n} % bekannt", { n: Math.round(cov.ratio * 100) })}
        </span>
      </div>
    </li>
  );
}

function CreateCollection({ onDone, defaultLang, parentId = null }: { onDone: () => void; defaultLang: LangCode; parentId?: string | null }) {
  const { collections, user, token } = useSession();
  const [kind, setKind] = useState<"path" | "media">("media");
  const tree = useCollectionTree();
  const [parent, setParent] = useState<ParentChoice>(parentId ? { id: parentId, newTitle: null } : NO_PARENT);
  const [mediaType, setMediaType] = useState<(typeof MEDIA_TYPES)[number]>((parentId ? tree.get(parentId)?.mediaType : null) ?? "song");
  const [title, setTitle] = useState(() => (parentId ? nextPartTitle(tree.children(parentId).map((c) => c.title)) : ""));
  const [description, setDescription] = useState("");
  const lang = defaultLang; // Fokussprache
  const [level, setLevel] = useState<string>("");
  const [text, setText] = useState("");
  const [share, setShare] = useState(false);
  /** Bedeutungen aus dem Wörterbuch-Abgleich samt ihrer Sprache (Lemma → Bedeutung); die Textzeilen tragen die Sprache nicht. */
  const [extracted, setExtracted] = useState<Record<string, { gloss: string; glossLang: string }>>({});
  // Unveränderte Abgleich-Zeilen behalten die Sprache ihres Treffers (z. B. englischer Rückfall);
  // getippte oder geänderte Bedeutungen gelten als Muttersprache.
  const items = useMemo(
    () =>
      parseItemLines(text, lang).map((i) => ({
        ...i,
        glossLang: i.gloss ? (extracted[i.lemma]?.gloss === i.gloss ? extracted[i.lemma].glossLang : user.nativeLang) : null,
      })),
    [text, lang, extracted, user.nativeLang],
  );
  const [extractInfo, setExtractInfo] = useState<string | null>(null);

  /** Ersetzt den Text durch die im Wörterbuch gefundenen Wörter (mit Bedeutung), unbekannte bleiben als Hinweis. */
  const [source, setSource] = useState("");

  /**
   * Text (z. B. Liedtext, Buchkapitel) einmalig auswerten: alle vorkommenden Wörter werden als
   * Wortliste übernommen, der Text selbst wird verworfen und nie gespeichert. Wörter ohne
   * Wörterbucheintrag bleiben in der Liste und verknüpfen sich später automatisch.
   */
  const extractFromSource = async () => {
    try {
      const { matches, unknown } = await extract(lang, source, user.nativeLang);
      const lines = [
        ...matches.map((m) => {
          const pron = m.romanization ? ` [${m.romanization}]` : "";
          return m.gloss ? `${m.lemma}${pron} = ${m.gloss}` : `${m.lemma}${pron}`;
        }),
        ...unknown,
      ];
      setExtracted((prev) => {
        const next = { ...prev };
        for (const m of matches) if (m.gloss) next[m.lemma] = { gloss: m.gloss, glossLang: m.glossLang ?? user.nativeLang };
        return next;
      });
      setText((prev) => [prev.trim(), ...lines].filter(Boolean).join("\n"));
      setSource("");
      const counts = { total: matches.length + unknown.length, found: matches.length, unknown: unknown.length };
      setExtractInfo(
        unknown.length
          ? t("{total} Wörter übernommen: {found} aus dem Wörterbuch, {unknown} noch ohne Eintrag (werden verknüpft, sobald es sie gibt). Der Text selbst wurde nicht gespeichert.", counts)
          : t("{total} Wörter übernommen: {found} aus dem Wörterbuch. Der Text selbst wurde nicht gespeichert.", counts),
      );
    } catch {
      setExtractInfo(t("Auswertung fehlgeschlagen (offline?)."));
    }
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || parent.newTitle?.trim() === "") return;
    const type = kind === "media" ? mediaType : null;
    const row = newMediaCollection({
      kind,
      mediaType: type,
      title: title.trim(),
      description: description.trim(),
      lang,
      level: level || null,
      visibility: share && items.length > 0 ? "public" : "private",
      ownerName: user.name,
      parentId: resolveParent(collections, tree, parent, { lang, mediaType: type, ownerName: user.name, glossLang: user.nativeLang }),
      glossLang: commonGlossLang(items, user.nativeLang), // getippt = Muttersprache, Wörterbuch-Treffer behalten ihre Sprache
      items,
    });
    void collections.collections.insert(row);
    onDone();
  };

  return (
    <form className="card stack" onSubmit={submit}>
      <h2>{t("Neue Sammlung")}</h2>
      <div className="segmented">
        <button type="button" className={kind === "media" ? "on" : ""} onClick={() => setKind("media")}>{t("Medium")}</button>
        <button type="button" className={kind === "path" ? "on" : ""} onClick={() => setKind("path")}>{t("Lernpfad")}</button>
      </div>
      {kind === "media" && (
        <label>
          {t("Art")}
          <select value={mediaType} onChange={(e) => setMediaType(e.target.value as (typeof MEDIA_TYPES)[number])}>
            {MEDIA_TYPES.map((m) => (
              <option key={m} value={m}>{MEDIA_LABEL[m]}</option>
            ))}
          </select>
        </label>
      )}
      <label>
        {t("Titel")}
        <input required value={title} onChange={(e) => setTitle(e.target.value)} maxLength={160} />
      </label>
      <ParentPicker tree={tree} lang={lang} value={parent} onChange={setParent} />
      <label>
        {t("Niveau (optional) · Sprache: {lang}", { lang: langName(lang) })}
        <select value={level} onChange={(e) => setLevel(e.target.value)}>
          <option value="">–</option>
          {levelOptions(lang).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <label>
        {t("Beschreibung")}
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} rows={2} />
      </label>
      <label>
        {t("Text auswerten (optional, z. B. ein Liedtext, den du besitzt)")}
        <textarea
          value={source}
          onChange={(e) => setSource(e.target.value)}
          rows={5}
          placeholder={t("Text einfügen – es werden nur die vorkommenden Wörter übernommen, der Text wird nicht gespeichert.")}
          dir={lang === "fa" ? "rtl" : "ltr"}
        />
      </label>
      <div className="row">
        <button type="button" onClick={extractFromSource} disabled={!source.trim()}>
          {t("Wörter aus Text übernehmen")}
        </button>
      </div>
      <label>
        {t("Wortliste (eine Zeile pro Wort, optional „wort [aussprache] = bedeutung“)")}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder={"Haus = house\nآب [āb] = Wasser\nHund"} /> {/* i18n-ok: Beispiel mit Lernwörtern */}
      </label>
      <div className="muted small">{tn(items.length, "{n} Wort in der Liste", "{n} Wörter in der Liste")}{items.length === 0 && ` – ${t("leer speichern geht auch, z. B. für ein Buch, dessen Seiten du später hinzufügst")}`}</div>
      {extractInfo && <div className="muted small" role="status">{extractInfo}</div>}
      <label className="inline">
        <input type="checkbox" checked={share && items.length > 0} onChange={(e) => setShare(e.target.checked)} disabled={!token || items.length === 0} />
        {t("Mit anderen teilen")} {token ? "" : t("(Konto nötig)")}
      </label>
      <div className="row">
        <button className="primary" disabled={!title.trim() || parent.newTitle?.trim() === ""}>{t("Speichern")}</button>
        <button type="button" onClick={onDone}>{t("Abbrechen")}</button>
      </div>
    </form>
  );
}

function OwnDetail({ c, tree, cards, onOpen, onAdd, engine, token }: { c: MediaCollectionRow; tree: ReturnType<typeof useCollectionTree>; cards: CardRow[]; onOpen: (id: string | null) => void; onAdd: () => void; engine: { getStatus: () => { enabled: boolean } }; token: string | null }) {
  const { collections } = useSession();
  useDetailView();
  const items = useMemo(() => tree.words(c.id), [tree, c.id]);
  const parts = tree.children(c.id);
  const above = tree.path(c.id).slice(0, -1);
  const parent = above.at(-1) ?? null;
  const cov = useMemo(() => coverage(items, cards), [items, cards]);
  // Bedeutungen ohne eigene Angabe stehen in der Sprache der Sammlung.
  const learnItems = useMemo(() => items.map((i) => ({ ...i, glossLang: i.glossLang ?? c.glossLang ?? null })), [items, c.glossLang]);
  const missing = useMemo(() => coverage(learnItems, cards).missing, [learnItems, cards]);
  const onBack = () => onOpen(parent?.id ?? null);
  const moveTo = (id: string, parentId: string | null) =>
    collections.collections.update(id, (d) => {
      d.parentId = parentId;
      d.updatedAt = Date.now();
    });
  const remove = () => {
    // Teile gehen nicht verloren: Sie rücken eine Ebene nach oben.
    for (const p of parts) moveTo(p.id, parent?.id ?? null);
    collections.collections.update(c.id, (d) => {
      d.deleted = true;
      d.updatedAt = Date.now();
    });
    onBack();
  };
  const toggleShare = () => {
    collections.collections.update(c.id, (d) => {
      d.visibility = d.visibility === "public" ? "private" : "public";
      d.updatedAt = Date.now();
    });
  };
  return (
    <div className="stack">
      <PageHeader icon={<IconCollections size={22} />} tone="qt-coral" title={c.title} back={onBack} />
      <div className="card stack">
        {above.length > 0 && (
          <nav className="crumbs muted small" aria-label={t("Pfad")}>
            {above.map((a) => <span key={a.id}><button className="link small" onClick={() => onOpen(a.id)}>{a.title}</button> › </span>)}
          </nav>
        )}
        {c.description && <p className="muted">{c.description}</p>}
        <Coverage {...cov} />
        <ListStats items={items} lang={c.lang as LangCode} cards={cards} />
        <div className="row">
          <LearnList items={learnItems} missing={missing} lang={c.lang as LangCode} title={tree.label(c.id)} back={`/collections?open=${encodeURIComponent(c.id)}`} />
          <button onClick={toggleShare} disabled={!token || engine.getStatus().enabled === false || (c.items.length === 0 && c.visibility !== "public")}>
            {c.visibility === "public" ? t("Nicht mehr teilen") : t("Teilen")}
          </button>
          <span className="spacer" />
          <button className="danger" onClick={remove}>{t("Löschen")}</button>
        </div>
        {!token && <div className="muted small">{t("Teilen ist mit Konto möglich.")}</div>}
        {parts.length > 0 && (
          <div className="muted small">
            {t("Oben zählen alle Wörter samt Teilen. Geteilt werden nur Wörter, die direkt hier liegen. Beim Löschen bleiben die Teile erhalten und rücken eine Ebene nach oben.")}
          </div>
        )}
        <ParentPicker tree={tree} lang={c.lang as LangCode} moving={c.id} allowNew={false} value={{ id: parent?.id ?? null, newTitle: null }} onChange={(v) => moveTo(c.id, v.id)} />
      </div>
      <section className="stack">
        <div className="row">
          <h3 className="section-title">{t("Teile ({n})", { n: parts.length })}</h3>
          <span className="spacer" />
          <button onClick={onAdd}>{t("+ Teil hinzufügen")}</button>
        </div>
        {parts.length > 0 && <ul className="list">{parts.map((p) => <OwnRow key={p.id} c={p} tree={tree} cards={cards} onOpen={onOpen} />)}</ul>}
      </section>
      <h3 className="section-title">{parts.length > 0 ? t("Alle Wörter ({n})", { n: items.length }) : t("Wörter ({n})", { n: items.length })}</h3>
      <FilteredItemList items={items} lang={c.lang as LangCode} cards={cards} defaultGlossLang={c.glossLang ?? null} />
    </div>
  );
}


/* ---------- Lernstand: dein Wortschatz gegen ganze Niveaus ---------- */

function LevelCheckView({ onDetail }: { onDetail: OnDetail }) {
  const { user, collections } = useSession();
  const [lang, , learning] = useActiveLang();
  const [checks, setChecks] = useState<LevelCheck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<LevelCheck | null>(null);
  useDetailView(!!open);
  useReportDetail(!!open, onDetail);
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const { glyphs } = useGlyphIndex(lang);
  const glyphProgress = useGlyphProgress(lang);

  useEffect(() => {
    setChecks(null);
    setOpen(null);
    setError(null);
    dict.levels(lang, user.nativeLang).then(setChecks).catch(() => setError(t("Niveau-Listen konnten nicht geladen werden.")));
  }, [lang, user.nativeLang]);

  const results = useMemo(() => (checks ?? []).map((c) => ({ check: c, cov: coverage(c.items, cards) })), [checks, cards]);

  // Kanji je JLPT-Stufe (aus dem Zeichen-Index): „sicher“ = Lesen wird schon wiederholt.
  const kanji = useMemo(() => {
    if (!glyphs || lang !== "ja") return [];
    return [5, 4, 3, 2, 1].map((n) => {
      const list = glyphs.filter((g) => g.script === "kanji" && g.jlpt === n);
      let known = 0;
      let seen = 0;
      for (const g of list) {
        const row = glyphProgress.get(g.c);
        if (!row?.read && !row?.write) continue;
        seen++;
        const s = glyphStatus(row.read ?? row.write);
        if (s === "review" || s === "mastered") known++;
      }
      return { level: `N${n}`, total: list.length, known, seen };
    });
  }, [glyphs, glyphProgress, lang]);

  if (learning.length === 0) return <Empty>{t("Wähle unter Profil eine Lernsprache.")}</Empty>;

  if (open) {
    const cov = coverage(open.items, cards);
    return (
      <div className="stack">
        <PageHeader icon={<IconCollections size={22} />} tone="qt-coral" title={translateMessage(open.label)} back={() => setOpen(null)} />
        <div className="card stack">
          <p className="muted small">{translateMessage(open.description)}</p>
          <Coverage {...cov} />
          <div className="row wrap">
            <LearnList items={open.items} missing={cov.missing} lang={lang} title={translateMessage(open.label)} back="/collections?tab=lernstand" />
          </div>
        </div>
        <FilteredItemList key={open.id} items={open.items} lang={lang} cards={cards} unlisted limit={500} />
      </div>
    );
  }

  return (
    <div className="stack">
      <div className="muted small">
        {t("Wie viel kannst du schon von einem Niveau? Abgeglichen werden alle Wörter in deinem Wortschatz.")}
      </div>
      {error && <div className="error">{error}</div>}
      {checks === null && !error && <div className="muted">{t("Lade …")}</div>}
      {checks?.length === 0 && <Empty>{t("Für {lang} gibt es noch keine Niveau-Listen.", { lang: langName(lang) })}</Empty>}
      <ul className="list">
        {results.map(({ check, cov }) => (
          <li key={check.id} className="card row-card">
            <div className="row">
              <button className="link" onClick={() => setOpen(check)}><b>{translateMessage(check.label)}</b></button>
              {check.estimated && <span className="badge subtle" title={t("Stufen nach Häufigkeit geschätzt")}>{t("geschätzt")}</span>}
              {check.nonCommercial && <span className="badge subtle" title={t("Quelle nur für nicht-kommerzielle Nutzung lizenziert")}>{t("nicht kommerziell")}</span>}
              <span className="spacer" />
              <span className="small"><b>{t("{n} %", { n: Math.round(cov.ratio * 100) })}</b> {t("sicher")}</span>
            </div>
            <Coverage {...cov} />
          </li>
        ))}
      </ul>
      {kanji.length > 0 && (
        <section className="stack">
          <h3 className="section-title">{t("Kanji nach JLPT-Stufe")}</h3>
          <ul className="list">
            {kanji.map((k) => (
              <li key={k.level} className="card row-card">
                <div className="row">
                  <b>{levelLabel("ja", k.level === "N5" ? "A1" : k.level === "N4" ? "A2" : k.level === "N3" ? "B1" : k.level === "N2" ? "B2" : "C1")} · {t("{n} Kanji", { n: k.total })}</b>
                  <span className="spacer" />
                  <span className="small">{t("{known} sicher · {seen} geübt", { known: k.known, seen: k.seen })}</span>
                </div>
                <div className="coverage"><div className="bar"><span style={{ width: `${k.total ? Math.round((k.known / k.total) * 100) : 0}%` }} /></div></div>
              </li>
            ))}
          </ul>
        </section>
      )}
      {checks && checks.length > 0 && (
        <div className="muted small">
          {t("Quellen:")}{" "}
          {[...new Set(checks.filter((c) => c.id.startsWith("file:")).map((c) => c.description))].map((d) => (
            <p key={d}>{translateMessage(d)}</p>
          ))}
          <Link to="/about">{t("Alle Quellen und Lizenzen")}</Link>
        </div>
      )}
    </div>
  );
}
