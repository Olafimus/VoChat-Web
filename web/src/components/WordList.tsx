import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { useLocation, useNavigate } from "react-router-dom";
import { coverage, focusEntries, lemmaKey, MEDIA_TYPES, WORD_STAGES, wordStage, type CatalogCollection, type Cefr, type LangCode, type WordStage } from "@vochat/shared";
import { dict } from "../lib/dict";
import { useSession } from "../session";
import { setActiveLang } from "../lib/lang";
import { addCard, cardLookup, findCard, setStarred } from "../lib/cards";
import { useDetailView } from "../lib/detail";
import { createFocus, type FocusList } from "../lib/focus";
import { localText, num, t, tn } from "../lib/i18n";
import { useLearningSettings } from "../lib/learning";
import { commonGlossLang, newMediaCollection } from "../lib/collections";
import type { CardRow } from "../local/collections";
import { Empty, GlossLangTag, Sentence } from "./ui";
import { AddButton, STAGE_LABEL, StageMark, WordRow } from "./WordRow";
import { IconCheck, IconCollections, IconPlay, IconStar } from "./icons";
import { StarButton } from "./StarButton";
import { FilterMenu } from "./FilterMenu";
import { PageHeader } from "./PageHeader";

/** Bausteine für Wortlisten aus Lernpfaden und Sammlungen: Abdeckung, Liste, „Jetzt lernen“. */

export const MEDIA_LABEL: Record<(typeof MEDIA_TYPES)[number], string> = {
  topic: t("Thema"),
  book: t("Buch"),
  song: t("Lied"),
  film: t("Film"),
  series: t("Serie"),
  other: t("Sonstiges"),
};

