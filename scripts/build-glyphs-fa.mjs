/**
 * Persische Buchstaben und Ziffern für den Zeichentrainer: Strichpfade (eigene Zeichnung, Raster 109 × 109 wie bei
 * Japanisch), Namen, Laute, verbundene Formen und Beispielwörter.
 *
 *   node scripts/build-glyphs-fa.mjs        # schreibt web/public/glyphs/fa/
 *
 * Schreibregel: erst der Körper (von rechts nach links), dann senkrechte bzw. schräge Zusatzstriche, zuletzt die Punkte.
 */
import { mkdirSync, writeFileSync } from "node:fs";

/** Punkt: winziger Strich, damit Antippen genügt. */
const dot = (x, y) => `M${x} ${y}l1.6 1.2`;

// ---------- Körper ----------
const BOWL = "M92 44C96 58 91 68 76 70C60 73 40 73 28 70C16 66 14 58 18 45";
const JIM = "M32 36C38 27 48 27 58 32C67 36 76 36 84 32C62 36 36 48 33 69C31 89 54 99 84 90";
const DAL = "M46 28C56 36 67 50 69 62C70 72 56 75 34 72";
const RE = "M66 42C71 57 68 73 56 82C50 87 42 90 33 90";
const SIN = "M96 44C98 57 95 64 88 64C81 64 79 57 79 49C79 58 76 64 70 64C63 64 61 57 61 46C63 60 63 71 57 81C50 91 33 92 24 84C17 76 17 66 21 54";
const SAD = "M54 62C61 48 77 34 89 41C99 48 93 62 79 64C68 65 57 65 53 60C50 56 49 52 49 47C52 62 51 74 44 83C37 91 24 91 17 83C12 76 12 67 15 57";
const TA = "M34 66C45 50 65 37 79 43C92 50 87 65 71 68C55 71 36 70 21 68";
const TA_STEM = "M40 14C41 32 41 48 42 64";
const EYN = "M72 29C62 18 46 22 43 33C41 43 52 47 74 43C52 47 34 57 33 72C32 91 56 99 82 89";
const FE = "M88 51C84 57 70 55 70 45C70 34 86 32 89 45C92 59 86 69 71 71C54 74 34 74 24 70C14 66 13 58 17 47";
const QAF = "M80 50C75 56 62 53 63 43C64 32 78 31 81 45C84 62 79 77 66 85C52 93 31 90 25 77C21 69 22 60 25 51";
const KAF = "M44 38C58 44 78 52 85 62C89 70 77 72 62 73C46 74 30 73 22 69C13 65 13 57 17 48";
const KAF_BAR = "M84 14C71 22 57 30 44 38";
const GAF_BAR = "M78 5C66 12 53 20 41 28";
const LAM = "M72 12C73 32 74 54 72 70C69 89 44 95 34 82C28 74 29 65 32 55";
const MIM = "M74 56C66 63 54 62 50 56C47 48 55 40 64 42C74 45 77 55 69 59C60 63 46 59 41 67C38 75 39 88 40 101";
const NUN = "M84 42C91 62 83 85 57 87C32 89 21 71 25 46";
const VAV = "M69 53C61 58 51 54 52 44C54 34 66 33 70 45C75 63 63 82 35 91";
const HE = "M56 34C44 42 35 54 38 66C42 77 66 78 71 66C74 53 67 42 56 34";
const YE = "M84 40C77 27 58 30 58 42C58 54 82 54 82 68C82 85 50 91 34 84C20 77 20 63 26 51";
const ALEF = "M55 16C55 38 55 62 55 88";

