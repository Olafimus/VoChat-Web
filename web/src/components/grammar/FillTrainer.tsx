import { useState } from "react";
import { DEFINITE, FILL_AREAS, fillTasks, pickByBox, practiceId, type FillArea, type FillTask } from "@vochat/shared";
import { useSession } from "../../session";
import { t } from "../../lib/i18n";
import { recordPractice, useMyNouns, useNouns, usePractice } from "../../lib/grammar";
import { prefs } from "../../lib/prefs";
import { ChoiceRound, type ChoiceItem } from "./ChoiceRound";
import { readSettings, scopedNouns, TrainerSetup, type Scope } from "./TrainerSetup";
import { areaName, genderName, isolate, kaseName } from "./labels";
import { IconGrammar } from "../icons";
import { PageHeader } from "../PageHeader";
import { Gap } from "./parts";

const KEY = "vochat.grammar.fill";
const ROUND = 20;
interface Settings {
  scope: Scope | null;
  areas: FillArea[];
}
const DEFAULTS: Settings = { scope: null, areas: ["indef", "pronoun"] };
const CONTRACTIONS: Record<string, string> = { zum: "zu + dem", zur: "zu + der", vom: "von + dem", beim: "bei + dem", im: "in + dem", am: "an + dem" }; // i18n-ok

/** Warum diese Form? */
function reason(task: FillTask): string {
  if (task.area === "preposition") {
    const long = CONTRACTIONS[task.answer];
    const base = t("Nach „{prep}“ steht hier der {kase}.", { prep: isolate(task.hint!), kase: kaseName(task.kase) });
    return long ? `${base} ${t("{long} wird zu {short}.", { long: isolate(long), short: isolate(task.answer) })}` : base;
  }
  if (task.area === "pronoun") return t("Steht „ein“ allein, ohne Nomen, zeigt es das Genus selbst: einer, eine, eins (eines).");
  if (task.area === "adjective") {
    if (task.adjective === "definite") return t("Nach dem bestimmten Artikel endet das Adjektiv nur auf -e oder -en.");
    if (task.adjective === "indefinite") return t("Nach ein, kein, mein zeigt das Adjektiv das Genus, wenn der Artikel es nicht zeigt.");
    return t("Ohne Artikel übernimmt das Adjektiv die Endung des Artikels.");
  }
  if (task.kase === "nom") return t("Nach „Das ist …“ steht der Nominativ (wer oder was?).");
  if (task.kase === "akk") return t("Hier steht der Akkusativ (wen oder was?).");
  if (task.kase === "dat") return t("Nach „von“ und „mit“ steht immer der Dativ.");
  return t("Nach „wegen“ und „trotz“ steht der Genitiv.");
}

/** „Formen einsetzen“: die passende Form in den Satz wählen. */
export function FillTrainer({ onExit }: { onExit: () => void }) {
  const { collections, user } = useSession();
  const nouns = useNouns();
  const mine = useMyNouns(nouns);
  const practice = usePractice("de");
  const [settings, setSettings] = useState<Settings>(() => readSettings(KEY, DEFAULTS));
  const [round, setRound] = useState<{ no: number; items: ChoiceItem[] } | null>(null);
  const change = (next: Settings) => {
    setSettings(next);
    prefs.set(KEY, JSON.stringify(next));
  };

  if (!nouns || !mine) return <div className="card center-card muted">{t("Lade …")}</div>;
  if (!nouns.length) return <div className="card center-card muted">{t("Die Nomenliste ist noch nicht verfügbar (offline und noch nie geladen?).")}</div>;

  const { scope, list } = scopedNouns(settings.scope, nouns, mine);
  const areas = settings.areas.filter((a) => FILL_AREAS.includes(a));

  const item = (task: FillTask, i: number): ChoiceItem => {
    const { noun } = task;
    const gloss = user.nativeLang === "de" ? undefined : user.nativeLang === "fa" ? noun.fa : noun.en;
    const solved = task.q.replace("___", task.answer);
    return {
      id: `${round?.no ?? 0}-${i}`,
      prompt: (answered, right) => (
        <>
          <span className="badge subtle gr-kind">
            {areaName(task.area)}
            {task.hint && <bdi lang="de" dir="ltr"> · {task.hint}</bdi>}
          </span>
          <p className="gr-question" lang="de" dir="ltr">
            <Gap text={task.q} filled={answered ? task.answer : null} state={answered ? (right ? "right" : "wrong") : undefined} />
          </p>
          <p className="muted gr-translation" dir="auto">{gloss ?? " "}</p>
        </>
      ),
      options: task.options.map((value) => ({ value })),
      answer: task.answer,
      feedback: (
        <>
          <span>
            <bdi lang="de" dir="ltr" className="gr-strong">{DEFINITE.nom[task.gender]} {noun.l}</bdi> · {genderName(task.gender)} · {kaseName(task.kase)}
          </span>
          <span className="gr-why">{reason(task)}</span>
        </>
      ),
      summary: <bdi lang="de" dir="ltr">{solved}</bdi>,
      record: (right) => recordPractice(collections, "de", "fill", task.key, right),
    };
  };
  const start = () => {
    // Mehr erzeugen als nötig und die schwachen Muster bevorzugen, je Muster höchstens drei.
    const perKey = new Map<string, number>();
    const pool = fillTasks(list, { areas, count: ROUND * 4 }).filter((task) => {
      const n = (perKey.get(task.key) ?? 0) + 1;
      perKey.set(task.key, n);
      return n <= 3;
    });
    const chosen = pickByBox(pool, (task) => practice.get(practiceId("de", "fill", task.key)), ROUND, Date.now());
    setRound({ no: (round?.no ?? 0) + 1, items: chosen.map(item) });
  };

  if (round) return <ChoiceRound key={round.no} label={t("Formen einsetzen")} items={round.items} onExit={onExit} onAgain={start} />;

  return (
    <>
      <PageHeader back={onExit} icon={<IconGrammar size={22} />} title={t("Formen einsetzen")} />
      <TrainerSetup
        nouns={nouns}
        mine={mine}
        scope={scope}
        onScope={(s) => change({ ...settings, scope: s })}
        count={list.length}
        ready={areas.length > 0}
        onStart={start}
        onReset={() => change(DEFAULTS)}
      >
        <div className="stack-tight">
          <span className="gr-label">{t("Was üben?")}</span>
          <div className="chips">
            {FILL_AREAS.map((a) => {
              const on = areas.includes(a);
              return (
                <button type="button" key={a} className={`chip ${on ? "on" : ""}`} aria-pressed={on} onClick={() => change({ ...settings, areas: on ? areas.filter((x) => x !== a) : [...areas, a] })}>
                  {areaName(a)}
                </button>
              );
            })}
          </div>
        </div>
      </TrainerSetup>
    </>
  );
}
