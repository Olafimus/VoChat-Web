import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { cefrIndex, LANGUAGES, lemmaKey, levelLabel, levelOptions, type LangCode } from "@vochat/shared";
import { ApiError, community } from "../api/client";
import { useSession, useSyncStatus } from "../session";
import type { CardRow, MediaCollectionRow } from "../local/collections";
import { addOwnWord, cardGlossLang, cardSearchKey, editCard, resetField, resolveCardLink, uniqueByKey, type EditableField } from "../lib/cards";
import { LexemeInfo } from "../components/LexemeInfo";
import { useActiveLang } from "../lib/lang";
import { linkWithDictionary } from "../lib/linker";
import { Empty } from "../components/ui";
import { WordView } from "../components/WordView";
import { CardLearning } from "../components/CardLearning";
import { CardUpdates } from "../components/CardUpdates";
import { PageHeader } from "../components/PageHeader";
import { CardExtras } from "../components/CardExtras";
import { IconDictionary, IconNotes, IconPlus, IconTrash, IconVocab } from "../components/icons";
import { DictionaryBrowser, firstLetter } from "../components/DictionaryBrowser";
import { WordDetails } from "../components/WordDetails";

const STATUS_LABEL: Record<CardRow["status"], string> = {
  new: "neu",
  learning: "lernend",
  review: "wiederholen",
  mastered: "gemeistert",
};

const FIELD_LABEL: Record<EditableField, string> = {
  lemma: "Wort",
  gloss: "Bedeutung",
  pronunciation: "Aussprache",
  cefr: "Niveau",
};

const STATUS_ORDER: CardRow["status"][] = ["new", "learning", "review", "mastered"];

type Sort = "alpha" | "alpha_desc" | "level" | "status" | "due" | "added" | "rank";
type Group = "none" | "level" | "status" | "letter";

