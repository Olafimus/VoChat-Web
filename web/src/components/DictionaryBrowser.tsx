import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { levelLabel, levelOptions, type LangCode, type LexemeSummary } from "@vochat/shared";
import { api } from "../api/client";
import { useSession, useSyncStatus } from "../session";
import { addCardFromLexeme, hasCardFor } from "../lib/cards";
import type { CardRow } from "../local/collections";
import { Empty } from "./ui";
import { WordView } from "./WordView";
import { WordDetails } from "./WordDetails";
import { IconCheck, IconPlus } from "./icons";

const PAGE = 50;
type Sort = "rank" | "alpha" | "alpha_desc" | "level";
type Group = "none" | "level" | "letter";

/** Gruppierung braucht die passende Sortierung, sonst zerfallen die Gruppen über die Seiten. */
const GROUP_SORT: Record<Exclude<Group, "none">, (sort: Sort) => Sort> = {
  level: () => "level",
  letter: (sort) => (sort === "alpha_desc" ? "alpha_desc" : "alpha"),
};

export const firstLetter = (lemma: string, lang: string) => ([...lemma.trim()][0] ?? "").toLocaleUpperCase(lang);

/**
 * Das ganze Wörterbuch einer Sprache durchstöbern: Suche (Wort, Form, Aussprache, Bedeutung),
 * Niveau-Filter, Sortierung, Gruppierung; seitenweise vom Server.
 */
export function DictionaryBrowser({ lang }: { lang: LangCode }) {
  const { collections, user } = useSession();
  const online = useSyncStatus().online;
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [level, setLevel] = useState("");
  const [sort, setSort] = useState<Sort>("rank");
  const [group, setGroup] = useState<Group>("none");
  // Häufigkeitslisten enthalten viele Wortformen ohne Bedeutung – standardmäßig ausgeblendet.
  const [withoutGloss, setWithoutGloss] = useState(false);
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; items: LexemeSummary[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<LexemeSummary | null>(null);
  const top = useRef<HTMLDivElement>(null);
  const run = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => setQ(qInput.trim()), 300);
    return () => clearTimeout(t);
  }, [qInput]);
  // Neue Auswahl: zurück auf Seite 1.
  useEffect(() => setPage(0), [lang, q, level, sort, group, withoutGloss]);

  const effectiveSort = group === "none" ? sort : GROUP_SORT[group](sort);
  useEffect(() => {
    const id = ++run.current;
    setError(null);
    api
      .browse({ lang, native: user.nativeLang, cefr: level || null, q: q || undefined, sort: effectiveSort, glossed: !withoutGloss, offset: page * PAGE, limit: PAGE })
      .then((r) => id === run.current && setData(r))
      .catch(() => id === run.current && setError(online ? "Das Wörterbuch konnte nicht geladen werden." : "Offline – das Wörterbuch ist erst wieder online verfügbar."));
  }, [lang, user.nativeLang, level, q, effectiveSort, withoutGloss, page, online]);

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;
  const go = (p: number) => {
    setPage(p);
    top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };

  // Gruppenüberschriften zwischen den Einträgen der aktuellen Seite.
  const rows = useMemo(() => {
    const out: ({ kind: "head"; label: string } | { kind: "item"; item: LexemeSummary })[] = [];
    let last: string | null = null;
    for (const item of data?.items ?? []) {
      if (group !== "none") {
        const label = group === "level" ? (item.cefr ? levelLabel(lang, item.cefr) : "ohne Niveau") : firstLetter(item.lemma, lang);
        if (label !== last) out.push({ kind: "head", label });
        last = label;
      }
      out.push({ kind: "item", item });
    }
    return out;
  }, [data, group, lang]);

  return (
    <div className="stack" ref={top}>
      <div className="review-toolbar">
        <input type="search" className="review-search" value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder="Wort, Aussprache oder Bedeutung" aria-label="Wörterbuch durchsuchen" />
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label="Niveau">
          <option value="">Alle Niveaus</option>
          {levelOptions(lang).map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <select value={effectiveSort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sortierung" disabled={group === "level"}>
          <option value="rank" disabled={group === "letter"}>Häufigste zuerst</option>
          <option value="alpha">Alphabetisch A–Z</option>
          <option value="alpha_desc">Alphabetisch Z–A</option>
          <option value="level" disabled={group === "letter"}>Nach Niveau</option>
        </select>
        <select value={group} onChange={(e) => setGroup(e.target.value as Group)} aria-label="Gruppieren">
          <option value="none">Nicht gruppieren</option>
          <option value="level">Nach Niveau gruppieren</option>
          <option value="letter">Nach Anfangsbuchstabe</option>
        </select>
      </div>
      <label className="inline small">
        <input type="checkbox" checked={withoutGloss} onChange={(e) => setWithoutGloss(e.target.checked)} />
        Auch Einträge ohne Bedeutung (z. B. Wortformen aus Häufigkeitslisten)
      </label>
      {error && <div className="warn-box small" role="alert">{error}</div>}
      {data && <div className="muted small">{data.total.toLocaleString("de-DE")} Einträge</div>}
      {!data && !error && <div className="muted small">Lade …</div>}
      {data && data.items.length === 0 && <Empty>Keine Einträge für diese Auswahl.</Empty>}
      <ul className="list">
        {rows.map((r) =>
          r.kind === "head" ? (
            <li key={`h-${r.label}`} className="list-group-head">{r.label}</li>
          ) : (
            <li key={r.item.id} className="card row-card">
              <div className="row">
                <WordView
                  lexemeId={r.item.id}
                  lemma={r.item.lemma}
                  lang={r.item.lang}
                  pronunciation={r.item.romanization}
                  gloss={r.item.gloss}
                  glossLang={r.item.glossLang}
                  cefr={r.item.cefr}
                  pos={r.item.pos}
                  gender={r.item.gender}
                  onOpen={() => setOpen(r.item)}
                />
                <span className="spacer" />
                {r.item.frequencyRank && <span className="muted small" title="Häufigkeitsrang">#{r.item.frequencyRank.toLocaleString("de-DE")}</span>}
                {hasCardFor(cards, r.item.id) ? (
                  <span className="badge linked"><IconCheck size={13} aria-hidden /> im Wortschatz</span>
                ) : (
                  <button className="small-btn" onClick={() => addCardFromLexeme(collections, r.item, r.item.lang, "dictionary", user.nativeLang)}>
                    <IconPlus size={14} aria-hidden /> Lernen
                  </button>
                )}
              </div>
            </li>
          ),
        )}
      </ul>
      {data && pages > 1 && (
        <nav className="pager" aria-label="Seiten">
          <button className="small-btn" onClick={() => go(0)} disabled={page === 0} aria-label="Erste Seite">«</button>
          <button className="small-btn" onClick={() => go(page - 1)} disabled={page === 0}>‹ Zurück</button>
          <span className="small">Seite {page + 1} von {pages.toLocaleString("de-DE")}</span>
          <button className="small-btn" onClick={() => go(page + 1)} disabled={page + 1 >= pages}>Weiter ›</button>
          <button className="small-btn" onClick={() => go(pages - 1)} disabled={page + 1 >= pages} aria-label="Letzte Seite">»</button>
        </nav>
      )}
      {open && <WordDetails lexeme={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
