import { useSyncExternalStore } from "react";
import { prefs } from "./prefs";

/**
 * Vollbild ohne Browser- und Systemleisten. Die Wahl bleibt gemerkt; nach dem Neuladen erlauben Browser Vollbild erst wieder
 * nach einer Berührung, deshalb geht es mit dem ersten Tippen zurück. Browser auf dem iPhone können es nicht (dort: App installieren).
 */
const KEY = "vochat.fullscreen";
type Doc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type Root = HTMLElement & { webkitRequestFullscreen?: () => void };
const doc = document as Doc;
const root = document.documentElement as Root;

export const fullscreenSupported = !!(doc.fullscreenEnabled || doc.webkitFullscreenEnabled);
const active = () => !!(doc.fullscreenElement ?? doc.webkitFullscreenElement);
const subscribe = (fn: () => void) => {
  const events = ["fullscreenchange", "webkitfullscreenchange"];
  events.forEach((e) => document.addEventListener(e, fn));
  return () => events.forEach((e) => document.removeEventListener(e, fn));
};

async function enter(): Promise<void> {
  if (root.requestFullscreen) await root.requestFullscreen({ navigationUI: "hide" });
  else root.webkitRequestFullscreen?.();
}

export async function toggleFullscreen(): Promise<void> {
  const on = !active();
  prefs.set(KEY, on ? "1" : "0");
  try {
    if (on) await enter();
    else if (doc.exitFullscreen) await doc.exitFullscreen();
    else doc.webkitExitFullscreen?.();
  } catch {
    // Vom Browser abgelehnt: Der Schalter zeigt weiter den echten Zustand.
    prefs.set(KEY, "0");
  }
}

/** Einmal beim Start: gemerktes Vollbild wiederherstellen und merken, wenn man es mit Esc oder „Zurück“ verlässt. */
export function initFullscreen(): void {
  if (!fullscreenSupported) return;
  let was = false;
  subscribe(() => {
    const now = active();
    if (was && !now && document.visibilityState === "visible") prefs.set(KEY, "0");
    was = now;
  });
  if (prefs.get(KEY) !== "1") return;
  const restore = () => {
    document.removeEventListener("click", restore, true);
    if (prefs.get(KEY) === "1" && !active()) void enter().catch(() => undefined);
  };
  document.addEventListener("click", restore, true);
}

export const useFullscreen = () => useSyncExternalStore(subscribe, active, () => false);
