import { useEffect, useMemo, useRef, useState } from "react";
import { levelLabel, type LangCode, type LexemeSummary } from "@vochat/shared";
import { dict, usePacks } from "../lib/dict";
import { PackLine } from "./LanguagePack";
import { useSession, useSyncStatus } from "../session";
import { t, tn } from "../lib/i18n";
import type { CardRow } from "../local/collections";
import { Empty } from "./ui";
import { cardLookup } from "../lib/cards";
import { DictRow } from "./WordRow";
import { WordDetails } from "./WordDetails";

const PAGE = 50;
export type DictSort = "rank" | "alpha" | "alpha_desc" | "level";
export type DictGroup = "none" | "level" | "letter";

/** Gruppierung braucht die passende Sortierung, sonst zerfallen die Gruppen über die Seiten. */
const GROUP_SORT: Record<Exclude<DictGroup, "none">, (sort: DictSort) => DictSort> = {
  level: () => "level",
  letter: (sort) => (sort === "alpha_desc" ? "alpha_desc" : "alpha"),
};

export const firstLetter = (lemma: string, lang: string) => ([...lemma.trim()][0] ?? "").toLocaleUpperCase(lang);

/**
 * Wörterbuch einer Sprache, seitenweise – vom Gerät, wenn die Sprache geladen ist, sonst vom Server. Suche und Filter kommen
 * von der Seite. `cards`: eigene Karten der Sprache; `hide`: Einträge, die schon weiter oben stehen (eigene Treffer).
 */
export function DictionaryBrowser({ lang, q, level, sort, group, withoutGloss, cards, hide }: {
  lang: LangCode;
  q: string;
  level: string;
  sort: DictSort;
  group: DictGroup;
  /** Häufigkeitslisten enthalten viele Wortformen ohne Bedeutung – standardmäßig ausgeblendet. */
  withoutGloss: boolean;
  cards: CardRow[];
  hide?: ReadonlySet<number>;
}) {
  const { user } = useSession();
  const online = useSyncStatus().online;
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; items: LexemeSummary[]; q: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<LexemeSummary | null>(null);
  const pack = usePacks().metas[`${lang}:${user.nativeLang}`];
  // Neu laden, sobald Daten auf dem Gerät nutzbar werden oder sich ändern.
  const packState = pack ? `${pack.done.includes(0)}:${pack.complete}:${pack.rev}:${pack.gen}` : "";
  const top = useRef<HTMLDivElement>(null);
  const run = useRef(0);

  // Neue Auswahl: zurück auf Seite 1.
  useEffect(() => setPage(0), [lang, q, level, sort, group, withoutGloss]);
  // Beim Sprachwechsel nicht kurz die Wörter der alten Sprache zeigen; sonst bleibt die Liste stehen, bis die neue da ist.
  useEffect(() => setData(null), [lang]);

  const effectiveSort = group === "none" ? sort : GROUP_SORT[group](sort);
  useEffect(() => {
    const id = ++run.current;
    dict
      .browse({ lang, native: user.nativeLang, cefr: level || null, q: q || undefined, sort: effectiveSort, glossed: !withoutGloss, offset: page * PAGE, limit: PAGE })
      .then((r) => {
        if (id !== run.current) return;
        setData({ ...r, q });
        setError(null);
      })
      .catch(() => id === run.current && setError(online ? t("Das Wörterbuch konnte nicht geladen werden.") : t("Offline – das Wörterbuch ist erst wieder online verfügbar.")));
  }, [lang, user.nativeLang, level, q, effectiveSort, withoutGloss, page, online, packState]);

  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE)) : 1;
  const go = (p: number) => {
    setPage(p);
    top.current?.scrollIntoView({ block: "start", behavior: "smooth" });
  };
  const lookup = useMemo(() => cardLookup(cards, lang, true), [cards, lang]);

  // Gruppenüberschriften zwischen den Einträgen der aktuellen Seite.
  const rows = useMemo(() => {
    const out: ({ kind: "head"; label: string } | { kind: "item"; item: LexemeSummary })[] = [];
    let last: string | null = null;
    for (const item of data?.items ?? []) {
      if (hide?.has(item.id)) continue;
      if (group !== "none") {
        const label = group === "level" ? (item.cefr ? levelLabel(lang, item.cefr) : t("ohne Niveau")) : firstLetter(item.lemma, lang);
        if (label !== last) out.push({ kind: "head", label });
        last = label;
      }
      out.push({ kind: "item", item });
    }
    return out;
  }, [data, group, lang, hide]);

  return (
    <div className="stack dict" ref={top}>
      {error && <div className="warn-box small" role="alert">{error}</div>}
      <div className="dict-status">
        <span className="muted small">{data ? tn(data.total, "{n} Einträge", "{n} Einträge") : error ? "" : t("Lade …")}</span>
        <PackLine lang={lang} />
      </div>
      {data && data.q === q && rows.length === 0 && <Empty>{hide?.size ? t("Keine weiteren Treffer im Wörterbuch.") : t("Keine Einträge für diese Auswahl.")}</Empty>}
      <ul className="list">
        {rows.map((r) =>
          r.kind === "head" ? (
            <li key={`h-${r.label}`} className="list-group-head">{r.label}</li>
          ) : (
            <li key={r.item.id}><DictRow item={r.item} card={lookup(r.item.lemma, r.item.id)} onOpen={() => setOpen(r.item)} /></li>
          ),
        )}
      </ul>
      {data && pages > 1 && (
        <nav className="pager dict-pager" aria-label={t("Seiten")}>
          <button className="small-btn" onClick={() => go(0)} disabled={page === 0} aria-label={t("Erste Seite")}>«</button>
          <button className="small-btn" onClick={() => go(page - 1)} disabled={page === 0} aria-label={t("Zurück")}>‹</button>
          <span className="small dict-page">{t("Seite {page} von {pages}", { page: page + 1, pages })}</span>
          <button className="small-btn" onClick={() => go(page + 1)} disabled={page + 1 >= pages} aria-label={t("Weiter")}>›</button>
          <button className="small-btn" onClick={() => go(pages - 1)} disabled={page + 1 >= pages} aria-label={t("Letzte Seite")}>»</button>
        </nav>
      )}
      {open && <WordDetails lexeme={open} onClose={() => setOpen(null)} />}
    </div>
  );
}
