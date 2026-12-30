import type { FormTag } from "../grammar.js";
import { msg } from "../i18n.js";
import { lemmaKey } from "../keys.js";
import type { GrammarCatalog, GrammarSlot } from "./types.js";
import { collector, PERSONS, slot } from "./util.js";

/**
 * Deutsch: schwache Beugung regelmäßig, starke und Hilfsverben aus einer Liste, trennbare Vorsilben (abgefahren,
 * abzufahren), Kasus- und Pluralendungen, Steigerung. Wortschlüssel sind klein geschrieben.
 */

const persons = (prefix: string, tags: FormTag[], label: string, hint: string, stage: number, cefr: "A1" | "A2" | "B1" | "B2", learn = true) =>
  PERSONS.map(([id, personTags, who]) => slot(`${prefix}.${id}`, "verb", stage, cefr, [...tags, ...personTags], `${label}, ${who}`, hint, learn));

const SLOTS: GrammarSlot[] = [
  ...persons("present", ["present"], msg("Präsens"), msg("Stamm + e, st, t, en, t, en."), 1, "A1"),
  slot("plural", "noun", 1, "A1", ["plural"], msg("Plural"), msg("Je nach Wort e, er, n, en, s, oft mit Umlaut.")),
  slot("imperative.2s", "verb", 2, "A1", ["imperative", "second-person", "singular"], msg("Imperativ, du"), msg("Stamm ohne du (Komm!, Gib!).")),
  slot("imperative.2p", "verb", 3, "A2", ["imperative", "second-person", "plural"], msg("Imperativ, ihr"), msg("Wie die ihr-Form ohne ihr.")),
  slot("accusative", "noun", 2, "A1", ["accusative"], msg("Akkusativ"), msg("Wen oder was? (den Mann)")),
  slot("dative", "noun", 3, "A2", ["dative"], msg("Dativ"), msg("Wem? Plural meist mit n.")),
  slot("genitive", "noun", 6, "B1", ["genitive"], msg("Genitiv"), msg("Wessen? (des Mannes, des Autos)")),
  slot("participle", "verb", 4, "A2", ["participle", "past"], msg("Partizip II"), msg("ge…t oder ge…en, für das Perfekt.")),
  slot("comparative", "adjective", 4, "A2", ["comparative"], msg("Komparativ"), msg("Adjektiv + er, oft mit Umlaut.")),
  slot("superlative", "adjective", 4, "A2", ["superlative"], msg("Superlativ"), msg("am …sten.")),
  ...persons("past", ["past"], msg("Präteritum"), msg("Schwach Stamm + te, stark mit Vokalwechsel."), 5, "A2"),
  slot("infinitive", "verb", 6, "B1", ["infinitive"], msg("zu-Infinitiv"), msg("Bei trennbaren Verben steht zu in der Mitte (abzufahren)."), false),
  slot("subjunctive1.3s", "verb", 9, "B2", ["present", "subjunctive", "third-person", "singular"], msg("Konjunktiv I, er/sie"), msg("Indirekte Rede: er sei, er habe, er komme.")),
  slot("subjunctive2.3s", "verb", 7, "B1", ["past", "subjunctive", "third-person", "singular"], msg("Konjunktiv II, er/sie"), msg("Wunsch und Höflichkeit: wäre, hätte, käme.")),
  slot("subjunctive2.1s", "verb", 7, "B1", ["past", "subjunctive", "first-person", "singular"], msg("Konjunktiv II, ich"), msg("ich wäre, ich hätte, ich könnte.")),
];

