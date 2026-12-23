import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { Link, useSearchParams } from "react-router-dom";
import { LANGUAGES, type CatalogCollection, type GlyphScript, type LangCode, type RoadmapStation } from "@vochat/shared";
import { useGlyphProgress } from "../lib/glyphs";
import { api } from "../api/client";
import { useSession, useSyncStatus } from "../session";
import { setActiveLang, useActiveLang } from "../lib/lang";
import type { CardRow } from "../local/collections";
import { CefrBadge, Empty } from "../components/ui";
import { CatalogDetail, MEDIA_LABEL } from "../components/WordList";
import { PageHeader } from "../components/PageHeader";
import { IconPaths } from "../components/icons";

const GLYPH_STEP: Record<GlyphScript, { title: string; description: string; total: number }> = {
  hiragana: { title: "Hiragana – die Grundschrift", description: "46 Zeichen, mit denen sich jedes japanische Wort schreiben lässt. Lerne sie zuerst – dann kannst du alle Lesungen lesen.", total: 46 },
  katakana: { title: "Katakana – Lehnwörter", description: "Die zweite Silbenschrift, z. B. für コーヒー (Kaffee) oder ドイツ (Deutschland).", total: 46 },
  kanji: { title: "Erste Kanji", description: "Die 79 Kanji der Stufe N5 – mit Bedeutung, Lesungen und Strichreihenfolge.", total: 79 },
};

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
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const status = useSyncStatus();
  const [params, setParams] = useSearchParams();
  const openParam = params.get("open");

  useEffect(() => {
    setStations(null);
    setOpen(null);
    setError(null);
    api.roadmap(lang).then(setStations).catch(() => setError("Lernpfad konnte nicht geladen werden."));
    // Direktlink (/paths?open=<id>), z. B. aus der Einführung
    if (openParam) api.pathDetail(openParam, user.nativeLang).then(setOpen).catch(() => setError("Schritt nicht verfügbar."));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, openParam]);

  const glyphRows = useGlyphProgress(lang);
  const glyphSeen = useMemo(() => {
    const seen: Record<GlyphScript, number> = { hiragana: 0, katakana: 0, kanji: 0 };
    for (const r of glyphRows.values()) if (r.read || r.write || r.traces > 0) seen[r.script as GlyphScript]++;
    return seen;
  }, [glyphRows]);

  const openPath = (p: CatalogCollection) => api.pathDetail(p.id, user.nativeLang).then(setOpen).catch(() => setError("Schritt nicht verfügbar."));

  if (learning.length === 0) return <Empty>Wähle unter Profil eine Lernsprache.</Empty>;
  if (open) return <CatalogDetail id={open.id} lang={lang} native={user.nativeLang} onBack={() => { setOpen(null); if (openParam) setParams({}, { replace: true }); }} cards={cards} />;

  return (
    <div className="stack">
      <PageHeader icon={<IconPaths size={22} />} tone="qt-lime" title={learning.length > 1 ? `Lernpfad · ${LANGUAGES[lang].name}` : "Lernpfad"} subtitle="Unsere Empfehlung, in welcher Reihenfolge du vorgehst" />
      {!status.online && <div className="warn-box">Offline – der Lernpfad wird erst geladen, wenn du wieder online bist.</div>}
      {error && <div className="error">{error}</div>}
      {stations === null && !error && <div className="muted">Lade …</div>}
      {stations && stations.length > 0 && (
        <ol className="roadmap">
          {stations.map((s, i) => (
            <li key={s.kind === "glyphs" ? s.script : s.kind === "words" ? s.path.id : s.collection.id} className="card roadmap-step">
              <span className="roadmap-no" aria-hidden>{i + 1}</span>
              {s.kind === "glyphs" && (
                <div className="stack-tight">
                  <Link to={`/glyphs?script=${s.script}`} onClick={() => setActiveLang(lang)}><b>{GLYPH_STEP[s.script].title}</b></Link>
                  <div className="muted small">{GLYPH_STEP[s.script].description}</div>
                  <div className="small">{glyphSeen[s.script]} von {GLYPH_STEP[s.script].total} Zeichen geübt</div>
                </div>
              )}
              {s.kind === "words" && (
                <div className="stack-tight">
                  <button className="link" onClick={() => openPath(s.path)}><b>{s.path.title.replace(/^Schritt \d+: /, "Wörter: ")}</b></button>
                  <div className="muted small">{s.path.description} · {s.path.itemCount} Wörter</div>
                  {s.path.level && <CefrBadge level={s.path.level} lang={lang} />}
                </div>
              )}
              {s.kind === "collection" && (
                <div className="stack-tight">
                  <Link to={`/collections?open=${encodeURIComponent(s.collection.id)}`} onClick={() => setActiveLang(lang)}>
                    <b>{s.collection.mediaType ? `${MEDIA_LABEL[s.collection.mediaType as keyof typeof MEDIA_LABEL] ?? ""}: ` : ""}{s.collection.title}</b>
                  </Link>
                  <div className="muted small">{s.note} · {s.collection.itemCount} Wörter</div>
                  {s.collection.level && <CefrBadge level={s.collection.level} lang={lang} />}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {stations?.length === 0 && (
        <Empty>
          Für {LANGUAGES[lang].name} gibt es noch keinen empfohlenen Einstieg. Unter <Link to="/collections">Sammlungen</Link> findest du Grundwortschatz, Themen und Medien.
        </Empty>
      )}
      <div className="muted small">
        Danach: <Link to="/collections">Sammlungen</Link> mit Themen (Farben, Tiere …), Liedern und Grundwortschatz – und dort unter „Lernstand“ prüfen, wie viel du von einem Niveau schon kannst.
      </div>
    </div>
  );
}
