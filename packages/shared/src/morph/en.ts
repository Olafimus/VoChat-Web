import type { FormTag } from "../grammar.js";
import { msg } from "../i18n.js";
import { lemmaKey } from "../keys.js";
import type { GrammarCatalog, GrammarSlot } from "./types.js";
import { collector, slot } from "./util.js";

/** Englisch: regelmäßige Endungen mit Rechtschreibregeln und die häufigsten unregelmäßigen Formen. */

const SLOTS: GrammarSlot[] = [
  slot("present.3s", "verb", 1, "A1", ["present", "third-person", "singular"], msg("Präsens, he/she/it"), msg("Verb + s (nach Zischlaut es).")),
  slot("plural", "noun", 1, "A1", ["plural"], msg("Plural"), msg("Nomen + s/es; y wird ies.")),
  slot("gerund", "verb", 2, "A1", ["participle", "present"], msg("ing-Form"), msg("Verb + ing: Verlaufsform.")),
  slot("past", "verb", 3, "A1", ["past"], msg("Simple Past"), msg("Verb + ed; viele Verben unregelmäßig.")),
  slot("participle", "verb", 4, "A2", ["participle", "past"], msg("Past Participle"), msg("Für Perfekt und Passiv (have done, is done).")),
  slot("comparative", "adjective", 3, "A2", ["comparative"], msg("Komparativ"), msg("Adjektiv + er, bei langen Wörtern more.")),
  slot("superlative", "adjective", 3, "A2", ["superlative"], msg("Superlativ"), msg("Adjektiv + est, bei langen Wörtern most.")),
  slot("genitive", "noun", 5, "A2", ["genitive"], msg("Genitiv ('s)"), msg("Besitz: Nomen + 's.")),
  slot("imperative", "verb", 2, "A1", ["imperative"], msg("Imperativ"), msg("Grundform des Verbs (Sit down!)."), false),
  slot("subjunctive", "verb", 9, "C1", ["subjunctive"], msg("Subjunctive"), msg("Grundform auch bei he/she/it (that he go)."), false),
];

const PAST: FormTag[] = ["past"];
const PART: FormTag[] = ["participle", "past"];
/** Unregelmäßige Verben: Grundform, Simple Past, Partizip. */
const VERBS = `be was/were been,have had had,do did done,go went gone,say said said,get got got/gotten,make made made,know knew known,
think thought thought,take took taken,see saw seen,come came come,find found found,give gave given,tell told told,feel felt felt,
become became become,leave left left,put put put,mean meant meant,keep kept kept,let let let,begin began begun,show showed shown,
hear heard heard,run ran run,bring brought brought,write wrote written,sit sat sat,stand stood stood,lose lost lost,pay paid paid,
meet met met,set set set,learn learnt learnt,lead led led,understand understood understood,speak spoke spoken,read read read,
spend spent spent,grow grew grown,win won won,buy bought bought,send sent sent,build built built,fall fell fallen,cut cut cut,
sell sold sold,eat ate eaten,drink drank drunk,sleep slept slept,drive drove driven,break broke broken,choose chose chosen,
wear wore worn,draw drew drawn,fly flew flown,swim swam swum,sing sang sung,ring rang rung,catch caught caught,teach taught taught,
fight fought fought,seek sought sought,hold held held,lie lay lain,lay laid laid,rise rose risen,hide hid hidden,bite bit bitten,
shake shook shaken,steal stole stolen,throw threw thrown,forget forgot forgotten,wake woke woken,ride rode ridden,hit hit hit,
shut shut shut,hurt hurt hurt,cost cost cost,hang hung hung,dig dug dug,stick stuck stuck,swing swung swung,strike struck struck`
  .split(",")
  .map((v) => v.trim().split(" ") as [string, string, string]);
