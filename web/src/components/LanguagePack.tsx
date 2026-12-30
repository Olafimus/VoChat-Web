import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { type LangCode, type PackInfo } from "@vochat/shared";
import {
  applyUpdate,
  cancelPack,
  checkUpdates,
  getPacks,
  isPostponed,
  loadInfos,
  openPacks,
  postponeOffer,
  postponeUpdate,
  removePack,
  startPack,
  updateId,
  usePacks,
  warmDictionary,
  type PackMeta,
} from "../lib/dict";
import { useActiveLang } from "../lib/lang";
import { langName, t, tn, uiLocale } from "../lib/i18n";
import { useSession, useSyncStatus } from "../session";
import { IconCheck, IconClose, IconInstall } from "./icons";
import { Modal } from "./Modal";

/** Alles rund um die Sprachdaten auf dem Gerät: Angebot, Fortschritt, Hinweise, Verwaltung. */

export const megabytes = (bytes: number) => {
  if (bytes < 100_000) return t("unter {n} MB", { n: 0.1 });
  return t("{n} MB", { n: bytes < 10_000_000 ? Math.round(bytes / 100_000) / 10 : Math.round(bytes / 1_000_000) });
};

const contents = (words: number) => tn(words, "{n} Wörter, Formen, Lernpfade, Themen", "{n} Wörter, Formen, Lernpfade, Themen");

/** Anteil des laufenden Ladens (Teile samt Katalog). */
function percent(meta: PackMeta | undefined): number {
  const target = meta?.next ?? (meta && !meta.complete ? meta : null);
  return target ? Math.floor(((target.done.length + (target.catalog ? 1 : 0)) / (target.total + 1)) * 100) : 0;
}

/** Angebot des Servers für eine Sprache; null, solange unbekannt oder wenn es kein Paket gibt. */
function useInfo(lang: LangCode | null, native: LangCode): PackInfo | null {
  const packs = usePacks();
  const online = useSyncStatus().online;
  useEffect(() => {
    if (lang) void loadInfos(native).catch(() => undefined);
  }, [lang, native, online]);
  const info = packs.infos[native]?.find((i) => i.lang === lang);
  return info && info.words > 0 ? info : null;
}

function usePack(lang: LangCode, native: LangCode) {
  const packs = usePacks();
  const key = `${lang}:${native}`;
  return { key, ready: packs.ready, meta: packs.metas[key], busy: packs.busy[key], error: packs.errors[key] };
}

/** Nur auf Übersichtsseiten wird ungefragt angeboten – beim Lernen, Chatten oder Scannen verdeckt nichts die Arbeit. */
const OFFER_PAGES = ["/", "/vocab", "/paths", "/collections", "/profile"];
/** Hier erscheinen auch die Hinweise am unteren Rand nicht. */
const FOCUS_PAGES = ["/learn", "/glyphs", "/scan"];

