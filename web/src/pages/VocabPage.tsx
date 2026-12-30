import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { cefrIndex, lemmaKey, levelLabel, levelOptions, type LangCode } from "@vochat/shared";
import { useSession, useSyncStatus } from "../session";
import { langName, num, t, tn } from "../lib/i18n";
import type { CardRow, MediaCollectionRow } from "../local/collections";
import { addOwnWord, cardSearchKey, resolveCardLink } from "../lib/cards";
import { LexemeInfo } from "../components/LexemeInfo";
import { useActiveLang } from "../lib/lang";
import { linkWithDictionary } from "../lib/linker";
import { Empty } from "../components/ui";
import { WordView } from "../components/WordView";
import { CardEditor } from "../components/CardEditor";
import { CardLearning } from "../components/CardLearning";
import { CardUpdates } from "../components/CardUpdates";
import { PageHeader } from "../components/PageHeader";
import { CardExtras } from "../components/CardExtras";
import { IconDictionary, IconNotes, IconPlus, IconVocab } from "../components/icons";
import { DictionaryBrowser, firstLetter } from "../components/DictionaryBrowser";
import { WordDetails } from "../components/WordDetails";

const STATUS_LABEL: Record<CardRow["status"], string> = {
  new: t("neu"),
  learning: t("lernend"),
  review: t("wiederholen"),
  mastered: t("gemeistert"),
};


const STATUS_ORDER: CardRow["status"][] = ["new", "learning", "review", "mastered"];

type Sort = "alpha" | "alpha_desc" | "level" | "status" | "due" | "added" | "rank";
type Group = "none" | "level" | "status" | "letter";

const SORT_LABEL: Record<Sort, string> = {
  alpha: t("Alphabetisch A–Z"),
  alpha_desc: t("Alphabetisch Z–A"),
  level: t("Nach Niveau"),
  status: t("Nach Status"),
  due: t("Als Nächstes fällig"),
  added: t("Zuletzt hinzugefügt"),
  rank: t("Häufigste zuerst"),
};

/** Niveau-Index zum Sortieren; ohne Niveau ans Ende. */
const levelRank = (c: CardRow) => (cefrIndex(c.cefr) < 0 ? 99 : cefrIndex(c.cefr));