const PRESENT_BE: Record<string, FormTag[]> = { am: ["present", "first-person", "singular"], is: ["present", "third-person", "singular"], are: ["present", "plural"] };
const PLURALS: Record<string, string> = { men: "man", women: "woman", children: "child", people: "person", feet: "foot", teeth: "tooth", mice: "mouse", geese: "goose", leaves: "leaf", lives: "life", knives: "knife", wives: "wife", shelves: "shelf", halves: "half" };
const COMPARE: Record<string, [string, FormTag]> = { better: ["good", "comparative"], best: ["good", "superlative"], worse: ["bad", "comparative"], worst: ["bad", "superlative"], more: ["much", "comparative"], most: ["much", "superlative"], less: ["little", "comparative"], least: ["little", "superlative"] };

/** Stamm vor der Endung: wie er ist, mit stummem e, ohne Verdopplung, y statt i. */
function stems(stem: string): [string, number][] {
  const out: [string, number][] = [[stem, 0], [`${stem}e`, 0.1]];
  if (/([bdgklmnprtvz])\1$/.test(stem)) out.push([stem.slice(0, -1), 0.05]);
  if (stem.endsWith("i")) out.push([`${stem.slice(0, -1)}y`, 0.05]);
  if (stem.endsWith("ck")) out.push([stem.slice(0, -1), 0.2]);
  return out;
}

function analyze(word: string) {
  const key = lemmaKey(word);
  const { add, done } = collector(word);
  for (const [inf, past, part] of VERBS) {
    if (past.split("/").includes(key)) add(inf, PAST, [], 1.6, "verb");
    if (part.split("/").includes(key)) add(inf, PART, [], 1.65, "verb");
  }
  if (PRESENT_BE[key]) add("be", PRESENT_BE[key], [], 1.5, "verb");
  if (key === "has") add("have", ["present", "third-person", "singular"], [], 1.5, "verb");
  if (PLURALS[key]) add(PLURALS[key], ["plural"], [], 1.6, "noun");
  if (COMPARE[key]) add(COMPARE[key][0], [COMPARE[key][1]], [], 1.6, "adjective");

  const possessive = /^(.+?)(?:'s|s')$/.exec(key);
  if (possessive) add(key.endsWith("s'") ? key.slice(0, -1) : possessive[1]!, ["genitive"], [], 2, "noun");
  const contraction = /^(.+?)(n't|'ll|'ve|'re|'m|'d)$/.exec(key);
  if (contraction) add(contraction[1]!, contraction[2] === "n't" ? ["negative"] : [], contraction[2] === "n't" ? [] : [`+ ${contraction[2]}`], 2.5);

  const third: FormTag[] = ["present", "third-person", "singular"];
  const s = (stem: string, cost: number) => {
    add(stem, ["plural"], [], cost, "noun");
    add(stem, third, [], cost + 0.1, "verb");
  };
  if (key.endsWith("s") && !key.endsWith("ss")) s(key.slice(0, -1), 2);
  if (key.endsWith("es")) s(key.slice(0, -2), 2.2);
  if (key.endsWith("ies")) s(`${key.slice(0, -3)}y`, 1.9);
  if (key.endsWith("ed") && key.length > 3) {
    for (const [stem, more] of stems(key.slice(0, -2))) {
      add(stem, PAST, [], 2 + more, "verb");
      add(stem, PART, [], 2.05 + more, "verb");
    }
  }
  if (key.endsWith("ing") && key.length > 4) {
    const stem = key.slice(0, -3);
    for (const [v, more] of [...stems(stem), ...(stem.endsWith("y") ? [[`${stem.slice(0, -1)}ie`, 0.1] as [string, number]] : [])]) add(v, ["participle", "present"], [], 2 + more, "verb");
  }
  for (const [ending, tag] of [["er", "comparative"], ["est", "superlative"]] as const) {
    if (!key.endsWith(ending) || key.length <= ending.length + 1) continue;
    for (const [stem, more] of stems(key.slice(0, -ending.length))) add(stem, [tag], [], 2.4 + more, "adjective");
  }
  return done();
}

export const en: GrammarCatalog = { lang: "en", slots: SLOTS, analyze };
