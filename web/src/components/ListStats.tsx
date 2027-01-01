import { useMemo } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { isShaky, listHistory, type CoverageItem, type LangCode } from "@vochat/shared";
import { cardLookup } from "../lib/cards";
import { num, t } from "../lib/i18n";
import { dayName } from "../lib/when";
import type { CardRow, ReviewRow } from "../local/collections";
import { useSession } from "../session";

/** Was man mit den Wörtern einer Liste schon gemacht hat. Steht nur da, wenn schon etwas davon abgefragt wurde. */
export function ListStats({ items, lang, cards }: { items: CoverageItem[]; lang: LangCode; cards: CardRow[] }) {
  const { collections } = useSession();
  const reviews = (useLiveQuery(() => collections.reviews).data ?? []) as ReviewRow[];
  const stats = useMemo(() => {
    const lookup = cardLookup(cards, lang);
    const mine = new Map(items.flatMap((i) => lookup(i.lemma, i.lexemeId) ?? []).map((c) => [c.id, c]));
    return { ...listHistory(new Set(mine.keys()), reviews), shaky: [...mine.values()].filter((c) => isShaky(c, Date.now())).length };
  }, [items, lang, cards, reviews]);
  if (stats.lastAt === null) return null;
  const facts = [
    [t("Zuletzt gelernt"), dayName(stats.lastAt)],
    [t("Lerntage"), num(stats.days)],
    [t("Antworten"), `${num(stats.answers)} · ${t("{n} % richtig", { n: Math.round((stats.right / stats.answers) * 100) })}`],
    [t("Unsicher"), num(stats.shaky)],
  ];
  return (
    <dl className="list-stats" aria-label={t("Schon gelernt")}>
      {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}
