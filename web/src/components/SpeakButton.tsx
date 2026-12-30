import { useState } from "react";
import type { LangCode } from "@vochat/shared";
import { playPronunciation, type PlayResult } from "../lib/audio";
import { useDisplay } from "../lib/display";
import { t } from "../lib/i18n";
import { IconMute, IconSpeak } from "./icons";

const TITLE: Record<PlayResult, string> = {
  recording: t("Aufnahme (Lingua Libre / Wikimedia Commons)"),
  device: t("Gerätestimme"),
  generated: t("Erzeugte Aussprache (eSpeak NG)"),
  failed: t("Aussprache nicht verfügbar (offline?)"),
};

/** Lautsprecher-Knopf: spielt die Aussprache ab. Lange drücken bzw. Rechtsklick = langsam. */
export function SpeakButton({ lang, text, lexemeId }: { lang: LangCode; text: string; lexemeId?: number | null }) {
  const d = useDisplay();
  const [state, setState] = useState<{ busy: boolean; last: PlayResult | null }>({ busy: false, last: null });
  if (!d.audio) return null;
  const play = async (slow: boolean) => {
    setState((s) => ({ ...s, busy: true }));
    const last = await playPronunciation({ lang, text, lexemeId, mode: d.voice, slow });
    setState({ busy: false, last });
  };
  return (
    <button
      type="button"
      className={`speak ${state.busy ? "busy" : ""} ${state.last === "failed" ? "failed" : ""}`}
      aria-label={t("„{text}“ anhören", { text })}
      title={state.last ? TITLE[state.last] : t("Anhören (Rechtsklick: langsam)")}
      onClick={(e) => {
        e.stopPropagation();
        void play(false);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        void play(true);
      }}
    >
      {state.last === "failed" ? <IconMute size={16} /> : <IconSpeak size={16} />}
    </button>
  );
}
