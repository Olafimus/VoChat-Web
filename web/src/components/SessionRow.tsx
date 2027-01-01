import type { LearnSession } from "@vochat/shared";
import { sessionTitle } from "../lib/history";
import { langName, num, t, tn } from "../lib/i18n";
import { clock, dayName } from "../lib/when";
import { IconCards, IconCollections, IconGrammar, IconLanguages, IconSparkles, IconVocab } from "./icons";
import "./history.css";

const icon = (s: LearnSession) => {
  const Icon = s.list ? IconCollections : s.kind === "forms" ? IconSparkles : s.kind === "glyphs" ? IconLanguages : s.kind === "grammar" ? IconGrammar : s.right + s.wrong > 0 ? IconCards : IconVocab;
  return <Icon size={20} aria-hidden />;
};

/** Inhalt einer Verlaufszeile: links was, rechts wie gut; in jeder Zeile gleich hoch. */
export function SessionLine({ session: s, withDay = false }: { session: LearnSession; withDay?: boolean }) {
  const answers = s.right + s.wrong;
  const met = s.words.filter((w) => w.met).length;
  const what = [
    langName(s.lang),
    s.words.length > 0 ? tn(s.words.length, "{n} Wort", "{n} Wörter") : tn(answers, "{n} Aufgabe", "{n} Aufgaben"),
    met > 0 && answers > 0 ? t("{n} kennengelernt", { n: met }) : null,
  ].filter(Boolean);
  return (
    <>
      <span className="hist-icon">{icon(s)}</span>
      <span className="hist-text">
        <b dir="auto">{sessionTitle(s)}</b>
        <span className="muted small">{what.join(" · ")}</span>
      </span>
      <span className="hist-side">
        <b>{answers > 0 ? `${num(Math.round((s.right / answers) * 100))} %` : "–"}</b>
        <span className="muted small">{withDay ? dayName(s.end) : clock(s.end)}</span>
      </span>
    </>
  );
}
