import { useEffect, useState } from "react";
import { APP_BUILD, checkForUpdate, usePwa } from "../lib/pwa";
import { t, uiLocale } from "../lib/i18n";
import { IconDone, IconInstall } from "./icons";

/** Hinweis bei neuer Version (Service Worker) – erst auf Klick wird neu geladen. */
export function PwaUpdateBanner() {
  const pwa = usePwa();
  if (!pwa.needRefresh) return null;
  return (
    <div className="pwa-banner" role="status">
      {t("Neue Version verfügbar.")}
      <button className="small-btn primary" onClick={pwa.update}>{t("Neu laden")}</button>
    </div>
  );
}

/** Laufende Version, Vergleich mit dem Server und Umschalten auf eine neuere. */
export function AppVersion() {
  const pwa = usePwa();
  const [state, setState] = useState<"checking" | "current" | "newer" | null>("checking");
  const check = () => {
    setState("checking");
    void checkForUpdate().then(setState);
  };
  useEffect(check, []);
  const built = new Date(APP_BUILD.builtAt).toLocaleString(uiLocale(), { dateStyle: "medium", timeStyle: "short" });
  const status = pwa.needRefresh
    ? t("Neue Version verfügbar.")
    : state === "checking"
      ? t("Suche nach Updates …")
      : state === "current"
        ? t("Du hast die neueste Version.")
        : state === "newer"
          ? t("Eine neue Version wird geladen, gleich kannst du sie hier einschalten.")
          : t("Server nicht erreichbar, Version nicht verglichen.");
  return (
    <div className="app-version">
      <div>
        <div>{t("Version vom {date}", { date: built })}{APP_BUILD.commit && <span className="muted small"> · <bdi>{APP_BUILD.commit}</bdi></span>}</div>
        <div className="muted small" role="status">{status}</div>
      </div>
      {pwa.needRefresh ? (
        <button type="button" className="primary" onClick={pwa.update}>{t("Neu laden")}</button>
      ) : (
        <button type="button" onClick={check} disabled={state === "checking"}>{t("Nach Updates suchen")}</button>
      )}
    </div>
  );
}

/** „Als App installieren“ – Knopf (Chrome/Edge/Android) oder Anleitung (iOS). */
export function InstallApp({ compact = false }: { compact?: boolean }) {
  const pwa = usePwa();
  if (pwa.installed) return compact ? null : <div className="muted small icon-line"><IconDone size={15} aria-hidden /> {t("Als App installiert.")}</div>;
  if (pwa.canInstall)
    return (
      <button className={compact ? "button" : "primary"} onClick={() => void pwa.install()}>
        <IconInstall size={16} aria-hidden /> {t("App installieren")}
      </button>
    );
  if (pwa.iosHint)
    return <div className="muted small icon-line"><IconInstall size={15} aria-hidden /> {t("Als App installieren: in Safari auf „Teilen“ tippen und „Zum Home-Bildschirm“ wählen.")}</div>;
  return compact ? null : (
    <div className="muted small">{t("Installieren über das Browser-Menü („App installieren“ bzw. „Zum Startbildschirm hinzufügen“).")}</div>
  );
}