/** [Zeichen, Name (lateinisch), Laut, Familie, Striche, verbindet nach links?, Hinweis de/en, Beispiele [Wort, Umschrift, de, en]] */
const LETTERS = [
  ["آ", "alef madde", "ā", "alef", ["M55 32C55 50 55 68 55 90", "M73 20C68 12 61 13 55 17C49 21 42 20 37 12"], 0,
    "Langes, dunkles a wie in „Bahn“. Steht am Wortanfang.", "Long, dark a as in “father”. Used at the start of a word.", [["آب", "āb", "Wasser", "water"], ["آدم", "ādam", "Mensch", "person"]]],
  ["ا", "alef", "ā, a, e, o", "alef", [ALEF], 0,
    "In der Wortmitte und am Ende langes ā; am Anfang trägt es ein kurzes a, e oder o.", "Long ā inside and at the end of a word; at the start it carries a short a, e or o.", [["بابا", "bābā", "Papa", "dad"], ["اسم", "esm", "Name", "name"]]],
  ["ب", "be", "b", "be", [BOWL, dot(54, 88)], 1, "Wie deutsches b. Ein Punkt unten.", "Like English b. One dot below.", [["باد", "bād", "Wind", "wind"], ["شب", "shab", "Nacht", "night"]]],
  ["پ", "pe", "p", "be", [BOWL, dot(63, 84), dot(46, 84), dot(54, 95)], 1, "Wie deutsches p. Drei Punkte unten.", "Like English p. Three dots below.", [["پدر", "pedar", "Vater", "father"], ["توپ", "tup", "Ball", "ball"]]],
  ["ت", "te", "t", "be", [BOWL, dot(63, 40), dot(46, 40)], 1, "Wie deutsches t. Zwei Punkte oben – der häufigste t-Buchstabe.", "Like English t. Two dots above – the most common t.", [["تو", "to", "du", "you"], ["دست", "dast", "Hand", "hand"]]],
  ["ث", "se", "s", "be", [BOWL, dot(63, 42), dot(46, 42), dot(54, 31)], 1, "Scharfes s wie in „Haus“. Selten, fast nur in arabischen Wörtern.", "Sharp s as in “house”. Rare, mostly in Arabic loanwords.", [["ثروت", "servat", "Reichtum", "wealth"], ["مثل", "mesl-e", "wie", "like"]]],
  ["ج", "jim", "dsch / j", "jim", [JIM, dot(60, 66)], 1, "Wie dsch in „Dschungel“. Ein Punkt im Bauch.", "Like j in “jungle”. One dot in the belly.", [["جا", "jā", "Platz", "place"], ["پنج", "panj", "fünf", "five"]]],
  ["چ", "che", "tsch / ch", "jim", [JIM, dot(68, 62), dot(54, 62), dot(61, 73)], 1, "Wie tsch in „Tschüss“. Drei Punkte im Bauch.", "Like ch in “cheese”. Three dots in the belly.", [["چای", "chāy", "Tee", "tea"], ["هیچ", "hich", "nichts", "nothing"]]],
  ["ح", "he (jimi)", "h", "jim", [JIM], 1, "Gehauchtes h. Gleiche Form wie ج, aber ohne Punkt.", "Breathed h. Same shape as ج but without a dot.", [["حال", "hāl", "Befinden", "state, mood"], ["صبح", "sobh", "Morgen", "morning"]]],
  ["خ", "khe", "ch (Bach) / kh", "jim", [JIM, dot(58, 14)], 1, "Wie ch in „Bach“. Ein Punkt oben.", "Like ch in Scottish “loch”. One dot above.", [["خانه", "khāne", "Haus", "house"], ["تلخ", "talkh", "bitter", "bitter"]]],
  ["د", "dāl", "d", "dal", [DAL], 0, "Wie deutsches d. Verbindet sich nicht nach links.", "Like English d. Does not join to the left.", [["در", "dar", "Tür", "door"], ["درد", "dard", "Schmerz", "pain"]]],
  ["ذ", "zāl", "z (stimmhaftes s)", "dal", [DAL, dot(48, 13)], 0, "Stimmhaftes s wie in „Sonne“. Selten.", "Like z in “zoo”. Rare.", [["غذا", "ghazā", "Essen", "food"], ["کاغذ", "kāghaz", "Papier", "paper"]]],
  ["ر", "re", "r", "re", [RE], 0, "Kurz gerolltes r. Reicht unter die Zeile.", "Short, tapped r. Reaches below the line.", [["روز", "ruz", "Tag", "day"], ["کار", "kār", "Arbeit", "work"]]],
  ["ز", "ze", "z (stimmhaftes s)", "re", [RE, dot(62, 24)], 0, "Stimmhaftes s wie in „Sonne“ – der häufigste z-Buchstabe.", "Like z in “zoo” – the most common z.", [["زن", "zan", "Frau", "woman"], ["میز", "miz", "Tisch", "table"]]],
  ["ژ", "zhe", "zh (Garage)", "re", [RE, dot(71, 27), dot(54, 27), dot(62, 15)], 0, "Wie das zweite g in „Garage“. Drei Punkte oben.", "Like s in “measure”. Three dots above.", [["ژاله", "zhāle", "Tau", "dew"], ["ژاپن", "zhāpon", "Japan", "Japan"]]],
  ["س", "sin", "s", "sin", [SIN], 1, "Scharfes s wie in „Haus“: drei Zähne, dann der Bogen.", "Sharp s as in “house”: three teeth, then the bowl.", [["سلام", "salām", "hallo", "hello"], ["کس", "kas", "Person", "person"]]],
  ["ش", "shin", "sch / sh", "sin", [SIN, dot(87, 34), dot(70, 34), dot(79, 23)], 1, "Wie sch in „Schule“. س mit drei Punkten oben.", "Like sh in “shoe”. س with three dots above.", [["شیر", "shir", "Milch, Löwe", "milk, lion"], ["آتش", "ātash", "Feuer", "fire"]]],
  ["ص", "sād", "s", "sad", [SAD], 1, "Klingt genau wie س. Vor allem in arabischen Wörtern.", "Sounds exactly like س. Mostly in Arabic loanwords.", [["صدا", "sedā", "Stimme, Geräusch", "voice, sound"], ["مخصوص", "makhsus", "besonders", "special"]]],
  ["ض", "zād", "z (stimmhaftes s)", "sad", [SAD, dot(74, 23)], 1, "Klingt wie ز. ص mit einem Punkt oben.", "Sounds like ز. ص with one dot above.", [["ضعیف", "za'if", "schwach", "weak"], ["مریض", "mariz", "krank", "ill"]]],
  ["ط", "tā", "t", "ta", [TA, TA_STEM], 1, "Klingt genau wie ت. Erst der Bogen, dann der senkrechte Strich.", "Sounds exactly like ت. First the loop, then the upright.", [["طلا", "talā", "Gold", "gold"], ["خط", "khat", "Linie, Schrift", "line, script"]]],
  ["ظ", "zā", "z (stimmhaftes s)", "ta", [TA, TA_STEM, dot(66, 26)], 1, "Klingt wie ز. ط mit einem Punkt.", "Sounds like ز. ط with one dot.", [["ظهر", "zohr", "Mittag", "noon"], ["حافظ", "hāfez", "Hafis (Dichter)", "Hafez (poet)"]]],
  ["ع", "eyn", "' (kurze Pause)", "eyn", [EYN], 1, "Kein eigener Laut: kleine Pause oder gedehnter Vokal.", "No sound of its own: a slight pause or a longer vowel.", [["عدد", "adad", "Zahl", "number"], ["شروع", "shoru'", "Anfang", "start"]]],
  ["غ", "gheyn", "gh", "eyn", [EYN, dot(58, 8)], 1, "Tief in der Kehle, ähnlich dem deutschen Zäpfchen-r.", "Deep in the throat, similar to a French r.", [["غذا", "ghazā", "Essen", "food"], ["باغ", "bāgh", "Garten", "garden"]]],
  ["ف", "fe", "f", "fe", [FE, dot(79, 19)], 1, "Wie deutsches f. Ein Punkt oben, flacher Bogen.", "Like English f. One dot above, flat bowl.", [["فردا", "fardā", "morgen", "tomorrow"], ["برف", "barf", "Schnee", "snow"]]],
  ["ق", "ghāf", "gh / q", "fe", [QAF, dot(80, 18), dot(63, 18)], 1, "In Teheran wie غ gesprochen. Zwei Punkte, tiefer Bogen.", "In Tehran pronounced like غ. Two dots, deep bowl.", [["قلب", "ghalb", "Herz", "heart"], ["اتاق", "otāgh", "Zimmer", "room"]]],
  ["ک", "kāf", "k", "kaf", [KAF, KAF_BAR], 1, "Wie deutsches k. Erst der Körper, dann der schräge Strich.", "Like English k. First the body, then the slanted bar.", [["کتاب", "ketāb", "Buch", "book"], ["نمک", "namak", "Salz", "salt"]]],
  ["گ", "gāf", "g", "kaf", [KAF, KAF_BAR, GAF_BAR], 1, "Wie deutsches g. ک mit zweitem Schrägstrich.", "Like English g in “go”. ک with a second bar.", [["گل", "gol", "Blume", "flower"], ["برگ", "barg", "Blatt", "leaf"]]],
  ["ل", "lām", "l", "lam", [LAM], 1, "Wie deutsches l. Vor ا verschmilzt es zu لا.", "Like English l. Before ا it merges into لا.", [["لب", "lab", "Lippe", "lip"], ["سال", "sāl", "Jahr", "year"]]],
  ["م", "mim", "m", "mim", [MIM], 1, "Wie deutsches m: kleiner Kringel, dann nach unten.", "Like English m: a small loop, then down.", [["مادر", "mādar", "Mutter", "mother"], ["چشم", "cheshm", "Auge", "eye"]]],
  ["ن", "nun", "n", "nun", [NUN, dot(55, 42)], 1, "Wie deutsches n. Tiefer Bogen mit einem Punkt.", "Like English n. A deep bowl with one dot.", [["نان", "nān", "Brot", "bread"], ["من", "man", "ich", "I"]]],
  ["و", "vāv", "w, u, o / v", "vav", [VAV], 0, "Wie w in „Wasser“, langes u oder o.", "Like v in “very”, long u or o.", [["وقت", "vaght", "Zeit", "time"], ["دو", "do", "zwei", "two"]]],
  ["ه", "he (do-cheshm)", "h, -e", "he", [HE], 1, "Wie h; am Wortende meist nur ein kurzes e.", "Like h; at the end of a word usually just a short e.", [["هوا", "havā", "Luft, Wetter", "air, weather"], ["ماه", "māh", "Mond, Monat", "moon, month"]]],
  ["ی", "ye", "y, i / y, ee", "ye", [YE], 1, "Wie j in „ja“ oder langes i. Am Anfang und in der Mitte mit zwei Punkten unten.", "Like y in “yes” or ee in “see”. Two dots below at the start and in the middle.", [["یک", "yek", "eins", "one"], ["ماهی", "māhi", "Fisch", "fish"]]],
];

