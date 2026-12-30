import type { FormTag } from "../grammar.js";
import { msg } from "../i18n.js";
import { lemmaKey } from "../keys.js";
import type { GrammarCatalog, GrammarSlot } from "./types.js";
import { collector, slot } from "./util.js";

/**
 * Japanisch: eine Beugungstabelle je Klasse (JMdict v1, v5k …, vs-i, vk, adj-i) für beide Richtungen – Formen bilden
 * und auf die Wörterbuchform zurückführen. Verkettungen (食べられなかった) entstehen durch wiederholtes Zurückführen.
 */

const SLOTS: GrammarSlot[] = [
  slot("masu", "verb", 1, "A1", ["present", "polite"], msg("höflich (ます)"), msg("Verbstamm + ます (食べます).")),
  slot("masen", "verb", 2, "A1", ["present", "polite", "negative"], msg("höflich verneint (ません)"), msg("Verbstamm + ません.")),
  slot("mashita", "verb", 2, "A1", ["past", "polite"], msg("höflich Vergangenheit (ました)"), msg("Verbstamm + ました.")),
  slot("masendeshita", "verb", 3, "A1", ["past", "polite", "negative"], msg("höflich Vergangenheit verneint"), msg("Verbstamm + ませんでした.")),
  slot("te", "verb", 3, "A1", ["conjunctive"], msg("て-Form"), msg("Verbindet Sätze und Bitten: 食べて, 飲んで, 行って.")),
  slot("ta", "verb", 4, "A1", ["past"], msg("schlicht Vergangenheit (た)"), msg("Wie die て-Form, mit た/だ.")),
  slot("nai", "verb", 4, "A1", ["present", "negative"], msg("schlicht verneint (ない)"), msg("a-Stamm + ない.")),
  slot("nakatta", "verb", 5, "A2", ["past", "negative"], msg("schlicht Vergangenheit verneint"), msg("a-Stamm + なかった.")),
  slot("teiru", "verb", 5, "A2", ["conjunctive", "progressive"], msg("Verlaufsform (ている)"), msg("て-Form + いる: gerade oder Zustand.")),
  slot("tai", "verb", 6, "A2", ["desiderative"], msg("Wunsch (たい)"), msg("Verbstamm + たい: ich möchte …")),
  slot("potential", "verb", 6, "A2", ["potential"], msg("Potential (können)"), msg("e-Stamm + る, bei Ichidan + られる.")),
  slot("volitional", "verb", 7, "A2", ["volitional"], msg("Volitional (lass uns)"), msg("o-Stamm + う, bei Ichidan + よう.")),
  slot("mashou", "verb", 7, "A2", ["volitional", "polite"], msg("höflicher Vorschlag (ましょう)"), msg("Verbstamm + ましょう.")),
  slot("imperative", "verb", 8, "B1", ["imperative"], msg("Imperativ"), msg("e-Stamm, bei Ichidan ろ.")),
  slot("ba", "verb", 8, "B1", ["provisional"], msg("Bedingung (ば)"), msg("e-Stamm + ば.")),
  slot("tara", "verb", 8, "A2", ["conditional"], msg("Bedingung (たら)"), msg("た-Form + ら.")),
  slot("passive", "verb", 9, "B1", ["passive"], msg("Passiv"), msg("a-Stamm + れる, bei Ichidan + られる.")),
  slot("causative", "verb", 9, "B1", ["causative"], msg("Kausativ (lassen)"), msg("a-Stamm + せる, bei Ichidan + させる.")),
  slot("nakute", "verb", 9, "B1", ["conjunctive", "negative"], msg("verneinte て-Form (なくて)"), msg("a-Stamm + なくて."), false),
  slot("adj.negative", "adjective", 3, "A1", ["present", "negative"], msg("verneint (くない)"), msg("い durch くない ersetzen (高くない).")),
  slot("adj.past", "adjective", 3, "A1", ["past"], msg("Vergangenheit (かった)"), msg("い durch かった ersetzen.")),
  slot("adj.past.negative", "adjective", 4, "A2", ["past", "negative"], msg("Vergangenheit verneint"), msg("くなかった.")),
  slot("adj.te", "adjective", 4, "A2", ["conjunctive"], msg("て-Form (くて)"), msg("Verbindet Eigenschaften: 安くて.")),
  slot("adj.ba", "adjective", 8, "B1", ["provisional"], msg("Bedingung (ければ)"), msg("い durch ければ ersetzen.")),
];

