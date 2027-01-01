import { useEffect, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import { coverage, GRAMMAR, levelLabel, type CatalogCollection, type LangCode, type RoadmapStation } from "@vochat/shared";
import type { CardRow } from "../local/collections";
import { setActiveLang } from "../lib/lang";
import { localText, num, t, tn } from "../lib/i18n";
import { cardLookup } from "../lib/cards";
import { listProgress } from "../lib/listProgress";
import { ListProgressBadge } from "./ListProgressBadge";
import { Coverage, MEDIA_LABEL } from "./WordList";
import { CefrBadge } from "./ui";
import { IconChevron } from "./icons";
import { glyphSeen, glyphStation, isBasicScript, readScriptKnown, stationSeen, useGlyphIndex, useGlyphProgress, type GlyphStation } from "../lib/glyphs";
import "./levelPath.css";

/** Ab diesem Anteil (bekannt oder in Arbeit) gilt eine Einheit als begonnen genug, um die nächste zu empfehlen. */
const UNIT_STARTED = 0.8;

type WordStation = Extract<RoadmapStation, { kind: "words" }>;

/** Kurze Namen der geübten Formen: „Präsens, Plural“ statt jeder Person einzeln. */
function grammarNames(lang: LangCode, ids: string[] = []): string[] {
  const slots = GRAMMAR[lang]?.slots ?? [];
  return [...new Set(ids.flatMap((id) => slots.find((s) => s.id === id)?.label.split(", ")[0] ?? []))].map((name) => t(name));
}

/** Titel einer Einheit ohne die vorangestellte Stufe („A1 · “, „N5 · “). */
const unitTitle = (path: CatalogCollection) => localText(path.titleText ?? path.title).replace(/^(?:[ABC][12]|N[1-5]) · /, "");

/** Lernpfad nach Niveaus: Alle Einheiten einer Stufe zusammen ergeben ihren Wortschatz. Eine Stufe ist aufgeklappt. */
export function LevelPath({ stations, lang, cards, level: chosen, onLevel, onOpen }: {
  stations: RoadmapStation[];
  lang: LangCode;
  cards: CardRow[];
  /** Vom Nutzer aufgeklappte Stufe; null = die erste, die noch nicht geschafft ist, "" = alle zugeklappt. */
  level: string | null;
  onLevel: (level: string) => void;
  onOpen: (path: CatalogCollection) => void;
}) {
  // Sammlungen und Zeichen stehen hinter „ihrer“ Einheit und gehören zu deren Stufe, auch wenn sie selbst anders eingestuft sind.
  const levels = useMemo(() => {
    const out = new Map<string, RoadmapStation[]>();
    let current = stations.find((s): s is WordStation => s.kind === "words")?.path.level ?? "A1";
    for (const s of stations) {
      if (s.kind === "words") current = s.path.level ?? current;
      out.set(current, [...(out.get(current) ?? []), s]);
    }
    return out;
  }, [stations]);

  const progress = useMemo(() => {
    const cover = (s: WordStation[]) => coverage(s.flatMap((x) => (x.lemmas ?? []).map((lemma) => ({ lemma, lang }))), cards);
    const units = new Map<string, ReturnType<typeof cover>>();
    const totals = new Map<string, ReturnType<typeof cover>>();
    for (const [level, list] of levels) {
      const words = list.filter((s): s is WordStation => s.kind === "words");
      for (const s of words) units.set(s.path.id, cover([s]));
      totals.set(level, cover(words));
    }
    return { units, totals };
  }, [levels, cards, lang]);

  // Einsteiger beginnen mit der Schrift: Zeichen-Stationen vor der ersten Einheit sind dran, bis alle Zeichen vorgestellt sind.
  // Wer schon Wörter lernt und die Schrift nie angefangen hat, wird nicht zurückgeschickt.
  const { glyphs: glyphIndex, error: glyphError } = useGlyphIndex(lang);
  // Solange die Zeichen laden, noch nichts als „Als Nächstes“ markieren, sonst springt die Markierung.
  const glyphsPending = !glyphIndex && !glyphError && stations.some((s) => s.kind === "glyphs");
  const glyphRows = useGlyphProgress(lang);
  const scriptKnown = readScriptKnown(lang);
  // Kana: Die Grundzeichen genügen, die Varianten (が, ぱ) lernt man nebenbei. Sonst zählt jedes Zeichen der Schrift.
  const glyphsOpen = (s: GlyphStation) =>
    !(scriptKnown && isBasicScript(s)) &&
    (lang === "ja" ? stationSeen(s, glyphRows.values()) < glyphStation(s).total : !!glyphIndex?.some((g) => g.script === s.script && !glyphSeen(glyphRows.get(g.c))));
  const nextFirst = useMemo(() => {
    const first = stations.slice(0, Math.max(0, stations.findIndex((s) => s.kind === "words")));
    const words = [...progress.totals.values()].reduce((n, c) => n + c.known + c.learning, 0);
    // Vor der Schrift ein paar erste Wörter (Japanisch, in Romaji): dran, solange es noch gar keine Karten gibt.
    const intro = first[0]?.kind === "collection" ? first[0] : undefined;
    if (intro && glyphRows.size === 0 && !cards.some((c) => !c.deleted && c.lang === lang)) return intro;
    if (!glyphIndex || (glyphRows.size === 0 && words > (intro?.collection.itemCount ?? 0))) return undefined;
    return first.find((s) => s.kind === "glyphs" && glyphsOpen(s));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stations, progress, glyphIndex, glyphRows, cards, lang, scriptKnown]);

  const lookup = useMemo(() => cardLookup(cards, lang), [cards, lang]);
  const names = [...levels.keys()];
  const current = names.find((l) => progress.totals.get(l)!.ratio < UNIT_STARTED) ?? names[names.length - 1]!;
  const level = chosen === null || (chosen !== "" && !levels.has(chosen)) ? current : chosen;

  // Klappt man eine Stufe auf, während darüber eine zugeht, bleibt ihr Kopf im Bild.
  const openRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (chosen) openRef.current?.scrollIntoView({ block: "nearest" });
  }, [chosen]);

  const unit = (s: RoadmapStation, no: number, next: boolean) => {
    if (s.kind === "glyphs") {
      const info = glyphStation(s);
      return (
        <li key={info.key} className={`card roadmap-step level-extra ${next ? "level-next" : ""}`}>
          <span className="roadmap-no" aria-hidden>+</span>
          <div className="stack-tight">
          <div className="row level-head">
            <Link to={info.to} onClick={() => setActiveLang(lang)}><b>{info.title}</b></Link>
            {next && <span className="badge">{glyphRows.size > 0 ? t("Hier weiter") : t("Als Nächstes")}</span>}
          </div>
          <div className="muted small">{info.description}</div>
          </div>
        </li>
      );
    }
    if (s.kind === "collection") {
      const media = s.collection.mediaType ? MEDIA_LABEL[s.collection.mediaType as keyof typeof MEDIA_LABEL] : null;
      return (
        <li key={s.collection.id} className={`card roadmap-step level-extra ${next ? "level-next" : ""}`}>
          <span className="roadmap-no" aria-hidden>+</span>
          <div className="stack-tight">
            <div className="row level-head">
              <Link to={`/collections?open=${encodeURIComponent(s.collection.id)}`} onClick={() => setActiveLang(lang)}>
                <b>{media ? `${media}: ` : ""}{localText(s.collection.titleText ?? s.collection.title)}</b>
              </Link>
              {next && <span className="badge">{t("Als Nächstes")}</span>}
              <ListProgressBadge progress={listProgress(s.collection.words, lookup)} />
            </div>
            <div className="muted small">{localText(s.noteText ?? s.note)} · {tn(s.collection.itemCount, "{n} Wort", "{n} Wörter")}</div>
            {s.collection.level && s.collection.level !== level && <CefrBadge level={s.collection.level} lang={lang} />}
          </div>
        </li>
      );
    }
    const c = progress.units.get(s.path.id)!;
    const done = c.total > 0 && c.known === c.total;
    const forms = grammarNames(lang, s.path.grammar);
    return (
      <li key={s.path.id} className={`card roadmap-step ${next ? "level-next" : ""}`}>
        <span className="roadmap-no" aria-label={done ? t("Einheit {n}, geschafft", { n: no }) : t("Einheit {n}", { n: no })}>{done ? "✓" : num(no)}</span>
        <div className="stack-tight level-unit">
          <div className="row level-head">
            <button className="link" onClick={() => onOpen(s.path)}><b>{unitTitle(s.path)}</b></button>
            {next && <span className="badge">{c.known + c.learning > 0 ? t("Hier weiter") : t("Als Nächstes")}</span>}
          </div>
          <div className="muted small">{localText(s.path.descriptionText ?? s.path.description)}</div>
          {forms.length > 0 && <div className="small">{t("Grammatik: {list}", { list: forms.join(t(", ")) })}</div>}
          <div className="coverage">
            <div className="bar" role="progressbar" aria-label={t("Fortschritt der Einheit")} aria-valuemin={0} aria-valuemax={c.total} aria-valuenow={c.known}><span style={{ width: `${Math.round(c.ratio * 100)}%` }} /></div>
            <div className="small muted">
              {t("{known} von {total} Wörtern sicher", { known: c.known, total: c.total })}
              {c.learning > 0 ? ` · ${t("{n} in Arbeit", { n: c.learning })}` : ""}
            </div>
          </div>
        </div>
      </li>
    );
  };

  return (
    <div className="level-path">
      <section className="card stack-tight level-side">
        <div className="muted small">{t("Kannst du alle Einheiten einer Stufe, hast du ihren Wortschatz geschafft. Die Stufen sind geschätzt, eine amtliche Liste gibt es nicht.")}</div>
        <Link className="small" to="/collections?tab=lernstand" onClick={() => setActiveLang(lang)}>{t("Lernstand prüfen")}</Link>
      </section>
      <div className="level-list">
        {names.map((l) => {
          const open = l === level;
          const total = progress.totals.get(l)!;
          const list = levels.get(l)!;
          const next = nextFirst && list.includes(nextFirst) ? nextFirst : glyphsPending ? undefined : list.find((s, i) => {
            // Weitere Schrift-Stationen zwischen den Einheiten, wenn man die Schrift hier lernt.
            if (s.kind === "glyphs") return i > 0 && glyphRows.size > 0 && list.slice(0, i).some((x) => x.kind === "words") && glyphsOpen(s);
            const c = s.kind === "words" ? progress.units.get(s.path.id) : undefined;
            return !!c && (c.known + c.learning) / Math.max(1, c.total) < UNIT_STARTED;
          });
          let no = 0;
          return (
            <section key={l} className="level-block" ref={open ? openRef : undefined}>
              <button className={`level-tab ${open ? "on" : ""}`} aria-expanded={open} onClick={() => onLevel(open ? "" : l)}>
                <b>{levelLabel(lang, l)}</b>
                <span className="small level-count">{tn(list.filter((s) => s.kind === "words").length, "{n} Einheit", "{n} Einheiten")}</span>
                <span className="small">{t("{n} %", { n: Math.floor(total.ratio * 100) })}</span>
                <IconChevron size={16} className="level-chevron flip-rtl" aria-hidden />
              </button>
              {open && (
                <>
                  <Coverage {...total} />
                  <ol className="roadmap">{list.map((s) => unit(s, s.kind === "words" ? ++no : no, s === next && l === current))}</ol>
                </>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