const FAMILY_FORMS = { be: "ب پ ت ث", jim: "ج چ ح خ", dal: "د ذ", re: "ر ز ژ", sin: "س ش", sad: "ص ض", ta: "ط ظ", eyn: "ع غ", fe: "ف ق", kaf: "ک گ" };

const STEM = "M40 18C47 34 51 60 51 90";
const DIGITS = [
  ["۰", "sefr", "0", "صفر", ["M55 46C46 46 43 61 54 62C66 62 66 47 55 46"]],
  ["۱", "yek", "1", "یک", ["M47 18C54 34 58 60 58 90"]],
  ["۲", "do", "2", "دو", [STEM, "M74 18C74 34 56 42 44 29"]],
  ["۳", "se", "3", "سه", [STEM, "M82 18C82 34 66 38 63 23C62 38 51 41 43 27"]],
  ["۴", "chahār", "4", "چهار", [STEM, "M78 20C63 15 56 28 64 35C70 40 76 39 82 36C70 44 57 46 48 40"]],
  ["۵", "panj", "5", "پنج", ["M54 22C42 42 29 60 31 75C34 90 51 88 54 73C57 88 74 90 77 75C79 60 66 42 54 22"]],
  ["۶", "shesh", "6", "شش", ["M72 24C54 16 38 32 47 43C53 50 64 47 74 42C56 53 42 70 36 90"]],
  ["۷", "haft", "7", "هفت", ["M31 20C42 40 50 64 54 90C58 64 66 40 77 20"]],
  ["۸", "hasht", "8", "هشت", ["M31 90C42 70 50 46 54 20C58 46 66 70 77 90"]],
  ["۹", "noh", "9", "نه", ["M70 42C62 52 42 52 43 36C45 18 67 18 70 38C72 56 74 74 79 90"]],
];

