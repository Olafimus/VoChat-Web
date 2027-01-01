import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import type { LangCode, LearnSession } from "@vochat/shared";
import { PageHeader } from "../components/PageHeader";
import { IconChevron, IconClock } from "../components/icons";
import { SessionLine } from "../components/SessionRow";
import { Empty } from "../components/ui";
import { WordDetails } from "../components/WordDetails";
import { LearnNow } from "../components/WordList";
import { sessionTitle, useLearnSessions } from "../lib/history";
import { t, tn } from "../lib/i18n";
import { dayName } from "../lib/when";
import type { CardRow } from "../local/collections";
import { useSession } from "../session";

const PAGE = 30;
/** So viele Wörter einer Runde stehen gleich da. */
const WORDS = 20;

/** Verlauf: alle Lernrunden nach Tagen, auch von anderen Geräten. Antippen zeigt die Wörter und lernt sie noch einmal. */
export function HistoryPage() {
  const sessions = useLearnSessions();
  const { collections } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const byId = useMemo(() => new Map(cards.map((c) => [c.id, c])), [cards]);
  const [shown, setShown] = useState(PAGE);
  const [open, setOpen] = useState<string | null>((useLocation().state as { open?: string } | null)?.open ?? null);
  const [card, setCard] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!end.current || shown >= sessions.length) return;
    const seen = new IntersectionObserver((e) => e.some((x) => x.isIntersecting) && setShown((n) => n + PAGE), { rootMargin: "600px" });
    seen.observe(end.current);
    return () => seen.disconnect();
  }, [shown, sessions.length]);

  const days: { name: string; list: LearnSession[] }[] = [];
  for (const s of sessions.slice(0, shown)) {
    const name = dayName(s.end, true);
    if (days.at(-1)?.name === name) days.at(-1)!.list.push(s);
    else days.push({ name, list: [s] });
  }
  const detail = card ? byId.get(card) : undefined;

  return (
    <div className="stack">
      <PageHeader icon={<IconClock size={22} />} title={t("Verlauf")} />
      {sessions.length === 0 && (
        <Empty>
          <div className="stack">
            <span>{t("Hier steht, was du zuletzt gelernt hast.")}</span>
            <Link to="/learn" className="button primary">{t("Jetzt lernen")}</Link>
          </div>
        </Empty>
      )}
      {days.map((d) => {
        const answers = d.list.reduce((n, s) => n + s.right + s.wrong, 0);
        return (
          <section key={d.name}>
            <h2 className="hist-day">{d.name} {answers > 0 && <span className="muted small">{tn(answers, "{n} Antwort", "{n} Antworten")}</span>}</h2>
            <ul className="hist-list">
              {d.list.map((s) => (
                <li key={s.id}>
                  <button type="button" className="hist-row" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)}><SessionLine session={s} /></button>
                  {open === s.id && <SessionMore session={s} byId={byId} onWord={setCard} />}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
      <div ref={end} />
      {detail && <WordDetails card={detail} onClose={() => setCard(null)} />}
    </div>
  );
}

const PLACE = { forms: "/learn?mode=forms", glyphs: "/glyphs", grammar: "/grammar" } as const;

function SessionMore({ session: s, byId, onWord }: { session: LearnSession; byId: Map<string, CardRow>; onWord: (cardId: string) => void }) {
  const [all, setAll] = useState(false);
  if (s.kind !== "words") return <div className="hist-more"><Link className="button" to={PLACE[s.kind]}>{t("Weiter üben")} <IconChevron size={16} className="flip-rtl" aria-hidden /></Link></div>;
  const cards = s.words.flatMap((w) => byId.get(w.cardId) ?? []).filter((c) => !c.deleted);
  const words = all ? s.words : s.words.slice(0, WORDS);
  return (
    <div className="hist-more">
      <div className="row">
        {cards.length > 0 && <LearnNow items={cards} lang={s.lang as LangCode} title={sessionTitle(s)} back={s.list?.to ?? "/history"} className="small-btn primary" />}
        {s.list && <Link className="button small-btn" to={s.list.to}>{t("Zur Liste")}</Link>}
      </div>
      <ul className="hist-words">
        {words.map((w) => {
          const c = byId.get(w.cardId);
          return (
            <li key={w.cardId}>
              <button type="button" disabled={!c || c.deleted} onClick={() => onWord(w.cardId)}>
                <b lang={s.lang} dir="auto">{c?.lemma ?? w.lemma}</b>
                <span className="hist-gloss muted small" dir="auto">{c?.gloss}</span>
                <span className="hist-result small">{w.right + w.wrong > 0 ? t("{right} von {n} richtig", { right: w.right, n: w.right + w.wrong }) : w.known ? t("schon bekannt") : t("kennengelernt")}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {!all && s.words.length > WORDS && <button type="button" onClick={() => setAll(true)}>{t("Alle {n} Wörter zeigen", { n: s.words.length })}</button>}
    </div>
  );
}
