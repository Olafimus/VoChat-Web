import { answerVariants, splitAnswers } from "../typing.js";
import type { Feature } from "./feature.js";

/** Englische Übersetzungen gebeugter Formen. Sprachdaten: i18n-ok */

/** Grundform, Simple Past, Partizip; „/“ = beides richtig. */
const IRREGULAR = new Map(
  `arise arose arisen,awake awoke awoken,be was been,bear bore borne,beat beat beaten,become became become,begin began begun,
bend bent bent,bet bet bet,bid bid bid,bind bound bound,bite bit bitten,bleed bled bled,blow blew blown,break broke broken,
breed bred bred,bring brought brought,broadcast broadcast broadcast,build built built,burn burned/burnt burned/burnt,
burst burst burst,buy bought bought,cast cast cast,catch caught caught,choose chose chosen,cling clung clung,come came come,
cost cost cost,creep crept crept,cut cut cut,deal dealt dealt,dig dug dug,do did done,draw drew drawn,dream dreamed/dreamt dreamed/dreamt,
drink drank drunk,drive drove driven,dwell dwelt dwelt,eat ate eaten,fall fell fallen,feed fed fed,feel felt felt,fight fought fought,
find found found,flee fled fled,fling flung flung,fly flew flown,forbid forbade forbidden,forecast forecast forecast,
foresee foresaw foreseen,forget forgot forgotten,forgive forgave forgiven,freeze froze frozen,get got got/gotten,give gave given,
go went gone,grind ground ground,grow grew grown,hang hung/hanged hung/hanged,have had had,hear heard heard,hide hid hidden,
hit hit hit,hold held held,hurt hurt hurt,keep kept kept,kneel knelt knelt,knit knit/knitted knit/knitted,know knew known,
lay laid laid,lead led led,lean leaned/leant leaned/leant,leap leaped/leapt leaped/leapt,learn learned/learnt learned/learnt,
leave left left,lend lent lent,let let let,light lit lit,lose lost lost,make made made,mean meant meant,meet met met,
mislead misled misled,mistake mistook mistaken,misunderstand misunderstood misunderstood,mow mowed mown/mowed,
overcome overcame overcome,oversleep overslept overslept,overtake overtook overtaken,pay paid paid,prove proved proven/proved,
put put put,quit quit quit,read read read,rid rid rid,ride rode ridden,ring rang rung,rise rose risen,run ran run,saw sawed sawn/sawed,
say said said,see saw seen,seek sought sought,sell sold sold,send sent sent,set set set,sew sewed sewn/sewed,shake shook shaken,
shed shed shed,shine shone shone,shoot shot shot,show showed shown,shrink shrank shrunk,shut shut shut,sing sang sung,
sink sank sunk,sit sat sat,sleep slept slept,slide slid slid,sling slung slung,smell smelled/smelt smelled/smelt,sow sowed sown/sowed,
speak spoke spoken,speed sped sped,spell spelled/spelt spelled/spelt,spend spent spent,spill spilled/spilt spilled/spilt,
spin spun spun,spit spat spat,split split split,spoil spoiled/spoilt spoiled/spoilt,spread spread spread,spring sprang sprung,
stand stood stood,steal stole stolen,stick stuck stuck,sting stung stung,stink stank stunk,stride strode stridden,
strike struck struck,string strung strung,strive strove striven,swear swore sworn,sweep swept swept,swell swelled swollen,
swim swam swum,swing swung swung,take took taken,teach taught taught,tear tore torn,tell told told,think thought thought,
throw threw thrown,thrust thrust thrust,tread trod trodden,understand understood understood,undertake undertook undertaken,
undo undid undone,upset upset upset,wake woke woken,wear wore worn,weave wove woven,weep wept wept,wet wet wet,win won won,
wind wound wound,withdraw withdrew withdrawn,withstand withstood withstood,wring wrung wrung,write wrote written,
overhear overheard overheard,rebuild rebuilt rebuilt,redo redid redone,rewrite rewrote rewritten,uphold upheld upheld,
outgrow outgrew outgrown,withhold withheld withheld,overeat overate overeaten,babysit babysat babysat`
    .split(",")
    .map((row) => {
      const [inf, past, part] = row.trim().split(" ") as [string, string, string];
      return [inf, [past.split("/"), part.split("/")]];
    }),
);
/** Doppelter Endkonsonant bei mehrsilbigen Verben (bei einsilbigen ergibt er sich aus der Schreibung). */
const DOUBLE = new Set("admit permit commit submit omit prefer refer occur regret control patrol forget begin upset overlap equip".split(" "));
const MODALS: Record<string, [present: string, past: string | null]> = { can: ["can", "could"], must: ["must", null], may: ["may", "might"], should: ["should", null] };

const SUBJECTS = [["I"], ["you"], ["he", "she", "it"], ["we"], ["you"], ["they"]];
const REFLEXIVE = ["myself", "yourself", "himself", "ourselves", "yourselves", "themselves"];
const POSSESSIVE = ["my", "your", "his", "our", "your", "their"];

