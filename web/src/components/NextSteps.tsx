import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import type { LangCode, RoadmapStation } from "@vochat/shared";
import { useLiveQuery } from "@tanstack/react-db";
import type { CardRow } from "../local/collections";
import { cardLookup } from "../lib/cards";
import { listProgress } from "../lib/listProgress";
import { progressText } from "./ListProgressBadge";
import { useSession } from "../session";
import { localText, t, tn } from "../lib/i18n";
import { dict } from "../lib/dict";
import { glyphStation, isBasicScript, readScriptKnown, stationSeen, useGlyphProgress } from "../lib/glyphs";
import { GRAMMAR_LESSONS, setActiveLang } from "../lib/lang";
import { useDueForms } from "../lib/forms";
import { MEDIA_LABEL } from "./WordList";
import { useTodos } from "../lib/todos";
import { IconChats, IconGrammar, IconMusic, IconPaths, IconReset, IconScan, IconStats, IconTheme, IconTodo } from "./icons";

/** Wie im Lernpfad: Ab diesem Anteil folgt die nächste Einheit. */
const UNIT_STARTED = 0.8;

/** Nummerierter Titel eines Lernpfad-Schritts in den Oberflächensprachen („Schritt 3: …“). */
const STEP_PREFIX = /^(?:Schritt|Step|گام|مرحلهٔ|مرحله) [\d۰-۹]+: /; // i18n-ok

/**
 * Empfehlungen nach einer Runde und auf der Seite einer Sprache: der nächste offene Lernpfad-Schritt (Schrift oder Wörter),
 * dazu Abwechslung aus dem Lernpfad (Thema, Lied), Wörter im Chat anwenden, Statistik. Ein Wort-Schritt gilt grob als erledigt, wenn man
 * mindestens so viele Wörter hat wie die Schritte bis dahin zusammen. Schon gelernte Themen und Lieder werden nicht als neu
 * vorgeschlagen, sondern zum Wiederholen.
 */
