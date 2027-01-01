import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { cefrIndex, levelLabel, levelOptions, WORD_STAGES, wordStage, type LangCode, type WordStage } from "@vochat/shared";
import { useSession, useSyncStatus } from "../session";
import { langName, num, t, tn } from "../lib/i18n";
import type { CardRow, MediaCollectionRow } from "../local/collections";
import { addGloss, addOwnWord, allGlosses, findCard, resolveCardLink, searchCards } from "../lib/cards";
import { prefs } from "../lib/prefs";
import { useTodos } from "../lib/todos";
import { LexemeInfo } from "../components/LexemeInfo";
import { useActiveLang } from "../lib/lang";
import { linkWithDictionary } from "../lib/linker";
import { Empty } from "../components/ui";
import { CardEditor } from "../components/CardEditor";
import { CardLearning } from "../components/CardLearning";
import { CardUpdates } from "../components/CardUpdates";
import { PageHeader } from "../components/PageHeader";
import { FilterMenu } from "../components/FilterMenu";
import { Modal } from "../components/Modal";
import { IconBack, IconChevron, IconDictionary, IconEdit, IconNotes, IconPlus, IconTodo, IconTrash, IconVocab } from "../components/icons";
import { DictionaryBrowser, firstLetter } from "../components/DictionaryBrowser";
import { TodoList } from "../components/TodoList";
import { WordDetails } from "../components/WordDetails";
import { LearnNow } from "../components/WordList";
import { OwnRow, STAGE_LABEL } from "../components/WordRow";

const stageRank = (c: CardRow) => WORD_STAGES.indexOf(wordStage(c));

type Sort = "auto" | "alpha" | "alpha_desc" | "level" | "status" | "due" | "added" | "rank";
type Group = "none" | "level" | "status" | "letter";

/** Ansicht der Listen; bleibt auf dem Gerät gemerkt. Filter (Niveau, Status …) gelten nur für den Besuch. */
interface View {
  sort: Sort;
  group: Group;
  withoutGloss: boolean;
}
const VIEW_KEY = "vochat.vocabView";
const DEFAULT_VIEW: View = { sort: "auto", group: "none", withoutGloss: false };
const readView = (): View => {
  try {
    return { ...DEFAULT_VIEW, ...(JSON.parse(prefs.get(VIEW_KEY) ?? "{}") as Partial<View>) };
  } catch {
    return DEFAULT_VIEW;
  }
};

const SORT_LABEL: Record<Sort, string> = {
  auto: t("Automatisch"),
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
    case "auto":
    case "alpha":
      return alpha;
    case "alpha_desc":
      return (a, b) => alpha(b, a);
    case "level":
      return (a, b) => levelRank(a) - levelRank(b) || alpha(a, b);
    case "status":
      return (a, b) => stageRank(a) - stageRank(b) || alpha(a, b);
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
      return { order: stageRank(c), label: STAGE_LABEL[wordStage(c)] };
    case "letter": {
      const l = firstLetter(c.lemma, lang);
      return { order: l, label: l };
    }
    default:
      return { order: 0, label: "" };
  }
}

type ListRow = { kind: "head"; label: string; count: number } | { kind: "card"; card: CardRow };

/** Beim Suchen stehen zuerst so viele eigene Treffer, damit das Wörterbuch darunter in Reichweite bleibt. */
const OWN_FIRST = 5;

/**
 * Wortschatz: ein Suchfeld für alles. Ohne Suche die eigenen Wörter, das ganze Wörterbuch (`?tab=dict`) oder die Merkliste (`?tab=todo`), mit Suche zuerst die
 * eigenen Treffer und darunter alle weiteren aus dem Wörterbuch. Alle Filter stehen hinter dem Knopf rechts.
 */
