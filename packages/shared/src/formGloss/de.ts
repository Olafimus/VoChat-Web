import { answerVariants, splitAnswers } from "../typing.js";
import type { Feature } from "./feature.js";
import { germanVerb, type GermanVerb } from "./deVerbs.js";

/** Deutsche Übersetzungen gebeugter Formen. Sprachdaten: i18n-ok */

const SUBJECTS = [["ich"], ["du"], ["er", "sie", "es", "er/sie", "er/sie/es"], ["wir"], ["ihr", "Sie"], ["sie"]];
const ACCUSATIVE = ["mich", "dich", "sich", "uns", "euch", "sich"];
const DATIVE = ["mir", "dir", "sich", "uns", "euch", "sich"];
const AUX = {
  haben: { present: "habe hast hat haben habt haben", past: "hatte hattest hatte hatten hattet hatten" },
  sein: { present: "bin bist ist sind seid sind", past: "war warst war waren wart waren" },
};
const WERDEN = "werde wirst wird werden werdet werden".split(" ");
const WUERDE = "würde würdest würde würden würdet würden".split(" ");
const MOECHTE = "möchte möchtest möchte möchten möchtet möchten".split(" ");
const WILL = "will willst will wollen wollt wollen".split(" ");
const KANN = "kann kannst kann können könnt können".split(" ");

const PREPOSITIONS = new Set("an auf aus bei mit nach von vor zu zum zur in ins im am über um unter für gegen ohne durch bis neben hinter zwischen ans aufs".split(" "));
const PLACEHOLDERS = new Set("etwas jemanden jemandem jemand".split(" "));
const EIN: Record<string, string> = { ein: "kein", eine: "keine", einen: "keinen", einem: "keinem", einer: "keiner" };
const DETERMINERS = /^(der|die|das|den|dem|des|mein|dein|sein|ihr|unser|euer|dieser?|diese[nms]?|meine[nmsr]?|seine[nmsr]?|alle[s]?|viel|viele|mehr|wenig)$/i;
/** Nomen in festen Wendungen: Verneinung mit „kein“ … */
const KEIN: Record<string, string> = {
  Angst: "keine", Hunger: "keinen", Durst: "keinen", Zeit: "keine", Lust: "keine", Geld: "kein", Brot: "kein", Glück: "kein",
  Pech: "kein", Erfolg: "keinen", Spaß: "keinen", Sorgen: "keine", Fieber: "kein", Urlaub: "keinen", Sport: "keinen",
  Arbeit: "keine", Fragen: "keine", Kaffee: "keinen", Tee: "keinen", Wasser: "kein", Fleisch: "kein", Alkohol: "keinen",
  Mitleid: "kein", Geduld: "keine", Kopfschmerzen: "keine", Hoffnung: "keine", Bescheid: "nicht", Mühe: "keine",
};
/** … oder mit „nicht“ (Instrumente, Spiele, Fahrzeuge). */
const NICHT = new Set("Klavier Gitarre Geige Flöte Schach Rad Auto Ski Schlittschuh Deutsch Englisch Persisch Japanisch Spanisch".split(" "));
const BOTH: Record<string, string> = { Fußball: "keinen", Tennis: "kein", Karten: "keine" };

const PARTICIPLE_LIKE = /^(\p{Ll}*ge\p{Ll}{2,}(t|en)|(be|ver|zer|ent|er|über|um)\p{Ll}{2,}(t|en)|\p{Ll}+iert)$/u;

interface Phrase {
  verb: GermanVerb;
  reflexive: string[] | null;
  complement: string[];
}

/** Auch ohne Objekt mit „mir“: „ich merke mir“. */
const DATIVE_VERBS = new Set("merken einprägen wünschen ansehen anschauen anhören überlegen leisten aneignen vornehmen ausdenken einbilden angewöhnen abgewöhnen verbitten anmaßen".split(" "));