const third = (v: string) =>
  v === "have" ? "has" : /(s|x|z|ch|sh|o)$/.test(v) ? `${v}es` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ies` : `${v}s`;
const doubles = (v: string) => DOUBLE.has(v) || /^[^aeiou]*[aeiou][^aeiouwxy]$/.test(v);
const ed = (v: string) =>
  v.endsWith("e") ? `${v}d` : /[^aeiou]y$/.test(v) ? `${v.slice(0, -1)}ied` : v.endsWith("c") ? `${v}ked` : doubles(v) ? `${v}${v.at(-1)}ed` : `${v}ed`;
const ing = (v: string) =>
  v === "be" ? "being" : v.endsWith("ie") ? `${v.slice(0, -2)}ying` : /[^eoy]e$/.test(v) ? `${v.slice(0, -1)}ing` : v.endsWith("c") ? `${v}king` : doubles(v) ? `${v}${v.at(-1)}ing` : `${v}ing`;

function verbForms(alternative: string, f: Feature): string[] {
  const words = (answerVariants(alternative)[0] ?? "").split(" ");
  if (words[0] === "to") words.shift();
  const [verb, ...rest] = words;
  if (!verb || words.length > 5 || !/^[a-z]+$/.test(verb) || /^(a|an|the)$/.test(verb)) return [];
  const persons = f.person !== null ? [f.person] : [0, 1, 2, 3, 4, 5];
  const out: string[] = [];
  const tail = (i: number) =>
    rest.map((w) => (w === "oneself" ? REFLEXIVE[i]! : w === "one's" ? POSSESSIVE[i]! : w));
  /** Subjekt + Verbgruppe; `group` je Person, jede Variante eine Wortliste. */
  const say = (group: (i: number) => string[]) => {
    for (const i of persons) for (const subject of SUBJECTS[i]!) for (const g of group(i)) out.push([subject, g, ...tail(i)].join(" "));
  };
  const not = f.negative ? " not" : "";
  const beNow = (i: number) => (i === 0 ? "am" : i === 2 ? "is" : "are");
  const beThen = (i: number) => (i === 0 || i === 2 ? "was" : "were");
  /** Hilfsverb mit Verneinung samt Kurzform. */
  const aux = (full: string, rest_: string, short: string | null) => (f.negative ? [`${full} not ${rest_}`, ...(short ? [`${short} ${rest_}`] : [])] : [`${full} ${rest_}`]);

  if (Object.hasOwn(MODALS, verb)) {
    const [present, past] = MODALS[verb]!;
    if (f.kind === "present") say(() => [present + not]);
    if ((f.kind === "past" || f.kind === "imperfect") && past) say(() => [past + not]);
    return out;
  }
  const irregular = IRREGULAR.get(verb);
  // „lie“ (liegen: lay, lügen: lied) ist ohne Zusammenhang nicht entscheidbar.
  const past = verb === "lie" ? [] : (irregular?.[0] ?? [ed(verb)]);
  const part = verb === "lie" ? [] : (irregular?.[1] ?? [ed(verb)]);
  const be = verb === "be";
  const perfect = () => say((i) => part.flatMap((p) => aux(i === 2 ? "has" : "have", p, i === 2 ? "hasn't" : "haven't")));
  const simplePast = () => {
    if (!past.length) return;
    if (be) say((i) => [beThen(i) + not, ...(f.negative ? [`${beThen(i)}n't`] : [])]);
    else if (f.negative) say(() => aux("did", verb, "didn't"));
    else say(() => past);
  };

  switch (f.kind) {
    case "present":
      if (be) say((i) => [beNow(i) + not, ...(f.negative && i !== 0 ? [`${beNow(i)}n't`] : [])]);
      else if (f.negative) say((i) => aux(i === 2 ? "does" : "do", verb, i === 2 ? "doesn't" : "don't"));
      else say((i) => [i === 2 ? third(verb) : verb]);
      break;
    case "past":
      simplePast();
      perfect();
      break;
    case "imperfect":
      simplePast();
      if (!be) say((i) => [`${beThen(i)}${not} ${ing(verb)}`]);
      say(() => [f.negative ? `didn't use to ${verb}` : `used to ${verb}`]);
      break;
    case "perfect":
      if (part.length) perfect();
      break;
    case "pluperfect":
      say(() => part.flatMap((p) => aux("had", p, "hadn't")));
      break;
    case "future":
      say((i) => [...aux("will", verb, "won't"), `${beNow(i)}${not} going to ${verb}`]);
      break;
    case "conditional":
    case "subjunctive2":
      say(() => aux("would", verb, "wouldn't"));
      break;
    case "subjunctive":
      say((i) => (be ? [beNow(i) + not] : f.negative ? aux(i === 2 ? "does" : "do", verb, null) : [i === 2 ? third(verb) : verb]));
      out.unshift(...out.map((text) => `that ${text}`));
      break;
    case "wish":
      say((i) => [...(f.negative ? aux(i === 2 ? "does" : "do", `want to ${verb}`, null) : [`${i === 2 ? "wants" : "want"} to ${verb}`]), `would${not} like to ${verb}`]);
      break;
    case "can":
      say(() => aux("can", verb, "can't"));
      break;
    case "lets":
      out.push(...[`let's${not}`, `let us${not}`].map((l) => [l, verb, ...tail(3)].join(" ")));
      break;
    case "imperative":
      for (const start of f.negative ? ["don't", "do not"] : [""]) out.push(`${[start, verb, ...tail(1)].filter(Boolean).join(" ")}!`);
      break;
    case "participle":
      if (!f.negative) out.push(...part.map((p) => [p, ...tail(0)].join(" ")));
      break;
    case "gerund":
      if (!f.negative) out.push([ing(verb), ...tail(0)].join(" "));
      break;
    case "infinitive":
      out.push([`not to ${verb}`, ...tail(0)].join(" "));
      break;
    default:
      break;
  }
  return out;
}

