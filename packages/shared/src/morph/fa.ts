import type { FormTag } from "../grammar.js";
import { msg } from "../i18n.js";
import { lemmaKey } from "../keys.js";
import { persianVerbForms } from "./faVerbs.js";
import type { GrammarCatalog, GrammarSlot } from "./types.js";
import { collector, PERSONS, slot } from "./util.js";

/**
 * Persisch. Die Regeln arbeiten auf Wortschlüsseln (ohne Halbabstand und Vokalzeichen). Verben führen auf den Infinitiv
 * (Vergangenheitsstamm + ن), Nomen auf das Wort ohne angehängte Teile. Kosten bis 1: die Form ist so deutlich, dass sie
 * auch ein gleich geschriebenes eigenes Wort schlägt (کرد → کردن, nicht „Kurde“); ab 2 nur, wenn es kein solches gibt.
 */

const persons = (prefix: string, tags: FormTag[], label: string, hint: string, stage: number, cefr: "A1" | "A2" | "B1" | "B2", ids = PERSONS.map((p) => p[0])) =>
  PERSONS.filter((p) => ids.includes(p[0])).map(([id, personTags, who]) => slot(`${prefix}.${id}`, "verb", stage, cefr, [...tags, ...personTags], `${label}, ${who}`, hint));

const SLOTS: GrammarSlot[] = [
  ...persons("present", ["present"], msg("Präsens"), msg("می + Präsensstamm + Personalendung (می‌روم)."), 1, "A1", ["1s", "3s"]),
  ...persons("present", ["present"], msg("Präsens"), msg("می + Präsensstamm + Personalendung (م، ی، د، یم، ید، ند)."), 2, "A1", ["2s", "1p", "2p", "3p"]),
  slot("plural", "noun", 2, "A1", ["plural"], msg("Plural"), msg("Nomen + ها (bei Personen auch ان).")),
  slot("ezafe", "noun", 2, "A1", ["ezafe"], msg("Ezafe"), msg("Verbindet Nomen mit Beiwort oder Besitzer: -e, nach Vokal ی.")),
  ...persons("past", ["past"], msg("Präteritum"), msg("Vergangenheitsstamm (Infinitiv ohne ن) + Endung; er/sie ohne Endung."), 3, "A1"),
  slot("indefinite", "noun", 3, "A2", ["indefinite"], msg("unbestimmt (ein …)"), msg("Nomen + ی (nach ه: ‌ای).")),
  slot("possessive", "noun", 3, "A2", ["possessive"], msg("mit Besitzer (mein, dein …)"), msg("Endungen م، ت، ش، مان، تان، شان am Nomen.")),
  slot("comparative", "adjective", 3, "A2", ["comparative"], msg("Komparativ"), msg("Adjektiv + تر.")),
  slot("superlative", "adjective", 3, "A2", ["superlative"], msg("Superlativ"), msg("Adjektiv + ترین, steht vor dem Nomen.")),
  ...persons("present.neg", ["present", "negative"], msg("Präsens verneint"), msg("نمی + Präsensstamm + Endung."), 4, "A1"),
  ...persons("past.neg", ["past", "negative"], msg("Präteritum verneint"), msg("نـ + Vergangenheitsstamm + Endung."), 4, "A2"),
  ...persons("imperative", ["imperative"], msg("Imperativ"), msg("بـ + Präsensstamm; Mehrzahl mit ید."), 5, "A2", ["2s", "2p"]),
  ...persons("imperative.neg", ["imperative", "negative"], msg("Imperativ verneint"), msg("نـ + Präsensstamm; Mehrzahl mit ید."), 5, "A2", ["2s", "2p"]),
  ...persons("subjunctive", ["present", "subjunctive"], msg("Konjunktiv"), msg("بـ + Präsensstamm + Endung, nach Wollen, Können, Müssen."), 6, "A2"),
  ...persons("subjunctive.neg", ["present", "subjunctive", "negative"], msg("Konjunktiv verneint"), msg("نـ + Präsensstamm + Endung."), 6, "B1"),
  slot("participle", "verb", 7, "A2", ["participle", "past"], msg("Partizip Perfekt"), msg("Vergangenheitsstamm + ه.")),
  ...persons("perfect", ["perfect"], msg("Perfekt"), msg("Partizip + ام، ای، است، ایم، اید، اند."), 7, "A2"),
  ...persons("imperfect", ["imperfect"], msg("Imperfekt"), msg("می + Vergangenheitsstamm + Endung: dauernd oder gewohnt."), 8, "B1"),
  ...persons("imperfect.neg", ["imperfect", "negative"], msg("Imperfekt verneint"), msg("نمی + Vergangenheitsstamm + Endung."), 8, "B1"),
  ...persons("pluperfect", ["pluperfect"], msg("Plusquamperfekt"), msg("Partizip + بودم، بودی، بود …"), 9, "B1"),
  ...persons("future", ["future"], msg("Futur"), msg("خواهم، خواهی … + Vergangenheitsstamm."), 9, "B1"),
  slot("infinitive.neg", "verb", 9, "B1", ["infinitive", "negative"], msg("Infinitiv verneint"), msg("نـ + Infinitiv."), false),
  slot("object", "noun", 9, "A2", ["object"], msg("angehängtes را"), msg("Das Objektzeichen را (gesprochen رو، و) direkt am Wort."), false),
];