/** „sich an etwas erinnern“ → Reflexivpronomen, Ergänzung, Verb; leer, wenn das keine Verbbedeutung ist. */
function parse(alternative: string): Phrase[] {
  const text = alternative
    .replace(/\betw\./g, "etwas")
    .replace(/\b(jmdn|jdn)\./g, "jemanden")
    .replace(/\b(jmdm|jdm)\./g, "jemandem");
  let words = (answerVariants(text)[0] ?? "").split(" ").filter(Boolean);
  if (words.length === 0 || words.length > 5) return [];
  const infinitive = words.pop()!;
  if (words.some((w) => !/^[\p{L}-]+$/u.test(w) || w === "oder") || words.at(-1) === "zu") return [];
  const sich = words.indexOf("sich");
  // „hinter sich lassen“: steht „sich“ nicht vorn, gehört es zu einer Wendung, die sich nicht sicher beugen lässt.
  if (sich > 0) return [];
  if (sich === 0) words = words.slice(1);
  const verb = germanVerb(infinitive);
  if (!verb) return [];
  // Dativ, wenn daneben ein eigenes Objekt steht („ich mache mir Sorgen“, aber „ich erinnere mich an …“).
  if (words.includes("möge")) return [];
  const first = words.find((w) => w !== "selbst" && w !== "gegenseitig");
  const object = first !== undefined && (DETERMINERS.test(first) || first in EIN || first === "etwas" || /^\p{Lu}/u.test(first));
  const phrase = (reflexive: string[] | null): Phrase => ({ verb, reflexive, complement: words });
  if (sich < 0) return [phrase(null)];
  // „sich vorstellen“: sich bekannt machen (mich) oder sich etwas ausmalen (mir).
  if (!object && infinitive === "vorstellen") return [phrase(ACCUSATIVE), phrase(DATIVE)];
  return [phrase(object || DATIVE_VERBS.has(infinitive) ? DATIVE : ACCUSATIVE)];
}

/** Das Mittelfeld: Ergänzung, ggf. verneint. Mehrere Möglichkeiten, die übliche zuerst; leer = nicht sicher. */
function middles(complement: string[], negative: boolean): string[][] {
  const placeholder = complement.length > 0 && PLACEHOLDERS.has(complement[0]!);
  const bare = placeholder ? complement.slice(1) : complement;
  if (!negative) return placeholder ? [complement, bare] : [complement];
  const [first, ...rest] = bare;
  if (first === undefined) return [["nicht"]];
  if (EIN[first]) return [[EIN[first]!, ...rest]];
  if (bare.length === 1 && /^\p{Lu}/u.test(first)) {
    if (KEIN[first] === "nicht" || NICHT.has(first)) return [["nicht", first]];
    if (KEIN[first]) return [[KEIN[first]!, first]];
    return BOTH[first] ? [["nicht", first], [BOTH[first]!, first]] : [];
  }
  if (DETERMINERS.test(first) || /^\p{Lu}/u.test(first)) return [];
  if (PREPOSITIONS.has(first) || bare.every((w) => /^\p{Ll}/u.test(w) && !PLACEHOLDERS.has(w))) return [["nicht", ...bare]];
  return [];
}

const join = (...parts: (string | string[])[]) => parts.flat().filter(Boolean).join(" ");

