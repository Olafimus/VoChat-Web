import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { Link, useSearchParams } from "react-router-dom";
import { type CatalogCollection, type GlyphScript, type LangCode, type RoadmapStation } from "@vochat/shared";
import { glyphStation, stationSeen, useGlyphProgress } from "../lib/glyphs";
import { dict, usePacks } from "../lib/dict";
import { useSession, useSyncStatus } from "../session";
import { setActiveLang, useActiveLang } from "../lib/lang";
import { langName, localText, num, t, tn, tx } from "../lib/i18n";
import type { CardRow } from "../local/collections";
import { CefrBadge, Empty } from "../components/ui";
import { CatalogDetail, MEDIA_LABEL } from "../components/WordList";
import { PageHeader } from "../components/PageHeader";
import { IconPaths } from "../components/icons";
import { LevelPath } from "../components/LevelPath";
import { ListProgressBadge } from "../components/ListProgressBadge";
import { cardLookup } from "../lib/cards";
import { listProgress } from "../lib/listProgress";

/**
 * Lernpfade: eine Empfehlung, in welcher Reihenfolge man vorgeht – Schrift, kleine Wort-Schritte,
 * ein erstes Lied oder Thema, dann mehr Wörter. Die Inhalte selbst liegen unter „Sammlungen“.
 */
export function PathsPage() {
  const { user, collections } = useSession();
  const [lang, , learning] = useActiveLang();
  const [stations, setStations] = useState<RoadmapStation[] | null>(null);
  const [open, setOpen] = useState<CatalogCollection | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState<string | null>(null);
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const status = useSyncStatus();
  const onDevice = !!usePacks().metas[`${lang}:${user.nativeLang}`]?.catalog;
  const [params, setParams] = useSearchParams();
  const openParam = params.get("open");

  useEffect(() => {
    setStations(null);
    setLevel(null);
    setOpen(null);
    setError(null);
    dict.roadmap(lang, user.nativeLang).then(setStations).catch(() => setError(t("Lernpfad konnte nicht geladen werden.")));
    // Direktlink (/paths?open=<id>), z. B. aus der Einführung
    if (openParam) dict.pathDetail(lang, openParam, user.nativeLang).then(setOpen).catch(() => setError(t("Schritt nicht verfügbar.")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, openParam]);

  const glyphRows = useGlyphProgress(lang);
  const lookup = useMemo(() => cardLookup(cards, lang), [cards, lang]);

  const openPath = (p: CatalogCollection) => dict.pathDetail(lang, p.id, user.nativeLang).then(setOpen).catch(() => setError(t("Schritt nicht verfügbar.")));

  if (learning.length === 0) return <Empty>{t("Wähle unter Profil eine Lernsprache.")}</Empty>;
  if (open) return <CatalogDetail id={open.id} lang={lang} native={user.nativeLang} onBack={() => { setOpen(null); if (openParam) setParams({}, { replace: true }); }} cards={cards} />;

  // Persisch, Deutsch, Japanisch: Pfad nach Niveaus, die Einheiten bringen ihre Wörter mit.
  const byLevel = !!stations?.some((s) => s.kind === "words" && s.lemmas);

  return (
    <div className="stack">
      <PageHeader icon={<IconPaths size={22} />} tone="qt-lime" title={learning.length > 1 ? t("Lernpfad · {lang}", { lang: langName(lang) }) : t("Lernpfad")} subtitle={t("Unsere Empfehlung, in welcher Reihenfolge du vorgehst")} />
      {!status.online && !onDevice && <div className="warn-box">{t("Offline – der Lernpfad wird erst geladen, wenn du wieder online bist.")}</div>}
      {error && <div className="error">{error}</div>}
      {stations === null && !error && <div className="muted">{t("Lade …")}</div>}
      {stations && byLevel && <LevelPath stations={stations} lang={lang} cards={cards} level={level} onLevel={setLevel} onOpen={openPath} />}
      {stations && stations.length > 0 && !byLevel && (
        <ol className="roadmap">
          {stations.map((s, i) => (
            <li key={s.kind === "glyphs" ? glyphStation(s).key : s.kind === "words" ? s.path.id : s.collection.id} className="card roadmap-step">
              <span className="roadmap-no" aria-hidden>{num(i + 1)}</span>
              {s.kind === "glyphs" && (
                <div className="stack-tight">
                  <Link to={glyphStation(s).to} onClick={() => setActiveLang(lang)}><b>{glyphStation(s).title}</b></Link>
                  <div className="muted small">{glyphStation(s).description}</div>
                  <div className="small">{t("{seen} von {total} Zeichen geübt", { seen: stationSeen(s, glyphRows.values()), total: glyphStation(s).total })}</div>
                </div>
              )}
              {s.kind === "words" && (
                <div className="stack-tight">
                  <button className="link" onClick={() => openPath(s.path)}><b>{t("Wörter: {title}", { title: localText(s.path.titleText ?? s.path.title).replace(/^(?:Schritt|Step|گام) [\d۰-۹]+: /, "") })}</b></button>
                  <div className="muted small">{localText(s.path.descriptionText ?? s.path.description)} · {tn(s.path.itemCount, "{n} Wort", "{n} Wörter")}</div>
                  {s.path.level && <CefrBadge level={s.path.level} lang={lang} />}
                </div>
              )}
              {s.kind === "collection" && (
                <div className="stack-tight">
                  <Link to={`/collections?open=${encodeURIComponent(s.collection.id)}`} onClick={() => setActiveLang(lang)}>
                    <b>{s.collection.mediaType ? `${MEDIA_LABEL[s.collection.mediaType as keyof typeof MEDIA_LABEL] ?? ""}: ` : ""}{localText(s.collection.titleText ?? s.collection.title)}</b>
                  </Link>
                  <div><ListProgressBadge progress={listProgress(s.collection.words, lookup)} /></div>
                  <div className="muted small">{localText(s.noteText ?? s.note)} · {tn(s.collection.itemCount, "{n} Wort", "{n} Wörter")}</div>
                  {s.collection.level && <CefrBadge level={s.collection.level} lang={lang} />}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {stations?.length === 0 && (
        <Empty>
          {tx("Für {lang} gibt es noch keinen empfohlenen Einstieg. Unter {link} findest du Grundwortschatz, Themen und Medien.", { lang: langName(lang), link: <Link to="/collections">{t("Sammlungen")}</Link> })}
        </Empty>
      )}
      <div className="muted small">
        {tx("Danach: {link} mit Themen (Farben, Tiere …), Liedern und Grundwortschatz – und dort unter „Lernstand“ prüfen, wie viel du von einem Niveau schon kannst.", { link: <Link to="/collections">{t("Sammlungen")}</Link> })}
      </div>
    </div>
  );
}