function comparator(sort: Sort, lang: string): (a: CardRow, b: CardRow) => number {
  const alpha = (a: CardRow, b: CardRow) => a.lemma.localeCompare(b.lemma, lang);
  switch (sort) {
    case "alpha":
      return alpha;
    case "alpha_desc":
      return (a, b) => alpha(b, a);
    case "level":
      return (a, b) => levelRank(a) - levelRank(b) || alpha(a, b);
    case "status":
      return (a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || alpha(a, b);
    case "due":
      // Neue Karten haben noch keinen Termin – ans Ende.
      return (a, b) => Number(a.status === "new") - Number(b.status === "new") || a.dueAt - b.dueAt || alpha(a, b);
    case "added":
      return (a, b) => b.createdAt - a.createdAt;
    case "rank":
      return (a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || alpha(a, b);
  }
}

/** Gruppe einer Karte: Schlüssel zum Ordnen der Gruppen und Überschrift. */
function groupOf(group: Group, c: CardRow, lang: string): { order: number | string; label: string } {
  switch (group) {
    case "level":
      return { order: levelRank(c), label: c.cefr ? levelLabel(lang, c.cefr) : t("ohne Niveau") };
    case "status":
      return { order: STATUS_ORDER.indexOf(c.status), label: STATUS_LABEL[c.status] };
    case "letter": {
      const l = firstLetter(c.lemma, lang);
      return { order: l, label: l };
    }
    default:
      return { order: 0, label: "" };
  }
}

type ListRow = { kind: "head"; label: string; count: number } | { kind: "card"; card: CardRow };

/** Wortliste: eigener Wortschatz (lokal, virtualisiert) oder das ganze Wörterbuch (seitenweise). */
export function VocabPage() {
  const { collections } = useSession();
  const cards = (useLiveQuery((q) => collections.cards).data ?? []) as CardRow[];
  const [lang] = useActiveLang(); // Fokussprache
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "dict" ? "dict" : "mine";
  const langCount = cards.filter((c) => !c.deleted && c.lang === lang).length;

  return (
    <div className="stack">
      <PageHeader icon={<IconVocab size={22} />} title={t("Wortschatz")} subtitle={tn(langCount, "{n} Wörter in {lang}", "{n} Wörter in {lang}", { lang: langName(lang) })}
        actions={<Link to="/notes" className="button small-btn"><IconNotes size={16} aria-hidden /> {t("Notizen")}</Link>}
      />
      <div className="segmented" role="tablist" aria-label={t("Ansicht")}>
        <button role="tab" aria-selected={tab === "mine"} className={tab === "mine" ? "on" : ""} onClick={() => setParams({})}>{t("Mein Wortschatz")}</button>
        <button role="tab" aria-selected={tab === "dict"} className={tab === "dict" ? "on" : ""} onClick={() => setParams({ tab: "dict" })}>
          <IconDictionary size={16} aria-hidden /> {t("Wörterbuch")}
        </button>
      </div>
      {tab === "dict" ? <DictionaryBrowser lang={lang} /> : <MyWords cards={cards} />}
    </div>
  );
}

/** Eigene Karten: Suche, Filter (Status, Niveau, Wörterbuch), Sortierung, Gruppierung; die Liste ist virtualisiert. */
function MyWords({ cards }: { cards: CardRow[] }) {
  const { collections, user } = useSession();
  const status = useSyncStatus();
  const own = (useLiveQuery((q) => collections.collections).data ?? []) as MediaCollectionRow[];
  const [query, setQuery] = useState("");
  const [lang] = useActiveLang();
  const [status_, setStatus] = useState<CardRow["status"] | "all">("all");
  const [level, setLevel] = useState("");
  const [link, setLink] = useState<"all" | "linked" | "unlinked">("all");
  const [sort, setSort] = useState<Sort>("alpha");
  const [group, setGroup] = useState<Group>("none");
  const [editing, setEditing] = useState<string | null>(null);
  const [detailsId, setDetailsId] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // Deep-Link aus Notizen: /vocab?card=<id> zeigt genau diese Karte (geöffnet).
  const [params, setParams] = useSearchParams();
  // Verweis über die ID oder – falls die Karte neu angelegt wurde – über Sprache + Wortschlüssel.
  const linked = params.get("card") ? resolveCardLink(cards, { id: params.get("card")!, key: params.get("key") ?? undefined }) : undefined;
  const only = params.get("card") ? (linked?.id ?? params.get("card")) : null;
  useEffect(() => {
    if (only) setEditing(only);
  }, [only]);

  const visible = useMemo(() => {
    const q = lemmaKey(query);
    const cmp = comparator(sort, lang);
    const byGroup = (a: CardRow, b: CardRow) => {
      const ga = groupOf(group, a, lang).order;
      const gb = groupOf(group, b, lang).order;
      return typeof ga === "number" && typeof gb === "number" ? ga - gb : String(ga).localeCompare(String(gb), lang);
    };
    return cards
      .filter((c) => !c.deleted)
      .filter((c) => !only || c.id === only)
      .filter((c) => !!only || c.lang === lang)
      .filter((c) => status_ === "all" || c.status === status_)
      .filter((c) => !level || (level === "none" ? !c.cefr : c.cefr === level))
      .filter((c) => link === "all" || (link === "linked" ? !!c.lexemeId : !c.lexemeId))
      .filter((c) => !q || cardSearchKey(c).includes(q))
      .sort((a, b) => byGroup(a, b) || cmp(a, b));
  }, [cards, query, lang, status_, level, link, sort, group, only]);

  // Mit Gruppierung: Überschrift (mit Anzahl) vor jeder Gruppe.
  const rows = useMemo(() => {
    const out: ListRow[] = [];
    let head: Extract<ListRow, { kind: "head" }> | null = null;
    for (const card of visible) {
      if (group !== "none") {
        const label = groupOf(group, card, lang).label;
        if (!head || head.label !== label) out.push((head = { kind: "head", label, count: 0 }));
        head.count++;
      }
      out.push({ kind: "card", card });
    }
    return out;
  }, [visible, group, lang]);

  const unlinkedCount = cards.filter((c) => !c.deleted && c.lang === lang && !c.lexemeId).length;

  const linkNow = async () => {
    setSyncMsg(t("Gleiche mit dem Wörterbuch ab …"));
    try {
      const r = await linkWithDictionary(collections, cards, own, user.nativeLang, { force: true });
      setSyncMsg(`${t("{n} neu verknüpft", { n: r.linked })} · ${t("{n} aktualisiert", { n: r.refreshed })}${r.items ? ` · ${t("{n} Sammlungswörter verknüpft", { n: r.items })}` : ""}`);
    } catch {
      setSyncMsg(t("Abgleich nicht möglich (offline?)."));
    }
  };

  // Im Seiten-Scroll virtualisieren: nur sichtbare Zeilen rendern; Höhen werden gemessen (Bearbeiten klappt auf).
  const listRef = useRef<HTMLDivElement>(null);
  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: (i) => (rows[i]?.kind === "head" ? 40 : 76),
    getItemKey: (i) => {
      const r = rows[i];
      return !r ? i : r.kind === "head" ? `h-${r.label}` : r.card.id;
    },
    overscan: 8,
    scrollMargin: listRef.current?.offsetTop ?? 0,
  });
  const details = detailsId ? cards.find((c) => c.id === detailsId) : undefined;

  return (
    <>
      {only && <div className="row"><button className="small-btn" onClick={() => setParams({})}>{t("Alle Wörter anzeigen")}</button></div>}
      <CardUpdates cards={cards} />
      <div className="review-toolbar">
        <input type="search" className="review-search" placeholder={t("Wort, Übersetzung, Beispiel, Notiz …")} value={query} onChange={(e) => setQuery(e.target.value)} aria-label={t("Wortliste durchsuchen")} />
        <select value={status_} onChange={(e) => setStatus(e.target.value as CardRow["status"] | "all")} aria-label={t("Status")}>
          <option value="all">{t("Alle Status")}</option>
          {STATUS_ORDER.map((k) => (
            <option key={k} value={k}>{STATUS_LABEL[k]}</option>
          ))}
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label={t("Niveau")}>
          <option value="">{t("Alle Niveaus")}</option>
          {levelOptions(lang).map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
          <option value="none">{t("ohne Niveau")}</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label={t("Sortierung")}>
          {(Object.keys(SORT_LABEL) as Sort[]).map((k) => (
            <option key={k} value={k}>{SORT_LABEL[k]}</option>
          ))}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value as Group)} aria-label={t("Gruppieren")}>
          <option value="none">{t("Nicht gruppieren")}</option>
          <option value="level">{t("Nach Niveau gruppieren")}</option>
          <option value="status">{t("Nach Status gruppieren")}</option>
          <option value="letter">{t("Nach Anfangsbuchstabe")}</option>
        </select>
      </div>
      <div className="row">
        <div className="chips">
          <button className={`chip ${link === "all" ? "on" : ""}`} onClick={() => setLink("all")}>{t("Alle")}</button>
          <button className={`chip ${link === "linked" ? "on" : ""}`} onClick={() => setLink("linked")}>{t("Im Wörterbuch")}</button>
          <button className={`chip ${link === "unlinked" ? "on" : ""}`} onClick={() => setLink("unlinked")}>
            {t("Nur eigene")}{unlinkedCount ? ` (${num(unlinkedCount)})` : ""}
          </button>
        </div>
        <span className="spacer" />
        <button className="small-btn" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>{t("+ Eigenes Wort")}</button>
        <button className="small-btn" onClick={linkNow} disabled={!status.online}>{t("Mit Wörterbuch abgleichen")}</button>
      </div>
      {adding && <OwnWordForm onDone={() => setAdding(false)} />}
      {syncMsg && <div className="muted small" role="status">{syncMsg}</div>}
      <div className="muted small">{tn(visible.length, "{n} Vokabeln", "{n} Vokabeln")}</div>
      {visible.length === 0 && <Empty>{t("Noch nichts hier. Schreib im Chat ein Wort und tippe „+ Lernen“ – oder stöbere im Wörterbuch.")}</Empty>}
      <div ref={listRef} className="virtual-list" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((v) => {
          const r = rows[v.index];
          return (
            <div
              key={v.key}
              data-index={v.index}
              ref={virtualizer.measureElement}
              className="virtual-row"
              style={{ transform: `translateY(${v.start - virtualizer.options.scrollMargin}px)` }}
            >
              {r.kind === "head" ? (
                <div className="list-group-head">{r.label} <span className="muted small">{num(r.count)}</span></div>
              ) : (
                <CardItem
                  card={r.card}
                  editing={editing === r.card.id}
                  onToggleEdit={() => setEditing(editing === r.card.id ? null : r.card.id)}
                  onOpen={() => setDetailsId(r.card.id)}
                />
              )}
            </div>
          );
        })}
      </div>
      {details && <WordDetails card={details} onClose={() => setDetailsId(null)} />}
    </>
  );
}