const COMPARE: Record<string, [string, string]> = {
  good: ["better", "best"], well: ["better", "best"], bad: ["worse", "worst"], far: ["farther", "farthest"], little: ["less", "least"],
  much: ["more", "most"], many: ["more", "most"],
};
const syllables = (w: string) => (w.replace(/e$/, "").match(/[aeiouy]+/g) ?? []).length || 1;

const NOUNS: Record<string, string> = {
  man: "men", woman: "women", child: "children", person: "people", foot: "feet", tooth: "teeth", mouse: "mice", goose: "geese",
  leaf: "leaves", life: "lives", knife: "knives", wife: "wives", shelf: "shelves", half: "halves", wolf: "wolves", thief: "thieves",
  sheep: "sheep", fish: "fish", deer: "deer", potato: "potatoes", tomato: "tomatoes", hero: "heroes", photo: "photos", piano: "pianos",
  radio: "radios", video: "videos", zoo: "zoos", roof: "roofs", chef: "chefs", stomach: "stomachs", analysis: "analyses", crisis: "crises",
};
const UNCOUNTABLE = new Set("water milk rice bread money information advice furniture music weather news luggage homework knowledge air trickery thinking harm damage suffering dignity correspondence people public agony".split(" "));

function nounForms(alternative: string, f: Feature): string[] {
  const match = /^(?:(a|an|the) )?([a-z]+)$/.exec(answerVariants(alternative)[0] ?? "");
  if (!match || f.negative) return [];
  const [, article, noun] = match as unknown as [string, string | undefined, string];
  // Steht die Bedeutung schon in der Mehrzahl („verses“, „children“), wird nicht noch einmal gebeugt.
  if (UNCOUNTABLE.has(noun) || /[^su]s$/.test(noun) || (Object.values(NOUNS).includes(noun) && !Object.hasOwn(NOUNS, noun))) return [];
  if (f.kind === "indefinite") return article && article !== "the" ? [`${article} ${noun}`] : [];
  if (f.kind !== "plural") return [];
  // Auf ‑o, ‑f, ‑is und ‑man gibt es zu viele Ausnahmen: nur aus der Liste.
  const known = Object.hasOwn(NOUNS, noun) ? NOUNS[noun]! : null;
  if (!known && /(o|f|fe|is|man|us)$/.test(noun)) return [];
  const plural = known ?? third(noun === "have" ? "" : noun);
  return [plural, `the ${plural}`];
}

function adjectiveForms(alternative: string, f: Feature): string[] {
  const word = answerVariants(alternative)[0] ?? "";
  // „easier“ ist schon gesteigert, „extremely“ ein Adverb.
  if (!/^[a-z]{2,}$/.test(word) || /(ier|[a-z]{4}ely)$/.test(word)) return [];
  if (f.kind === "present") return f.negative ? [`not ${word}`, `is not ${word}`, `it is not ${word}`] : [];
  if (f.kind === "past") return f.negative ? [`was not ${word}`, `wasn't ${word}`] : [`was ${word}`, `it was ${word}`];
  const i = f.kind === "comparative" ? 0 : f.kind === "superlative" ? 1 : null;
  if (i === null) return [];
  const the = (s: string) => (i ? [`the ${s}`, s] : [s]);
  if (Object.hasOwn(COMPARE, word)) return the(COMPARE[word]![i]);
  const more = `${i ? "most" : "more"} ${word}`;
  const short = (syllables(word) === 1 && !/(ed|ing)$/.test(word) && !/^(fun|real|wrong|right|like)$/.test(word)) || (syllables(word) === 2 && word.endsWith("y"));
  if (!short) return the(more);
  const stem = /[^aeiou]y$/.test(word) ? `${word.slice(0, -1)}i` : word.endsWith("e") ? word.slice(0, -1) : doubles(word) ? `${word}${word.at(-1)}` : word;
  return [...the(`${stem}${i ? "est" : "er"}`), ...the(more)];
}

export function englishGloss(gloss: string, f: Feature): string[] {
  return splitAnswers(gloss).flatMap((alternative) =>
    f.pos === "noun" ? nounForms(alternative, f) : f.pos === "adjective" ? adjectiveForms(alternative, f) : verbForms(alternative, f),
  );
}