export function NextSteps({ lang, cardCount, freshLeft, title, forms = true }: { lang: LangCode; cardCount: number; freshLeft: number; title?: ReactNode; forms?: boolean }) {
  const dueForms = useDueForms(lang);
  const here = useLocation().pathname;
  const { user, collections } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const [stations, setStations] = useState<RoadmapStation[] | null>(null);
  useEffect(() => {
    let alive = true;
    dict.roadmap(lang, user.nativeLang).then((s) => alive && setStations(s)).catch(() => undefined);
    return () => { alive = false; };
  }, [lang, user.nativeLang]);
  const glyphRows = useGlyphProgress(lang);
  const todos = useTodos(lang).length;

  /** Eigener Stand je Sammlung des Lernpfads. */
  const progress = useMemo(() => {
    const lookup = cardLookup(cards, lang);
    return new Map((stations ?? []).flatMap((s) => (s.kind === "collection" ? [[s.collection.id, listProgress(s.collection.words, lookup)] as const] : [])));
  }, [stations, cards, lang]);

  const next = useMemo(() => {
    if (!stations) return null;
    let words = 0;
    const lookup = cardLookup(cards, lang);
    /** Pfade nach Niveau kennen ihre Wörter: Dann zählt der echte Stand statt der bloßen Anzahl. */
    const byLevel = stations.some((s) => s.kind === "words" && s.lemmas);
    for (const [at, s] of stations.entries()) {
      if (s.kind === "glyphs") {
        if (isBasicScript(s) && readScriptKnown(lang)) continue;
        const { total, to, label } = glyphStation(s);
        const done = stationSeen(s, glyphRows.values());
        // Wer schon viele Wörter kann, liest die Schrift längst.
        if (done < total && (done > 0 || cardCount < 100))
          return { at, to, label: t("{script} üben", { script: label }), hint: t("{seen} von {total} Zeichen geübt", { seen: done, total }) };
        continue;
      }
      const c = s.kind === "words" ? s.path : s.collection;
      words += c.itemCount;
      if (s.kind === "collection" && progress.get(c.id)?.learned) continue;
      const unit = s.kind === "words" && s.lemmas ? listProgress(s.lemmas, lookup) : null;
      if (unit ? (unit.known + unit.learning) / Math.max(1, unit.total) < UNIT_STARTED : byLevel || cardCount < words) {
        const title = localText(c.titleText ?? c.title);
        return s.kind === "words"
          ? { at, to: "/paths", label: STEP_PREFIX.test(title) ? t("Nächste Wörter: {title}", { title: title.replace(STEP_PREFIX, "") }) : title, hint: t("{n} Wörter im Lernpfad", { n: c.itemCount }) }
          : { at, to: `/collections?open=${encodeURIComponent(c.id)}`, label: title, hint: localText(s.noteText ?? s.note) };
      }
    }
    return null;
  }, [stations, glyphRows, cardCount, cards, lang, progress]);

  // Abwechslung: das nächste Thema und das nächste Lied (Buch, Film) des Lernpfads; ohne solche die Übersicht.
  const [theme, media] = useMemo(() => {
    const at = next?.at ?? -1;
    // Übungswörter zu einer Schrift (gleich hinter deren Station) erst anbieten, wenn man die Schrift gelernt hat.
    const tooEarly = (i: number) => {
      const before = stations?.[i - 1];
      return before?.kind === "glyphs" && !(isBasicScript(before) && readScriptKnown(lang)) && stationSeen(before, glyphRows.values()) < glyphStation(before).total;
    };
    const list = (stations ?? []).flatMap((s, i) => (s.kind === "collection" && i !== at && !tooEarly(i) && !progress.get(s.collection.id)?.learned ? [{ i, s }] : []));
    const isMedia = (type: string | null) => !!type && type !== "topic";
    const pick = (wanted: boolean) => {
      const fitting = list.filter(({ s }) => isMedia(s.collection.mediaType) === wanted);
      return (fitting.find(({ i }) => i > at) ?? fitting[0])?.s;
    };
    return [pick(false), pick(true)];
  }, [stations, next, glyphRows, lang, progress]);
  // Gelerntes zum Wiederholen: die Sammlung mit den meisten unsicheren Wörtern.
  const repeat = useMemo(
    () =>
      (stations ?? [])
        .flatMap((s) => (s.kind === "collection" && progress.get(s.collection.id)?.learned ? [{ c: s.collection, shaky: progress.get(s.collection.id)!.shaky }] : []))
        .filter((x) => x.shaky > 0)
        .sort((a, b) => b.shaky - a.shaky)[0],
    [stations, progress],
  );
  const collectionTile = (s: NonNullable<typeof theme>, icon: ReactNode) => (
    <Link to={`/collections?open=${encodeURIComponent(s.collection.id)}`} className="next-step">
      {icon}
      <span>
        <b>{s.collection.mediaType && s.collection.mediaType !== "topic" ? `${MEDIA_LABEL[s.collection.mediaType as keyof typeof MEDIA_LABEL] ?? ""}: ` : ""}{localText(s.collection.titleText ?? s.collection.title)}</b>
        <small className="muted">{progressText(progress.get(s.collection.id)!) ?? localText(s.noteText ?? s.note)}</small>
      </span>
    </Link>
  );

  return (
    <div className="next-steps">
      {title ?? <div className="muted small">{t("Wie geht es weiter?")}</div>}
      <Link to={next?.to ?? "/paths"} className="next-step">
        <IconPaths size={18} aria-hidden />
        <span>
          <b>{next?.label ?? (freshLeft === 0 ? t("Neue Wörter holen") : t("Lernpfad"))}</b>
          <small className="muted">{next?.hint ?? t("Lernpfad und Sammlungen")}</small>
        </span>
      </Link>
      {repeat && (
        <Link to={`/collections?open=${encodeURIComponent(repeat.c.id)}`} className="next-step next-repeat">
          <IconReset size={18} aria-hidden />
          <span><b>{t("Wiederholen: {title}", { title: localText(repeat.c.titleText ?? repeat.c.title) })}</b><small className="muted">{tn(repeat.shaky, "Schon gelernt, {n} Wort ist unsicher", "Schon gelernt, {n} Wörter sind unsicher")}</small></span>
        </Link>
      )}
      {theme ? collectionTile(theme, <IconTheme size={18} aria-hidden />) : (
        <Link to="/collections" className="next-step">
          <IconTheme size={18} aria-hidden />
          <span><b>{t("Ein Thema aussuchen")}</b><small className="muted">{t("Sammlungen wie Haushalt, Reisen oder Hobbys")}</small></span>
        </Link>
      )}
      {media ? collectionTile(media, <IconMusic size={18} aria-hidden />) : (
        <Link to={GRAMMAR_LESSONS.includes(lang) ? "/grammar" : "/scan"} className="next-step">
          {GRAMMAR_LESSONS.includes(lang) ? (
            <><IconGrammar size={18} aria-hidden /><span><b>{t("Grammatik üben")}</b><small className="muted">{t("Kurze Lektionen mit Übungen")}</small></span></>
          ) : (
            <><IconScan size={18} aria-hidden /><span><b>{t("Eigenen Text scannen")}</b><small className="muted">{t("Neue Wörter aus Foto oder Text holen")}</small></span></>
          )}
        </Link>
      )}
      {forms && dueForms.available && cardCount > 0 && (
        <Link to="/learn?mode=forms" state={{ back: here }} className="next-step" onClick={() => setActiveLang(lang)}>
          <IconGrammar size={18} aria-hidden />
          <span><b>{t("Formen lernen")}</b><small className="muted">{dueForms.due > 0 ? tn(dueForms.due, "{n} Form fällig", "{n} Formen fällig") : t("Neue Formen deiner sitzenden Wörter")}</small></span>
        </Link>
      )}
      {todos > 0 && (
        <Link to="/vocab?tab=todo" className="next-step">
          <IconTodo size={18} aria-hidden />
          <span><b>{t("Merkliste")}</b><small className="muted">{tn(todos, "{n} Wort wartet aufs Kennenlernen", "{n} Wörter warten aufs Kennenlernen")}</small></span>
        </Link>
      )}
      <Link to="/chat" className="next-step">
        <IconChats size={18} aria-hidden />
        <span><b>{t("Im Chat anwenden")}</b><small className="muted">{t("Die gelernten Wörter in einem Gespräch benutzen")}</small></span>
      </Link>
      <Link to="/stats" className="next-step">
        <IconStats size={18} aria-hidden />
        <span><b>{t("Statistik")}</b><small className="muted">{t("Fortschritt, Prognose und Einstellungen")}</small></span>
      </Link>
    </div>
  );
}
