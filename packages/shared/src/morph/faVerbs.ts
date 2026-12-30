import type { FormTag } from "../grammar.js";
import { PERSONS } from "./util.js";

/**
 * Persische Verbformen regelhaft bilden. Alles aus dem Vergangenheitsstamm (Infinitiv ohne ن) ist regelmäßig;
 * Präsensstämme stehen in der Tabelle, sonst nur für Verben auf ‑یدن und ‑اندن. Ohne bekannten Präsensstamm fehlen
 * Präsens, Konjunktiv und Imperativ, statt geraten zu werden. Schriftsprache.
 */

export interface MadeForm {
  form: string;
  reading: string | null;
  tags: FormTag[];
}

const ZWNJ = "\u200c";

/** Infinitiv → Präsensstamm vor Endungen, Umschrift; abweichend im Imperativ Singular: Stamm, ganze Umschrift. */
const PRESENT_STEMS: Record<string, [stem: string, rom: string, imperative?: string, imperativeRom?: string]> = {
  کردن: ["کن", "kon"], شدن: ["شو", "šav", "شو", "bešo"], رفتن: ["رو", "rav", "رو", "boro"], گفتن: ["گوی", "guy", "گو", "begu"],
  دیدن: ["بین", "bin"], دادن: ["ده", "deh", "ده", "bede"], گرفتن: ["گیر", "gir"], آمدن: ["آی", "āy", "آ", "biyā"],
  آوردن: ["آور", "āvar"], خواستن: ["خواه", "xāh"], دانستن: ["دان", "dān"], توانستن: ["توان", "tavān"], داشتن: ["دار", "dār"],
  افتادن: ["افت", "oft"], زدن: ["زن", "zan"], نوشتن: ["نویس", "nevis"], ایستادن: ["ایست", "ist"], نشستن: ["نشین", "nešin"], // i18n-ok
  گذاشتن: ["گذار", "gozār"], ساختن: ["ساز", "sāz"], انداختن: ["انداز", "andāz"], شناختن: ["شناس", "šenās"], بردن: ["بر", "bar"],
  ماندن: ["مان", "mān"], خواندن: ["خوان", "xān"], خوردن: ["خور", "xor"], آموختن: ["آموز", "āmuz"], فروختن: ["فروش", "foruš"],
  پختن: ["پز", "paz"], ریختن: ["ریز", "riz"], بستن: ["بند", "band"], شکستن: ["شکن", "šekan"], شستن: ["شوی", "šuy"],
  گشتن: ["گرد", "gard"], پرداختن: ["پرداز", "pardāz"], سوختن: ["سوز", "suz"], دوختن: ["دوز", "duz"], مردن: ["میر", "mir"],
  کاشتن: ["کار", "kār"], خوابیدن: ["خواب", "xāb"], شنیدن: ["شنو", "šenav", "شنو", "bešno"], چیدن: ["چین", "čin"],
  آفریدن: ["آفرین", "āfarin"], گزیدن: ["گزین", "gozin"], کشتن: ["کش", "koš"], یافتن: ["یاب", "yāb"], گذشتن: ["گذر", "gozar"],
  خاستن: ["خیز", "xiz"], فرستادن: ["فرست", "ferest"], باختن: ["باز", "bāz"], پذیرفتن: ["پذیر", "pazir"],
  افزودن: ["افزای", "afzāy"], نمودن: ["نمای", "namāy"], پیمودن: ["پیمای", "peymāy"], ستودن: ["ستای", "setāy"], فرمودن: ["فرمای", "farmāy"],
  گشودن: ["گشای", "gošāy"], آسودن: ["آسای", "āsāy"], آراستن: ["آرای", "ārāy"], کاستن: ["کاه", "kāh"], آمیختن: ["آمیز", "āmiz"],
  آویختن: ["آویز", "āviz"], انگیختن: ["انگیز", "angiz"], گریختن: ["گریز", "goriz"], پنداشتن: ["پندار", "pendār"], انگاشتن: ["انگار", "engār"],
  گماشتن: ["گمار", "gomār"], شتافتن: ["شتاب", "šetāb"], بافتن: ["باف", "bāf"], شکافتن: ["شکاف", "šekāf"], آزردن: ["آزار", "āzār"],
  سپردن: ["سپار", "sepār"], شمردن: ["شمار", "šomār"], فشردن: ["فشار", "fešār"], گستردن: ["گستر", "gostar"], پراکندن: ["پراکن", "parākan"],
  کندن: ["کن", "kan"], فریفتن: ["فریب", "farib"], نواختن: ["نواز", "navāz"], افروختن: ["افروز", "afruz"], نگریستن: ["نگر", "negar"],
  گریستن: ["گری", "geri"], پیوستن: ["پیوند", "peyvand"], گسستن: ["گسل", "gosal"],
};
/** Vorsilben, vor denen می، نـ und بـ nicht stehen (برمی‌گردم, برنگشتم). */
const PREVERBS: [string, string][] = [["باز", "bāz"], ["فرو", "foru"], ["فرا", "farā"], ["بر", "bar"], ["در", "dar"], ["وا", "vā"]];
const NO_IMPERATIVE = new Set(["توانستن", "شدن"]);

