import { useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { levelLabel, levelOptions, type LangCode, type LexemeSummary } from "@vochat/shared";
import { dict, usePacks } from "../lib/dict";
import { PackLine } from "./LanguagePack";
import { useSession, useSyncStatus } from "../session";
import { num, t, tn } from "../lib/i18n";
import { addCardFromLexeme, hasCardFor } from "../lib/cards";
import type { CardRow } from "../local/collections";
import { Empty } from "./ui";
import { WordView } from "./WordView";
import { WordDetails } from "./WordDetails";
import { IconCheck, IconPlus, IconSettings } from "./icons";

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
 * Niveau-Filter, Sortierung, Gruppierung; seitenweise – vom Gerät, wenn die Sprache geladen ist, sonst vom Server.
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
  const [viewOpen, setViewOpen] = useState(false);
  const view = useRef<HTMLDivElement>(null);
  const pack = usePacks().metas[`${lang}:${user.nativeLang}`];
  // Neu laden, sobald Daten auf dem Gerät nutzbar werden oder sich ändern.
  const packState = pack ? `${pack.done.includes(0)}:${pack.complete}:${pack.rev}:${pack.gen}` : "";
  const top = useRef<HTMLDivElement>(null);
  const run = useRef(0);

  useEffect(() => {
    const timer = setTimeout(() => setQ(qInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [qInput]);
  // Neue Auswahl: zurück auf Seite 1.
  useEffect(() => setPage(0), [lang, q, level, sort, group, withoutGloss]);
  // Beim Sprachwechsel nicht kurz die Wörter der alten Sprache zeigen; sonst bleibt die Liste stehen, bis die neue da ist.
  useEffect(() => setData(null), [lang]);

  useEffect(() => {
    if (!viewOpen) return;
    const onDown = (e: MouseEvent | TouchEvent) => !view.current?.contains(e.target as Node) && setViewOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setViewOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [viewOpen]);
  const changedView = (sort !== "rank" || group !== "none" || withoutGloss);

  const effectiveSort = group === "none" ? sort : GROUP_SORT[group](sort);
  useEffect(() => {
    const id = ++run.current;
    dict
      .browse({ lang, native: user.nativeLang, cefr: level || null, q: q || undefined, sort: effectiveSort, glossed: !withoutGloss, offset: page * PAGE, limit: PAGE })
      .then((r) => {
        if (id !== run.current) return;
        setData(r);
        setError(null);
      })
      .catch(() => id === run.current && setError(online ? t("Das Wörterbuch konnte nicht geladen werden.") : t("Offline – das Wörterbuch ist erst wieder online verfügbar.")));
  }, [lang, user.nativeLang, level, q, effectiveSort, withoutGloss, page, online, packState]);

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
        const label = group === "level" ? (item.cefr ? levelLabel(lang, item.cefr) : t("ohne Niveau")) : firstLetter(item.lemma, lang);
        if (label !== last) out.push({ kind: "head", label });
        last = label;
      }
      out.push({ kind: "item", item });
    }
    return out;
  }, [data, group, lang]);

  return (
    <div className="stack dict" ref={top}>
      <div className="dict-toolbar">
        <input type="search" value={qInput} onChange={(e) => setQInput(e.target.value)} placeholder={t("Suchen …")} aria-label={t("Wörterbuch durchsuchen (Wort, Aussprache oder Bedeutung)")} />
        <select value={level} onChange={(e) => setLevel(e.target.value)} aria-label={t("Niveau")}>
          <option value="">{t("Alle Niveaus")}</option>
          {levelOptions(lang).map((o) => (
            <option key={o.value} value={o.value}>{o.label}</option>
          ))}
        </select>
        <div className="dict-view" ref={view}>
          <button type="button" className={`dict-view-btn ${changedView ? "on" : ""}`} aria-expanded={viewOpen} aria-label={changedView ? t("Ansicht (geändert)") : t("Ansicht")} title={t("Sortierung und Gruppierung")} onClick={() => setViewOpen((v) => !v)}>
            <IconSettings size={18} aria-hidden />
            <span>{t("Ansicht")}</span>
          </button>
          {viewOpen && (
            <div className="dict-view-menu card stack">
              <label>
                {t("Sortierung")}
                <select value={effectiveSort} onChange={(e) => setSort(e.target.value as Sort)} disabled={group === "level"}>
                  <option value="rank" disabled={group === "letter"}>{t("Häufigste zuerst")}</option>
                  <option value="alpha">{t("Alphabetisch A–Z")}</option>
                  <option value="alpha_desc">{t("Alphabetisch Z–A")}</option>
                  <option value="level" disabled={group === "letter"}>{t("Nach Niveau")}</option>
                </select>
              </label>
              <label>
                {t("Gruppieren")}
                <select value={group} onChange={(e) => setGroup(e.target.value as Group)}>
                  <option value="none">{t("Nicht gruppieren")}</option>
                  <option value="level">{t("Nach Niveau gruppieren")}</option>
                  <option value="letter">{t("Nach Anfangsbuchstabe")}</option>
                </select>
              </label>
              <label className="inline small">
                <input type="checkbox" checked={withoutGloss} onChange={(e) => setWithoutGloss(e.target.checked)} />
                {t("Auch Einträge ohne Bedeutung")}
              </label>
              <button type="button" className="small-btn" disabled={!changedView} onClick={() => { setSort("rank"); setGroup("none"); setWithoutGloss(false); }}>
                {t("Zurücksetzen")}
              </button>
            </div>
          )}
        </div>
      </div>
      {error && <div className="warn-box small" role="alert">{error}</div>}
      <div className="dict-status">
        <span className="muted small">{data ? tn(data.total, "{n} Einträge", "{n} Einträge") : error ? "" : t("Lade …")}</span>
        <PackLine lang={lang} />
      </div>
      {data && data.items.length === 0 && <Empty>{t("Keine Einträge für diese Auswahl.")}</Empty>}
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
                {r.item.frequencyRank && <span className="muted small" title={t("Häufigkeitsrang")}>#{num(r.item.frequencyRank)}</span>}
                {hasCardFor(cards, r.item.id) ? (
                  <span className="badge linked"><IconCheck size={13} aria-hidden /> {t("im Wortschatz")}</span>
                ) : (
                  <button className="small-btn" onClick={() => addCardFromLexeme(collections, r.item, r.item.lang, "dictionary", user.nativeLang)}>
                    <IconPlus size={14} aria-hidden /> {t("Lernen")}
                  </button>
                )}
              </div>
            </li>
          ),
        )}
      </ul>
      {data && data.total > 0 && (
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
