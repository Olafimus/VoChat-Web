import { useContext, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { GRAMMAR, slotLabel, type UsageStats } from "@vochat/shared";
import { ApiError, usage } from "../api/client";
import { findCard } from "../lib/cards";
import { langName, num, t, tn } from "../lib/i18n";
import { GRAMMAR_LESSONS, useActiveLang } from "../lib/lang";
import { prefs } from "../lib/prefs";
import type { CardRow } from "../local/collections";
import { useSession } from "../session";
import { IconChats, IconCheck, IconChevron, IconTrend, IconVocab } from "../components/icons";
import { PageHeader } from "../components/PageHeader";
import { PeekContext } from "../components/TapWords";
import { Empty } from "../components/ui";
import { WordDetails } from "../components/WordDetails";
import { DictRow, OwnRow } from "../components/WordRow";
import { Tile } from "./StatsPage";

const PERIODS = [30, 90, 0] as const;
const PERIOD_KEY = "vochat.usagePeriod";
const PAGE = 10;
/** Bis hierhin gilt ein benutztes Wort als selten. */
const RARE = 2;

/**
 * Welche Wörter und Formen man selbst in Chats benutzt: vorn, was fehlt (gelernte Wörter und Formen, die nie vorkommen), denn
 * das lässt sich ändern; darunter das Häufigste.
 */
export function UsagePage() {
  const { collections, token, user } = useSession();
  const [lang] = useActiveLang();
  const [days, setDays] = useState(() => { const v = Number(prefs.get(PERIOD_KEY) ?? 90); return (PERIODS as readonly number[]).includes(v) ? v : 90; });
  const [data, setData] = useState<UsageStats | null>(null);
  const [error, setError] = useState<"offline" | "failed" | null>(null);
  const [round, setRound] = useState(0);
  const all = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const cards = useMemo(() => all.filter((c) => !c.deleted && c.lang === lang), [all, lang]);

  useEffect(() => {
    if (!token) return;
    let live = true;
    setError(null);
    usage(token, lang, user.nativeLang, days)
      .then((d) => live && setData(d))
      .catch((e) => live && setError(e instanceof ApiError && e.status === 0 ? "offline" : "failed"));
    return () => { live = false; };
  }, [token, lang, user.nativeLang, days, round]);

  const pickPeriod = (d: number) => {
    prefs.set(PERIOD_KEY, String(d));
    setDays(d);
  };
  const shown = data?.lang === lang ? data : null;
  return (
    <div className="stack usage-page">
      <PageHeader icon={<IconTrend size={22} />} title={t("Wörter im Gebrauch")} subtitle={t("{lang} in deinen Chats", { lang: langName(lang) })} />
      {!token ? (
        <div className="card">{t("Ausgewertet werden deine Nachrichten in Chats. Dafür brauchst du ein Konto.")} <Link to="/profile">{t("Jetzt anlegen")}</Link></div>
      ) : (
        <>
          <Link to="/usage/unknown" className="card lang-hint usage-to-unknown">
            <span><b>{t("Unbekannte Wörter aus deinen Chats")}</b><br /><span className="muted small">{t("Häufige zuerst, mit Fundstelle – gleich kennenlernen")}</span></span>
            <IconChevron size={20} className="flip-rtl" aria-hidden />
          </Link>
          <div className="segmented three" role="radiogroup" aria-label={t("Zeitraum")}>
            {PERIODS.map((d) => <button key={d} type="button" role="radio" aria-checked={d === days} className={d === days ? "on" : ""} onClick={() => pickPeriod(d)}>{d ? t("{n} Tage", { n: d }) : t("Gesamt")}</button>)}
          </div>
          {error && (
            <div className="warn-box lang-hint" role="alert">
              <span>{error === "offline" ? t("Die Auswertung braucht eine Verbindung.") : t("Die Auswertung konnte nicht geladen werden.")}</span>
              <button type="button" className="small-btn" onClick={() => setRound((n) => n + 1)}>{t("Erneut versuchen")}</button>
            </div>
          )}
          {!shown && !error && <div className="muted" role="status">{t("Werte aus …")}</div>}
          {shown && <Report key={lang} data={shown} cards={cards} />}
        </>
      )}
    </div>
  );
}

function Report({ data, cards }: { data: UsageStats; cards: CardRow[] }) {
  const { lang } = data;
  const peek = useContext(PeekContext);
  const [mode, setMode] = useState<"never" | "rare">("never");
  const [limit, setLimit] = useState(PAGE);
  const [topLimit, setTopLimit] = useState(PAGE);
  const [open, setOpen] = useState<CardRow | null>(null);
  const [openTop, setOpenTop] = useState<UsageStats["top"][number]["lexeme"] | null>(null);

  // Gelernt: schon abgefragt und mit dem Wörterbuch verknüpft, sonst ließe sich „nie benutzt“ nicht sagen.
  const learned = useMemo(() => cards.filter((c) => c.reps > 0 && !c.ignored && c.lexemeId).sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9)), [cards]);
  const uses = (c: CardRow) => data.used[c.lexemeId!] ?? 0;
  const never = learned.filter((c) => uses(c) === 0);
  const rare = learned.filter((c) => uses(c) > 0 && uses(c) <= RARE);
  const list = mode === "never" ? never : rare;

  // Formen nach Zeit oder Art zusammengefasst, Personen darunter: „Präsens: ich 12, du 3, noch nie: ihr“.
  const forms = useMemo(() => {
    const groups = new Map<string, { label: string; n: number; parts: { label: string; n: number }[] }>();
    for (const s of GRAMMAR[lang].slots) {
      if (s.learn === false) continue;
      // „Präsens, du“ → Präsens / du; Kommas in Klammern („mein, dein …“) trennen nicht.
      const [, head = s.label, person] = /^([^(,]+), (.+)$/.exec(s.label) ?? [];
      const n = data.slots[s.id] ?? 0;
      const g = groups.get(head) ?? { label: t(head), n: 0, parts: [] };
      g.n += n;
      if (person) g.parts.push({ label: slotLabel(s.label).split(/[,،] /).slice(1).join(", ") || slotLabel(s.label), n }); // nur die Person
      groups.set(head, g);
    }
    return [...groups.values()];
  }, [data, lang]);
  const most = Math.max(1, ...forms.map((f) => f.n));

  if (data.messages === 0)
    return (
      <Empty>
        {t("In diesem Zeitraum hast du noch nichts auf {lang} geschrieben.", { lang: langName(lang) })} <Link to="/chat">{t("Zu den Chats")}</Link>
      </Empty>
    );
  return (
    <>
      <div className="tiles">
        <Tile icon={<IconChats size={17} />} label={t("Nachrichten")} value={num(data.messages)} hint={t("mit Wörtern auf {lang}", { lang: langName(lang) })} />
        <Tile icon={<IconVocab size={17} />} label={t("Verschiedene Wörter")} value={num(Object.keys(data.used).length)} hint={tn(data.words, "{n} Wort insgesamt", "{n} Wörter insgesamt")} />
        <Tile tone="qt-lime" icon={<IconCheck size={17} />} label={t("Gelerntes benutzt")} value={num(learned.length - never.length)} hint={t("von {n} gelernten Wörtern", { n: learned.length })} />
      </div>

      {learned.length > 0 && (
        <section className="stack">
          <h2 className="section-title">{t("Bring diese Wörter ins Gespräch")}</h2>
          <div className="segmented" role="radiogroup" aria-label={t("Wie oft benutzt")}>
            <button type="button" role="radio" aria-checked={mode === "never"} className={mode === "never" ? "on" : ""} onClick={() => { setMode("never"); setLimit(PAGE); }}>{t("Noch nie ({n})", { n: never.length })}</button>
            <button type="button" role="radio" aria-checked={mode === "rare"} className={mode === "rare" ? "on" : ""} onClick={() => { setMode("rare"); setLimit(PAGE); }}>{t("Selten ({n})", { n: rare.length })}</button>
          </div>
          {list.length === 0 && <Empty>{mode === "never" ? t("Stark: Alles Gelernte kam schon vor.") : t("Kein gelerntes Wort kommt nur selten vor.")}</Empty>}
          <ul className="list">{list.slice(0, limit).map((c) => <li key={c.id}><OwnRow card={c} onOpen={() => setOpen(c)} /></li>)}</ul>
          {list.length > limit && <button type="button" onClick={() => setLimit(limit + 20)}>{t("Weitere zeigen ({n})", { n: list.length - limit })}</button>}
        </section>
      )}

      {forms.length > 0 && (
        <section className="card stack">
          <h2 className="section-title">{t("Formen und Zeiten")}</h2>
          <ul className="usage-forms">
            {forms.map((f) => {
              const missing = f.parts.filter((p) => p.n === 0);
              return (
                <li key={f.label} className={f.n ? "" : "never"}>
                  <span className="usage-form-name">{f.label}</span>
                  <span className="usage-form-n">{f.n ? t("{n}×", { n: f.n }) : t("noch nie")}</span>
                  <span className="usage-bar" aria-hidden><span style={{ width: `${(f.n / most) * 100}%` }} /></span>
                  {f.n > 0 && missing.length > 0 && <span className="muted small">{t("Noch nie: {forms}", { forms: missing.map((p) => p.label).join(" · ") })}</span>}
                </li>
              );
            })}
          </ul>
          <p className="muted small">{t("Erkannt an der Schreibweise. Mehrdeutige Formen zählen zur wahrscheinlichsten.")}</p>
          {GRAMMAR_LESSONS.includes(lang) && <Link to="/grammar">{t("Formen in der Grammatik üben")}</Link>}
        </section>
      )}

      <section className="stack">
        <h2 className="section-title">{t("Am häufigsten benutzt")}</h2>
        <ul className="list">
          {data.top.slice(0, topLimit).map(({ lexeme, n }) => (
            <li key={lexeme.id}><DictRow item={lexeme} card={findCard(cards, lang, lexeme.lemma, lexeme.id)} meta={t("{n}×", { n })} onOpen={() => setOpenTop(lexeme)} /></li>
          ))}
        </ul>
        {data.top.length > topLimit && <button type="button" onClick={() => setTopLimit(topLimit + 20)}>{t("Weitere zeigen ({n})", { n: data.top.length - topLimit })}</button>}
      </section>

      {data.unknown.length > 0 && (
        <details className="card">
          <summary>{t("Nicht im Wörterbuch ({n})", { n: data.unknown.length })}</summary>
          <div className="chips usage-unknown">
            {data.unknown.map((u) => <button key={u.word} type="button" className="chip" onClick={() => peek?.({ lang, word: u.word, parts: [{ text: u.word }] })}><bdi>{u.word}</bdi> {t("{n}×", { n: u.n })}</button>)}
          </div>
        </details>
      )}
      <p className="muted small">{t("Gezählt werden nur Nachrichten, die du selbst geschrieben hast. Nur du siehst diese Auswertung.")}</p>
      {open && <WordDetails card={open} onClose={() => setOpen(null)} />}
      {openTop && <WordDetails lexeme={openTop} onClose={() => setOpenTop(null)} />}
    </>
  );
}