export function VocabPage() {
  const { collections, user } = useSession();
  const online = useSyncStatus().online;
  const live = useLiveQuery((q) => collections.cards);
  const all = (live.data ?? []) as CardRow[];
  const lists = (useLiveQuery((q) => collections.collections).data ?? []) as MediaCollectionRow[];
  const [lang] = useActiveLang(); // Fokussprache
  const cards = useMemo(() => all.filter((c) => !c.deleted && c.lang === lang), [all, lang]);
  const [params, setParams] = useSearchParams();

  // Gesucht wird nach der Eingabe (kurz verzögert); die Adresse zieht nur nach. Von außen kommt eine Suche, wenn jemand einen
  // Link hierher öffnet, z. B. die Lupe im Kopf – eigene Änderungen an der Adresse sind mit `own` markiert.
  const location = useLocation();
  const [input, setInput] = useState(() => params.get("q") ?? "");
  const [q, setQ] = useState(input.trim());
  const own = !!(location.state as { own?: boolean } | null)?.own;
  useEffect(() => {
    if (own) return;
    const next = new URLSearchParams(location.search).get("q") ?? "";
    setInput(next);
    setQ(next.trim());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key]);
  useEffect(() => {
    if (input.trim() === q) return;
    const timer = setTimeout(() => {
      setQ(input.trim());
      setParams((p) => {
        const next = new URLSearchParams(p);
        if (input.trim()) next.set("q", input.trim());
        else next.delete("q");
        next.delete("card");
        next.delete("key");
        return next;
      }, { replace: true, state: { own: true } });
    }, 250);
    return () => clearTimeout(timer);
  }, [input, q, setParams]);

  // Deep-Link aus Notizen: /vocab?card=<id> zeigt genau diese Karte (geöffnet) – über die ID oder, falls die Karte neu angelegt
  // wurde, über Sprache + Wortschlüssel.
  const cardParam = params.get("card");
  const only = cardParam ? (resolveCardLink(all, { id: cardParam, key: params.get("key") ?? undefined })?.id ?? cardParam) : null;
  const wantsDict = params.get("tab") === "dict";
  const todos = useTodos(lang);
  const showTodo = !only && !q && params.get("tab") === "todo";
  const [starred, setStarredOnly] = useState(params.get("fav") === "1");
  const showDict = !only && !q && !showTodo && (wantsDict || (cards.length === 0 && !starred));
  // Noch keine eigenen Wörter: im Wörterbuch bleiben, auch wenn hier das erste Wort dazukommt.
  const stay = live.isReady && showDict && !wantsDict;
  useEffect(() => {
    if (stay) setParams((p) => new URLSearchParams([...p, ["tab", "dict"]]), { replace: true, state: { own: true } });
  }, [stay, setParams]);

  const [status, setStatus] = useState<WordStage | "all">("all");
  const [level, setLevel] = useState("");
  const [link, setLink] = useState<"all" | "linked" | "unlinked">("all");
  const [view, setViewState] = useState(readView);
  const setView = (patch: Partial<View>) => {
    const next = { ...view, ...patch };
    prefs.set(VIEW_KEY, JSON.stringify(next));
    setViewState(next);
  };
  const { sort, group, withoutGloss } = view;
  // Stand und Herkunft kennt nur der eigene Wortschatz.
  const ownOnly = starred || status !== "all" || link !== "all";
  const active = [starred, status !== "all", level !== "", link !== "all", sort !== "auto", group !== "none", withoutGloss].filter(Boolean).length;
  const reset = () => {
    setStarredOnly(false);
    setStatus("all");
    setLevel("");
    setLink("all");
    setView(DEFAULT_VIEW);
  };

  const [showAll, setShowAll] = useState(false);
  useEffect(() => setShowAll(false), [q, lang]);
  const [adding, setAdding] = useState<string | null>(null);
  const [syncMsg, setSyncMsg] = useState<string | null>(null);

  const visible = useMemo(() => {
    if (only) return all.filter((c) => !c.deleted && c.id === only);
    const found = (q ? searchCards(cards, lang, q) : [...cards])
      .filter((c) => !starred || c.starred)
      .filter((c) => status === "all" || wordStage(c) === status)
      .filter((c) => !level || (level === "none" ? !c.cefr : c.cefr === level))
      .filter((c) => link === "all" || (link === "linked" ? !!c.lexemeId : !c.lexemeId));
    if (q && sort === "auto" && group === "none") return found; // nach Güte des Treffers
    const cmp = comparator(sort, lang);
    const byGroup = (a: CardRow, b: CardRow) => {
      const ga = groupOf(group, a, lang).order;
      const gb = groupOf(group, b, lang).order;
      return typeof ga === "number" && typeof gb === "number" ? ga - gb : String(ga).localeCompare(String(gb), lang);
    };
    return found.sort((a, b) => byGroup(a, b) || cmp(a, b));
  }, [all, cards, q, lang, starred, status, level, link, sort, group, only]);

  const withDict = !!q && !ownOnly && level !== "none";
  const shown = withDict && !showAll ? visible.slice(0, OWN_FIRST) : visible;
  const hide = useMemo(() => new Set(visible.flatMap((c) => (c.lexemeId ? [c.lexemeId] : []))), [visible]);

  const linkNow = async () => {
    setSyncMsg(t("Gleiche mit dem Wörterbuch ab …"));
    try {
      const r = await linkWithDictionary(collections, all, lists, user.nativeLang, { force: true });
      setSyncMsg(`${t("{n} neu verknüpft", { n: r.linked })} · ${t("{n} aktualisiert", { n: r.refreshed })}${r.items ? ` · ${t("{n} Sammlungswörter verknüpft", { n: r.items })}` : ""}`);
    } catch {
      setSyncMsg(t("Abgleich nicht möglich (offline?)."));
    }
  };
  const browser = (
    <DictionaryBrowser
      lang={lang}
      q={q}
      level={level === "none" ? "" : level}
      sort={sort === "alpha" || sort === "alpha_desc" || sort === "level" ? sort : "rank"}
      group={group === "level" || group === "letter" ? group : "none"}
      withoutGloss={withoutGloss}
      cards={cards}
      hide={q ? hide : undefined}
    />
  );

  return (
    <div className="stack vocab">
      <PageHeader icon={<IconVocab size={22} />} title={t("Wortschatz")} subtitle={tn(cards.length, "{n} Wörter in {lang}", "{n} Wörter in {lang}", { lang: langName(lang) })}
        actions={
          <>
            <button className="small-btn compact" onClick={() => setAdding("")} aria-label={t("Eigenes Wort")} title={t("Eigenes Wort")}><IconPlus size={17} aria-hidden /> <span>{t("Eigenes Wort")}</span></button>
            <Link to="/vocab?tab=todo" className="button small-btn compact" aria-label={t("Merkliste")} title={t("Merkliste")}><IconTodo size={17} aria-hidden /> <span>{t("Merkliste")}</span>{todos.length > 0 && <b className="todo-count">{num(todos.length)}</b>}</Link>
            <Link to="/notes" className="button small-btn compact" aria-label={t("Notizen")} title={t("Notizen")}><IconNotes size={17} aria-hidden /> <span>{t("Notizen")}</span></Link>
          </>
        }
      />
      <CardUpdates cards={all} />
      <div className="dict-toolbar">
        <input type="search" value={input} onChange={(e) => setInput(e.target.value)} placeholder={t("Wort oder Bedeutung …")} aria-label={t("Wort suchen")} enterKeyHint="search" autoCapitalize="none" autoComplete="off" />
        <FilterMenu active={active} onReset={reset}>
          {!showDict && (
            <label className="inline">
              <input type="checkbox" checked={starred} onChange={(e) => setStarredOnly(e.target.checked)} />
              {t("Nur Favoriten")}
            </label>
          )}
          <label>
            {t("Niveau")}
            <select value={level} onChange={(e) => setLevel(e.target.value)}>
              <option value="">{t("Alle Niveaus")}</option>
              {levelOptions(lang).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              {!showDict && <option value="none">{t("ohne Niveau")}</option>}
            </select>
          </label>
          {!showDict && (
            <>
              <label>
                {t("Status")}
                <select value={status} onChange={(e) => setStatus(e.target.value as WordStage | "all")}>
                  <option value="all">{t("Alle Status")}</option>
                  {WORD_STAGES.map((k) => <option key={k} value={k}>{STAGE_LABEL[k]}</option>)}
                </select>
              </label>
              <label>
                {t("Herkunft")}
                <select value={link} onChange={(e) => setLink(e.target.value as typeof link)}>
                  <option value="all">{t("Alle")}</option>
                  <option value="linked">{t("Im Wörterbuch")}</option>
                  <option value="unlinked">{t("Nur eigene")}</option>
                </select>
              </label>
            </>
          )}
          <label>
            {t("Sortierung")}
            <select value={sort} onChange={(e) => setView({ sort: e.target.value as Sort })}>
              {(Object.keys(SORT_LABEL) as Sort[]).filter((k) => !showDict || k === sort || !["status", "due", "added"].includes(k)).map((k) => <option key={k} value={k}>{SORT_LABEL[k]}</option>)}
            </select>
          </label>
          <label>
            {t("Gruppieren")}
            <select value={group} onChange={(e) => setView({ group: e.target.value as Group })}>
              <option value="none">{t("Nicht gruppieren")}</option>
              <option value="level">{t("Nach Niveau gruppieren")}</option>
              {(!showDict || group === "status") && <option value="status">{t("Nach Status gruppieren")}</option>}
              <option value="letter">{t("Nach Anfangsbuchstabe")}</option>
            </select>
          </label>
          <label className="inline small">
            <input type="checkbox" checked={withoutGloss} onChange={(e) => setView({ withoutGloss: e.target.checked })} />
            {t("Auch Einträge ohne Bedeutung")}
          </label>
          <button type="button" onClick={() => void linkNow()} disabled={!online}>{t("Mit Wörterbuch abgleichen")}</button>
          {syncMsg && <div className="muted small" role="status">{syncMsg}</div>}
        </FilterMenu>
      </div>

      {only ? (
        <div className="row"><button className="small-btn" onClick={() => setParams({})}><IconBack size={15} className="flip-rtl" aria-hidden /> {t("Alle Wörter anzeigen")}</button></div>
      ) : (
        <div className="word-section">
          <h2>{showTodo ? t("Merkliste") : showDict ? t("Wörterbuch") : q ? t("In deinem Wortschatz") : t("Meine Wörter")}{!showDict && <span className="muted small"> {num(showTodo ? todos.length : visible.length)}</span>}</h2>
          {!q && (cards.length > 0 || showTodo) && (
            <button className="link small" onClick={() => setParams(wantsDict || (showTodo && cards.length > 0) ? {} : { tab: "dict" })}>
              {showDict || (showTodo && cards.length > 0) ? <><IconVocab size={16} aria-hidden /> {t("Meine Wörter")}</> : <><IconDictionary size={16} aria-hidden /> {t("Ganzes Wörterbuch")}</>} <IconChevron size={15} className="flip-rtl" aria-hidden />
            </button>
          )}
        </div>
      )}
      {showTodo ? <TodoList key={lang} lang={lang} /> : showDict ? browser : (
        <>
          {starred && !only && !q && visible.length > 0 && <div className="row"><LearnNow items={visible} lang={lang} title={t("Favoriten")} back="/vocab?fav=1" /></div>}
          <OwnWords key={only ?? ""} cards={shown} group={group} lang={lang} open={only} />
          {visible.length > shown.length && <button className="small-btn" onClick={() => setShowAll(true)}>{t("Alle {n} eigenen Treffer zeigen", { n: visible.length })}</button>}
          {visible.length === 0 && <div className="card small muted">{q ? t("Kein eigenes Wort passt zur Suche.") : starred && !cards.some((c) => c.starred) ? t("Noch keine Favoriten. Tippe bei einem Wort auf den Stern, wenn es dir wichtig oder schwierig ist.") : t("Kein Wort passt zu den Filtern.")}</div>}
          {withDict && (
            <>
              <div className="word-section"><h2>{t("Aus dem Wörterbuch")}</h2></div>
              {browser}
              <button onClick={() => setAdding(input.trim())}><IconPlus size={16} aria-hidden /> {t("„{word}“ als eigenes Wort anlegen", { word: q })}</button>
            </>
          )}
        </>
      )}
      {adding !== null && <OwnWordForm lemma={adding} onDone={() => setAdding(null)} />}
    </div>
  );
}

/** Eigene Wörter, im Seiten-Scroll virtualisiert: nur sichtbare Zeilen rendern; Höhen werden gemessen (Bearbeiten klappt auf). */
function OwnWords({ cards, group, lang, open }: { cards: CardRow[]; group: Group; lang: LangCode; open: string | null }) {
  const [editing, setEditing] = useState<string | null>(open);
  const [detailsId, setDetailsId] = useState<string | null>(null);

  // Mit Gruppierung: Überschrift (mit Anzahl) vor jeder Gruppe.
  const rows = useMemo(() => {
    const out: ListRow[] = [];
    let head: Extract<ListRow, { kind: "head" }> | null = null;
    for (const card of cards) {
      if (group !== "none") {
        const label = groupOf(group, card, lang).label;
        if (!head || head.label !== label) out.push((head = { kind: "head", label, count: 0 }));
        head.count++;
      }
      out.push({ kind: "card", card });
    }
    return out;
  }, [cards, group, lang]);

  const listRef = useRef<HTMLDivElement>(null);
  const virtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: (i) => (rows[i]?.kind === "head" ? 40 : 120),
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

/** Eigenes Wort: Tippen auf das Wort zeigt alles dazu (auch Notizen und Beispiele); „Bearbeiten“ klappt die Zeile auf. */
function CardItem({ card: c, editing, onToggleEdit, onOpen }: { card: CardRow; editing: boolean; onToggleEdit: () => void; onOpen: () => void }) {
  const { collections } = useSession();
  const remove = () =>
    collections.cards.update(c.id, (d) => {
      d.deleted = true;
      d.updatedAt = Date.now();
    });
  return (
    <OwnRow
      card={c}
      onOpen={onOpen}
      action={
        <button type="button" onClick={onToggleEdit} aria-expanded={editing}>
          {editing ? t("Schließen") : <><IconEdit size={14} aria-hidden /> {t("Bearbeiten")}</>}
        </button>
      }
    >
      {editing && (
        <>
          <CardEditor card={c} onDone={onToggleEdit} />
          {c.lexemeId ? (
            <section className="stack">
              <b>{t("Aus dem Wörterbuch")}</b>
              <LexemeInfo lexemeId={c.lexemeId} lang={c.lang as LangCode} />
            </section>
          ) : <div className="muted small">{t("Eigenes Wort – steht nicht im Wörterbuch.")}</div>}
          <CardLearning card={c} />
          <div className="row">
            <button type="button" className="danger" onClick={remove} aria-label={t("{word} entfernen", { word: c.lemma })}><IconTrash size={15} aria-hidden /> {t("Aus dem Wortschatz entfernen")}</button>
          </div>
        </>
      )}
    </OwnRow>
  );
}

/** Eigenes Wort anlegen – auch wenn es (noch) nicht im Wörterbuch steht. */
function OwnWordForm({ lemma, onDone }: { lemma: string; onDone: () => void }) {
  const { collections, user } = useSession();
  const [lang] = useActiveLang();
  const [form, setForm] = useState({ lemma, gloss: "", pronunciation: "" });
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  /** Das Wort gibt es schon: keine zweite Karte, höchstens eine weitere Übersetzung. */
  const existing = form.lemma.trim() ? findCard(cards, lang, form.lemma) : undefined;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.lemma.trim()) return;
    if (existing) addGloss(collections, existing, form.gloss, user.nativeLang);
    else addOwnWord(collections, { lang, ...form, native: user.nativeLang });
    onDone();
  };
  return (
    <Modal size="sm" label={t("Eigenes Wort")} onClose={onDone}>
    <form className="stack" onSubmit={submit}>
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
      <div className="muted small" role="status">
        {existing
          ? t("Steht schon in deinem Wortschatz: {meaning}", { meaning: allGlosses(existing).join(" · ") || existing.lemma })
          : t("Steht das Wort im Wörterbuch, wird es automatisch verknüpft. Deine Angaben bleiben dabei erhalten.")}
      </div>
      <div className="row">
        <button className="primary small-btn" disabled={!!existing && !form.gloss.trim()}>{existing ? t("Übersetzung ergänzen") : t("Hinzufügen")}</button>
        <button type="button" className="small-btn" onClick={onDone}>{t("Abbrechen")}</button>
      </div>
    </form>
    </Modal>
  );
}
