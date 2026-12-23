import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { coverage, MEDIA_TYPES, type CatalogCollection, type Cefr, type LangCode } from "@vochat/shared";
import { api } from "../api/client";
import { useSession } from "../session";
import { setActiveLang } from "../lib/lang";
import { addCard, hasCardWord } from "../lib/cards";
import { commonGlossLang, newMediaCollection } from "../lib/collections";
import type { CardRow } from "../local/collections";
import { GlossLangTag } from "./ui";
import { WordView } from "./WordView";
import { IconBack, IconCheck, IconPlay, IconStar } from "./icons";

/** Bausteine für Wortlisten aus Lernpfaden und Sammlungen: Abdeckung, Liste, „fehlende lernen“. */

export const MEDIA_LABEL: Record<(typeof MEDIA_TYPES)[number], string> = {
  topic: "Thema",
  book: "Buch",
  song: "Lied",
  film: "Film",
  series: "Serie",
  other: "Sonstiges",
};

export function CatalogDetail({ id, lang, native, onBack, cards }: { id: string; lang: LangCode; native: LangCode; onBack: () => void; cards: CardRow[] }) {
  const { collections, user } = useSession();
  const [detail, setDetail] = useState<CatalogCollection | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api.pathDetail(id, native).then(setDetail).catch(() => setDetail(null));
  }, [id, native]);

  if (!detail?.items) return <div className="muted">Lade …</div>;
  const detailItems = detail.items;
  const cov = coverage(detailItems, cards);
  const missing = cov.missing;

  const copyToOwn = () => {
    const row = newMediaCollection({
      kind: "path",
      mediaType: null,
      title: detail.title,
      description: detail.description,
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
      <button onClick={onBack}><IconBack size={16} aria-hidden /> Zurück</button>
      <div className="card stack">
        <h2>{detail.title}</h2>
        <p className="muted">{detail.description}</p>
        {detail.sentences && detail.sentences.length > 0 && (
          <div className="stack-tight">
            <span className="small"><b>Damit kannst du sagen:</b></span>
            <ul className="sentence-list">
              {detail.sentences.map((s) => (
                <li key={s.text}>
                  <span lang={lang} dir={lang === "fa" ? "rtl" : "ltr"}>{s.text}</span>
                  <span className="muted small">{s.translationLang !== native && <><GlossLangTag lang={s.translationLang} />{" "}</>}{s.translation}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <Coverage ratio={cov.ratio} known={cov.known} learning={cov.learning} total={cov.total} />
        <div className="row">
          <button className="primary" onClick={copyToOwn} disabled={copied}>{copied ? "Übernommen" : "Als eigene Liste übernehmen"}</button>
          <LearnMissing missing={missing} lang={lang} />
        </div>
      </div>
      <ItemList items={detailItems} lang={lang} cards={cards} />
    </div>
  );
}


/** Karte aus einem Listenwort; die Bedeutung behält ihre Sprache (`glossLang` des Wortes, sonst `fallbackLang`). */
export function addCardOf(collections: Parameters<typeof addCard>[0], i: { lang: string; lemma: string; lexemeId?: number | null; gloss: string | null; glossLang?: string | null; pronunciation?: string | null; cefr: string | null; rank?: number | null }, fallbackLang: LangCode) {
  addCard(collections, { lang: i.lang as LangCode, lemma: i.lemma, lexemeId: i.lexemeId ?? null, gloss: i.gloss, glossLang: i.glossLang ?? fallbackLang, pronunciation: i.pronunciation ?? null, cefr: (i.cefr as Cefr | null) ?? null, origin: "collection:", rank: i.rank ?? null });
}

/* ---------- Gemeinsame Bausteine ---------- */

export type MissingItem = Parameters<typeof addCardOf>[1];

/**
 * Fehlende Wörter übernehmen: „Jetzt lernen“ legt sie an und springt direkt zum Lernen,
 * „Zur Lernliste“ legt sie nur an und bestätigt das sichtbar.
 */
export function LearnMissing({ missing, lang }: { missing: MissingItem[]; lang: LangCode }) {
  const { collections, user } = useSession();
  const navigate = useNavigate();
  const [added, setAdded] = useState<number | null>(null);
  useEffect(() => {
    if (added === null) return;
    const t = setTimeout(() => setAdded(null), 6000);
    return () => clearTimeout(t);
  }, [added]);

  const addAll = () => {
    missing.forEach((i) => addCardOf(collections, i, user.nativeLang));
    return missing.length;
  };
  const learnNow = () => {
    addAll();
    setActiveLang(lang);
    navigate("/learn");
  };

  return (
    <>
      <button className="primary" onClick={learnNow} disabled={missing.length === 0}>
        <IconPlay size={16} fill="currentColor" aria-hidden /> Jetzt lernen ({missing.length})
      </button>
      <button onClick={() => setAdded(addAll())} disabled={missing.length === 0}>
        + Zur Lernliste ({missing.length})
      </button>
      {added !== null && (
        <div className="success-box" role="status">
          <IconCheck size={16} aria-hidden /> {added} {added === 1 ? "Wort" : "Wörter"} zu deiner Lernliste hinzugefügt.{" "}
          <Link to="/learn" onClick={() => setActiveLang(lang)}>Jetzt lernen</Link>
        </div>
      )}
    </>
  );
}

export function Coverage({ ratio, known, learning, total }: { ratio: number; known: number; learning: number; total: number }) {
  const pct = Math.round(ratio * 100);
  return (
    <div className="coverage" aria-label={`${pct} Prozent bekannt`}>
      <div className="bar"><span style={{ width: `${pct}%` }} /></div>
      <div className="small muted">
        {pct} % bekannt · {known} von {total} Wörtern · {learning} in Arbeit · {total - known - learning} fehlen
      </div>
    </div>
  );
}

/** `defaultGlossLang`: Sprache der Bedeutungen für Wörter ohne eigene Angabe (z. B. `glossLang` der Sammlung). */
export function ItemList({ items, lang, cards, defaultGlossLang = null }: { items: { lemma: string; lang: string; gloss: string | null; glossLang?: string | null; pronunciation?: string | null; cefr: string | null; lexemeId?: number | null | undefined }[]; lang: LangCode; cards: CardRow[]; defaultGlossLang?: string | null }) {
  const { collections, user } = useSession();
  return (
    <ul className="list">
      {items.map((raw, idx) => {
        const i = { ...raw, glossLang: raw.glossLang ?? defaultGlossLang };
        const known = hasCardWord(cards, i.lang, i.lemma, i.lexemeId);
        const card = cards.find((c) => !c.deleted && c.lang === i.lang && c.lemma.toLocaleLowerCase("de") === i.lemma.toLocaleLowerCase("de"));
        return (
          <li key={`${i.lemma}-${idx}`} className="row card-line">
            <WordView lexemeId={i.lexemeId} lemma={i.lemma} lang={lang} pronunciation={i.pronunciation} gloss={i.gloss} glossLang={i.glossLang} cefr={i.cefr} />
            <span className="spacer" />
            {card?.status === "review" || card?.status === "mastered" ? (
              <span className="badge">bekannt</span>
            ) : known ? (
              <span className="badge subtle">in Arbeit</span>
            ) : (
              <button className="small-btn" onClick={() => addCardOf(collections, i, user.nativeLang)} title="Zur Lernliste hinzufügen">+ Lernliste</button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function Difficulty({ value, count }: { value: number | null; count: number }) {
  if (value === null) return <span className="muted small">noch keine Bewertung</span>;
  return (
    <span className="difficulty" title={`${count} Bewertungen`}>
      {[1, 2, 3, 4, 5].map((d) => (
        <IconStar key={d} size={14} className={d <= Math.round(value) ? "star on" : "star"} fill="currentColor" aria-hidden />
      ))}
      <span className="muted small"> {value.toFixed(1)} · {count}</span>
    </span>
  );
}