/** Starke und unregelmäßige Verben: Infinitiv, Präsens du/er-Stamm (- = regelmäßig), Präteritumstamm, Partizip, Konjunktiv-II-Stamm. Sprachdaten: i18n-ok */
const STRONG = `sein - war gewesen wär,haben ha hatte gehabt hätte,werden wir wurde geworden würd,können kann konnte gekonnt könnte,
müssen muss musste gemusst müsste,dürfen darf durfte gedurft dürfte,sollen soll sollte gesollt sollte,wollen will wollte gewollt wollte,
mögen mag mochte gemocht möchte,wissen weiß wusste gewusst wüsste,gehen - ging gegangen ging,stehen - stand gestanden stünd,
kommen - kam gekommen käm,nehmen nimm nahm genommen nähm,geben gib gab gegeben gäb,sehen sieh sah gesehen säh,essen iss aß gegessen äß,
lesen lies las gelesen läs,fahren fähr fuhr gefahren führ,laufen läuf lief gelaufen lief,lassen läss ließ gelassen ließ,
schlafen schläf schlief geschlafen schlief,tragen träg trug getragen trüg,fallen fäll fiel gefallen fiel,halten häl hielt gehalten hielt,
sprechen sprich sprach gesprochen spräch,treffen triff traf getroffen träf,helfen hilf half geholfen hülf,werfen wirf warf geworfen würf,
sterben stirb starb gestorben stürb,brechen brich brach gebrochen bräch,stehlen stiehl stahl gestohlen stähl,
finden - fand gefunden fänd,binden - band gebunden bänd,trinken - trank getrunken tränk,singen - sang gesungen säng,
springen - sprang gesprungen spräng,sinken - sank gesunken sänk,schwimmen - schwamm geschwommen schwämm,beginnen - begann begonnen begänn,
gewinnen - gewann gewonnen gewänn,bleiben - blieb geblieben blieb,schreiben - schrieb geschrieben schrieb,steigen - stieg gestiegen stieg,
scheinen - schien geschienen schien,schweigen - schwieg geschwiegen schwieg,treiben - trieb getrieben trieb,leihen - lieh geliehen lieh,
reiten - ritt geritten ritt,schneiden - schnitt geschnitten schnitt,greifen - griff gegriffen griff,pfeifen - pfiff gepfiffen pfiff,
leiden - litt gelitten litt,fliegen - flog geflogen flög,ziehen - zog gezogen zög,schließen - schloss geschlossen schlöss,
verlieren - verlor verloren verlör,bieten - bot geboten böt,frieren - fror gefroren frör,rufen - rief gerufen rief,
heißen - hieß geheißen hieß,hängen - hing gehangen hing,liegen - lag gelegen läg,sitzen - saß gesessen säß,bitten - bat gebeten bät,
tun - tat getan tät,bringen - brachte gebracht brächte,denken - dachte gedacht dächte,kennen - kannte gekannt kennte,
nennen - nannte genannt nennte,rennen - rannte gerannt rennte,brennen - brannte gebrannt brennte,vergessen vergiss vergaß vergessen vergäß,
empfehlen empfiehl empfahl empfohlen empföhl,wachsen wächs wuchs gewachsen wüchs,waschen wäsch wusch gewaschen wüsch,
schlagen schläg schlug geschlagen schlüg,fangen fäng fing gefangen fing,laden läd lud geladen lüd,stoßen stöß stieß gestoßen stieß`
  .split(",")
  .map((v) => v.trim().split(" ") as [string, string, string, string, string]);

/** Formen von sein/haben/werden, die keiner Endungsregel folgen. */
const SPECIAL: Record<string, [string, FormTag[]][]> = Object.fromEntries(
  (
    [
      ["sein", ["present"], "bin bist ist sind seid sind"], ["sein", ["present", "subjunctive"], "sei seist sei seien seiet seien"], // i18n-ok
      ["haben", ["present"], "habe hast hat haben habt haben"], ["werden", ["present"], "werde wirst wird werden werdet werden"], // i18n-ok
    ] as [string, FormTag[], string][]
  )
    .flatMap(([inf, tags, forms]) => forms.split(" ").map((form, i) => ({ form, inf, tags: [...tags, ...PERSONS[i]![1]] })))
    .reduce<Map<string, [string, FormTag[]][]>>((map, { form, inf, tags }) => map.set(form, [...(map.get(form) ?? []), [inf, tags]]), new Map()),
);