/** Präsensstämme häufiger Verben (auch umgangssprachliche Kurzstämme) → Infinitiv. */
const STEMS: Record<string, string[]> = {
  کن: ["کردن", "کندن"], شو: ["شدن"], رو: ["رفتن"], گو: ["گفتن"], بین: ["دیدن"], ده: ["دادن"], گیر: ["گرفتن"], آ: ["آمدن"],
  آور: ["آوردن"], آر: ["آوردن"], خواه: ["خواستن"], دان: ["دانستن"], توان: ["توانستن"], باش: ["بودن"], افت: ["افتادن"],
  زن: ["زدن"], نویس: ["نوشتن"], ایست: ["ایستادن"], نشین: ["نشستن"], گذار: ["گذاشتن"], گزار: ["گزاردن"], دار: ["داشتن"],
  ساز: ["ساختن"], انداز: ["انداختن"], شناس: ["شناختن"], بر: ["بردن"], مان: ["ماندن"], آموز: ["آموختن"], فروش: ["فروختن"],
  پز: ["پختن"], ریز: ["ریختن"], بند: ["بستن"], شکن: ["شکستن"], شوی: ["شستن"], شور: ["شستن"], خیز: ["خاستن"],
  آویز: ["آویختن"], اندوز: ["اندوختن"], باز: ["باختن"], گرد: ["گشتن"], پرداز: ["پرداختن"], سوز: ["سوختن"], دوز: ["دوختن"],
  میر: ["مردن"], کار: ["کاشتن"], گسل: ["گسستن"], خواب: ["خوابیدن"], پیوند: ["پیوستن"], روب: ["رفتن"],
};
/** Kurzstämme der Umgangssprache: nur nach می، بـ oder نـ. */
const SPOKEN: Record<string, string[]> = {
  ر: ["رفتن"], گ: ["گفتن"], د: ["دادن"], ش: ["شدن"], تون: ["توانستن"], دون: ["دانستن"], خوا: ["خواستن"], خون: ["خواندن"],
  ذار: ["گذاشتن"], زار: ["گذاشتن"], شین: ["نشستن"], ار: ["آوردن"], مون: ["ماندن"], شون: ["نشاندن"], نداز: ["انداختن"],
};
/** Hilfs- und Funktionsverben: auch ohne Vorsilbe so häufig, dass sie ein gleich geschriebenes Wort schlagen (کند → کردن). */
const LIGHT = new Set(["کن", "شو", "باش"]);
/** Gleich geschriebene Wörter, die häufiger das Nomen sind als die Verbform. */
export const NOUN_FIRST: ReadonlySet<string> = new Set(["مرد", "خرید"]);

const ZWNJ = "‌";

type Ending = [suffix: string, tags: FormTag[]];
const P = (i: number) => PERSONS[i]![1];
const SPOKEN_TAGS = (i: number): FormTag[] => [...P(i), "informal"];

