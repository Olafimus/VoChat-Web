import { useEffect, useState } from "react";

/**
 * Installation als App und Updates des Service Workers.
 * - Chrome/Edge/Android: „beforeinstallprompt“ → eigener Installieren-Knopf.
 * - iPhone/iPad: Kein Browser dort (auch nicht Chrome) kann die Installation anbieten; der Knopf öffnet eine Anleitung.
 * - Neue Version: Hinweis mit „Neu laden“, statt mitten in der Nutzung umzuschalten.
 */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
let updateSW: ((reload?: boolean) => Promise<void>) | null = null;
let registration: ServiceWorkerRegistration | null = null;
let needRefresh = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((fn) => fn());

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    notify();
  });
}

export async function registerServiceWorker(): Promise<void> {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const { registerSW } = await import("virtual:pwa-register");
  updateSW = registerSW({
    // Die installierte App bleibt oft tagelang offen: beim Zurückholen und stündlich nach einer neuen Version sehen.
    onRegisteredSW(_url, reg) {
      if (!reg) return;
      registration = reg;
      const check = () => void reg.update().catch(() => undefined);
      document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && check());
      setInterval(check, 60 * 60 * 1000);
    },
    onNeedRefresh() {
      needRefresh = true;
      notify();
    },
  });
}

export const APP_BUILD = __APP_BUILD__;

/**
 * Fragt den Server nach seiner Version und stößt bei einer neueren das Laden im Hintergrund an.
 * `null` = nicht erreichbar.
 */
export async function checkForUpdate(): Promise<"current" | "newer" | null> {
  try {
    const res = await fetch("/version.json", { cache: "no-store" });
    const remote = (await res.json()) as typeof APP_BUILD;
    if (remote.builtAt === APP_BUILD.builtAt) return "current";
    void registration?.update().catch(() => undefined);
    return "newer";
  } catch {
    return null;
  }
}

export const isStandalone = () =>
  window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

/** Browser auf iPhone/iPad: „Teilen“ liegt je nach Browser woanders; Browser innerhalb anderer Apps können nicht installieren. */
export const iosBrowser = (ua = navigator.userAgent): "safari" | "other" | "in-app" =>
  /CriOS|FxiOS|EdgiOS|OPT\/|OPiOS|DuckDuckGo|Brave/i.test(ua) ? "other" : /Safari\//.test(ua) && !/Instagram|FBAN|FBAV|Line\//i.test(ua) ? "safari" : "in-app";

export function usePwa() {
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((t) => t + 1);
    listeners.add(fn);
    return () => {
      listeners.delete(fn);
    };
  }, []);
  return {
    canInstall: !!deferred,
    installed: isStandalone(),
    iosHint: !isStandalone() && isIos(),
    needRefresh,
    install: async () => {
      if (!deferred) return;
      await deferred.prompt();
      await deferred.userChoice;
      deferred = null;
      notify();
    },
    update: () => void updateSW?.(true),
  };
}