type Row = { dict: string; a: string; i: string; e: string; o: string; te: string; ta: string; imp: string; ba: string; vol: string; potential: string | null; passive: string; causative: string };

const godan = (dict: string, a: string, i: string, e: string, o: string, te: string, ta: string): Row => ({
  dict, a, i, e, o, te, ta, imp: e, ba: `${e}ば`, vol: `${o}う`, potential: `${e}る`, passive: `${a}れる`, causative: `${a}せる`,
});

const GODAN: Record<string, Row> = {
  v5u: godan("う", "わ", "い", "え", "お", "って", "った"),
  v5k: godan("く", "か", "き", "け", "こ", "いて", "いた"),
  v5g: godan("ぐ", "が", "ぎ", "げ", "ご", "いで", "いだ"),
  v5s: godan("す", "さ", "し", "せ", "そ", "して", "した"),
  v5t: godan("つ", "た", "ち", "て", "と", "って", "った"),
  v5n: godan("ぬ", "な", "に", "ね", "の", "んで", "んだ"),
  v5b: godan("ぶ", "ば", "び", "べ", "ぼ", "んで", "んだ"),
  v5m: godan("む", "ま", "み", "め", "も", "んで", "んだ"),
  v5r: godan("る", "ら", "り", "れ", "ろ", "って", "った"),
  "v5k-s": godan("く", "か", "き", "け", "こ", "って", "った"),
};
const V1: Row = { dict: "る", a: "", i: "", e: "", o: "", te: "て", ta: "た", imp: "ろ", ba: "れば", vol: "よう", potential: "られる", passive: "られる", causative: "させる" };
const SURU: Row = { dict: "する", a: "し", i: "し", e: "すれ", o: "し", te: "して", ta: "した", imp: "しろ", ba: "すれば", vol: "しよう", potential: "できる", passive: "される", causative: "させる" };
/** 来る: in Kana wechselt der Stammvokal (こ/き/く), in Kanji bleibt 来 stehen. */
const KURU: Row = { dict: "くる", a: "こ", i: "き", e: "くれ", o: "こ", te: "きて", ta: "きた", imp: "こい", ba: "くれば", vol: "こよう", potential: "こられる", passive: "こられる", causative: "こさせる" };
const KURU_KANJI: Row = { dict: "来る", a: "来", i: "来", e: "来れ", o: "来", te: "来て", ta: "来た", imp: "来い", ba: "来れば", vol: "来よう", potential: "来られる", passive: "来られる", causative: "来させる" };

type Suffix = [suffix: string, tags: FormTag[], form?: "v1" | "adj"];

function verbSuffixes(r: Row): Suffix[] {
  const out: Suffix[] = [
    [`${r.i}ます`, ["present", "polite"]],
    [`${r.i}ません`, ["present", "polite", "negative"]],
    [`${r.i}ました`, ["past", "polite"]],
    [`${r.i}ませんでした`, ["past", "polite", "negative"]],
    [`${r.i}ましょう`, ["volitional", "polite"]],
    [`${r.a}ない`, ["present", "negative"]],
    [`${r.a}なかった`, ["past", "negative"]],
    [`${r.a}なくて`, ["conjunctive", "negative"]],
    [r.te, ["conjunctive"]],
    [r.ta, ["past"]],
    [`${r.ta}ら`, ["conditional"]],
    [r.ba, ["provisional"]],
    [r.imp, ["imperative"]],
    [r.vol, ["volitional"]],
    [`${r.i}たい`, ["desiderative"], "adj"],
    [`${r.te}いる`, ["conjunctive", "progressive"], "v1"],
    [`${r.te}る`, ["conjunctive", "progressive", "informal"], "v1"],
    [r.passive, ["passive"], "v1"],
    [r.causative, ["causative"], "v1"],
  ];
  if (r.potential) out.push([r.potential, ["potential"], "v1"]);
  return out.filter(([s]) => s.length > 0);
}

const ADJ: Suffix[] = [
  ["くない", ["present", "negative"]],
  ["くなかった", ["past", "negative"]],
  ["かった", ["past"]],
  ["くて", ["conjunctive"]],
  ["ければ", ["provisional"]],
  ["かったら", ["conditional"]],
];

