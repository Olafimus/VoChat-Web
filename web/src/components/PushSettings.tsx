import { useState } from "react";
import { Link } from "react-router-dom";
import { PUSH_KINDS, type PushKind } from "@vochat/shared";
import { t } from "../lib/i18n";
import { prefs } from "../lib/prefs";
import { disablePush, enablePush, testPush, updatePush, usePush, type PushError } from "../lib/push";
import { useSession } from "../session";
import { IconCheck, IconClose, IconPush } from "./icons";
import { InstallApp } from "./PwaBanner";

const KIND: Record<PushKind, { label: string; hint: string }> = {
  chat: { label: t("Chatnachrichten"), hint: t("Neue Nachrichten und Korrekturen, sofort") },
  review: { label: t("Wiederholungen"), hint: t("Einmal am Tag, wenn Wörter fällig sind") },
  social: { label: t("Freunde und Community"), hint: t("Anfragen, Challenges und Antworten") },
  news: { label: t("Neuigkeiten"), hint: t("Neue Funktionen und Inhalte") },
  updates: { label: t("Updates"), hint: t("Wenn eine neue Version der App bereitsteht") },
};
const ERROR: Record<PushError, string> = {
  offline: t("Keine Verbindung. Bitte versuch es später noch einmal."),
  server: t("Der Server kann gerade keine Mitteilungen einrichten."),
  denied: t("Der Browser hat die Erlaubnis nicht erteilt."),
  failed: t("Das hat auf diesem Gerät nicht geklappt."),
};
const clock = (min: number) => `${String(Math.floor(min / 60)).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;

/** Mitteilungen auf diesem Gerät: einschalten und einzeln festlegen, was kommt. */
export function PushSettings() {
  const { token } = useSession();
  const { state, settings } = usePush();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (action: Promise<PushError | null>, done?: string) => {
    setBusy(true);
    setNote(null);
    const error = await action;
    setBusy(false);
    setNote(error ? { ok: false, text: ERROR[error] } : done ? { ok: true, text: done } : null);
  };
  const toggle = (kind: PushKind) =>
    void run(updatePush(token!, { kinds: settings.kinds.includes(kind) ? settings.kinds.filter((k) => k !== kind) : [...settings.kinds, kind] }));

  return (
    <section className="card stack" id="push">
      <h2>{t("Mitteilungen")}</h2>
      {!token ? (
        <p className="muted">{t("Mitteilungen gibt es mit Konto: Dein Server schickt sie an dieses Gerät, auch wenn VoChat geschlossen ist.")}</p>
      ) : state === "install" ? (
        <>
          <p className="muted">{t("Auf iPhone und iPad gibt es Mitteilungen erst, wenn VoChat als App auf dem Home-Bildschirm liegt (ab iOS 16.4). Installiere die App, öffne sie von dort und schalte sie hier ein.")}</p>
          <div><InstallApp /></div>
        </>
      ) : state === "unsupported" ? (
        <p className="muted">{t("Dieser Browser kann keine Mitteilungen empfangen.")}</p>
      ) : state === "denied" ? (
        <p className="muted">{t("Mitteilungen sind für VoChat gesperrt. Erlaube sie in den Einstellungen des Geräts oder Browsers unter „Benachrichtigungen“ und komm dann hierher zurück.")}</p>
      ) : (
        <>
          <p className="muted small">{t("Gilt nur für dieses Gerät. Du bestimmst einzeln, was kommt.")}</p>
          {state === "off" ? (
            <div><button type="button" className="primary" disabled={busy} onClick={() => void run(enablePush(token))}><IconPush size={17} aria-hidden /> {t("Mitteilungen einschalten")}</button></div>
          ) : (
            <span className="icon-line"><IconCheck size={16} aria-hidden /> {t("Eingeschaltet auf diesem Gerät")}</span>
          )}
          <fieldset className="push-kinds">
            <legend>{state === "on" ? t("Was kommt") : t("Was nach dem Einschalten kommt")}</legend>
            {PUSH_KINDS.map((k) => (
              <label key={k} className="push-kind">
                <input type="checkbox" checked={settings.kinds.includes(k)} disabled={busy} onChange={() => toggle(k)} />
                <span><b>{KIND[k].label}</b><small className="muted">{KIND[k].hint}</small></span>
              </label>
            ))}
          </fieldset>
          <label className="inline">
            {t("Uhrzeit für Wiederholungen")}
            <input
              type="time" value={clock(settings.reviewAt)} disabled={busy || !settings.kinds.includes("review")}
              onChange={(e) => {
                const [h, m] = e.target.value.split(":").map(Number);
                if (Number.isFinite(h) && Number.isFinite(m)) void run(updatePush(token, { reviewAt: h! * 60 + m! }));
              }}
            />
          </label>
          <label className="inline">
            <input type="checkbox" checked={settings.preview} disabled={busy} onChange={(e) => void run(updatePush(token, { preview: e.target.checked }))} />
            {t("Text der Nachricht zeigen (sonst nur, wer schreibt)")}
          </label>
          {state === "on" && (
            <div className="row">
              <button type="button" disabled={busy} onClick={() => void run(testPush(token), t("Gesendet. Gleich sollte eine Mitteilung erscheinen."))}>{t("Testmitteilung senden")}</button>
              <button type="button" disabled={busy} onClick={() => void run(disablePush(token))}>{t("Ausschalten")}</button>
            </div>
          )}
        </>
      )}
      <div className={`small push-note ${note && !note.ok ? "error" : "muted"}`} role="status">{busy && state === "off" ? t("Wird eingerichtet … Beim ersten Mal kann das bis zu einer Minute dauern.") : note?.text}</div>
    </section>
  );
}

const HINT_KEY = "vochat.pushHint";

/** Einmaliger Hinweis bei den Chats, bis man Mitteilungen einschaltet oder ihn schließt. */
export function PushHint() {
  const { token } = useSession();
  const { state } = usePush();
  const [closed, setClosed] = useState(() => !!prefs.get(HINT_KEY));
  if (closed || !token || (state !== "off" && state !== "install")) return null;
  return (
    <div className="card push-hint">
      <IconPush size={20} aria-hidden />
      <Link to="/profile#push">{t("Neue Nachrichten als Mitteilung aufs Gerät bekommen")}</Link>
      <button type="button" className="icon-btn" aria-label={t("Hinweis schließen")} onClick={() => (prefs.set(HINT_KEY, "1"), setClosed(true))}><IconClose size={16} aria-hidden /></button>
    </div>
  );
}