function verbForms(phrase: Phrase, f: Feature): string[] {
  const { verb, complement, reflexive } = phrase;
  const mids = middles(complement, f.negative);
  if (mids.length === 0) return [];
  const persons = f.person !== null ? [f.person] : verb.impersonal ? [2] : [0, 1, 2, 3, 4, 5];
  if (verb.impersonal && (persons[0] !== 2 || ["imperative", "wish", "can", "lets"].includes(f.kind))) return [];
  const subjects = (i: number) => (verb.impersonal ? ["es"] : SUBJECTS[i]!);
  const out: string[] = [];
  const pron = (i: number, subject: string) => (reflexive ? (subject === "Sie" ? "sich" : reflexive[i]!) : "");

  /** Aussagesatz: Subjekt, gebeugtes Verb, Pronomen, Mittelfeld, Rest. „Sie“ nimmt die Form der 3. Person Plural. */
  const clause = (finite: (i: number) => string[], tail: string) => {
    for (const mid of mids) {
      for (const i of persons) {
        for (const subject of subjects(i)) {
          const j = subject === "Sie" ? 5 : i;
          for (const form of finite(j)) out.push(join(subject, form, pron(i, subject), mid, tail));
        }
      }
    }
  };
  // „getötet worden“ (Vorgang) oder „frustriert geworden“ (Zustand): nicht entscheidbar.
  const wordenOrGeworden = verb.infinitive === "werden" && !verb.prefix && PARTICIPLE_LIKE.test(complement.at(-1) ?? "");
  const compound = (aux: "present" | "past") => {
    if (!verb.participle) return;
    // „ich habe schwimmen können“ statt „gekonnt“: bei Modalverb mit Infinitiv offen lassen.
    if ((verb.modal || /^(lassen|sehen|hören)$/.test(verb.infinitive)) && complement.some((w) => /^\p{Ll}.*(en|rn|ln)$/u.test(w))) return;
    if (wordenOrGeworden) return;
    for (const a of verb.aux) {
      // Reflexive Verben bilden das Perfekt immer mit „haben“.
      const forms = AUX[reflexive ? "haben" : a][aux].split(" ");
      clause((i) => [forms[i]!], verb.participle!);
    }
  };
  const modal = (forms: string[]) => clause((i) => [forms[i]!], verb.prefix + verb.infinitive);
  const past = () => {
    if (verb.past) clause(verb.past, verb.prefix);
  };

  switch (f.kind) {
    case "present":
      clause(verb.present, verb.prefix);
      break;
    case "past":
      past();
      compound("present");
      break;
    case "imperfect":
      past();
      for (const text of [...out]) {
        const words = text.split(" ");
        if (persons.length === 1 && words[0] === SUBJECTS[persons[0]!]![0] && !reflexive && complement.length === 0) {
          out.push(join("früher", words[1]!, words[0]!, words.slice(2)), join(words.slice(0, 2), "früher", words.slice(2)));
        }
      }
      compound("present");
      break;
    case "perfect":
      compound("present");
      break;
    case "pluperfect":
      compound("past");
      break;
    case "future":
      modal(WERDEN);
      break;
    case "conditional":
      modal(WUERDE);
      break;
    case "subjunctive2":
      if (verb.subjunctive2) clause(verb.subjunctive2, verb.prefix);
      modal(WUERDE);
      break;
    case "wish":
      modal(MOECHTE);
      modal(WILL);
      break;
    case "can":
      modal(KANN);
      break;
    case "subjunctive": {
      // Nebensatz mit „dass“, Verb am Ende; der Hauptsatz zählt auch.
      for (const mid of mids) {
        for (const i of persons) {
          for (const subject of subjects(i)) {
            const j = subject === "Sie" ? 5 : i;
            for (const form of verb.present(j)) out.push(join("dass", subject, pron(i, subject), mid, verb.prefix + form));
          }
        }
      }
      clause(verb.present, verb.prefix);
      break;
    }
    case "imperative": {
      if (!verb.imperative) break;
      const who = f.person === null ? [1, 4] : [f.person];
      for (const mid of mids) {
        for (const i of who) {
          if (i !== 1 && i !== 4) continue;
          for (const form of verb.imperative[i === 1 ? 0 : 1]) out.push(`${join(form, reflexive ? reflexive[i]! : "", mid, verb.prefix)}!`);
          if (i === 4) out.push(`${join(verb.infinitive === "sein" ? "seien" : verb.infinitive, "Sie", reflexive ? "sich" : "", mid, verb.prefix)}!`);
        }
      }
      break;
    }
    case "lets":
      if (reflexive || verb.modal) break;
      for (const mid of mids) {
        const infinitive = verb.prefix + verb.infinitive;
        out.push(join("lass uns", mid, infinitive), join("lasst uns", mid, infinitive));
        out.push(join(verb.infinitive === "sein" ? "seien" : verb.infinitive, "wir", mid, verb.prefix));
      }
      break;
    case "participle":
      if (f.negative || !verb.participle || wordenOrGeworden) break;
      for (const mid of mids) {
        out.push(join(mid, verb.participle));
        if (reflexive) out.push(join("sich", mid, verb.participle));
      }
      break;
    case "infinitive":
      for (const mid of mids) out.push(join(reflexive ? "sich" : "", mid, verb.prefix + verb.infinitive));
      break;
    default:
      break;
  }
  return out;
}

