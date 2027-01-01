import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import type { LexemeSummary } from "@vochat/shared";
import { cardLookup, searchCards } from "../lib/cards";
import { dict } from "../lib/dict";
import { langName, t } from "../lib/i18n";
import { useActiveLang } from "../lib/lang";
import type { CardRow } from "../local/collections";
import { useSession } from "../session";
import { Modal } from "./Modal";
import { Empty } from "./ui";
import { WordDetails } from "./WordDetails";
import { DictRow, OwnRow } from "./WordRow";

const OWN = 5;
const DICT = 20;

/** Direkt ein Wort suchen, von jeder Seite aus: zuerst Treffer aus dem eigenen Wortschatz, darunter das Wörterbuch. */
export function QuickSearch({ onClose }: { onClose: () => void }) {
  const { collections, user } = useSession();
  const [lang] = useActiveLang();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const [input, setInput] = useState("");
  const [found, setFound] = useState<{ q: string; items: LexemeSummary[]; failed?: boolean } | null>(null);
  const [open, setOpen] = useState<{ card: CardRow } | { lexeme: LexemeSummary } | null>(null);
  const q = input.trim();

  useEffect(() => {
    if (!q) return setFound(null);
    let live = true;
    const timer = setTimeout(() => {
      dict
        .browse({ lang, native: user.nativeLang, cefr: null, q, sort: "rank", glossed: true, offset: 0, limit: DICT })
        .then((r) => live && setFound({ q, items: r.items }))
        .catch(() => live && setFound({ q, items: [], failed: true }));
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, lang, user.nativeLang]);

  const own = q ? searchCards(cards, lang, q).slice(0, OWN) : [];
  const shown = new Set(own.map((c) => c.lexemeId));
  const lookup = cardLookup(cards, lang, true);
  const rest = (q ? (found?.items ?? []) : []).filter((i) => !shown.has(i.id));

  return (
    <>
      <Modal size="lg" className="quick-search" label={t("Wort suchen · {lang}", { lang: langName(lang) })} onClose={onClose}
        footer={q ? <Link className="button" to={`/vocab?q=${encodeURIComponent(q)}`} onClick={onClose}>{t("Alle Treffer im Wortschatz")}</Link> : undefined}
      >
        <div className="quick-search-bar">
          <input type="search" autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder={t("Wort oder Bedeutung …")} aria-label={t("Wort suchen")} enterKeyHint="search" autoCapitalize="none" autoComplete="off" />
        </div>
        {!q && <div className="muted small">{t("Sucht in deinem Wortschatz und im Wörterbuch, auch nach Bedeutung und Aussprache.")}</div>}
        {own.length > 0 && (
          <section className="stack">
            <div className="word-section"><h2>{t("In deinem Wortschatz")}</h2></div>
            <ul className="list">{own.map((c) => <li key={c.id}><OwnRow card={c} onOpen={() => setOpen({ card: c })} /></li>)}</ul>
          </section>
        )}
        {rest.length > 0 && (
          <section className="stack">
            <div className="word-section"><h2>{t("Aus dem Wörterbuch")}</h2></div>
            <ul className="list">
              {rest.map((i) => <li key={i.id}><DictRow item={i} card={lookup(i.lemma, i.id)} onOpen={() => setOpen({ lexeme: i })} /></li>)}
            </ul>
          </section>
        )}
        {found?.failed && found.q === q && <div className="warn-box small" role="alert">{t("Das Wörterbuch ist gerade nicht erreichbar.")}</div>}
        {found && !found.failed && found.q === q && own.length + rest.length === 0 && <Empty>{t("Nichts gefunden.")}</Empty>}
      </Modal>
      {open && <WordDetails {...open} onClose={() => setOpen(null)} />}
    </>
  );
}