const PREFIXES = "zusammen zurück gegenüber entgegen weiter hinaus herein heraus hinein vorbei statt fest fort teil nach durch über unter auf aus bei ein mit vor weg her hin los ab an um zu".split(" "); // i18n-ok
const P = (i: number) => PERSONS[i]![1];
type Add = ReturnType<typeof collector>["add"];
type Verb = { inf: string; tags: FormTag[]; cost: number };

const infinitives = (stem: string): string[] => (/(el|er)$/.test(stem) ? [`${stem}n`, `${stem}en`] : [`${stem}en`, `${stem}n`]);

/** Alle Verbdeutungen eines Worts ohne Vorsilbe. */
function verbs(key: string): Verb[] {
  const out: Verb[] = [];
  const add = (inf: string, tags: FormTag[], cost: number) => out.push({ inf, tags, cost });
  for (const [inf, tags] of SPECIAL[key] ?? []) add(inf, tags, 1.5);

  for (const [inf, presentStem, past, participle, subj] of STRONG) {
    if (key === participle) add(inf, ["participle", "past"], 1.5);
    if (presentStem !== "-" && presentStem.length > 1) {
      if (key === `${presentStem}st` || (/[sßz]$/.test(presentStem) && key === `${presentStem}t`)) add(inf, ["present", ...P(1)], 1.6);
      if (key === `${presentStem}t` || (presentStem.endsWith("ll") && key === presentStem) || (inf === "halten" && key === "hält")) add(inf, ["present", ...P(2)], 1.6); // i18n-ok
      if (key === presentStem) {
        if (/^(kann|muss|darf|soll|will|mag|weiß)$/.test(key)) {
          add(inf, ["present", ...P(0)], 1.55);
          add(inf, ["present", ...P(2)], 1.55);
        } else add(inf, ["imperative", ...P(1)], 1.7);
      }
    }
    // Präteritum und Konjunktiv II; Stämme auf -te nehmen die schwachen Endungen.
    for (const [stem, mood, cost] of [[past, [], 1.55], [subj, ["subjunctive"], 1.65]] as [string, FormTag[], number][]) {
      if (mood.length && stem === past) continue;
      const weak = stem.endsWith("te");
      const ends = weak ? ["", "st", "", "n", "t", "n"] : mood.length ? ["e", "est", "e", "en", "et", "en"] : ["", "st", "", "en", "t", "en"];
      ends.forEach((e, i) => key === stem + e && add(inf, ["past", ...mood, ...P(i)], cost + (i === 2 || i === 5 ? 0 : 0.02)));
    }
  }

  // Schwache Verben.
  const person = (ending: string, tags: FormTag[], cost: number) => {
    if (!key.endsWith(ending) || key.length <= ending.length + 1) return;
    for (const inf of infinitives(key.slice(0, key.length - ending.length))) if (inf !== key) add(inf, tags, cost);
  };
  person("e", ["present", ...P(0)], 2.3);
  person("st", ["present", ...P(1)], 2.3);
  person("t", ["present", ...P(2)], 2.3);
  person("e", ["present", "subjunctive", ...P(2)], 2.7);
  person("est", ["present", "subjunctive", ...P(1)], 2.6);
  person("e", ["imperative", ...P(1)], 2.8);
  person("t", ["imperative", ...P(4)], 2.6);
  for (const [ending, i] of [["te", 2], ["te", 0], ["test", 1], ["ten", 5], ["ten", 3], ["tet", 4]] as const) {
    person(ending, ["past", ...P(i)], 2.2 + (i === 2 || i === 5 ? 0 : 0.05));
    person(`e${ending}`, ["past", ...P(i)], 2.15);
  }
  const weakParticiple = /^ge(.+?)e?t$/.exec(key);
  if (weakParticiple) for (const inf of infinitives(weakParticiple[1]!)) add(inf, ["participle", "past"], 2.1);
  // Ohne ge-: -ieren und untrennbare Vorsilben.
  const bare = /^((?:be|er|ver|zer|ent|emp|miss).+|.+ier)t$/.exec(key);
  if (bare) for (const inf of infinitives(bare[1]!)) add(inf, ["participle", "past"], 2.25);
  return out;
}