/** Dialog beim Fokussieren oder Hinzufügen einer Lernsprache ohne Paket, Hinweise am unteren Rand. */
export function LanguagePackHost() {
  const { user } = useSession();
  const native = user.nativeLang;
  const [active, , learning] = useActiveLang();
  const packs = usePacks();
  const [offer, setOffer] = useState<LangCode | null>(null);
  const known = useRef<LangCode[]>(learning);
  const { pathname } = useLocation();
  const info = useInfo(offer, native);
  const activeMeta = packs.metas[`${active}:${native}`];

  useEffect(() => {
    void openPacks();
    const check = () => document.visibilityState === "visible" && void checkUpdates(native);
    check();
    const timer = setInterval(check, 15 * 60 * 1000);
    document.addEventListener("visibilitychange", check);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, [native]);

  useEffect(() => {
    if (learning.length > 0) void warmDictionary(active, native);
  }, [active, native, learning.length, activeMeta?.complete, activeMeta?.rev, activeMeta?.gen]);

  // Neu hinzugefügte Sprache zuerst, sonst die Fokussprache; „Später“ wird je Sprache gemerkt.
  const wanted = learning.join();
  useEffect(() => {
    if (!packs.ready) return;
    const added = learning.filter((l) => !known.current.includes(l));
    known.current = learning;
    const candidates = learning.length ? [...added, active] : [];
    const next = candidates.find((l) => !packs.metas[`${l}:${native}`] && !isPostponed(l));
    setOffer((old) => next ?? (old && learning.includes(old) && !packs.metas[`${old}:${native}`] && !isPostponed(old) ? old : null));
  }, [packs.ready, packs.metas, active, wanted, native]);

  const later = () => {
    if (offer) postponeOffer(offer);
    setOffer(null);
  };
  const open = !!offer && !!info && OFFER_PAGES.includes(pathname);

  return (
    <>
      {open && (
        <Modal
          size="sm"
          className="pack-dialog"
          label={t("{lang} auf das Gerät laden?", { lang: langName(offer) })}
          onClose={later}
          footer={
            <>
              <button type="button" onClick={later}>{t("Später")}</button>
              <button type="button" className="primary" autoFocus onClick={() => void startPack(offer, native)}>
                <IconInstall size={16} aria-hidden /> {t("Jetzt laden")}
              </button>
            </>
          }
        >
          <div>
            <b>{contents(info.words)}</b>
            <div className="muted small">{t("etwa {size}", { size: megabytes(info.bytes) })}</div>
          </div>
          <p className="muted small">{t("Danach sind Wörterliste und Suche sofort da, auch ohne Internet. Später lädst du nur noch Änderungen.")}</p>
        </Modal>
      )}
      {!FOCUS_PAGES.includes(pathname) && !pathname.startsWith("/chat/") && <PackNotices />}
    </>
  );
}

/** Fester Hinweis am unteren Rand (verschiebt nichts): Aktualisierung oder Fehler. */
function PackNotices() {
  const { user } = useSession();
  const native = user.nativeLang;
  const packs = usePacks();
  const [hidden, setHidden] = useState<Record<string, string>>({});

  const failed = Object.entries(packs.errors).find(([key, msg]) => key.endsWith(`:${native}`) && hidden[key] !== msg);
  if (failed) {
    const [key, msg] = failed;
    const lang = key.split(":")[0] as LangCode;
    return (
      <div className="pwa-banner pack-banner" role="alert">
        <span>{langName(lang)}: {msg}</span>
        <span className="pack-actions">
          <button type="button" className="small-btn primary" onClick={() => void (packs.metas[key]?.update ? applyUpdate(lang, native) : startPack(lang, native))}>
            {t("Erneut versuchen")}
          </button>
          <button type="button" className="small-btn" onClick={() => setHidden((h) => ({ ...h, [key]: msg }))}>{t("Schließen")}</button>
        </span>
      </div>
    );
  }

  const meta = Object.values(packs.metas).find(
    (m) => m.native === native && m.update && m.dismissed !== updateId(m.update) && !m.next && !packs.busy[`${m.lang}:${native}`],
  );
  if (!meta?.update) return null;
  const { changed, full, bytes, catalog } = meta.update;
  return (
    <div className="pwa-banner pack-banner" role="status">
      <span>
        {catalog ? (
          t("Neue Lernpfade/Sammlungen für {lang}", { lang: langName(meta.lang) })
        ) : (
          <>
            {t("Aktualisierung für {lang}", { lang: langName(meta.lang) })}
            {full ? ` (${megabytes(bytes)})` : changed > 0 ? `: ${tn(changed, "{n} Wort", "{n} Wörter")}` : t(": Lernpfade und Themen")}
          </>
        )}
      </span>
      <span className="pack-actions">
        <button type="button" className="small-btn primary" onClick={() => void applyUpdate(meta.lang, native)}>{t("Aktualisieren")}</button>
        <button type="button" className="small-btn" onClick={() => void postponeUpdate(`${meta.lang}:${native}`)}>{t("Später")}</button>
      </span>
    </div>
  );
}

/** Fortschritt in der Kopfzeile, solange geladen wird – mit Abbrechen. */
export function PackProgress() {
  const packs = usePacks();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const key = Object.keys(packs.busy)[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  useEffect(() => {
    if (!key) setOpen(false);
  }, [key]);

  if (!key) return null;
  const meta = packs.metas[key];
  const name = langName(key.split(":")[0]!);
  const updating = packs.busy[key] === "update";
  const pct = percent(meta);
  const target = meta?.next ?? meta;
  const label = updating ? t("{lang} wird aktualisiert", { lang: name }) : t("{lang} wird geladen: {n} %", { lang: name, n: pct });
  return (
    <div className="pack-progress" ref={root}>
      <button type="button" className="pack-chip" aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <IconInstall size={15} aria-hidden />
        <span>{updating ? "…" : t("{n} %", { n: pct })}</span>
        <i aria-hidden style={{ width: `${updating ? 100 : pct}%` }} />
      </button>
      {open && (
        <div className="pack-menu card stack-tight">
          <b>{updating ? t("{lang} wird aktualisiert", { lang: name }) : t("{lang} wird geladen", { lang: name })}</b>
          {!updating && target && (
            <span className="muted small">
              {t("{done} von {total} Teilen", { done: target.done.length, total: target.total })} · {t("{done} von {total}", { done: megabytes((target.bytes * pct) / 100), total: megabytes(target.bytes) })}
            </span>
          )}
          {!updating && (
            <button type="button" className="small-btn" onClick={() => void cancelPack(key)}>
              <IconClose size={14} aria-hidden /> {t("Abbrechen")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Unaufdringliche Angabe in der Wörterliste: laden, Fortschritt oder „auf diesem Gerät“. */
export function PackLine({ lang }: { lang: LangCode }) {
  const { user } = useSession();
  const { ready, meta, busy } = usePack(lang, user.nativeLang);
  const info = useInfo(meta?.complete ? null : lang, user.nativeLang);
  if (!ready) return null;
  if (busy === "load") return <span className="muted small">{t("Wird auf das Gerät geladen: {n} %", { n: percent(meta) })}</span>;
  if (meta?.complete) return <span className="muted small icon-line"><IconCheck size={14} aria-hidden /> {t("auf diesem Gerät")}</span>;
  if (!meta && !info) return null;
  return (
    <button type="button" className="link small" onClick={() => void startPack(lang, user.nativeLang)}>
      {meta ? t("Laden fortsetzen ({n} %)", { n: percent(meta) }) : t("Sprache auf das Gerät laden ({size})", { size: megabytes(info!.bytes) })}
    </button>
  );
}

/** Angebot als Teil der Einführung (statt eines überlagernden Dialogs). */
export function PackOnboarding({ lang, native }: { lang: LangCode; native: LangCode }) {
  const { meta, busy, error } = usePack(lang, native);
  const info = useInfo(lang, native);
  const [later, setLater] = useState(false);
  if (!meta && (!info || later)) return null;
  return (
    <div className="pack-box stack-tight">
      <b>{t("{lang} auf das Gerät laden", { lang: langName(lang) })}</b>
      <span className="muted small">{info ? `${contents(info.words)} · ${t("etwa {size}", { size: megabytes(info.bytes) })}` : " "}</span>
      <div className="row pack-box-actions" role="status">
        {meta?.complete ? (
          <span className="small icon-line"><IconCheck size={15} aria-hidden /> {t("Auf diesem Gerät.")}</span>
        ) : busy ? (
          <span className="small">{t("Wird geladen: {n} % – läuft im Hintergrund weiter.", { n: percent(meta) })}</span>
        ) : (
          <>
            <button type="button" className="small-btn primary" onClick={() => void startPack(lang, native)}>{t("Jetzt laden")}</button>
            <button type="button" className="small-btn" onClick={() => { postponeOffer(lang); setLater(true); }}>{t("Später")}</button>
            {error && <span className="error small">{error}</span>}
          </>
        )}
      </div>
    </div>
  );
}

/** Profil: Stand, Größe, Aktualisieren und Entfernen je Sprache. */
export function PackSettings() {
  const { user } = useSession();
  const native = user.nativeLang;
  const packs = usePacks();
  const loaded = Object.values(packs.metas).filter((m) => m.native === native).map((m) => m.lang);
  const langs = [...new Set([...user.learnLangs.map((l) => l.lang).filter((l) => l !== native), ...loaded])];
  return (
    <section className="card stack">
      <h2>{t("Sprachdaten auf diesem Gerät")}</h2>
      <div className="muted small">{t("Wörter, Formen, Lernpfade und Themen. Bleiben auch nach dem Abmelden erhalten.")}</div>
      {langs.length === 0 && <div className="muted small">{t("Wähle zuerst eine Lernsprache.")}</div>}
      <ul className="pack-list">
        {langs.map((l) => (
          <PackRow key={l} lang={l} native={native} />
        ))}
      </ul>
    </section>
  );
}

function PackRow({ lang, native }: { lang: LangCode; native: LangCode }) {
  const { key, ready, meta, busy, error } = usePack(lang, native);
  const info = useInfo(meta ? null : lang, native);
  const [note, setNote] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);

  const update = async () => {
    setNote(null);
    setChecking(true);
    if (!(await checkUpdates(native, true))) setNote(t("Keine Verbindung – versuch es gleich nochmal."));
    else if (getPacks().metas[key]?.update) await applyUpdate(lang, native);
    else setNote(t("Schon aktuell."));
    setChecking(false);
  };

  const status = !ready
    ? " "
    : busy === "load"
      ? t("Wird geladen: {n} %", { n: percent(meta) })
      : busy === "update"
        ? t("Wird aktualisiert …")
        : error
          ? error
          : meta?.complete
            ? (note ??
              `${t("Stand {date}", { date: new Date(meta.updatedAt).toLocaleDateString(uiLocale()) })} · ${tn(meta.words, "{n} Wörter", "{n} Wörter")} · ${megabytes(meta.size)}${meta.update ? ` · ${t("Aktualisierung verfügbar")}` : ""}`)
            : meta
              ? t("Unterbrochen bei {n} %", { n: percent(meta) })
              : info
                ? t("Nicht geladen · etwa {size}", { size: megabytes(info.bytes) })
                : t("Noch nicht verfügbar");

  return (
    <li className="pack-row">
      <div className="stack-tight">
        <b>{langName(lang)}</b>
        <span className="muted small" role="status">{status}</span>
      </div>
      <div className="pack-actions">
        {busy === "load" ? (
          <button type="button" className="small-btn" onClick={() => void cancelPack(key)}>{t("Abbrechen")}</button>
        ) : meta?.complete ? (
          <>
            <button type="button" className="small-btn" disabled={!!busy || checking} onClick={() => void update()}>{t("Aktualisieren")}</button>
            <button type="button" className="small-btn danger" disabled={!!busy} onClick={() => void removePack(lang, native)}>{t("Entfernen")}</button>
          </>
        ) : (
          <>
            <button type="button" className="small-btn primary" disabled={!meta && !info} onClick={() => void startPack(lang, native)}>{t("Laden")}</button>
            {meta && <button type="button" className="small-btn danger" onClick={() => void removePack(lang, native)}>{t("Entfernen")}</button>}
          </>
        )}
      </div>
    </li>
  );
}