const PRESENT: Ending[] = [["م", P(0)], ["ی", P(1)], ["د", P(2)], ["یم", P(3)], ["ید", P(4)], ["ند", P(5)], ["ه", SPOKEN_TAGS(2)], ["ین", SPOKEN_TAGS(4)], ["ن", SPOKEN_TAGS(5)]];
const PAST: Ending[] = [["", P(2)], ["م", P(0)], ["ی", P(1)], ["یم", P(3)], ["ید", P(4)], ["ند", P(5)], ["ین", SPOKEN_TAGS(4)], ["ن", SPOKEN_TAGS(5)]];
const PERFECT: Ending[] = [["ام", P(0)], ["ای", P(1)], ["است", P(2)], ["ایم", P(3)], ["اید", P(4)], ["اند", P(5)], ["م", SPOKEN_TAGS(0)], ["ن", SPOKEN_TAGS(5)], ["ین", SPOKEN_TAGS(4)]];

/** Formen von „sein“, die sich nicht aus den Stämmen ergeben. */
const BE: [form: string, tags: FormTag[]][] = [
  ["است", ["present", ...P(2)]],
  ["نیست", ["present", ...P(2), "negative"]],
  ...(["م", "ی", "", "یم", "ید", "ند"] as const).flatMap((e, i): [string, FormTag[]][] => [
    [`هست${e}`, ["present", ...P(i)]],
    [`نیست${e}`, ["present", ...P(i), "negative"]],
  ]),
];

/** Besitzendungen mit Beschreibung. */
const POSSESSIVE: [string, string][] = [
  ["مان", "unser"], ["تان", "euer/Ihr"], ["شان", "ihr (Mehrzahl)"], ["مون", "unser"], ["تون", "euer/Ihr"], ["شون", "ihr (Mehrzahl)"],
  ["م", "mein"], ["ت", "dein"], ["ش", "sein/ihr"],
];

type Add = ReturnType<typeof collector>["add"];

/** Präsensstamm → mögliche Infinitive, mit Kostenaufschlag (bekannter Stamm 0, regelmäßig gebildet 0.3). */
function infinitives(stem: string, spoken: boolean): [string, number][] {
  const known = [...(STEMS[stem] ?? []), ...(spoken ? (SPOKEN[stem] ?? []) : [])];
  if (known.length > 0) return known.map((v, i) => [lemmaKey(v), i * 0.05]);
  if (stem.length < 2) return [];
  return [[`${stem}یدن`, 0.1], [`${stem}دن`, 0.2], [`${stem}تن`, 0.3]];
}

/** Verbformen eines (um die Vorsilbe gekürzten) Rests. */
function verbRest(add: Add, rest: string, prefix: "" | "می" | "ن" | "ب" | "نمی", notes: string[], extra: number) {
  const neg: FormTag[] = prefix === "ن" || prefix === "نمی" ? ["negative"] : [];
  const mi = prefix === "می" || prefix === "نمی";
  const past = (key: string) => /[دت]ن$/.test(key);

  // Vergangenheit (Stamm endet auf د oder ت).
  if (prefix !== "ب") {
    const base: number = (mi ? 0.9 : 1) + extra;
    for (const [end, tags] of PAST) {
      if (!rest.endsWith(end)) continue;
      const key = `${rest.slice(0, rest.length - end.length)}ن`;
      if (!past(key)) continue;
      const cost = !prefix && !end && NOUN_FIRST.has(rest) ? 2.5 : end === "ن" && !prefix ? base + 1.5 : base;
      add(key, [mi ? "imperfect" : "past", ...tags, ...neg], notes, cost, "verb");
    }
    // Partizip und Perfekt.
    if (!mi) {
      // Knapp vor einem Formeintrag, der dieselbe Schreibung als Perfekt führt (کرده).
      if (/[دت]ه$/.test(rest)) add(`${rest.slice(0, -1)}ن`, ["participle", "past", ...neg], notes, base - 0.05, "verb");
      for (const [end, tags] of PERFECT) {
        const head = rest.slice(0, rest.length - end.length);
        if (rest.endsWith(end) && /[دت]ه$/.test(head)) add(`${head.slice(0, -1)}ن`, ["perfect", ...tags, ...neg], notes, base, "verb");
      }
    }
  }
  if (!prefix && past(rest)) add(rest, ["infinitive"], notes, 3 + extra, "verb");
  if (prefix === "ن" && past(rest)) add(rest, ["infinitive", "negative"], notes, 1.8 + extra, "verb");

  // Gegenwart, Konjunktiv, Imperativ (Präsensstamm).
  // Kurzstämme der Umgangssprache stehen nie mit den Schriftendungen د، ند، ید (می‌شد ist Vergangenheit).
  const present = (stem: string, tags: FormTag[], cost: number, spoken = !!prefix) => {
    const forms = new Set([stem]);
    // Gleitlaut: گو + ی + د, آ + ی + م.
    if (/[او]ی$|^آی$/.test(stem)) forms.add(stem.slice(0, -1));
    for (const s of forms) {
      for (const [inf, more] of infinitives(s, spoken)) {
        const light = !prefix && LIGHT.has(s);
        add(inf, tags, notes, (light ? 1 : cost) + more + extra, "verb");
      }
    }
  };
  for (const [end, tags] of PRESENT) {
    if (!rest.endsWith(end) || rest.length === end.length) continue;
    const stem = rest.slice(0, -end.length);
    const spoken = !!prefix && !["د", "ند", "ید"].includes(end);
    if (mi) present(stem, ["present", ...tags, ...neg], 0.85, spoken);
    else if (prefix) present(stem, ["present", "subjunctive", ...tags, ...neg], 1.6, spoken);
    else present(stem, ["present", "subjunctive", ...tags], 2.6);
  }
  // Imperativ: بـ/نـ + Stamm, Mehrzahl mit ید/ین.
  if (prefix === "ب" || prefix === "ن") {
    present(rest, ["imperative", ...P(1), ...neg], 1.7);
    // Nach Vokalstamm heißt die Mehrzahl یید (بگویید); نگوید ist die 3. Person.
    const plural = rest.slice(0, -2);
    if (/^(گو|جو)$|ا$/.test(plural)) return;
    if (rest.endsWith("ید")) present(plural, ["imperative", ...P(4), ...neg], 1.55, false);
    if (rest.endsWith("ین")) present(plural, ["imperative", ...SPOKEN_TAGS(4), ...neg], 1.65);
  }
}

