import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import type { LangCode, RoadmapStation } from "@vochat/shared";
import { useSession } from "../session";
import { localText, t, tn } from "../lib/i18n";
import { dict } from "../lib/dict";
import { glyphStation, isBasicScript, readScriptKnown, stationSeen, useGlyphProgress } from "../lib/glyphs";
import { GRAMMAR_LESSONS, setActiveLang } from "../lib/lang";
import { useDueForms } from "../lib/forms";
import { MEDIA_LABEL } from "./WordList";
import { useTodos } from "../lib/todos";
import { IconChats, IconGrammar, IconMusic, IconPaths, IconScan, IconStats, IconTheme, IconTodo } from "./icons";

/** Nummerierter Titel eines Lernpfad-Schritts in den Oberflächensprachen („Schritt 3: …“). */
const STEP_PREFIX = /^(?:Schritt|Step|گام|مرحلهٔ|مرحله) [\d۰-۹]+: /; // i18n-ok

/**
 * Empfehlungen nach einer Runde und auf der Seite einer Sprache: der nächste offene Lernpfad-Schritt (Schrift oder Wörter),
 * dazu Abwechslung aus dem Lernpfad (Thema, Lied), Wörter im Chat anwenden, Statistik. Ein Wort-Schritt gilt grob als erledigt, wenn man
 * mindestens so viele Wörter hat wie die Schritte bis dahin zusammen.
 */
export function NextSteps({ lang, cardCount, freshLeft, title, forms = true }: { lang: LangCode; cardCount: number; freshLeft: number; title?: ReactNode; forms?: boolean }) {
  const dueForms = useDueForms(lang);
  const here = useLocation().pathname;
  const { user } = useSession();
  const [stations, setStations] = useState<RoadmapStation[] | null>(null);
  useEffect(() => {
    let alive = true;
    dict.roadmap(lang, user.nativeLang).then((s) => alive && setStations(s)).catch(() => undefined);
    return () => { alive = false; };
  }, [lang, user.nativeLang]);
  const glyphRows = useGlyphProgress(lang);
  const todos = useTodos(lang).length;

  const next = useMemo(() => {
    if (!stations) return null;
    let words = 0;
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
      if (cardCount < words) {
        const title = localText(c.titleText ?? c.title);
        return s.kind === "words"
          ? { at, to: "/paths", label: STEP_PREFIX.test(title) ? t("Nächste Wörter: {title}", { title: title.replace(STEP_PREFIX, "") }) : title, hint: t("{n} Wörter im Lernpfad", { n: c.itemCount }) }
          : { at, to: `/collections?open=${encodeURIComponent(c.id)}`, label: title, hint: localText(s.noteText ?? s.note) };
      }
    }
    return null;
  }, [stations, glyphRows, cardCount, lang]);

  // Abwechslung: das nächste Thema und das nächste Lied (Buch, Film) des Lernpfads; ohne solche die Übersicht.
  const [theme, media] = useMemo(() => {
    const at = next?.at ?? -1;
    // Übungswörter zu einer Schrift (gleich hinter deren Station) erst anbieten, wenn man die Schrift gelernt hat.
    const tooEarly = (i: number) => {
      const before = stations?.[i - 1];
      return before?.kind === "glyphs" && !(isBasicScript(before) && readScriptKnown(lang)) && stationSeen(before, glyphRows.values()) < glyphStation(before).total;
    };
    const list = (stations ?? []).flatMap((s, i) => (s.kind === "collection" && i !== at && !tooEarly(i) ? [{ i, s }] : []));
    const isMedia = (type: string | null) => !!type && type !== "topic";
    const pick = (wanted: boolean) => {
      const fitting = list.filter(({ s }) => isMedia(s.collection.mediaType) === wanted);
      return (fitting.find(({ i }) => i > at) ?? fitting.at(-1))?.s;
    };
    return [pick(false), pick(true)];
  }, [stations, next, glyphRows, lang]);
  const collectionTile = (s: NonNullable<typeof theme>, icon: ReactNode) => (
    <Link to={`/collections?open=${encodeURIComponent(s.collection.id)}`} className="next-step">
      {icon}
      <span>
        <b>{s.collection.mediaType && s.collection.mediaType !== "topic" ? `${MEDIA_LABEL[s.collection.mediaType as keyof typeof MEDIA_LABEL] ?? ""}: ` : ""}{localText(s.collection.titleText ?? s.collection.title)}</b>
        <small className="muted">{localText(s.noteText ?? s.note)}</small>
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
