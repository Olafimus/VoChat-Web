import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { useLocation, useNavigate } from "react-router-dom";
import { coverage, focusEntries, MEDIA_TYPES, needsIntro, type CatalogCollection, type Cefr, type LangCode } from "@vochat/shared";
import { dict } from "../lib/dict";
import { useSession } from "../session";
import { setActiveLang } from "../lib/lang";
import { addCard, findCard } from "../lib/cards";
import { createFocus, type FocusList } from "../lib/focus";
import { localText, num, t, tn } from "../lib/i18n";
import { useLearningSettings } from "../lib/learning";
import { commonGlossLang, newMediaCollection } from "../lib/collections";
import type { CardRow } from "../local/collections";
import { GlossLangTag, Sentence } from "./ui";
import { CardState, WordRow } from "./WordRow";
import { IconBack, IconCheck, IconPlay, IconPlus, IconStar } from "./icons";
import { StarButton } from "./StarButton";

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

  useEffect(() => {
    dict.pathDetail(lang, id, native).then(setDetail).catch(() => setDetail(null));
  }, [lang, id, native]);

  if (!detail?.items) return <div className="muted">{t("Lade …")}</div>;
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
      <button onClick={onBack}><IconBack size={16} className="flip-rtl" aria-hidden /> {t("Zurück")}</button>
      <div className="card stack">
        <h2>{title}</h2>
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
        <Coverage ratio={cov.ratio} known={cov.known} learning={cov.learning} total={cov.total} />
        <div className="row">
          <button className="primary" onClick={copyToOwn} disabled={copied}>{copied ? t("Übernommen") : t("Als eigene Liste übernehmen")}</button>
          <LearnList items={detailItems} missing={missing} lang={lang} title={title} />
        </div>
      </div>
      <ItemList items={detailItems} lang={lang} cards={cards} />
    </div>
  );
}


/** Karte aus einem Listenwort; die Bedeutung behält ihre Sprache (`glossLang` des Wortes, sonst `fallbackLang`). */
export function addCardOf(collections: Parameters<typeof addCard>[0], i: { lang: string; lemma: string; lexemeId?: number | null; gloss: string | null; glossLang?: string | null; pronunciation?: string | null; cefr: string | null; rank?: number | null }, fallbackLang: LangCode, origin = "collection:", starred = false): string {
  return addCard(collections, { starred, lang: i.lang as LangCode, lemma: i.lemma, lexemeId: i.lexemeId ?? null, gloss: i.gloss, glossLang: i.glossLang ?? fallbackLang, pronunciation: i.pronunciation ?? null, cefr: (i.cefr as Cefr | null) ?? null, origin, rank: i.rank ?? null });
}

/* ---------- Gemeinsame Bausteine ---------- */

export type MissingItem = Parameters<typeof addCardOf>[1];

/**
 * Genau diese Wörter lernen, unabhängig vom automatischen Lernplan und seinem Tageslimit. Sind es mehr als ein
 * Lernblock, wird vorher gefragt, ob in Blöcken gelernt werden soll.
 */
export function LearnNow({ items, lang, title, back, origin = "collection:", className = "primary" }: { items: MissingItem[]; lang: LangCode; title: string; back?: string; origin?: string; className?: string }) {
  const { collections } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const { blockSize } = useLearningSettings();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const [asking, setAsking] = useState(false);
  const entries = useMemo(() => focusEntries(items, cards, Date.now()), [items, cards]);
  const count = entries.length;
  /** Noch nie gesehene Wörter der Liste. */
  const unmet = entries.filter((e) => !e.card || needsIntro(e.card)).length;

  const start = (block: number | null, mode?: FocusList["mode"]) => {
    const focus = createFocus({ title, lang, items, block, origin, mode, back: back ?? location.pathname + location.search });
    setActiveLang(lang);
    navigate(`/learn?list=${focus.id}`);
  };

  if (asking)
    return (
      <div className="learn-ask" role="group" aria-label={t("Wie viele Wörter auf einmal?")}>
        <div><b>{tn(count, "{n} Wort.", "{n} Wörter.")}</b> {t("In Blöcken lernen?")}</div>
        <div className="row">
          <button className="primary" autoFocus onClick={() => start(blockSize)}>{t("Ja, je {n} Wörter", { n: blockSize })}</button>
          <button onClick={() => start(null)}>{t("Nein, alle auf einmal")}</button>
          <button className="link" onClick={() => setAsking(false)}>{t("Abbrechen")}</button>
        </div>
      </div>
    );
  return (
    <>
      <button className={className} onClick={() => (count > blockSize ? setAsking(true) : start(null))} disabled={count === 0}>
        <IconPlay size={16} fill="currentColor" aria-hidden /> {t("Jetzt lernen ({n})", { n: count })}
      </button>
      {unmet > 0 && (
        <button className={className.replace(/\bprimary\b/, "").trim()} onClick={() => start(blockSize, "intro")}>
          {t("Kennenlernen ({n})", { n: unmet })}
        </button>
      )}
    </>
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
      <LearnNow {...list} />
      <button onClick={addAll} disabled={missing.length === 0} title={t("Fehlende Wörter vormerken; der Lernplan verteilt sie auf die nächsten Tage")}>
        {t("+ Zur Lernliste ({n})", { n: missing.length })}
      </button>
      {added !== null && (
        <div className="success-box" role="status">
          <IconCheck size={16} aria-hidden /> {tn(added, "{n} Wort zu deiner Lernliste hinzugefügt.", "{n} Wörter zu deiner Lernliste hinzugefügt.")}
        </div>
      )}
    </>
  );
}

export function Coverage({ ratio, known, learning, total }: { ratio: number; known: number; learning: number; total: number }) {
  const pct = Math.round(ratio * 100);
  return (
    <div className="coverage" aria-label={t("{n} Prozent bekannt", { n: pct })}>
      <div className="bar"><span style={{ width: `${pct}%` }} /></div>
      <div className="small muted">
        {t("{n} % bekannt", { n: pct })} · {t("{known} von {total} Wörtern", { known, total })} · {t("{n} in Arbeit", { n: learning })} · {t("{n} fehlen", { n: total - known - learning })}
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
  return (
    <ul className="list">
      {items.map((raw, idx) => {
        const i = { ...raw, glossLang: raw.glossLang ?? defaultGlossLang };
        const card = findCard(cards, i.lang, i.lemma, i.lexemeId);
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
                card?.status === "review" || card?.status === "mastered" ? (
                  <CardState>{t("bekannt")}</CardState>
                ) : card ? (
                  <CardState>{t("in Arbeit")}</CardState>
                ) : (
                  <button type="button" onClick={() => addCardOf(collections, i, user.nativeLang)} title={t("Zur Lernliste hinzufügen")}><IconPlus size={15} aria-hidden /> {t("Lernliste")}</button>
                )
              }
            />
          </li>
        );
      })}
    </ul>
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