const ENDINGS = ["م", "ی", "د", "یم", "ید", "ند"];
const ENDINGS_ROM = ["am", "i", "ad", "im", "id", "and"];
const PERFECT = ["ام", "ای", "است", "ایم", "اید", "اند"];
const PERFECT_ROM = ["am", "i", "ast", "im", "id", "and"];

/** نـ oder بـ vor den Stamm, mit Bindelaut vor Vokal (نیامد, بیفتد, aber نایستاد). */
function prefixed(letter: "ن" | "ب", stem: string): string {
  if (stem.startsWith("آ")) return `${letter}یا${stem.slice(1)}`;
  if (stem.startsWith("ا") && !stem.startsWith("ای")) return `${letter}ی${stem.slice(1)}`;
  return `${letter}${stem}`;
}
const prefixedRom = (prefix: "na" | "be", stem: string): string =>
  /^[āao]/.test(stem) ? `${prefix === "be" ? "bi" : prefix}y${stem}` : `${prefix}${stem}`;

export function persianVerbForms(lemma: string, reading: string | null): MadeForm[] {
  const cut = lemma.lastIndexOf(" ") + 1;
  let pre = lemma.slice(0, cut);
  let verb = lemma.slice(cut);
  if (!/.[دت]ن$/.test(verb)) return [];
  const rom = reading && /[dt]an$/.test(reading.trim()) ? reading.trim() : null;
  const romCut = rom ? rom.lastIndexOf(" ") + 1 : 0;
  // Umschrift nur, wenn sie genauso in Vorderteil und Verb zerfällt.
  let preRom = rom && romCut > 0 === cut > 0 ? rom.slice(0, romCut) : null;
  let verbRom = preRom === null ? null : rom!.slice(romCut);
  let split = false;
  for (const [p, r] of PREVERBS) {
    const rest = verb.slice(p.length);
    if (!verb.startsWith(p) || !PRESENT_STEMS[rest] || PRESENT_STEMS[verb]) continue;
    split = true;
    pre += p;
    verb = rest;
    if (verbRom?.startsWith(r)) {
      preRom += r;
      verbRom = verbRom.slice(r.length);
    } else preRom = verbRom = null;
    break;
  }

  const out: MadeForm[] = [];
  const person = (i: number): FormTag[] => PERSONS[i]![1];
  const add = (form: string, r: string | null, tags: FormTag[]) => out.push({ form: pre + form, reading: r === null || preRom === null ? null : preRom + r, tags });
  const past = verb.slice(0, -1);
  const pastRom = verbRom?.slice(0, -2) ?? null;
  const say = (base: string | null, make: (b: string) => string) => (base === null ? null : make(base));
  const be = verb === "بودن";
  // „haben“ steht ohne می (دارم, دوست دارم), außer mit Vorsilbe und in نگه داشتن.
  const keep = pre === "نگه ";
  const have = verb === "داشتن" && !split && !keep;

  for (let i = 0; i < 6; i++) {
    const end = i === 2 ? "" : ENDINGS[i]!;
    const endRom = i === 2 ? "" : ENDINGS_ROM[i]!;
    add(past + end, say(pastRom, (b) => b + endRom), ["past", ...person(i)]);
    add(prefixed("ن", past) + end, say(pastRom, (b) => prefixedRom("na", b) + endRom), ["past", "negative", ...person(i)]);
    if (!be && !have) {
      add(`می${ZWNJ}${past}${end}`, say(pastRom, (b) => `mi-${b}${endRom}`), ["imperfect", ...person(i)]);
      add(`نمی${ZWNJ}${past}${end}`, say(pastRom, (b) => `nemi-${b}${endRom}`), ["imperfect", "negative", ...person(i)]);
    }
    add(`${past}ه${i === 2 ? " " : ZWNJ}${PERFECT[i]}`, say(pastRom, (b) => `${b}e${i === 2 ? " " : "-"}${PERFECT_ROM[i]}`), ["perfect", ...person(i)]);
    if (!be) add(`${past}ه بود${end}`, say(pastRom, (b) => `${b}e bud${endRom}`), ["pluperfect", ...person(i)]);
    add(`خواه${ENDINGS[i]} ${past}`, say(pastRom, (b) => `xāh${ENDINGS_ROM[i]} ${b}`), ["future", ...person(i)]);
  }
  add(`${past}ه`, say(pastRom, (b) => `${b}e`), ["participle", "past"]);
  if (be) return out;

  const known = PRESENT_STEMS[verb];
  const regular = !known && verb.length > 4 && verb.endsWith("یدن");
  // Auf ‑اندن (رساندن, ترساندن) bleibt der Stamm bis zum ن.
  const causative = !known && verb.length > 5 && verb.endsWith("اندن");
  if (!known && !regular && !causative) return out;
  const stem = known?.[0] ?? verb.slice(0, causative ? -2 : -3);
  const stemRom = known?.[1] ?? (causative ? (verbRom?.endsWith("āndan") ? verbRom.slice(0, -3) : null) : verbRom?.endsWith("idan") ? verbRom.slice(0, -4) : null);
  // Ohne بـ: nach Vorsilbe und bei „machen“/„werden“ mit Vorderteil (صحبت کنم).
  const bare = split || keep || (pre !== "" && (verb === "کردن" || verb === "شدن"));
  for (let i = 0; i < 6; i++) {
    const end = ENDINGS[i]!;
    const endRom = ENDINGS_ROM[i]!;
    if (have) {
      add(stem + end, say(stemRom, (b) => b + endRom), ["present", ...person(i)]);
      add(`ن${stem}${end}`, say(stemRom, (b) => `na${b}${endRom}`), ["present", "negative", ...person(i)]);
      add(`داشته باش${end}`, `dāšte bāš${endRom}`, ["present", "subjunctive", ...person(i)]);
      add(`نداشته باش${end}`, `nadāšte bāš${endRom}`, ["present", "subjunctive", "negative", ...person(i)]);
      continue;
    }
    add(`می${ZWNJ}${stem}${end}`, say(stemRom, (b) => `mi-${b}${endRom}`), ["present", ...person(i)]);
    add(`نمی${ZWNJ}${stem}${end}`, say(stemRom, (b) => `nemi-${b}${endRom}`), ["present", "negative", ...person(i)]);
    add((bare ? stem : prefixed("ب", stem)) + end, say(stemRom, (b) => (bare ? b : prefixedRom("be", b)) + endRom), ["present", "subjunctive", ...person(i)]);
    add(prefixed("ن", stem) + end, say(stemRom, (b) => prefixedRom("na", b) + endRom), ["present", "subjunctive", "negative", ...person(i)]);
  }
  if (have || (NO_IMPERATIVE.has(verb) && !pre)) return out;
  const short = known?.[2] ?? stem;
  // Die unregelmäßige Umschrift (boro) gilt nur mit بـ.
  const shortRom = known?.[3] && bare ? null : known?.[3] ?? say(stemRom, (b) => (bare ? b : prefixedRom("be", b)));
  add(bare ? short : prefixed("ب", short), shortRom, ["imperative", ...person(1)]);
  add((bare ? stem : prefixed("ب", stem)) + "ید", say(stemRom, (b) => `${bare ? b : prefixedRom("be", b)}id`), ["imperative", ...person(4)]);
  add(prefixed("ن", short), known?.[3] ? null : say(stemRom, (b) => prefixedRom("na", b)), ["imperative", "negative", ...person(1)]);
  add(`${prefixed("ن", stem)}ید`, say(stemRom, (b) => `${prefixedRom("na", b)}id`), ["imperative", "negative", ...person(4)]);
  return out;
}