function CardItem({ card: c, editing, onToggleEdit, onOpen }: { card: CardRow; editing: boolean; onToggleEdit: () => void; onOpen: () => void }) {
  const { collections } = useSession();
  return (
    <div className="card row-card">
      <div className="row">
        <WordView lexemeId={c.lexemeId} lemma={c.lemma} lang={c.lang as LangCode} pronunciation={c.pronunciation} gloss={c.gloss} glossLang={c.glossLang} cefr={c.cefr} onOpen={onOpen} />
        <span className="badge subtle">{STATUS_LABEL[c.status]}</span>
        <span className={`badge ${c.lexemeId ? "linked" : "subtle"}`} title={c.lexemeId ? t("Mit dem Wörterbuch verknüpft") : t("Nur in deinem Wortschatz")}>
          {c.lexemeId ? t("🔗 Wörterbuch") : t("eigenes Wort")}
        </span>
        <span className="spacer" />
        <button className="small-btn" onClick={onToggleEdit} aria-expanded={editing}>
          {editing ? t("Schließen") : t("Bearbeiten")}
        </button>
        <button
          className="small-btn danger"
          onClick={() =>
            collections.cards.update(c.id, (d) => {
              d.deleted = true;
              d.updatedAt = Date.now();
            })
          }
          aria-label={t("{word} entfernen", { word: c.lemma })}
        >
          {t("Entfernen")}
        </button>
      </div>
      {!editing && <CardExtras card={c} />}
      {editing && (
        <>
          <CardEditor card={c} onDone={onToggleEdit} />
          {c.lexemeId && (
            <section className="stack">
              <b>{t("Aus dem Wörterbuch")}</b>
              <LexemeInfo lexemeId={c.lexemeId} lang={c.lang as LangCode} />
            </section>
          )}
          <CardLearning card={c} />
        </>
      )}
    </div>
  );
}