const SOURCE = { name: "VoChat (eigene Zeichnung)", url: "/about", license: "CC BY-SA 4.0" };
const glyphs = [];
const letterStrokes = {};
for (const [c, name, sound, family, strokes, joins, de, en, examples] of LETTERS) {
  glyphs.push({
    c, script: "farsi", romaji: sound, name, row: family, strokes: strokes.length, block: "letters",
    // Verbundene Formen mit Verbindungsstrich (Tatweel): Anfang, Mitte, Ende.
    forms: c === "آ" ? null : joins ? [`${c}ـ`, `ـ${c}ـ`, `ـ${c}`] : [null, null, `ـ${c}`],
    note: { de, en },
    examples: examples.map(([w, r, gde, gen]) => ({ w, r, de: gde, en: gen })),
  });
  letterStrokes[c] = strokes;
}
for (const g of glyphs.filter((x) => x.forms)) {
  g.forms.forEach((f, i) => f && glyphs.push({ c: f, script: "farsi_forms", romaji: g.romaji, name: g.name, row: ["start", "middle", "end"][i], base: g.c, strokes: 0, block: "", note: g.note, examples: g.examples }));
}
const digitStrokes = {};
for (const [c, name, value, word, strokes] of DIGITS) {
  glyphs.push({ c, script: "farsi_digits", romaji: value, name, row: "digits", strokes: strokes.length, block: "digits", examples: [{ w: word, r: name, de: value, en: value }] });
  digitStrokes[c] = strokes;
}

const out = new URL("../web/public/glyphs/fa/", import.meta.url);
mkdirSync(new URL("strokes/", out), { recursive: true });
writeFileSync(new URL("index.json", out), JSON.stringify({ lang: "fa", sources: [SOURCE], families: FAMILY_FORMS, glyphs }));
writeFileSync(new URL("strokes/letters.json", out), JSON.stringify(letterStrokes));
writeFileSync(new URL("strokes/digits.json", out), JSON.stringify(digitStrokes));
console.log(`${LETTERS.length} Buchstaben, ${glyphs.filter((g) => g.script === "farsi_forms").length} verbundene Formen, ${DIGITS.length} Ziffern`);
