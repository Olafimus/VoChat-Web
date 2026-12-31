import { useEffect, useState } from "react";
import { DEFAULT_PUSH, pushSettingsSchema, type PushSettings } from "@vochat/shared";
import { ApiError, pushApi } from "../api/client";
import { uiLang } from "./i18n";
import { prefs } from "./prefs";
import { isIos, isStandalone } from "./pwa";

/**
 * Mitteilungen auf diesem Gerät. Jedes Gerät hat eigene Einstellungen; der Server kennt sie, damit er nur schickt, was
 * gewünscht ist. Auf iPhone und iPad gibt es sie erst, wenn VoChat als App auf dem Home-Bildschirm liegt (ab iOS 16.4).
 */
const KEY = "vochat.push";
/** Gesetzt, solange Mitteilungen auf diesem Gerät eingeschaltet sind. */
const ON_KEY = "vochat.pushOn";

export type PushState = "install" | "unsupported" | "denied" | "off" | "on";
export type PushError = "offline" | "server" | "denied" | "failed";

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());

export function readPush(): PushSettings {
  try {
    const parsed = pushSettingsSchema.safeParse({ ...DEFAULT_PUSH, ...JSON.parse(prefs.get(KEY) ?? "{}") });
    return parsed.success ? parsed.data : DEFAULT_PUSH;
  } catch {
    return DEFAULT_PUSH;
  }
}

const supported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
export function pushState(): PushState {
  if (!supported()) return isIos() && !isStandalone() ? "install" : "unsupported";
  if (Notification.permission === "denied") return "denied";
  return prefs.get(ON_KEY) && Notification.permission === "granted" ? "on" : "off";
}

export function usePush(): { state: PushState; settings: PushSettings } {
  const [, tick] = useState(0);
  useEffect(() => {
    const fn = () => tick((n) => n + 1);
    listeners.add(fn);
    // Die Erlaubnis kann in den Einstellungen des Geräts geändert worden sein.
    document.addEventListener("visibilitychange", fn);
    return () => {
      listeners.delete(fn);
      document.removeEventListener("visibilitychange", fn);
    };
  }, []);
  return { state: pushState(), settings: readPush() };
}

const bytes = (base64url: string) => Uint8Array.from(atob(base64url.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const same = (a: ArrayBuffer | null | undefined, b: Uint8Array) => !!a && a.byteLength === b.length && new Uint8Array(a).every((x, i) => x === b[i]);

/** Service Worker abwarten; ohne ihn (Entwicklung) nicht ewig hängen. */
const worker = () =>
  Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, no) => setTimeout(() => no(new Error("no service worker")), 8000))]);

async function register(token: string, settings: PushSettings): Promise<PushSubscription> {
  const [reg, { key }] = await Promise.all([worker(), pushApi.key(token)]);
  const wanted = bytes(key);
  let sub = await reg.pushManager.getSubscription();
  // Anderer Serverschlüssel (z. B. neue Installation): Das alte Abo ist wertlos.
  if (sub && !same(sub.options.applicationServerKey, wanted)) {
    await sub.unsubscribe();
    sub = null;
  }
  // Erreicht der Browser seinen Zustelldienst nicht, meldet er sich mitunter gar nicht: irgendwann aufgeben. Die allererste Anmeldung
  // eines Browsers dauert gemessen bis zu 40 s.
  sub ??= await Promise.race([
    reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted }),
    new Promise<never>((_, no) => setTimeout(() => no(new Error("push service timeout")), 75_000)),
  ]);
  const { endpoint, keys } = sub.toJSON();
  await pushApi.subscribe(token, {
    ...settings,
    endpoint: endpoint!,
    keys: { p256dh: keys!.p256dh!, auth: keys!.auth! },
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    uiLang: uiLang(),
  });
  return sub;
}

const reason = (e: unknown): PushError => (e instanceof ApiError ? (e.status === 0 ? "offline" : "server") : "failed");

/** Einschalten; muss direkt aus einem Tippen kommen, sonst fragt das iPhone nicht nach der Erlaubnis. */
export async function enablePush(token: string): Promise<PushError | null> {
  if ((await Notification.requestPermission()) !== "granted") {
    changed();
    return "denied";
  }
  try {
    await register(token, readPush());
    prefs.set(ON_KEY, "1");
    return null;
  } catch (e) {
    return reason(e);
  } finally {
    changed();
  }
}

export async function disablePush(token: string | null): Promise<PushError | null> {
  prefs.set(ON_KEY, null);
  changed();
  if (!supported()) return null;
  try {
    const sub = await (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription();
    if (!sub) return null;
    // Erst beim Browser abmelden: Dann kommt sicher nichts mehr, auch wenn der Server gerade nicht erreichbar ist.
    const { endpoint } = sub;
    await sub.unsubscribe();
    if (token) await pushApi.unsubscribe(token, endpoint);
    return null;
  } catch {
    return null; // Der Server entfernt das Abo beim nächsten vergeblichen Senden selbst.
  }
}

/** Einstellungen ändern. Schlägt das Speichern auf dem Server fehl, gilt der alte Stand weiter. */
export async function updatePush(token: string, patch: Partial<PushSettings>): Promise<PushError | null> {
  const before = readPush();
  const next = { ...before, ...patch };
  prefs.set(KEY, JSON.stringify(next));
  changed();
  if (pushState() !== "on") return null;
  try {
    await register(token, next);
    return null;
  } catch (e) {
    prefs.set(KEY, JSON.stringify(before));
    changed();
    return reason(e);
  }
}

export async function testPush(token: string): Promise<PushError | null> {
  try {
    const sub = await register(token, readPush());
    return (await pushApi.test(token, sub.endpoint)).ok ? null : "failed";
  } catch (e) {
    return reason(e);
  }
}

/** Beim Start auffrischen: Abo, Zeitzone und Sprache können sich geändert haben. */
export function resyncPush(token: string): void {
  if (pushState() === "on") void register(token, readPush()).catch(() => undefined);
}
