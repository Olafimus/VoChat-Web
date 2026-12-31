import { useEffect, useState } from "react";
import { APP_BUILD, checkForUpdate, iosBrowser, usePwa } from "../lib/pwa";
import { t, uiLocale } from "../lib/i18n";
import { IconAddToHome, IconDone, IconInstall, IconShareIos } from "./icons";
import { Modal } from "./Modal";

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

/** „Als App installieren“ – Knopf: installiert direkt (Chrome/Edge/Android) oder öffnet die Anleitung (iPhone/iPad). */
export function InstallApp({ compact = false }: { compact?: boolean }) {
  const pwa = usePwa();
  const [guide, setGuide] = useState(false);
  if (pwa.installed) return compact ? null : <div className="muted small icon-line"><IconDone size={15} aria-hidden /> {t("Als App installiert.")}</div>;
  if (pwa.canInstall || pwa.iosHint)
    return (
      <>
        <button className={compact ? "button" : "primary"} onClick={() => (pwa.canInstall ? void pwa.install() : setGuide(true))}>
          <IconInstall size={16} aria-hidden /> {t("App installieren")}
        </button>
        {guide && <IosInstallGuide onClose={() => setGuide(false)} />}
      </>
    );
  return compact ? null : (
    <div className="muted small">{t("Installieren über das Browser-Menü („App installieren“ bzw. „Zum Startbildschirm hinzufügen“).")}</div>
  );
}

/** Installation auf iPhone und iPad: nur von Hand über das Teilen-Menü möglich, deshalb Schritt für Schritt. */
function IosInstallGuide({ onClose }: { onClose: () => void }) {
  const browser = iosBrowser();
  return (
    <Modal label={t("Auf iPhone oder iPad installieren")} size="sm" className="install-guide" onClose={onClose} footer={<button className="primary" onClick={onClose}>{t("Verstanden")}</button>}>
      <p className="muted">{t("Apple erlaubt Webseiten keinen direkten Installationsknopf. Mit diesen Schritten klappt es:")}</p>
      <ol className="install-steps">
        {browser === "in-app" && <li><span>{t("Öffne diese Seite zuerst in Safari. Im Browser innerhalb einer anderen App geht es nicht.")}</span></li>}
        <li>
          <span>{browser === "other" ? t("Tippe auf „Teilen“ in der Adresszeile oder im Menü „…“.") : t("Tippe auf „Teilen“. Bei neueren iOS-Versionen steht es im Menü „…“ neben der Adresszeile.")}</span>
          <IconShareIos size={22} aria-hidden />
        </li>
        <li><span>{t("Scrolle nach unten und wähle „Zum Home-Bildschirm“.")}</span><IconAddToHome size={22} aria-hidden /></li>
        <li><span>{t("Lass „Als Web-App öffnen“ eingeschaltet, falls es angezeigt wird, und tippe auf „Hinzufügen“.")}</span></li>
      </ol>
      <p className="muted small">{browser === "other" ? t("„Zum Home-Bildschirm“ fehlt? Dann öffne die Seite in Safari und nicht im privaten Modus.") : t("„Zum Home-Bildschirm“ fehlt? Dann prüfe, ob du im privaten Modus bist.")}</p>
      <p className="muted small">{t("Die App hat auf dem iPhone einen eigenen Speicher. Melde dich dort mit deinem Konto an, damit dein Lernstand erscheint.")}</p>
    </Modal>
  );
}
