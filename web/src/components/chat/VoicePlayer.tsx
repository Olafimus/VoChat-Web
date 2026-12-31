import { useEffect, useRef, useState } from "react";
import { IconPause, IconPlay } from "../icons";
import { num, t, uiLocale } from "../../lib/i18n";

const fmt = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${num(Math.floor(s / 60))}:${new Intl.NumberFormat(uiLocale(), { minimumIntegerDigits: 2 }).format(s % 60)}`;
};

/** Kompakter Player für Sprachnachrichten: Play/Pause, Fortschritt (klickbar), Dauer, Tempo 1×/1,5×. */
export function VoicePlayer({ src, durationMs }: { src: string; durationMs?: number }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [pos, setPos] = useState(0);
  const [dur, setDur] = useState(durationMs ?? 0);
  const [rate, setRate] = useState(1);

  useEffect(() => () => audio.current?.pause(), []);

  /** Ganze Datei laden statt streamen: So liegt sie danach auf dem Gerät und spielt auch offline. */
  const blobUrl = useRef<string | null>(null);
  useEffect(() => () => void (blobUrl.current && URL.revokeObjectURL(blobUrl.current)), []);
  const fetchOnce = async (a: HTMLAudioElement) => {
    if (blobUrl.current || src.startsWith("blob:")) return;
    try {
      const res = await fetch(src);
      if (!res.ok) return;
      blobUrl.current = URL.createObjectURL(await res.blob());
      a.src = blobUrl.current;
    } catch {
      // nicht erreichbar: Der Player versucht es selbst
    }
  };
  const ensure = () => {
    if (!audio.current) {
      const a = new Audio();
      a.preload = "none";
      a.src = src;
      a.ontimeupdate = () => setPos(a.currentTime * 1000);
      a.onloadedmetadata = () => Number.isFinite(a.duration) && setDur(a.duration * 1000);
      a.onended = () => {
        setPlaying(false);
        setPos(0);
      };
      a.onpause = () => setPlaying(false);
      a.onplay = () => setPlaying(true);
      audio.current = a;
    }
    return audio.current;
  };
  const toggle = () => {
    const a = ensure();
    a.playbackRate = rate;
    if (!a.paused) return a.pause();
    void fetchOnce(a).then(() => {
      a.playbackRate = rate;
      return a.play();
    }).catch(() => setPlaying(false));
  };
  const pct = dur ? Math.min(100, (pos / dur) * 100) : 0;
  return (
    <div className="voice" dir="ltr">
      <button type="button" className="voice-play" onClick={toggle} aria-label={playing ? t("Pause") : t("Sprachnachricht abspielen")}>
        {playing ? <IconPause size={16} fill="currentColor" /> : <IconPlay size={16} fill="currentColor" />}
      </button>
      <div
        className="voice-track"
        role="slider"
        aria-label={t("Position")}
        aria-valuemin={0}
        aria-valuemax={Math.round(dur / 1000)}
        aria-valuenow={Math.round(pos / 1000)}
        tabIndex={0}
        onClick={(e) => {
          const a = ensure();
          const r = e.currentTarget.getBoundingClientRect();
          if (dur) a.currentTime = (((e.clientX - r.left) / r.width) * dur) / 1000;
        }}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
      <span className="voice-time">{fmt(playing || pos ? pos : dur)}</span>
      <button
        type="button"
        className="voice-rate"
        onClick={() => {
          const next = rate === 1 ? 1.5 : rate === 1.5 ? 0.75 : 1;
          setRate(next);
          if (audio.current) audio.current.playbackRate = next;
        }}
        aria-label={t("Wiedergabetempo")}
      >
        {num(rate)}×
      </button>
    </div>
  );
}