const UMLAUT: Record<string, string> = { ä: "a", ö: "o", ü: "u" };
/** Letzten Umlaut auflösen (Häuser → Haus, größer → groß). */
const unumlaut = (s: string) => s.replace(/[äöü](?=[^äöü]*$)/, (c) => UMLAUT[c]!);

function nominals(add: Add, key: string) {
  const forms = (stem: string, tags: FormTag[], cost: number, pos: "noun" | "adjective") => {
    if (stem.length < 2) return;
    add(stem, tags, [], cost, pos);
    if (/[äöü]/.test(stem)) add(unumlaut(stem), tags, [], cost + 0.2, pos);
  };
  const cut = (e: string) => (key.endsWith(e) && key.length > e.length + 1 ? key.slice(0, -e.length) : null);
  let stem: string | null;
  for (const e of ["e", "en", "er", "n", "s", "nen"]) if ((stem = cut(e))) forms(e === "nen" && !stem.endsWith("in") ? "" : stem, ["plural"], 2.4 + (e === "s" ? 0.1 : 0), "noun");
  if (/[äöü]/.test(key)) add(unumlaut(key), ["plural"], [], 2.8, "noun");
  for (const e of ["es", "s"]) if ((stem = cut(e))) add(stem, ["genitive"], [], 2.45 + (e === "s" ? 0 : 0.05), "noun");
  // Dativ Plural (Häusern, Kindern) und Dativ Singular (dem Manne).
  if ((stem = cut("n"))) for (const e of ["er", "e"]) if (stem.endsWith(e)) forms(stem.slice(0, -e.length), ["dative", "plural"], 2.5, "noun");
  if ((stem = cut("e"))) add(stem, ["dative"], [], 3, "noun");

  // Adjektivendungen und Steigerung.
  const endings = ["e", "en", "er", "es", "em", ""];
  for (const e of endings) {
    const base = e ? cut(e) : key;
    if (!base) continue;
    if (e) add(base, [], ["gebeugt"], 2.6, "adjective");
    for (const [suffix, tag] of [["er", "comparative"], ["st", "superlative"], ["est", "superlative"]] as const) {
      if (!base.endsWith(suffix) || base.length <= suffix.length + 1) continue;
      if (tag === "superlative" && !e) continue;
      forms(base.slice(0, -suffix.length), [tag], 2.7 + (e ? 0.1 : 0), "adjective");
    }
  }
}

function analyze(word: string) {
  const key = lemmaKey(word);
  const { add, done } = collector(word);
  for (const v of verbs(key)) add(v.inf, v.tags, [], v.cost, "verb");

  // Trennbare Vorsilben: abgefahren, abzufahren, (dass er) abfährt.
  for (const prefix of PREFIXES) {
    if (!key.startsWith(prefix) || key.length <= prefix.length + 2) continue;
    const rest = key.slice(prefix.length);
    if (rest.startsWith("zu") && rest.endsWith("n")) add(prefix + rest.slice(2), ["infinitive"], ["mit zu"], 2, "verb"); // i18n-ok
    for (const v of verbs(rest)) {
      // Am zusammengeschriebenen Verb stehen nur Partizip und Nebensatzformen, kein Imperativ.
      if (!v.tags.includes("imperative")) add(prefix + v.inf, v.tags, [], v.cost + 0.1, "verb");
    }
  }
  nominals(add, key);
  return done();
}

export const de: GrammarCatalog = { lang: "de", slots: SLOTS, analyze };