export function CatalogDetail({ id, lang, native, onBack, cards }: { id: string; lang: LangCode; native: LangCode; onBack: () => void; cards: CardRow[] }) {
  const { collections, user } = useSession();
  const [detail, setDetail] = useState<CatalogCollection | null>(null);
  const [copied, setCopied] = useState(false);
  useDetailView();

  useEffect(() => {
    dict.pathDetail(lang, id, native).then(setDetail).catch(() => setDetail(null));
  }, [lang, id, native]);

  if (!detail?.items)
    return (
      <div className="stack">
        <PageHeader icon={<IconCollections size={22} />} tone="qt-coral" title={t("Lade …")} back={onBack} />
      </div>
    );
  const detailItems = detail.items;
  const title = localText(detail.titleText ?? detail.title);
  const description = localText(detail.descriptionText ?? detail.description);
  const cov = coverage(detailItems, cards);
  const missing = cov.missing;

  const copyToOwn = () => {
    const row = newMediaCollection({
      kind: "path",
      mediaType: null,
      title,
      description,
      lang,
      level: detail.level,
      visibility: "private",
      ownerName: user.name,
      glossLang: commonGlossLang(detailItems, detail.glossLang ?? null),
      items: detailItems.map((i) => ({ lemma: i.lemma, lang: i.lang, lexemeId: i.lexemeId, gloss: i.gloss, glossLang: i.glossLang ?? detail.glossLang ?? null, pronunciation: i.pronunciation ?? null, cefr: i.cefr })),
    });
    void collections.collections.insert(row);
    setCopied(true);
  };

  return (
    <div className="stack">
      <PageHeader icon={<IconCollections size={22} />} tone="qt-coral" title={title} back={onBack} />
      <div className="card stack">
        <p className="muted">{description}</p>
        {detail.sentences && detail.sentences.length > 0 && (
          <div className="stack-tight">
            <span className="small"><b>{t("Damit kannst du sagen:")}</b></span>
            <ul className="sentence-list">
              {detail.sentences.map((s) => (
                <li key={s.text}>
                  <Sentence lang={lang} text={s.text} furigana={s.furigana} romaji={s.romanization} />
                  <span className="muted small">{s.translationLang !== native && <><GlossLangTag lang={s.translationLang} />{" "}</>}{s.translation}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Coverage {...cov} />
        <div className="row">
          <button className="primary" onClick={copyToOwn} disabled={copied}>{copied ? t("Übernommen") : t("Als eigene Liste übernehmen")}</button>
          <LearnList items={detailItems} missing={missing} lang={lang} title={title} />
        </div>
      </div>
      <FilteredItemList items={detailItems} lang={lang} cards={cards} />
    </div>
  );
}


/**
 * Karte aus einem Listenwort; die Bedeutung behält ihre Sprache (`glossLang` des Wortes, sonst `fallbackLang`). Gibt es das
 * Wort schon, bleibt es bei dieser Karte.
 */
export function addCardOf(collections: Parameters<typeof addCard>[0], i: { lang: string; lemma: string; lexemeId?: number | null; gloss: string | null; glossLang?: string | null; pronunciation?: string | null; cefr: string | null; rank?: number | null }, fallbackLang: LangCode, origin = "collection:", starred = false): string {
  const existing = findCard(collections.cards.toArray as CardRow[], i.lang, i.lemma, i.lexemeId);
  if (existing) {
    if (starred) setStarred(collections, existing, true);
    return existing.id;
  }
  return addCard(collections, { starred, lang: i.lang as LangCode, lemma: i.lemma, lexemeId: i.lexemeId ?? null, gloss: i.gloss, glossLang: i.glossLang ?? fallbackLang, pronunciation: i.pronunciation ?? null, cefr: (i.cefr as Cefr | null) ?? null, origin, rank: i.rank ?? null });
}

/* ---------- Gemeinsame Bausteine ---------- */

export type MissingItem = Parameters<typeof addCardOf>[1];

/**
 * Genau diese Wörter lernen, unabhängig vom automatischen Lernplan und seinem Tageslimit. Sind es mehr als ein
 * Lernblock, wird vorher gefragt, ob in Blöcken gelernt werden soll.
 */
export function LearnNow({ items, lang, title, back, origin = "collection:", className = "primary", children }: { items: MissingItem[]; lang: LangCode; title: string; back?: string; origin?: string; className?: string; /** Weitere Knöpfe in derselben Reihe. */ children?: ReactNode }) {
  const { collections } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const { blockSize } = useLearningSettings();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  /** Rückfrage „in Blöcken?“ – für alle Wörter oder nur die kennengelernten. */
  const [asking, setAsking] = useState<"all" | "met" | null>(null);
  const { count, unmet, met } = useMemo(() => {
    const entries = focusEntries(items, cards, Date.now());
    const stages = entries.map((e) => wordStage(e.card));
    return { count: entries.length, unmet: stages.filter((s) => s === "new").length, met: stages.filter((s) => s === "met").length };
  }, [items, cards]);
  const secondary = className.replace(/\bprimary\b/, "").trim();

  const start = (block: number | null, mode?: FocusList["mode"], stage?: FocusList["stage"]) => {
    const focus = createFocus({ title, lang, items, block, origin, mode, stage, back: back ?? location.pathname + location.search });
    setActiveLang(lang);
    navigate(`/learn?list=${focus.id}`);
  };

  const ask = (what: "all" | "met", n: number) => (n > blockSize ? setAsking(what) : start(null, undefined, what === "met" ? "met" : undefined));
  const stage = asking === "met" ? "met" : undefined;

  if (asking)
    return (
      <div className="learn-ask" role="group" aria-label={t("Wie viele Wörter auf einmal?")}>
        <div><b>{tn(asking === "met" ? met : count, "{n} Wort.", "{n} Wörter.")}</b> {t("In Blöcken lernen?")}</div>
        <div className="row">
          <button className="primary" autoFocus onClick={() => start(blockSize, undefined, stage)}>{t("Ja, je {n} Wörter", { n: blockSize })}</button>
          <button onClick={() => start(null, undefined, stage)}>{t("Nein, alle auf einmal")}</button>
          <button className="link" onClick={() => setAsking(null)}>{t("Abbrechen")}</button>
        </div>
      </div>
    );
  return (
    <div className="learn-actions">
      {count > 0 && (
        <button className={className} onClick={() => ask("all", count)}>
          <IconPlay size={16} fill="currentColor" aria-hidden /> {t("Jetzt lernen ({n})", { n: count })}
        </button>
      )}
      {unmet > 0 && (
        <button className={secondary} onClick={() => start(blockSize, "intro", "new")}>
          {t("Neue kennenlernen ({n})", { n: unmet })}
        </button>
      )}
      {met > 0 && (
        <button className={secondary} onClick={() => ask("met", met)}>
          {t("Kennengelernte lernen ({n})", { n: met })}
        </button>
      )}
      {children}
    </div>
  );
}

/** Knöpfe unter einer Wortliste: genau diese Liste lernen oder die fehlenden Wörter nur vormerken. */
export function LearnList({ missing, ...list }: { missing: MissingItem[] } & Parameters<typeof LearnNow>[0]) {
  const { collections, user } = useSession();
  const [added, setAdded] = useState<number | null>(null);
  useEffect(() => {
    if (added === null) return;
    const timer = setTimeout(() => setAdded(null), 6000);
    return () => clearTimeout(timer);
  }, [added]);

  const addAll = () => {
    missing.forEach((i) => addCardOf(collections, i, user.nativeLang, list.origin));
    setAdded(missing.length);
  };

  return (
    <>
      <LearnNow {...list}>
        {missing.length > 0 && (
          <button onClick={addAll} title={t("Fehlende Wörter vormerken; der Lernplan verteilt sie auf die nächsten Tage")}>
            {t("+ Zur Lernliste ({n})", { n: missing.length })}
          </button>
        )}
      </LearnNow>
      {added !== null && (
        <div className="success-box" role="status">
          <IconCheck size={16} aria-hidden /> {tn(added, "{n} Wort zu deiner Lernliste hinzugefügt.", "{n} Wörter zu deiner Lernliste hinzugefügt.")}
        </div>
      )}
    </>
  );
}

/** Ohne `stages` (nur Summen bekannt) zählt alles auf der Lernliste als „in Arbeit“. */
export function Coverage({ ratio, known, learning, total, stages }: { ratio: number; known: number; learning: number; total: number; stages?: Record<WordStage, number> }) {
  const pct = Math.round(ratio * 100);
  const by = stages ?? { known, learning, met: 0, new: total - known - learning, ignored: 0 };
  const parts: { stage: WordStage; text: string }[] = [
    { stage: "known", text: t("{n} bekannt", { n: by.known }) },
    { stage: "learning", text: t("{n} in Arbeit", { n: by.learning }) },
    { stage: "met", text: t("{n} kennengelernt", { n: by.met }) },
    { stage: "new", text: t("{n} neu", { n: by.new }) },
  ];
  if (by.ignored > 0) parts.push({ stage: "ignored", text: t("{n} ignoriert", { n: by.ignored }) });
  const width = (n: number) => `${total ? (n / total) * 100 : 0}%`;
  return (
    <div className="coverage" role="group" aria-label={t("{n} Prozent bekannt", { n: pct })}>
      <div className="bar stages" aria-hidden>
        <span style={{ width: width(by.known) }} />
        <span className="seg-learning" style={{ width: width(by.learning) }} />
        <span className="seg-met" style={{ width: width(by.met) }} />
      </div>
      <div className="small muted">{t("{n} % bekannt", { n: pct })} · {tn(total, "{n} Wort", "{n} Wörter")}</div>
      <div className="coverage-legend small muted">
        {parts.map((p) => <span key={p.stage} className="coverage-key"><i className={`seg-${p.stage}`} aria-hidden />{p.text}</span>)}
      </div>
    </div>
  );
}

/**
 * `defaultGlossLang`: Sprache der Bedeutungen für Wörter ohne eigene Angabe (z. B. `glossLang` der Sammlung).
 * `parts`: Teile der Sammlung, in denen das Wort steht (z. B. „Seite 12“).
 */
export function ItemList({ items, lang, cards, defaultGlossLang = null }: { items: { lemma: string; lang: string; gloss: string | null; glossLang?: string | null; pronunciation?: string | null; cefr: string | null; lexemeId?: number | null | undefined; parts?: string[] }[]; lang: LangCode; cards: CardRow[]; defaultGlossLang?: string | null }) {
  const { collections, user } = useSession();
  const lookup = useMemo(() => cardLookup(cards, lang), [cards, lang]);
  return (
    <ul className="list">
      {items.map((raw, idx) => {
        const i = { ...raw, glossLang: raw.glossLang ?? defaultGlossLang };
        const card = lookup(i.lemma, i.lexemeId);
        return (
          <li key={`${i.lemma}-${idx}`}>
            <WordRow
              lexemeId={i.lexemeId} lemma={i.lemma} lang={lang} pronunciation={i.pronunciation} gloss={i.gloss} glossLang={i.glossLang} cefr={i.cefr}
              tags={raw.parts && raw.parts.length > 0 && (
                <span className="word-parts" title={raw.parts.join(", ")}>
                  {raw.parts.slice(0, 3).map((p) => <span key={p} className="badge subtle">{p}</span>)}
                  {raw.parts.length > 3 && <span className="muted small">+{raw.parts.length - 3}</span>}
                </span>
              )}
              star={<StarButton card={card} word={i.lemma} onAdd={() => addCardOf(collections, i, user.nativeLang, "collection:", true)} />}
              action={
                card ? (
                  <StageMark stage={wordStage(card)} listed />
                ) : (
                  <AddButton onClick={() => addCardOf(collections, i, user.nativeLang)} title={t("Zur Lernliste hinzufügen")} label={t("Lernliste")} name={t("{word} lernen", { word: i.lemma })} />
                )
              }
            />
          </li>
        );
      })}
    </ul>
  );
}

/**
 * Wortliste mit Suche und Filter nach Lernstufe. `unlisted`: zusätzlich „nicht auf der Lernliste“ anbieten und damit
 * beginnen. `limit`: höchstens so viele Zeilen zeigen.
 */
export function FilteredItemList({ items, lang, cards, defaultGlossLang, unlisted = false, limit }: Parameters<typeof ItemList>[0] & { unlisted?: boolean; limit?: number }) {
  const initial = unlisted ? "unlisted" : "";
  const [q, setQ] = useState("");
  const [stage, setStage] = useState<WordStage | "unlisted" | "">(initial);
  const shown = useMemo(() => {
    const needle = lemmaKey(q);
    const lookup = cardLookup(cards, lang);
    return items.filter((i) => {
      if (needle && ![i.lemma, i.gloss, i.pronunciation].some((x) => !!x && lemmaKey(x).includes(needle))) return false;
      if (!stage) return true;
      const card = lookup(i.lemma, i.lexemeId);
      return stage === "unlisted" ? !card : wordStage(card) === stage;
    });
  }, [items, cards, lang, q, stage]);
  const rest = limit ? shown.length - limit : 0;
  return (
    <div className="stack">
      <div className="dict-toolbar">
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("Wort oder Bedeutung …")} aria-label={t("Wort suchen")} enterKeyHint="search" autoCapitalize="none" autoComplete="off" />
        <FilterMenu active={stage === initial ? 0 : 1} onReset={() => setStage(initial)}>
          <label>
            {t("Lernstand")}
            <select value={stage} onChange={(e) => setStage(e.target.value as typeof stage)}>
              <option value="">{t("Alle")}</option>
              {unlisted && <option value="unlisted">{t("nicht auf der Lernliste")}</option>}
              {WORD_STAGES.map((s) => <option key={s} value={s}>{STAGE_LABEL[s]}</option>)}
            </select>
          </label>
        </FilterMenu>
      </div>
      {(q || stage) && <div className="muted small" role="status">{tn(shown.length, "{n} Wort", "{n} Wörter")}</div>}
      {items.length > 0 && shown.length === 0 && <Empty>{t("Nichts passt zu Suche und Filtern.")}</Empty>}
      <ItemList items={rest > 0 ? shown.slice(0, limit) : shown} lang={lang} cards={cards} defaultGlossLang={defaultGlossLang} />
      {rest > 0 && <div className="muted small">{t("… und {n} weitere. Übernimm erst einen Teil, dann wird die Liste kürzer.", { n: rest })}</div>}
    </div>
  );
}

export function Difficulty({ value, count }: { value: number | null; count: number }) {
  if (value === null) return <span className="muted small">{t("noch keine Bewertung")}</span>;
  return (
    <span className="difficulty" title={tn(count, "{n} Bewertung", "{n} Bewertungen")}>
      {[1, 2, 3, 4, 5].map((d) => (
        <IconStar key={d} size={14} className={d <= Math.round(value) ? "star on" : "star"} fill="currentColor" aria-hidden />
      ))}
      <span className="muted small"> {num(Math.round(value * 10) / 10)} · {num(count)}</span>
    </span>
  );
}
