import { useState, type ReactNode } from "react";
import { focusEntries, isShaky, SHAKY_RECALL, wordStage, type FocusStage, type StageCard } from "@vochat/shared";
import { num, t, tn } from "../lib/i18n";
import { prefs } from "../lib/prefs";
import type { CardRow } from "../local/collections";
import { IconAlert, IconCards, IconSparkles, IconVocab } from "./icons";
import { Modal } from "./Modal";

/** Was aus einer Liste gelernt wird. `intro`: nur vorstellen, ohne Abfrage. */
export interface LearnPick {
  stage?: FocusStage;
  mode?: "intro";
  block: number | null;
}

/** Gemerkt: in Blöcken lernen oder alles auf einmal. */
const BLOCK_KEY = "vochat.learnAll";

export function countChoices(items: Parameters<typeof focusEntries>[0], cards: CardRow[], now: number) {
  const entries = focusEntries(items, cards, now).map((e) => e.card as (StageCard & { stability?: number }) | null);
  const stages = entries.map((c) => wordStage(c));
  const unmet = stages.filter((s) => s === "new").length;
  const met = stages.filter((s) => s === "met").length;
  return { all: entries.length, unmet, met, unlearned: unmet + met, shaky: entries.filter((c) => isShaky(c, now)).length };
}

/** Rückfrage vor dem Lernen einer Liste: alles, nur neue oder nur unsichere Wörter, und wie viele auf einmal. */
export function LearnChoice({ title, counts, blockSize, onPick, onClose }: { title: string; counts: ReturnType<typeof countChoices>; blockSize: number; onPick: (pick: LearnPick) => void; onClose: () => void }) {
  const [whole, setWhole] = useState(() => prefs.get(BLOCK_KEY) === "1");
  const setBlock = (all: boolean) => {
    setWhole(all);
    prefs.set(BLOCK_KEY, all ? "1" : null);
  };
  const block = whole ? null : blockSize;
  const option = (key: string, icon: ReactNode, label: string, hint: string, n: number, pick: Omit<LearnPick, "block">) => (
    <li key={key}>
      <button type="button" className="pick" disabled={n === 0} onClick={() => onPick({ ...pick, block })}>
        <span className="pick-icon" aria-hidden>{icon}</span>
        <span className="pick-text"><b>{label}</b><span className="small muted">{hint}</span></span>
        <span className="pick-count">{num(n)}</span>
      </button>
    </li>
  );
  return (
    <Modal size="sm" label={t("Was möchtest du lernen?")} subtitle={title} onClose={onClose}>
      <ul className="picks">
        {option("all", <IconCards size={20} />, t("Alles"), t("Fällige zuerst, dann neue, zuletzt der Rest"), counts.all, {})}
        {option("unlearned", <IconSparkles size={20} />, t("Nur neue"), counts.met > 0 ? tn(counts.met, "Noch nie abgefragt, {n} davon schon kennengelernt", "Noch nie abgefragt, {n} davon schon kennengelernt") : t("Noch nie abgefragt"), counts.unlearned, { stage: "unlearned" })}
        {option("shaky", <IconAlert size={20} />, t("Nur unsichere"), t("Sitzt noch nicht oder Erinnerung unter {n} %", { n: Math.round(SHAKY_RECALL * 100) }), counts.shaky, { stage: "shaky" })}
        {option("intro", <IconVocab size={20} />, t("Nur kennenlernen"), t("Neue Wörter ansehen und schreiben, ohne Abfrage"), counts.unmet, { stage: "new", mode: "intro" })}
      </ul>
      {counts.all > blockSize && (
        <div className="segmented" role="group" aria-label={t("Wie viele Wörter auf einmal?")}>
          <button type="button" className={whole ? "" : "on"} aria-pressed={!whole} onClick={() => setBlock(false)}>{t("Je {n} Wörter", { n: blockSize })}</button>
          <button type="button" className={whole ? "on" : ""} aria-pressed={whole} onClick={() => setBlock(true)}>{t("Alle auf einmal")}</button>
        </div>
      )}
    </Modal>
  );
}