function verbs(add: Add, key: string, raw: string, notes: string[] = [], extra = 0) {
  for (const [form, tags] of BE) if (key === form) add("بودن", tags, notes, 0.8 + extra, "verb");
  verbRest(add, key, "", notes, extra);
  // Mit Halbabstand oder Leerzeichen geschriebenes می ist eindeutig.
  const clear = /^ن?می[‌ ]/.test(raw) ? 0 : 0.05;
  for (const prefix of ["نمی", "می", "ن", "ب"] as const) {
    if (!key.startsWith(prefix) || key.length <= prefix.length) continue;
    const rest = key.slice(prefix.length);
    const variants = new Set([rest]);
    // Vor Vokal tritt ی ein (بیفتند ← افت, نیاورده ← آور), nach می fällt das Alef von آ oft zusammen (میام, میاد).
    if ((prefix === "ن" || prefix === "ب") && rest.startsWith("ی") && rest.length > 1) {
      const tail = rest.slice(1);
      variants.add(tail.startsWith("ا") ? `آ${tail.slice(1)}` : `ا${tail}`);
    }
    if (rest.startsWith("ا")) variants.add(`آ${rest.slice(1)}`);
    if ((prefix === "می" || prefix === "نمی") && /^ا[مدنی]/.test(rest)) variants.add(`آ${rest.slice(1)}`);
    for (const v of variants) verbRest(add, v, prefix, notes, extra + clear);
  }
  if (key === "نباید") add("باید", ["negative"], notes, 0.9 + extra);
}

const SHORT_ADJECTIVES = new Set(["کم", "به", "مه", "که", "پر", "بد"]);