// Nomen ------------------------------------------------------------------------------------------------------------

/** Mehrzahl häufiger Nomen, die keiner sicheren Regel folgen: Artikel, Einzahl, Mehrzahl. */
const PLURALS = new Map<string, [article: string, plural: string]>(
  `der Mann Männer,der Baum Bäume,der Stuhl Stühle,der Tisch Tische,der Hund Hunde,der Tag Tage,der Freund Freunde,der Brief Briefe,
der Berg Berge,der Fluss Flüsse,der Zug Züge,der Bus Busse,der Arzt Ärzte,der Sohn Söhne,der Bruder Brüder,der Vater Väter,
der Apfel Äpfel,der Vogel Vögel,der Garten Gärten,der Laden Läden,der Lehrer Lehrer,der Schüler Schüler,der Wagen Wagen,
der Schlüssel Schlüssel,der Löffel Löffel,der Fisch Fische,der Kopf Köpfe,der Fuß Füße,der Zahn Zähne,der Hut Hüte,der Ball Bälle,
der Platz Plätze,der Raum Räume,der Satz Sätze,der Wald Wälder,der Stein Steine,der Weg Wege,der Monat Monate,der Abend Abende,
der Name Namen,der Mensch Menschen,der Student Studenten,der Junge Jungen,der Nachbar Nachbarn,der Stern Sterne,der Schuh Schuhe,
der Kuchen Kuchen,der Film Filme,der Beruf Berufe,der Computer Computer,der Kühlschrank Kühlschränke,der Schrank Schränke,
die Frau Frauen,die Stadt Städte,die Hand Hände,die Nacht Nächte,die Wand Wände,die Bank Bänke,die Kuh Kühe,die Maus Mäuse,
die Mutter Mütter,die Tochter Töchter,die Schwester Schwestern,die Uhr Uhren,die Tür Türen,die Zahl Zahlen,die Bahn Bahnen,
die Zeit Zeiten,die Welt Welten,die Frucht Früchte,die Wurst Würste,die Nuss Nüsse,die Feder Federn,die Gabel Gabeln,
die Insel Inseln,die Nummer Nummern,die Kartoffel Kartoffeln,das Buch Bücher,das Haus Häuser,das Kind Kinder,das Bild Bilder,
das Land Länder,das Glas Gläser,das Blatt Blätter,das Dorf Dörfer,das Rad Räder,das Wort Wörter,das Ei Eier,das Kleid Kleider,
das Auto Autos,das Foto Fotos,das Kino Kinos,das Sofa Sofas,das Hotel Hotels,das Restaurant Restaurants,das Jahr Jahre,
das Tier Tiere,das Brot Brote,das Bett Betten,das Hemd Hemden,das Ohr Ohren,das Auge Augen,das Fenster Fenster,
das Zimmer Zimmer,das Messer Messer,das Mädchen Mädchen,das Heft Hefte,das Boot Boote,das Schiff Schiffe,das Pferd Pferde,
das Schaf Schafe,das Schwein Schweine,das Geschenk Geschenke,das Flugzeug Flugzeuge,das Fahrrad Fahrräder,das Telefon Telefone`
    .split(",")
    .map((row) => {
      const [article, noun, plural] = row.trim().split(" ") as [string, string, string];
      return [noun, [article, plural]];
    }),
);
const UNCOUNTABLE = new Set("Milch Butter Liebe Ruhe Kälte Hitze Wärme Freude Sonne Erde Sahne Hilfe Geduld Gesundheit Polizei Musik Nahrung Kleidung Bildung Umgebung Medizin Margarine".split(" "));