/** Eigenes Wort anlegen – auch wenn es (noch) nicht im Wörterbuch steht. */
function OwnWordForm({ onDone }: { onDone: () => void }) {
  const { collections, user } = useSession();
  const [lang] = useActiveLang();
  const [form, setForm] = useState({ lemma: "", gloss: "", pronunciation: "" });
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.lemma.trim()) return;
    addOwnWord(collections, { lang, ...form, native: user.nativeLang });
    onDone();
  };
  return (
    <form className="card stack" onSubmit={submit}>
      <div className="row">
        <label style={{ flex: 2 }}>
          {t("Wort ({lang})", { lang: langName(lang) })}
          <input required value={form.lemma} onChange={(e) => setForm({ ...form, lemma: e.target.value })} dir={lang === "fa" ? "rtl" : "ltr"} />
        </label>
      </div>
      <div className="row">
        <label style={{ flex: 2 }}>
          {t("Bedeutung")}
          <input value={form.gloss} onChange={(e) => setForm({ ...form, gloss: e.target.value })} />
        </label>
        <label style={{ flex: 1 }}>
          {t("Aussprache")}
          <input value={form.pronunciation} onChange={(e) => setForm({ ...form, pronunciation: e.target.value })} />
        </label>
      </div>
      <div className="muted small">{t("Steht das Wort im Wörterbuch, wird es automatisch verknüpft. Deine Angaben bleiben dabei erhalten.")}</div>
      <div className="row">
        <button className="primary small-btn">{t("Hinzufügen")}</button>
        <button type="button" className="small-btn" onClick={onDone}>{t("Abbrechen")}</button>
      </div>
    </form>
  );
}