const SORT_LABEL: Record<Sort, string> = {
  alpha: "Alphabetisch A–Z",
  alpha_desc: "Alphabetisch Z–A",
  level: "Nach Niveau",
  status: "Nach Status",
  due: "Als Nächstes fällig",
  added: "Zuletzt hinzugefügt",
  rank: "Häufigste zuerst",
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
      return { order: levelRank(c), label: c.cefr ? levelLabel(lang, c.cefr) : "ohne Niveau" };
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
      <PageHeader icon={<IconVocab size={22} />} title="Wortschatz" subtitle={`${langCount} Wörter in ${LANGUAGES[lang].name}`}
        actions={<Link to="/notes" className="button small-btn"><IconNotes size={16} aria-hidden /> Notizen</Link>}
      />
      <div className="segmented" role="tablist" aria-label="Ansicht">
        <button role="tab" aria-selected={tab === "mine"} className={tab === "mine" ? "on" : ""} onClick={() => setParams({})}>Mein Wortschatz</button>
        <button role="tab" aria-selected={tab === "dict"} className={tab === "dict" ? "on" : ""} onClick={() => setParams({ tab: "dict" })}>
          <IconDictionary size={16} aria-hidden /> Wörterbuch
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
    setSyncMsg("Gleiche mit dem Wörterbuch ab …");
    try {
      const r = await linkWithDictionary(collections, cards, own, user.nativeLang, { force: true });
      setSyncMsg(`${r.linked} neu verknüpft · ${r.refreshed} aktualisiert${r.items ? ` · ${r.items} Sammlungswörter verknüpft` : ""}`);
    } catch {
      setSyncMsg("Abgleich nicht möglich (offline?).");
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
      {only && <div className="row"><button className="small-btn" onClick={() => setParams({})}>Alle Wörter anzeigen</button></div>}
      <CardUpdates cards={cards} />
      <div className="review-toolbar">
        <input type="search" className="review-search" placeholder="Wort, Übersetzung, Beispiel, Notiz …" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Wortliste durchsuchen" />
        <select value={status_} onChange={(e) => setStatus(e.target.value as CardRow["status"] | "all")} aria-label="Status">
          <option value="all">Alle Status</option>
          {STATUS_ORDER.map((k) => (
            <option key={k} value={k}>{STATUS_LABEL[k]}</option>
          ))}
        </select>
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Niveau">
          <option value="">Alle Niveaus</option>
          {levelOptions(lang).map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
          <option value="none">ohne Niveau</option>
        </select>
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sortierung">
          {(Object.keys(SORT_LABEL) as Sort[]).map((k) => (
            <option key={k} value={k}>{SORT_LABEL[k]}</option>
          ))}
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value as Group)} aria-label="Gruppieren">
          <option value="none">Nicht gruppieren</option>
          <option value="level">Nach Niveau gruppieren</option>
          <option value="status">Nach Status gruppieren</option>
          <option value="letter">Nach Anfangsbuchstabe</option>
        </select>
      </div>
      <div className="row">
        <div className="chips">
          <button className={`chip ${link === "all" ? "on" : ""}`} onClick={() => setLink("all")}>Alle</button>
          <button className={`chip ${link === "linked" ? "on" : ""}`} onClick={() => setLink("linked")}>Im Wörterbuch</button>
          <button className={`chip ${link === "unlinked" ? "on" : ""}`} onClick={() => setLink("unlinked")}>
            Nur eigene{unlinkedCount ? ` (${unlinkedCount})` : ""}
          </button>
        </div>
        <span className="spacer" />
        <button className="small-btn" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>+ Eigenes Wort</button>
        <button className="small-btn" onClick={linkNow} disabled={!status.online}>Mit Wörterbuch abgleichen</button>
      </div>
      {adding && <OwnWordForm onDone={() => setAdding(false)} />}
      {syncMsg && <div className="muted small" role="status">{syncMsg}</div>}
      <div className="muted small">{visible.length} Vokabeln</div>
      {visible.length === 0 && <Empty>Noch nichts hier. Schreib im Chat ein Wort und tippe „+ Lernen“ – oder stöbere im Wörterbuch.</Empty>}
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
                <div className="list-group-head">{r.label} <span className="muted small">{r.count}</span></div>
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
        <span className={`badge ${c.lexemeId ? "linked" : "subtle"}`} title={c.lexemeId ? "Mit dem Wörterbuch verknüpft" : "Nur in deinem Wortschatz"}>
          {c.lexemeId ? "🔗 Wörterbuch" : "eigenes Wort"}
        </span>
        <span className="spacer" />
        <button className="small-btn" onClick={onToggleEdit} aria-expanded={editing}>
          {editing ? "Schließen" : "Bearbeiten"}
        </button>
        <button
          className="small-btn danger"
          onClick={() =>
            collections.cards.update(c.id, (d) => {
              d.deleted = true;
              d.updatedAt = Date.now();
            })
          }
          aria-label={`${c.lemma} entfernen`}
        >
          Entfernen
        </button>
      </div>
      {!editing && <CardExtras card={c} />}
      {editing && (
        <>
          <CardEditor card={c} onDone={onToggleEdit} />
          {c.lexemeId && (
            <section className="stack">
              <b>Aus dem Wörterbuch</b>
              <LexemeInfo lexemeId={c.lexemeId} lang={c.lang as LangCode} />
            </section>
          )}
          <CardLearning card={c} />
        </>
      )}
    </div>
  );
}

