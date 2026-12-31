import { apiUrl } from "../api/client";

/**
 * Echtzeit-Ereignisse vom Server (Server-Sent Events über fetch, damit der Bearer-Token im Header
 * bleibt). Verbindet sich automatisch neu (mit wachsender Pause) und meldet „wieder verbunden“,
 * damit Listen fehlende Nachrichten nachladen können.
 */
export type ChatEvent =
  | { type: "message"; conversationId: string; messageId: number }
  | { type: "update"; conversationId: string; messageId: number }
  | { type: "read"; conversationId: string; userId: string; messageId: number }
  | { type: "conversation"; conversationId: string }
  /** Ein Gerät desselben Kontos hat Lernstände oder Wörter gesendet. */
  | { type: "sync" }
  | { type: "reconnected" };

type Listener = (e: ChatEvent) => void;
const listeners = new Set<Listener>();
let controller: AbortController | null = null;
let currentToken: string | null = null;

export function onChatEvent(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

const emit = (e: ChatEvent) => listeners.forEach((fn) => fn(e));

export function connectEvents(token: string | null): void {
  if (token === currentToken) return;
  controller?.abort();
  controller = null;
  currentToken = token;
  if (!token) return;
  const ctrl = new AbortController();
  controller = ctrl;
  void run(token, ctrl.signal);
}

/** Der Server meldet sich mindestens alle 25 s; bleibt es länger still, ist die Verbindung tot (z. B. nach dem Ruhezustand). */
const SILENT_MS = 60_000;

/** Pause vor dem nächsten Versuch; ist das Netz oder die App wieder da, geht es sofort weiter. */
const pause = (ms: number, signal: AbortSignal) =>
  new Promise<void>((yes) => {
    const visible = () => document.visibilityState === "visible" && end();
    const end = () => {
      clearTimeout(timer);
      window.removeEventListener("online", end);
      document.removeEventListener("visibilitychange", visible);
      signal.removeEventListener("abort", end);
      yes();
    };
    const timer = setTimeout(end, ms);
    window.addEventListener("online", end);
    document.addEventListener("visibilitychange", visible);
    signal.addEventListener("abort", end);
  });

async function run(token: string, signal: AbortSignal) {
  let delay = 1000;
  /** Es gab eine Zeit ohne Verbindung, auch wenn die App schon ohne Netz gestartet ist: Dann fehlt womöglich etwas. */
  let missed = false;
  while (!signal.aborted) {
    const attempt = new AbortController();
    const stop = () => attempt.abort();
    let heard = Date.now();
    const checkSilence = () => Date.now() - heard > SILENT_MS && stop();
    const timer = setInterval(checkSilence, 10_000);
    signal.addEventListener("abort", stop);
    document.addEventListener("visibilitychange", checkSilence);
    try {
      const res = await fetch(apiUrl("/events"), { headers: { authorization: `Bearer ${token}`, accept: "text/event-stream" }, signal: attempt.signal });
      if (res.status === 401) return;
      if (!res.ok || !res.body) throw new Error(String(res.status));
      if (missed) emit({ type: "reconnected" });
      delay = 1000;
      const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        heard = Date.now();
        buffer += value;
        let idx: number;
        while ((idx = buffer.indexOf("\n\n")) >= 0) {
          const chunk = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          const event = /^event: (.*)$/m.exec(chunk)?.[1];
          const data = /^data: (.*)$/m.exec(chunk)?.[1];
          if (event === "chat" && data) {
            try {
              emit(JSON.parse(data) as ChatEvent);
            } catch {
              /* ungültig – ignorieren */
            }
          }
        }
      }
    } catch {
      if (signal.aborted) return;
    } finally {
      clearInterval(timer);
      signal.removeEventListener("abort", stop);
      document.removeEventListener("visibilitychange", checkSilence);
    }
    missed = true;
    await pause(delay, signal);
    delay = Math.min(30_000, delay * 2);
  }
}
