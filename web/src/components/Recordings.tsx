import { useEffect, useRef, useState } from "react";
import type { AudioRecording } from "@vochat/shared";
import { ApiError, apiUrl, recordings } from "../api/client";
import { useSession } from "../session";
import { num, t, uiLocale } from "../lib/i18n";
import { canRecord, MAX_RECORDING_MS, MAX_UPLOAD_BYTES, startRecording, type ActiveRecorder, type Recording } from "../lib/recorder";
import { IconMic, IconPlay, IconSpeak, IconStop, IconTrash } from "./icons";

const seconds = (ms: number) => (ms / 1000).toLocaleString(uiLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const play = (url: string) => void new Audio(apiUrl(url)).play().catch(() => undefined);

/**
 * Aufnahmen zu einem Wort: anhören (Lingua Libre, Community) und selbst einsprechen (max. 5 s).
 * Eigene Aufnahmen hört man sofort; für alle sichtbar werden sie nach Freigabe durch Experten.
 */
export function Recordings({ lexemeId, lemma }: { lexemeId: number; lemma: string }) {
  const { token } = useSession();
  const [list, setList] = useState<AudioRecording[] | null>(null);
  const [uploads, setUploads] = useState(false);
  const [active, setActive] = useState<ActiveRecorder | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const [take, setTake] = useState<Recording | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const takeRef = useRef<Recording | null>(null);
  takeRef.current = take;

  const load = () =>
    recordings
      .list(lexemeId, token)
      .then((r) => {
        setList(r.recordings);
        setUploads(r.uploads);
      })
      .catch(() => setList([]));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lexemeId, token]);
  useEffect(
    () => () => {
      if (takeRef.current) URL.revokeObjectURL(takeRef.current.url);
    },
    [],
  );

  const record = async () => {
    setMsg(null);
    if (take) URL.revokeObjectURL(take.url);
    setTake(null);
    try {
      const r = await startRecording(MAX_RECORDING_MS, setElapsed);
      setActive(r);
      const result = await r.done;
      setTake(result);
    } catch (e) {
      setMsg(e instanceof DOMException && e.name === "NotAllowedError" ? t("Mikrofon nicht erlaubt.") : t("Aufnahme nicht möglich."));
    } finally {
      setActive(null);
      setElapsed(0);
    }
  };

  const upload = async () => {
    if (!take || !token) return;
    if (take.blob.size > MAX_UPLOAD_BYTES) return setMsg(t("Aufnahme zu groß."));
    try {
      const rec = await recordings.upload(token, lexemeId, take.blob, take.durationMs);
      URL.revokeObjectURL(take.url);
      setTake(null);
      setMsg(rec.status === "approved" ? t("Gespeichert und freigegeben.") : t("Gespeichert – für andere sichtbar, sobald Experten sie freigeben."));
      void load();
    } catch (e) {
      setMsg(
        e instanceof ApiError
          ? e.status === 0
            ? t("Offline – bitte später hochladen.")
            : e.status === 429
              ? t("Tageslimit für Aufnahmen erreicht.")
              : e.status === 503
                ? t("Aufnahmen sind auf diesem Server noch nicht aktiviert.")
                : t("Hochladen fehlgeschlagen.")
          : t("Hochladen fehlgeschlagen."),
      );
    }
  };

  const remove = async (id: number) => {
    if (!token) return;
    await recordings.remove(token, id).catch(() => undefined);
    void load();
  };

  const others = list ?? [];
  const nameOf = (r: AudioRecording) => r.mine ? t("du") : r.speaker ?? (r.source.startsWith("commons") || r.source.startsWith("kaikki") ? "Wikimedia" : t("Community"));
  /** Gleichnamige Aufnahmen durchzählen („Wikimedia 1“, „Wikimedia 2“). */
  const labelOf = (r: AudioRecording) => {
    const same = others.filter((o) => nameOf(o) === nameOf(r));
    return same.length > 1 ? `${nameOf(r)} ${num(same.indexOf(r) + 1)}` : nameOf(r);
  };
  return (
    <div className="recordings stack">
      <div className="row wrap">
        <b className="small">{t("Aussprache")}</b>
        {others.length === 0 && list !== null && <span className="muted small">{t("noch keine Aufnahme")}</span>}
        {others.map((r) => (
          <span key={r.id ?? r.url} className="rec-chip">
            <button className="small-btn" onClick={() => play(r.url)} aria-label={t("Aufnahme {name} abspielen", { name: labelOf(r) })}>
              <IconSpeak size={15} aria-hidden /> {labelOf(r)}
            </button>
            {r.status === "pending" && <span className="badge subtle">{t("wartet auf Freigabe")}</span>}
            {r.mine && r.id && (
              <button className="link small danger" onClick={() => remove(r.id!)} aria-label={t("Eigene Aufnahme löschen")}><IconTrash size={14} /></button>
            )}
          </span>
        ))}
      </div>
      {token && uploads && canRecord() && (
        <div className="row wrap">
          {!active ? (
            <button className="small-btn" onClick={() => void record()}><IconMic size={15} aria-hidden /> {others.some((r) => r.mine) ? t("Neu aufnehmen") : t("„{word}“ einsprechen", { word: lemma })}</button>
          ) : (
            <button className="small-btn primary recording" onClick={() => active.stop()}>
              <IconStop size={13} aria-hidden /> {t("Stopp ({seconds} s)", { seconds: seconds(MAX_RECORDING_MS - elapsed) })}
            </button>
          )}
          {take && (
            <>
              <button className="small-btn" onClick={() => void new Audio(take.url).play()}><IconPlay size={14} aria-hidden /> {t("Anhören")}</button>
              <button className="small-btn primary" onClick={() => void upload()}>{t("Speichern")}</button>
              <button className="link small" onClick={() => { URL.revokeObjectURL(take.url); setTake(null); }}>{t("Verwerfen")}</button>
              <span className="muted small">{t("{seconds} s · {size} KB", { seconds: seconds(take.durationMs), size: Math.round(take.blob.size / 1024) })}</span>
            </>
          )}
        </div>
      )}
      {!token && <span className="muted small">{t("Mit Konto kannst du eigene Aufnahmen beisteuern.")}</span>}
      {msg && <span className="muted small" role="status">{msg}</span>}
    </div>
  );
}