function nounForms(alternative: string, f: Feature): string[] {
  const text = answerVariants(alternative)[0] ?? "";
  const match = /^(?:(der|die|das) )?(\p{Lu}[\p{L}-]+)$/u.exec(text);
  if (!match || f.negative) return [];
  const [, article, noun] = match as unknown as [string, string | undefined, string];
  if (UNCOUNTABLE.has(noun)) return [];
  if (f.kind === "indefinite") return article ? [`${article === "die" ? "eine" : "ein"} ${noun}`] : [];
  if (f.kind !== "plural") return [];

  const known = PLURALS.get(noun);
  let plural: string | null = null;
  // Gleich geschrieben, anderes Geschlecht („die Bank“/„das Band“): nur wenn der Artikel passt.
  if (known) plural = !article || article === known[0] ? known[1] : null;
  else if (article === "die") {
    if (/(ung|heit|keit|schaft|ion|tät)$/.test(noun)) plural = `${noun}en`;
    else if (/e$/.test(noun)) plural = `${noun}n`;
    else if (/[^aeiou]{1}in$/.test(noun) && noun.length > 5) plural = `${noun}nen`;
  } else if (article === "das" && /(chen|lein)$/.test(noun) && noun.length > 5) plural = noun;
  return plural ? [`die ${plural}`, plural] : [];
}

// Adjektive --------------------------------------------------------------------------------------------------------

const IRREGULAR: Record<string, [string, string]> = {
  gut: ["besser", "besten"], viel: ["mehr", "meisten"], gern: ["lieber", "liebsten"], hoch: ["höher", "höchsten"],
  nah: ["näher", "nächsten"], nahe: ["näher", "nächsten"], groß: ["größer", "größten"],
};
const UMLAUT = new Set("alt arm dumm grob hart jung kalt klug krank kurz lang oft scharf schwach schwarz stark warm".split(" "));
const EITHER_UMLAUT = new Set("blass glatt gesund nass schmal rot fromm krumm".split(" "));
const NOT_COMPARABLE = new Set("tot schwanger einzig ideal optimal maximal minimal ganz kein alle".split(" "));

const umlaut = (s: string) => s.replace(/[aou](?=[^aou]*$)/, (c) => ({ a: "ä", o: "ö", u: "ü" })[c]!);

function degrees(adjective: string): { comparative: string[]; superlative: string[] } {
  const irregular = IRREGULAR[adjective];
  if (irregular) return { comparative: [irregular[0]], superlative: [irregular[1]] };
  const stems = UMLAUT.has(adjective) ? [umlaut(adjective)] : EITHER_UMLAUT.has(adjective) ? [umlaut(adjective), adjective] : [adjective];
  const comparative = stems.map((s) => {
    if (/el$/.test(s)) return `${s.slice(0, -2)}ler`;
    if (/(au|eu)er$/.test(s)) return `${s.slice(0, -2)}rer`;
    return s.endsWith("e") ? `${s}r` : `${s}er`;
  });
  const superlative = stems.flatMap((s) => {
    if (/(end|isch)$/.test(s)) return [`${s}sten`];
    if (/[dtsßzx]$|sch$/.test(s)) return [`${s}esten`];
    if (/(au|eu|ei)$/.test(s)) return [`${s}esten`, `${s}sten`];
    return [`${s}sten`];
  });
  return { comparative, superlative };
}

function adjectiveForms(alternative: string, f: Feature): string[] {
  const word = answerVariants(alternative)[0] ?? "";
  if (!/^[a-zäöüß]{2,}$/.test(word)) return [];
  // Japanische い-Adjektive: „nicht groß“, „war groß“.
  if (f.kind === "present") return f.negative ? [`nicht ${word}`, `ist nicht ${word}`, `es ist nicht ${word}`] : [];
  if (f.kind === "past") {
    const not = f.negative ? "nicht " : "";
    return [`war ${not}${word}`, `es war ${not}${word}`];
  }
  if (NOT_COMPARABLE.has(word)) return [];
  const { comparative, superlative } = degrees(word);
  if (f.kind === "comparative") return comparative;
  if (f.kind !== "superlative") return [];
  return superlative.flatMap((s) => [`am ${s}`, `der ${s.slice(0, -1)}`, `die ${s.slice(0, -1)}`, `das ${s.slice(0, -1)}`]);
}

export function germanGloss(gloss: string, f: Feature): string[] {
  return splitAnswers(gloss).flatMap((alternative) => {
    if (f.pos === "noun") return nounForms(alternative, f);
    if (f.pos === "adjective") return adjectiveForms(alternative, f);
    return parse(alternative).flatMap((phrase) => verbForms(phrase, f));
  });
}
