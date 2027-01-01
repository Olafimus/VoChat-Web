import { useState } from "react";
import { DEFINITE, genderRule, nounForm, pickByBox, practiceId, type Gender, type Kase, type TrainerNoun } from "@vochat/shared";
import { useSession } from "../../session";
import { t } from "../../lib/i18n";
import { recordPractice, useMyNouns, useNouns, usePractice } from "../../lib/grammar";
import { prefs } from "../../lib/prefs";
import { ChoiceRound, type ChoiceItem, type ChoiceOption } from "./ChoiceRound";
import { readSettings, scopedNouns, TrainerSetup, type Scope } from "./TrainerSetup";
import { genderName, kaseName, ruleText } from "./labels";
import { IconGrammar } from "../icons";
import { PageHeader } from "../PageHeader";
import { Gap } from "./parts";

const KEY = "vochat.grammar.article";
const ROUND = 20;
const KASES = ["nom", "akk", "dat"] as const;
type ArticleKase = (typeof KASES)[number];
interface Settings {
  scope: Scope | null;
  kases: ArticleKase[];
}
const DEFAULTS: Settings = { scope: null, kases: ["nom"] };

/** Feste Knöpfe je Fall; die Farbe steht für das Genus, „den“ ist im Dativ die Ablenkung. */
const OPTIONS: Record<ArticleKase, ChoiceOption[]> = {
  nom: [{ value: "der", tone: "m" }, { value: "die", tone: "f" }, { value: "das", tone: "n" }], // i18n-ok
  akk: [{ value: "den", tone: "m" }, { value: "die", tone: "f" }, { value: "das", tone: "n" }], // i18n-ok
  dat: [{ value: "dem", tone: "m" }, { value: "der", tone: "f" }, { value: "den", tone: "n" }], // i18n-ok
};
const FRAME: Record<Kase, string> = { nom: "___ {n}", akk: "Ich sehe ___ {n}.", dat: "mit ___ {n}", gen: "" }; // i18n-ok

/** „Artikel lernen“: Nomen vorgeben, der/die/das wählen. */
export function ArticleTrainer({ onExit }: { onExit: () => void }) {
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
  const kases = settings.kases.filter((k) => KASES.includes(k));
  const usable = list.filter((n) => kases.some((k) => nounForm(n, k) !== null));

  const item = (noun: TrainerNoun, i: number): ChoiceItem => {
    const possible = kases.filter((k) => nounForm(noun, k) !== null);
    const kase = possible[Math.floor(Math.random() * possible.length)]!;
    const g: Gender = noun.g;
    const answer = DEFINITE[kase][g];
    const form = nounForm(noun, kase)!;
    const gloss = user.nativeLang === "de" ? undefined : user.nativeLang === "fa" ? noun.fa : noun.en;
    const rule = genderRule(noun.l, g);
    const full = `${DEFINITE.nom[g]} ${noun.l}`;
    return {
      id: `${round?.no ?? 0}-${i}`,
      prompt: (answered, right) => (
        <>
          {kase === "nom" ? (
            <p className="gr-noun" lang="de" dir="ltr">{noun.l}</p>
          ) : (
            <p className="gr-question" lang="de" dir="ltr">
              <Gap text={FRAME[kase].replace("{n}", form)} filled={answered ? answer : null} state={answered ? (right ? "right" : "wrong") : undefined} />
            </p>
          )}
          <p className="muted gr-translation" dir="auto">{gloss ?? " "}</p>
        </>
      ),
      options: OPTIONS[kase],
      answer,
      feedback: (
        <>
          <span>
            <bdi lang="de" dir="ltr" className="gr-strong">{full}</bdi> · {genderName(g)}
            {kase !== "nom" && <> · {kaseName(kase)}: <bdi lang="de" dir="ltr">{answer} {form}</bdi></>}
          </span>
          {rule && <span className="gr-why">{ruleText(rule)}</span>}
        </>
      ),
      summary: (
        <bdi lang="de" dir="ltr">
          {answer} {form}
        </bdi>
      ),
      record: (right) => recordPractice(collections, "de", "gender", noun.l, right),
    };
  };
  const start = () =>
    setRound({ no: (round?.no ?? 0) + 1, items: pickByBox(usable, (n) => practice.get(practiceId("de", "gender", n.l)), ROUND, Date.now()).map(item) });

  if (round) return <ChoiceRound key={round.no} label={t("Artikel lernen")} items={round.items} onExit={onExit} onAgain={start} />;

  return (
    <>
      <PageHeader back={onExit} icon={<IconGrammar size={22} />} title={t("Artikel lernen")} />
      <TrainerSetup
        nouns={nouns}
        mine={mine}
        scope={scope}
        onScope={(s) => change({ ...settings, scope: s })}
        count={usable.length}
        ready={kases.length > 0}
        onStart={start}
        onReset={() => change(DEFAULTS)}
      >
        <div className="stack-tight">
          <span className="gr-label">{t("Fälle")}</span>
          <div className="chips">
            {KASES.map((k) => {
              const on = kases.includes(k);
              return (
                <button
                  type="button"
                  key={k}
                  className={`chip ${on ? "on" : ""}`}
                  aria-pressed={on}
                  // mindestens ein Fall bleibt gewählt
                  onClick={() => change({ ...settings, kases: on ? (kases.length > 1 ? kases.filter((x) => x !== k) : kases) : [...kases, k] })}
                >
                  {kaseName(k)}
                </button>
              );
            })}
          </div>
        </div>
      </TrainerSetup>
    </>
  );
}