function CardEditor({ card, onDone }: { card: CardRow; onDone: () => void }) {
  const { collections, token, user } = useSession();
  const status = useSyncStatus();
  const [form, setForm] = useState({
    lemma: card.lemma,
    gloss: card.gloss ?? "",
    pronunciation: card.pronunciation ?? "",
    note: card.note,
  });
  const [glosses, setGlosses] = useState<string[]>(card.glosses ?? []);
  const [examples, setExamples] = useState<{ text: string; translation: string }[]>(
    (card.examples ?? []).map((e) => ({ text: e.text, translation: e.translation ?? "" })),
  );
  const [msg, setMsg] = useState<string | null>(null);
  const custom = new Set(card.custom ?? []);

  const save = () => {
    editCard(collections, card, {
      lemma: form.lemma.trim() || card.lemma,
      gloss: form.gloss.trim() || null,
      pronunciation: form.pronunciation.trim() || null,
      note: form.note,
      // gleiche Übersetzung („Haus“/„haus“) nur einmal, und nicht noch einmal neben der Hauptbedeutung
      glosses: uniqueByKey([form.gloss, ...glosses]).filter((g) => lemmaKey(g) !== lemmaKey(form.gloss)),
      examples: examples
        .map((e) => ({ text: e.text.trim(), translation: e.translation.trim() || null }))
        .filter((e) => e.text),
    }, user.nativeLang);
    onDone();
  };

  const suggest = async (payload: Record<string, unknown>, label: string) => {
    if (!token) return setMsg("Für Vorschläge bitte unter Profil ein Konto anlegen.");
    try {
      await community.submit(token, payload);
      setMsg(`${label} vorgeschlagen. Nach der Prüfung erscheint es im Wörterbuch und verknüpft sich automatisch.`);
    } catch (err) {
      setMsg(err instanceof ApiError && err.status === 0 ? "Offline – Vorschlag nicht gesendet." : "Vorschlag fehlgeschlagen.");
    }
  };

  const field = (key: "lemma" | "gloss" | "pronunciation", label: string) => {
    const inputId = `edit-${card.id}-${key}`;
    return (
      <div className="field">
        <div className="row field-head">
          <label htmlFor={inputId}>{label}</label>
          {custom.has(key) && card.lexemeId && (
            <>
              <span className="badge subtle">eigener Wert</span>
              <button
                type="button"
                className="link small"
                onClick={() => {
                  resetField(collections, card, key);
                  setMsg(`${FIELD_LABEL[key]} folgt wieder dem Wörterbuch (beim nächsten Abgleich).`);
                }}
              >
                ↺ Wörterbuchwert
              </button>
            </>
          )}
        </div>
        <input
          id={inputId}
          value={form[key]}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          dir={key === "lemma" && card.lang === "fa" ? "rtl" : "ltr"}
        />
      </div>
    );
  };

  return (
    <div className="stack card-editor">
      {field("lemma", "Wort")}
      {field("gloss", "Bedeutung")}
      {field("pronunciation", "Aussprache")}
      <div className="field">
        <div className="row field-head"><label>Weitere Übersetzungen</label></div>
        {glosses.map((g, i) => (
          <div className="row nowrap" key={i}>
            <input value={g} aria-label={`Übersetzung ${i + 2}`} onChange={(e) => setGlosses(glosses.map((x, j) => (j === i ? e.target.value : x)))} />
            <button type="button" className="small-btn danger" aria-label="Übersetzung entfernen" onClick={() => setGlosses(glosses.filter((_, j) => j !== i))}><IconTrash size={15} /></button>
          </div>
        ))}
        <button type="button" className="small-btn" onClick={() => setGlosses([...glosses, ""])} disabled={glosses.length >= 20}><IconPlus size={15} aria-hidden /> Übersetzung</button>
      </div>
      <div className="field">
        <div className="row field-head"><label>Beispielsätze</label></div>
        {examples.map((e, i) => (
          <div className="stack example-edit" key={i}>
            <div className="row nowrap">
              <input
                value={e.text}
                aria-label={`Beispielsatz ${i + 1}`}
                placeholder="Satz in der Lernsprache"
                dir={card.lang === "fa" ? "rtl" : "ltr"}
                onChange={(ev) => setExamples(examples.map((x, j) => (j === i ? { ...x, text: ev.target.value } : x)))}
              />
              <button type="button" className="small-btn danger" aria-label="Beispielsatz entfernen" onClick={() => setExamples(examples.filter((_, j) => j !== i))}><IconTrash size={15} /></button>
            </div>
            <input
              value={e.translation}
              aria-label={`Übersetzung Beispielsatz ${i + 1}`}
              placeholder="Übersetzung (optional)"
              onChange={(ev) => setExamples(examples.map((x, j) => (j === i ? { ...x, translation: ev.target.value } : x)))}
            />
          </div>
        ))}
        <button type="button" className="small-btn" onClick={() => setExamples([...examples, { text: "", translation: "" }])} disabled={examples.length >= 20}><IconPlus size={15} aria-hidden /> Beispielsatz</button>
      </div>
      <label>
        Persönliche Notiz
        <textarea className="note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={2000} placeholder="Eselsbrücke, Kontext, woher du das Wort kennst …" />
      </label>
      <CardExtrasNotes card={card} />
      <div className="row">
        <button className="primary small-btn" onClick={save}>Speichern</button>
        <button className="small-btn" onClick={onDone}>Abbrechen</button>
      </div>
      <div className="muted small">
        {card.lexemeId
          ? "Verknüpft mit dem Wörterbuch. Deine Änderungen gelten nur für dich; nicht geänderte Felder übernehmen neue Wörterbuchwerte."
          : "Dieses Wort fehlt im Wörterbuch. Sobald es dort auftaucht, wird es automatisch verknüpft."}
      </div>
      <div className="row">
        {!card.lexemeId && (
          <button
            className="small-btn"
            disabled={!status.online || !card.gloss}
            title={!card.gloss ? "Zuerst eine Bedeutung eintragen" : undefined}
            onClick={() =>
              suggest(
                { kind: "lexeme", lang: card.lang, lemma: card.lemma, pos: "", glossLang: cardGlossLang(card, user.nativeLang), gloss: card.gloss, romanization: card.pronunciation },
                "Wort",
              )
            }
          >
            Ins Wörterbuch vorschlagen
          </button>
        )}
        {card.lexemeId && custom.has("gloss") && card.gloss && (
          <button className="small-btn" disabled={!status.online} onClick={() => suggest({ kind: "sense", lexemeId: card.lexemeId, glossLang: cardGlossLang(card, user.nativeLang), gloss: card.gloss }, "Bedeutung")}>
            Bedeutung fürs Wörterbuch vorschlagen
          </button>
        )}
        {card.lexemeId && custom.has("pronunciation") && card.pronunciation && (
          <button className="small-btn" disabled={!status.online} onClick={() => suggest({ kind: "pronunciation", lexemeId: card.lexemeId, romanization: card.pronunciation }, "Aussprache")}>
            Aussprache vorschlagen
          </button>
        )}
      </div>
      {msg && <div className="muted small" role="status">{msg}</div>}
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
          Wort ({LANGUAGES[lang].name})
          <input required value={form.lemma} onChange={(e) => setForm({ ...form, lemma: e.target.value })} dir={lang === "fa" ? "rtl" : "ltr"} />
        </label>
      </div>
      <div className="row">
        <label style={{ flex: 2 }}>
          Bedeutung
          <input value={form.gloss} onChange={(e) => setForm({ ...form, gloss: e.target.value })} />
        </label>
        <label style={{ flex: 1 }}>
          Aussprache
          <input value={form.pronunciation} onChange={(e) => setForm({ ...form, pronunciation: e.target.value })} />
        </label>
      </div>
      <div className="muted small">Steht das Wort im Wörterbuch, wird es automatisch verknüpft. Deine Angaben bleiben dabei erhalten.</div>
      <div className="row">
        <button className="primary small-btn">Hinzufügen</button>
        <button type="button" className="small-btn" onClick={onDone}>Abbrechen</button>
      </div>
    </form>
  );
}

/** Im Editor: verlinkte Notizen der Karte (Anlegen/Verknüpfen geschieht auf der Notizen-Seite). */
function CardExtrasNotes({ card }: { card: CardRow }) {
  return (
    <div className="muted small">
      <Link to={`/notes/new?card=${card.id}`}>Allgemeine Notiz zu diesem Wort anlegen</Link>
    </div>
  );
}
