import { useState } from "react";
import { Link } from "react-router-dom";
import { setActiveLang } from "../lib/lang";
import { langName, t, tx } from "../lib/i18n";
import { dropRound, useOpenRound } from "../lib/round";
import { IconClose, IconPlay } from "./icons";
import "./resume.css";

const CHAT_MS = 2 * 3_600_000;
/** In Chats weggeklickt: gilt für diese Runde bis zum Neuladen, sie selbst bleibt erhalten. */
let hidden = "";

/** „Weiterlernen“: zurück in die angefangene Runde. `except`: diese Runde läuft hier gerade. */
export function ResumeBar({ inChat = false, except }: { inChat?: boolean; except?: string }) {
  const round = useOpenRound(inChat ? CHAT_MS : undefined);
  const [, redraw] = useState(0);
  if (!round || round.key === except || (inChat && hidden === round.key)) return null;
  const close = () => {
    if (!inChat) return dropRound(round.key);
    hidden = round.key;
    redraw((n) => n + 1);
  };
  return (
    <div className={`resume-bar ${inChat ? "in-chat-bar" : ""}`}>
      <Link to={round.url} onClick={() => setActiveLang(round.lang)}>
        <span className="resume-icon" aria-hidden><IconPlay size={14} fill="currentColor" /></span>
        <span className="resume-text">
          <b>{t("Weiterlernen")}</b>
          <span className="muted small">{tx("{title} · noch {n}", { title: <bdi>{round.title ?? langName(round.lang)}</bdi>, n: round.queue.length })}</span>
        </span>
      </Link>
      <button type="button" className="icon-btn" onClick={close} aria-label={inChat ? t("Ausblenden") : t("Runde verwerfen")} title={inChat ? t("Ausblenden") : t("Runde verwerfen")}><IconClose size={16} aria-hidden /></button>
    </div>
  );
}