/** Angehängte Teile eines Nomens schrittweise abtrennen; `state` verhindert unmögliche Reihenfolgen. */
function nominal(add: Add, word: string, raw: string) {
  type State = { key: string; tags: FormTag[]; notes: string[]; cost: number; level: number };
  const ownHe = raw.includes(`ه${ZWNJ}ا`);
  const seen = new Set<string>();
  const queue: State[] = [{ key: word, tags: [], notes: [], cost: 0, level: 0 }];
  // level: 0 alles möglich; 1 nach را; 2 nach Besitzer/Ezafe/ی; 3 nach Plural; 4 nach Steigerung.
  while (queue.length > 0) {
    const s = queue.shift()!;
    const push = (key: string, tags: FormTag[], notes: string[], cost: number, level: number) => {
      if (key.length < 2 && key !== "آ") return;
      const next = { key, tags: [...new Set([...tags, ...s.tags])], notes: [...notes, ...s.notes], cost: s.cost + cost, level };
      const id = `${next.key}|${next.tags.join()}|${next.notes.join()}`;
      if (seen.has(id) || next.cost > 7) return;
      seen.add(id);
      add(next.key, next.tags, next.notes, next.cost, next.tags.some((t) => t === "comparative" || t === "superlative") ? "adjective" : "noun");
      queue.push(next);
    };
    const k = s.key;
    // Steht der Halbabstand nach dem ه (کیسه‌ای), gehört das ه zum Wort: dann ist es nie die Mehrzahl ها.
    const cut = (suffix: string) => (k.endsWith(suffix) && k.length > suffix.length && !(ownHe && suffix.startsWith("ها")) ? k.slice(0, -suffix.length) : null);
    let stem: string | null;

    if (s.level === 0) {
      if ((stem = cut("را"))) push(stem, ["object"], ["را (Objekt)"], 2, 1);
      if ((stem = cut("رو"))) push(stem, ["object", "informal"], ["را (Objekt)"], 2.6, 1);
      // „منو“, „اینو“: و nur an Fürwörtern.
      if ((stem = cut("و")) && /^(من|تو|اون|این|آن|ما|شما|اونا|اینا|خودم|خودت|خودش)$/.test(stem)) push(stem, ["object", "informal"], ["را (Objekt)"], 2, 1);
    }
    // Mit Halbabstand geschrieben ist ‌های eindeutig Plural + Ezafe (خط‌های), nicht „خطه + ای“.
    if (s.level <= 1 && raw.includes(`${ZWNJ}ها`)) {
      if ((stem = cut("های"))) push(stem, ["plural", "ezafe"], [], 1.8, 3);
      if ((stem = cut("هایی"))) push(stem, ["plural", "indefinite"], [], 1.9, 3);
    }
    if (s.level <= 1) {
      for (const [suffix, who] of POSSESSIVE) {
        if (!(stem = cut(suffix))) continue;
        const bonus = suffix.length > 1 ? -0.3 : suffix === "ش" ? 0 : 0.3;
        push(stem, ["possessive"], [who], 2.4 + bonus, 2);
        // Nach Vokal steht ی davor (جایش, موهایم), nach ه/ی ein Alef (خانه‌اش).
        if (/[او]ی$/.test(stem)) push(stem.slice(0, -1), ["possessive"], [who], 2.2 + bonus, 2);
        if (/[هی]ا$/.test(stem)) push(stem.slice(0, -1), ["possessive"], [who], 2.2 + bonus, 2);
      }
      // Ezafe und unbestimmtes ی.
      if ((stem = cut("ی"))) {
        if (/[او]$/.test(stem)) push(stem, ["ezafe"], [], 1.7, 2);
        // Ezafe nach stummem ه steht mit Halbabstand (خانه‌ی); zusammengeschrieben ist es „ein …“ (مرفهی).
        else if (stem.endsWith("ه") && raw.includes(`ه${ZWNJ}ی`)) push(stem, ["ezafe"], [], 2.1, 2);
        else push(stem, ["indefinite"], [], 2.8, 2);
        if (/[او]ی$/.test(stem)) push(stem.slice(0, -1), ["indefinite"], [], 2, 2);
      }
      // Ezafe nach ه als Zeichen über dem Buchstaben (خانۀ), gelesen oft als eigenes Hamza.
      if ((stem = cut("ۀ") ?? cut("هء"))) push(`${stem}ه`, ["ezafe"], [], 1.8, 2);
      if ((stem = cut("ای")) && /[هی]$/.test(stem)) push(stem, ["indefinite"], [], 2, 2);
      // „خوبه“, „اونجاست“: angehängtes „ist“.
      if (s.level === 0 && (stem = cut("ست")) && /[او]$/.test(stem)) push(stem, ["informal"], ["ist"], 4, 2); // i18n-ok
      if (s.level === 0 && (stem = cut("ه"))) {
        if (!/[دت]$/.test(stem)) push(stem, ["informal"], ["ist"], 5, 2); // i18n-ok
        // Nach د und ت sieht es wie ein Partizip aus; dort nur an Adjektiven (جدیده).
        else add(stem, ["informal"], ["ist"], 5, "adjective"); // i18n-ok
      }
    }
    if (s.level <= 2) {
      if ((stem = cut("ها"))) push(stem, ["plural"], [], 2, 3);
      if ((stem = cut("یان")) && /[او]$/.test(stem)) push(stem, ["plural"], [], 2.6, 3);
      if ((stem = cut("گان"))) push(`${stem}ه`, ["plural"], [], 2.6, 3);
      if ((stem = cut("ان"))) push(stem, ["plural"], [], 3.2, 3);
    }
    if (s.level <= 3) {
      // Zweibuchstabige Stämme nur aus der Liste (کمتر), sonst würde پاتر zu „Fuß“.
      const adjective = (x: string) => x.length > 2 || SHORT_ADJECTIVES.has(x);
      if ((stem = cut("ترین")) && adjective(stem)) push(stem, ["superlative"], [], 2, 4);
      if ((stem = cut("تر")) && adjective(stem)) push(stem, ["comparative"], [], 2.1, 4);
    }
  }
}