/** Alle Endungen mit der Endung der Wörterbuchform, die sie ersetzen. */
const RULES: { suffix: string; dict: string; tags: FormTag[]; pos: "verb" | "adjective"; suru?: boolean }[] = [
  ...[...Object.values(GODAN), V1, KURU, KURU_KANJI].flatMap((r) => verbSuffixes(r).map(([suffix, tags]) => ({ suffix, dict: r.dict, tags, pos: "verb" as const }))),
  ...verbSuffixes(SURU).map(([suffix, tags]) => ({ suffix, dict: "する", tags, pos: "verb" as const, suru: true })),
  ...ADJ.map(([suffix, tags]) => ({ suffix, dict: "い", tags, pos: "adjective" as const })),
];

const NOTE_ORDER: FormTag[] = ["causative", "passive", "potential", "progressive", "desiderative"];

function analyze(word: string) {
  const { add, done } = collector(word);
  const walk = (key: string, tags: FormTag[], depth: number) => {
    for (const r of RULES) {
      if (!key.endsWith(r.suffix)) continue;
      const stem = key.slice(0, -r.suffix.length);
      const lemma = stem + r.dict;
      // Ein leerer Stamm ist nur bei する/くる möglich; das Ergebnis muss sich vom Ausgang unterscheiden.
      if ((!stem && r.dict !== "する" && r.dict !== "くる" && r.dict !== "来る") || lemma === key) continue;
      // Ableitungen (Potential, Passiv …) sind selbst wieder gebeugt: nur die innere Form zählt dann neu.
      const inner = tags.filter((t) => NOTE_ORDER.includes(t) || !r.tags.some((x) => NOTE_ORDER.includes(x)));
      const all = [...new Set([...r.tags, ...inner])];
      const cost = 2 + depth * 0.6 + (r.suffix.length === 1 ? 0.8 : 0) - Math.min(r.suffix.length, 6) * 0.02;
      add(lemma, all, [], cost, r.pos);
      // 勉強します: das Wörterbuch führt das Nomen (vs).
      if (r.suru && stem) add(stem, all, [], cost + 0.3, "noun");
      if (depth < 2) walk(lemma, all, depth + 1);
    }
  };
  const key = lemmaKey(word);
  walk(key, [], 0);
  if (/^(よくな|よかっ|よくて|よけれ)/.test(key)) walk(key.replace(/^よ/, "い"), [], 0);
  // です/だ am Ende: Nomen oder Adjektiv mit „sein“.
  const copula = /^(.+?)(です|でした|だった|じゃない|ではない|だ)$/.exec(key);
  if (copula) add(copula[1]!, [], ["sein"], 3.5);
  return done();
}

function rowFor(lemma: string, inflection: string): { row: Row; stem: string } | null {
  if (inflection === "vk") {
    const row = lemma.endsWith("来る") ? KURU_KANJI : KURU;
    return lemma.endsWith(row.dict) ? { row, stem: lemma.slice(0, -row.dict.length) } : null;
  }
  if (inflection === "vs-i" || inflection === "vs-s" || inflection === "vs") {
    return { row: SURU, stem: lemma.endsWith("する") ? lemma.slice(0, -2) : lemma };
  }
  const row = inflection === "v1" || inflection === "v1-s" ? V1 : (GODAN[inflection] ?? GODAN[inflection.slice(0, 3)]);
  return row && lemma.endsWith(row.dict) ? { row, stem: lemma.slice(0, -row.dict.length) } : null;
}

function generate(lemma: string, info: { pos: string | null; reading: string | null; inflection: string | null }) {
  const cls = info.inflection;
  if (!cls) return [];
  const build = (word: string): { form: string; tags: FormTag[] }[] => {
    if (cls === "adj-i" || cls === "adj-ix") {
      const stem = cls === "adj-ix" && word.endsWith("いい") ? `${word.slice(0, -2)}よ` : word.slice(0, -1);
      return word.endsWith("い") ? ADJ.map(([s, tags]) => ({ form: stem + s, tags })) : [];
    }
    const found = rowFor(word, cls);
    if (!found) return [];
    return verbSuffixes(found.row)
      .filter(([, tags]) => !tags.includes("informal"))
      .map(([s, tags]) => ({ form: found.stem + s, tags }));
  };
  const forms = build(lemma);
  const readings = info.reading ? build(info.reading) : [];
  return forms.map((f, i) => ({ form: f.form, reading: readings.length === forms.length ? readings[i]!.form : null, tags: f.tags }));
}

export const ja: GrammarCatalog = { lang: "ja", slots: SLOTS, analyze, generate };