function analyze(word: string) {
  const key = lemmaKey(word);
  const { add, done } = collector(word);
  verbs(add, key, word.trim());
  nominal(add, key, word);
  // Angehängtes Objekt am Verb (دیدمش).
  for (const [suffix, who] of POSSESSIVE) {
    if (key.endsWith(suffix) && key.length > suffix.length + 1) {
      const rest = key.slice(0, -suffix.length);
      const { add: sub, done: found } = collector(rest);
      verbs(sub, rest, rest, [], 0);
      const object = who.replace("mein", "mich").replace("dein", "dich").replace("sein/ihr", "ihn/sie").replace("unser", "uns").replace("euer/Ihr", "euch/Sie").replace("ihr (Mehrzahl)", "sie");
      // Verneinter Imperativ mit Objekt ist zu selten, um ein Nomen so zu deuten (ندرت ist nicht „reiß dich nicht“).
      const unlikely = (t: readonly FormTag[]) => t.includes("infinitive") || (t.includes("imperative") && t.includes("negative"));
      for (const a of found()) if (a.pos === "verb" && !unlikely(a.tags)) add(a.key, [...a.tags, "object"], [object], a.cost + 3, "verb");
    }
  }
  // Umgangssprachliches ون/وم statt ان/ام (خونه → خانه, تموم → تمام).
  if (/و[نم]/.test(key)) add(key.replace(/و(?=[نم])/, "ا"), ["informal"], [], 5);
  return done();
}

const join = (stem: string, ending: string) => `${stem}${ZWNJ}${ending}`;

/** Nomen: Plural, Ezafe, unbestimmt, Besitzendungen; Adjektive: Steigerung; Verben siehe faVerbs. */
function generate(lemma: string, info: { pos: string | null; reading: string | null }) {
  if (info.pos === "verb") return persianVerbForms(lemma, info.reading);
  const out: { form: string; reading: string | null; tags: FormTag[] }[] = [];
  const add = (form: string, tags: FormTag[]) => out.push({ form, reading: null, tags });
  if (info.pos === "adjective" || info.pos === "adj") {
    add(join(lemma, "تر"), ["comparative"]);
    add(join(lemma, "ترین"), ["superlative"]);
  } else if (info.pos === "noun") {
    const vowel = /[او]$/.test(lemma);
    const he = lemma.endsWith("ه");
    add(join(lemma, "ها"), ["plural"]);
    add(vowel ? `${lemma}ی` : he ? join(lemma, "ی") : lemma, ["ezafe"]);
    add(vowel ? `${lemma}یی` : he || lemma.endsWith("ی") ? join(lemma, "ای") : `${lemma}ی`, ["indefinite"]);
    for (const e of ["م", "ت", "ش", "مان", "تان", "شان"]) {
      add(vowel ? `${lemma}ی${e}` : he ? join(lemma, e.length === 1 ? `ا${e}` : e) : `${lemma}${e}`, ["possessive"]);
    }
  }
  return out;
}

export const fa: GrammarCatalog = { lang: "fa", slots: SLOTS, analyze, generate };
