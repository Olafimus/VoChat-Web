import { describe, expect, it } from "vitest";
import { formGloss } from "../src/formGloss.js";
import type { LangCode } from "../src/languages.js";
import { de } from "../src/morph/de.js";
import { en } from "../src/morph/en.js";
import { es } from "../src/morph/es.js";
import { fa } from "../src/morph/fa.js";
import { ja } from "../src/morph/ja.js";
import type { GrammarCatalog } from "../src/morph/types.js";

const slotOf = (catalog: GrammarCatalog, id: string) => {
  const found = catalog.slots.find((s) => s.id === id);
  if (!found) throw new Error(`Slot ${catalog.lang}/${id} fehlt`);
  return found;
};
const gloss = (word: string | string[], id: string, native: LangCode = "de", catalog: GrammarCatalog = fa) =>
  formGloss(typeof word === "string" ? [word] : word, native, slotOf(catalog, id));
const persons = (word: string, prefix: string) => ["1s", "2s", "3s", "1p", "2p", "3p"].map((p) => gloss(word, `${prefix}.${p}`).main);

describe("Deutsch: Präsens alle Personen", () => {
  it.each([
    ["gehen", "ich gehe, du gehst, er geht, wir gehen, ihr geht, sie gehen"],
    ["kommen", "ich komme, du kommst, er kommt, wir kommen, ihr kommt, sie kommen"],
    ["ankommen", "ich komme an, du kommst an, er kommt an, wir kommen an, ihr kommt an, sie kommen an"],
    ["sein", "ich bin, du bist, er ist, wir sind, ihr seid, sie sind"],
    ["haben", "ich habe, du hast, er hat, wir haben, ihr habt, sie haben"],
    ["werden", "ich werde, du wirst, er wird, wir werden, ihr werdet, sie werden"],
    ["können", "ich kann, du kannst, er kann, wir können, ihr könnt, sie können"],
    ["wissen", "ich weiß, du weißt, er weiß, wir wissen, ihr wisst, sie wissen"],
    ["essen", "ich esse, du isst, er isst, wir essen, ihr esst, sie essen"],
    ["nehmen", "ich nehme, du nimmst, er nimmt, wir nehmen, ihr nehmt, sie nehmen"],
    ["lesen", "ich lese, du liest, er liest, wir lesen, ihr lest, sie lesen"],
    ["fahren", "ich fahre, du fährst, er fährt, wir fahren, ihr fahrt, sie fahren"],
    ["schlafen", "ich schlafe, du schläfst, er schläft, wir schlafen, ihr schlaft, sie schlafen"],
    ["laufen", "ich laufe, du läufst, er läuft, wir laufen, ihr lauft, sie laufen"],
    ["sprechen", "ich spreche, du sprichst, er spricht, wir sprechen, ihr sprecht, sie sprechen"],
    ["vergessen", "ich vergesse, du vergisst, er vergisst, wir vergessen, ihr vergesst, sie vergessen"],
    ["arbeiten", "ich arbeite, du arbeitest, er arbeitet, wir arbeiten, ihr arbeitet, sie arbeiten"],
    ["warten", "ich warte, du wartest, er wartet, wir warten, ihr wartet, sie warten"],
    ["öffnen", "ich öffne, du öffnest, er öffnet, wir öffnen, ihr öffnet, sie öffnen"],
    ["sammeln", "ich sammle, du sammelst, er sammelt, wir sammeln, ihr sammelt, sie sammeln"],
    ["wandern", "ich wandere, du wanderst, er wandert, wir wandern, ihr wandert, sie wandern"],
    ["reisen", "ich reise, du reist, er reist, wir reisen, ihr reist, sie reisen"],
    ["tanzen", "ich tanze, du tanzt, er tanzt, wir tanzen, ihr tanzt, sie tanzen"],
    ["aufstehen", "ich stehe auf, du stehst auf, er steht auf, wir stehen auf, ihr steht auf, sie stehen auf"],
    ["sich erinnern", "ich erinnere mich, du erinnerst dich, er erinnert sich, wir erinnern uns, ihr erinnert euch, sie erinnern sich"],
    ["sich freuen", "ich freue mich, du freust dich, er freut sich, wir freuen uns, ihr freut euch, sie freuen sich"],
    ["Angst haben", "ich habe Angst, du hast Angst, er hat Angst, wir haben Angst, ihr habt Angst, sie haben Angst"],
  ])("%s", (word, expected) => {
    expect(persons(word, "present").join(", ")).toBe(expected);
  });
});

describe("Deutsch: Vergangenheit", () => {
  it.each([
    ["gehen", "ich ging", "ich bin gegangen"],
    ["kommen", "ich kam", "ich bin gekommen"],
    ["ankommen", "ich kam an", "ich bin angekommen"],
    ["sein", "ich war", "ich bin gewesen"],
    ["haben", "ich hatte", "ich habe gehabt"],
    ["werden", "ich wurde", "ich bin geworden"],
    ["können", "ich konnte", "ich habe gekonnt"],
    ["wissen", "ich wusste", "ich habe gewusst"],
    ["essen", "ich aß", "ich habe gegessen"],
    ["nehmen", "ich nahm", "ich habe genommen"],
    ["lesen", "ich las", "ich habe gelesen"],
    ["fahren", "ich fuhr", "ich bin gefahren"],
    ["schlafen", "ich schlief", "ich habe geschlafen"],
    ["laufen", "ich lief", "ich bin gelaufen"],
    ["sprechen", "ich sprach", "ich habe gesprochen"],
    ["vergessen", "ich vergaß", "ich habe vergessen"],
    ["arbeiten", "ich arbeitete", "ich habe gearbeitet"],
    ["warten", "ich wartete", "ich habe gewartet"],
    ["öffnen", "ich öffnete", "ich habe geöffnet"],
    ["sammeln", "ich sammelte", "ich habe gesammelt"],
    ["wandern", "ich wanderte", "ich bin gewandert"],
    ["reisen", "ich reiste", "ich bin gereist"],
    ["tanzen", "ich tanzte", "ich habe getanzt"],
    ["studieren", "ich studierte", "ich habe studiert"],
    ["fotografieren", "ich fotografierte", "ich habe fotografiert"],
    ["verstehen", "ich verstand", "ich habe verstanden"],
    ["bekommen", "ich bekam", "ich habe bekommen"],
    ["aufstehen", "ich stand auf", "ich bin aufgestanden"],
    ["fernsehen", "ich sah fern", "ich habe ferngesehen"],
    ["anrufen", "ich rief an", "ich habe angerufen"],
    ["einkaufen", "ich kaufte ein", "ich habe eingekauft"],
    ["kennenlernen", "ich lernte kennen", "ich habe kennengelernt"],
    ["sich erinnern", "ich erinnerte mich", "ich habe mich erinnert"],
    ["sich freuen", "ich freute mich", "ich habe mich gefreut"],
    ["Angst haben", "ich hatte Angst", "ich habe Angst gehabt"],
    ["begleiten", "ich begleitete", "ich habe begleitet"],
    ["vorbereiten", "ich bereitete vor", "ich habe vorbereitet"],
    ["gewöhnen", "ich gewöhnte", "ich habe gewöhnt"],
    ["heiraten", "ich heiratete", "ich habe geheiratet"],
    ["antworten", "ich antwortete", "ich habe geantwortet"],
    ["aufhängen", "ich hängte auf", "ich habe aufgehängt"],
    ["vergeben", "ich vergab", "ich habe vergeben"],
    ["vergehen", "ich verging", "ich bin vergangen"],
    ["erhalten", "ich erhielt", "ich habe erhalten"],
    ["weggeben", "ich gab weg", "ich habe weggegeben"],
  ])("%s: Präteritum, auch als Perfekt", (word, main, perfect) => {
    const result = gloss(word, "past.1s");
    expect(result.main).toBe(main);
    expect(result.all).toContain(perfect);
  });
});

describe("Deutsch: weitere Formen", () => {
  it("3. Person nimmt er, sie, es", () => {
    expect(gloss("gehen", "present.3s").all).toEqual(["er geht", "sie geht", "es geht", "er/sie geht", "er/sie/es geht"]);
  });
  it("ihr auch als Sie", () => {
    expect(gloss("gehen", "present.2p").all).toEqual(["ihr geht", "Sie gehen"]);
    expect(gloss("sich freuen", "present.2p").all).toContain("Sie freuen sich");
  });
  it("Verneinung", () => {
    expect(gloss("gehen", "present.neg.1s").main).toBe("ich gehe nicht");
    expect(gloss("ankommen", "past.neg.3s").main).toBe("er kam nicht an");
    expect(gloss("Angst haben", "present.neg.1s").main).toBe("ich habe keine Angst");
    expect(gloss("sich erinnern", "present.neg.1s").main).toBe("ich erinnere mich nicht");
    expect(gloss("Fußball spielen", "present.neg.1s").all).toEqual(["ich spiele nicht Fußball", "ich spiele keinen Fußball"]);
  });
  it("Perfekt, Plusquamperfekt, Futur", () => {
    expect(gloss("ankommen", "perfect.3s").main).toBe("er ist angekommen");
    expect(gloss("sehen", "pluperfect.1p").main).toBe("wir hatten gesehen");
    expect(gloss("sich erinnern", "future.2s").main).toBe("du wirst dich erinnern");
  });
  it("Imperfekt", () => {
    const result = gloss("gehen", "imperfect.1s");
    expect(result.main).toBe("ich ging");
    expect(result.all).toContain("früher ging ich");
    expect(result.all).toContain("ich ging früher");
  });
  it("Imperativ", () => {
    expect(gloss("gehen", "imperative.2s").main).toBe("geh!");
    expect(gloss("gehen", "imperative.2p").all).toEqual(["geht!", "gehen Sie!"]);
    expect(gloss("gehen", "imperative.neg.2s").main).toBe("geh nicht!");
    expect(gloss("ankommen", "imperative.2s").main).toBe("komm an!");
    expect(gloss("nehmen", "imperative.2s").main).toBe("nimm!");
    expect(gloss("warten", "imperative.2s").main).toBe("warte!");
    expect(gloss("sein", "imperative.2s").main).toBe("sei!");
    expect(gloss("sich freuen", "imperative.2s").main).toBe("freu dich!");
    expect(gloss("können", "imperative.2s").main).toBeNull();
  });
  it("Konjunktiv und Partizip", () => {
    expect(gloss("gehen", "subjunctive.1s").all).toEqual(["dass ich gehe", "ich gehe"]);
    expect(gloss("sich erinnern", "subjunctive.neg.2s").main).toBe("dass du dich nicht erinnerst");
    expect(gloss("aufstehen", "subjunctive.1s").main).toBe("dass ich aufstehe");
    expect(gloss("gehen", "participle").main).toBe("gegangen");
  });
  it("Gefüge, Ergänzungen und Platzhalter", () => {
    expect(gloss("Brot kaufen", "present.1s").main).toBe("ich kaufe Brot");
    expect(gloss("sich Sorgen machen", "present.1s").main).toBe("ich mache mir Sorgen");
    expect(gloss("sich an etw. erinnern", "present.1s").main).toBe("ich erinnere mich an etwas");
    expect(gloss("(etw.) machen", "present.1s").main).toBe("ich mache");
    expect(gloss("auf jemanden warten", "perfect.1s").main).toBe("ich habe auf jemanden gewartet");
  });
  it("jede Bedeutung zählt, die erste brauchbare wird gezeigt", () => {
    const result = gloss(["kommen, ankommen", "gehen; laufen"], "present.1s");
    expect(result.main).toBe("ich komme");
    expect(result.all).toEqual(["ich komme", "ich komme an", "ich gehe", "ich laufe"]);
    expect(gloss(["Ankunft", "ankommen"], "present.1s").main).toBe("ich komme an");
  });
  it("unpersönliche Verben", () => {
    expect(gloss("regnen", "present.3s").main).toBe("es regnet");
    expect(gloss("regnen", "present.1s").main).toBeNull();
  });
  it("japanische Formen ohne Person", () => {
    expect(gloss("gehen", "masu", "de", ja).main).toBe("ich gehe");
    expect(gloss("gehen", "masen", "de", ja).main).toBe("ich gehe nicht");
    expect(gloss("gehen", "ta", "de", ja).all).toContain("er ist gegangen");
    expect(gloss("gehen", "nai", "de", ja).all).toContain("wir gehen nicht");
    expect(gloss("gehen", "tai", "de", ja).main).toBe("ich möchte gehen");
    expect(gloss("essen", "potential", "de", ja).main).toBe("ich kann essen");
    expect(gloss("gehen", "mashou", "de", ja).main).toBe("lass uns gehen");
    expect(gloss("gehen", "imperative", "de", ja).all).toEqual(["geh!", "gehe!", "geht!", "gehen Sie!"]);
  });
  it("Formen aus anderen Katalogen", () => {
    expect(gloss("gehen", "present.3s", "de", en).main).toBe("er geht");
    expect(gloss("gehen", "past", "de", en).main).toBe("ich ging");
    expect(gloss("gehen", "conditional.1s", "de", es).main).toBe("ich würde gehen");
    expect(gloss("gehen", "subjunctive2.3s", "de", de).main).toBe("er ginge");
    expect(gloss("machen", "subjunctive2.3s", "de", de).main).toBe("er würde machen");
  });
});

describe("Deutsch: echte Wörterbuch-Bedeutungen", () => {
  it.each([
    ["irreführen", "er führt irre", "irregeführt"],
    ["fertigmachen", "er macht fertig", "fertiggemacht"],
    ["klarmachen", "er macht klar", "klargemacht"],
    ["darlegen", "er legt dar", "dargelegt"],
    ["bereitstellen", "er stellt bereit", "bereitgestellt"],
    ["emporziehen", "er zieht empor", "emporgezogen"],
    ["wehtun", "er tut weh", "wehgetan"],
    ["anzünden", "er zündet an", "angezündet"],
    ["aufklären", "er klärt auf", "aufgeklärt"],
    ["umrühren", "er rührt um", "umgerührt"],
    ["umsetzen", "er setzt um", "umgesetzt"],
    ["nachahmen", "er ahmt nach", "nachgeahmt"],
    ["ausrasten", "er rastet aus", "ausgerastet"],
    ["umkippen", "er kippt um", "umgekippt"],
    ["hinzufügen", "er fügt hinzu", "hinzugefügt"],
    ["zusammenprallen", "er prallt zusammen", "zusammengeprallt"],
    ["wiedererkennen", "er erkennt wieder", "wiedererkannt"],
    ["achtgeben", "er gibt acht", "achtgegeben"],
    ["durchhalten", "er hält durch", "durchgehalten"],
    ["freilassen", "er lässt frei", "freigelassen"],
    ["abstauben", "er staubt ab", "abgestaubt"],
    ["durcheinanderbringen", "er bringt durcheinander", "durcheinandergebracht"],
    ["überreden", "er überredet", "überredet"],
    ["unterschätzen", "er unterschätzt", "unterschätzt"],
    ["übertragen", "er überträgt", "übertragen"],
    ["übertreffen", "er übertrifft", "übertroffen"],
    ["überreichen", "er überreicht", "überreicht"],
    ["unterzeichnen", "er unterzeichnet", "unterzeichnet"],
    ["überarbeiten", "er überarbeitet", "überarbeitet"],
    ["unterliegen", "er unterliegt", "unterlegen"],
    ["zieren", "er ziert", "geziert"],
    ["schmieren", "er schmiert", "geschmiert"],
    ["umarmen", "er umarmt", "umarmt"],
    ["verabschieden", "er verabschiedet", "verabschiedet"],
    ["sich einprägen", "er prägt sich ein", "eingeprägt"],
  ])("%s", (word, present, participle) => {
    expect(gloss(word, "present.3s").main).toBe(present);
    expect(gloss(word, "participle").main).toBe(participle);
  });
  it("Dativ-Reflexive", () => {
    expect(gloss("sich merken", "present.1s").main).toBe("ich merke mir");
    expect(gloss("sich einprägen", "past.1s").main).toBe("ich prägte mir ein");
    expect(gloss("sich wünschen", "present.2s").main).toBe("du wünschst dir");
    expect(gloss("sich vorstellen", "present.1s").all).toEqual(["ich stelle mich vor", "ich stelle mir vor"]);
    expect(gloss("sich selbst etwas vormachen", "present.1s").main).toBe("ich mache mir selbst etwas vor");
  });
  it("Ersatzinfinitiv und „worden“ bleiben offen", () => {
    expect(gloss("warten lassen", "perfect.1s").main).toBeNull();
    expect(gloss("getötet werden", "perfect.1s").main).toBeNull();
    expect(gloss("getötet werden", "participle").main).toBeNull();
    expect(gloss("alt werden", "participle").main).toBe("alt geworden");
    expect(gloss("verschleißen", "participle").main).toBe("verschlissen");
    expect(gloss("getötet werden", "present.1s").main).toBe("ich werde getötet");
  });
  it.each("angenommen zerrieben gefallen unerfahren wahrsagen hinter+sich+lassen es+möge+gedeihen aknun allein wegen offen golden unten Essen verschollen modern nüchtern".split(" "))(
    "keine Form: %s",
    (word) => {
      expect(gloss(word.replaceAll("+", " "), "present.3s")).toEqual({ main: null, all: [] });
    },
  );
  it("Englisch: keine doppelte Mehrzahl oder Steigerung", () => {
    for (const word of ["verses", "children", "thinking"]) expect(gloss(word, "plural", "en").main).toBeNull();
    expect(gloss("easier", "comparative", "en").main).toBeNull();
    expect(gloss("glass", "plural", "en").main).toBe("glasses");
  });
});

describe("Deutsch: Nomen und Adjektive", () => {
  it.each([
    ["das Buch", "die Bücher"],
    ["die Zeitung", "die Zeitungen"],
    ["die Blume", "die Blumen"],
    ["die Freundin", "die Freundinnen"],
    ["das Mädchen", "die Mädchen"],
    ["Haus", "die Häuser"],
  ])("Plural %s", (word, plural) => {
    expect(gloss(word, "plural").main).toBe(plural);
  });
  it("unbestimmt nur mit Artikel", () => {
    expect(gloss("das Buch", "indefinite").main).toBe("ein Buch");
    expect(gloss("die Stadt", "indefinite").main).toBe("eine Stadt");
    expect(gloss("Buch", "indefinite").main).toBeNull();
  });
  it.each([
    ["groß", "größer", "am größten"],
    ["gut", "besser", "am besten"],
    ["alt", "älter", "am ältesten"],
    ["teuer", "teurer", "am teuersten"],
    ["dunkel", "dunkler", "am dunkelsten"],
    ["schwer", "schwerer", "am schwersten"],
    ["heiß", "heißer", "am heißesten"],
    ["leise", "leiser", "am leisesten"],
    ["spannend", "spannender", "am spannendsten"],
    ["neu", "neuer", "am neuesten"],
    ["interessant", "interessanter", "am interessantesten"],
  ])("Steigerung %s", (word, comparative, superlative) => {
    expect(gloss(word, "comparative").main).toBe(comparative);
    expect(gloss(word, "superlative").main).toBe(superlative);
  });
  it("japanische Adjektivformen", () => {
    expect(gloss("teuer", "adj.negative", "de", ja).main).toBe("nicht teuer");
    expect(gloss("teuer", "adj.past", "de", ja).main).toBe("war teuer");
  });
});

describe("Englisch", () => {
  it.each([
    ["to go", "present.3s", "he goes"],
    ["to go", "past.1s", "I went"],
    ["to go", "present.neg.3s", "he does not go"],
    ["to go", "perfect.3s", "he has gone"],
    ["to go", "pluperfect.1s", "I had gone"],
    ["to go", "future.1s", "I will go"],
    ["to go", "imperative.neg.2s", "don't go!"],
    ["to go", "participle", "gone"],
    ["to be", "present.1s", "I am"],
    ["to be", "past.3p", "they were"],
    ["to stop", "past.1s", "I stopped"],
    ["to study", "present.3s", "he studies"],
    ["to look for", "past.1s", "I looked for"],
    ["to enjoy oneself", "present.1s", "I enjoy myself"],
    ["can", "present.1s", "I can"],
  ])("%s, %s", (word, id, expected) => {
    expect(gloss(word, id, "en").main).toBe(expected);
  });
  it("Kurzformen und Perfekt zählen mit", () => {
    expect(gloss("to go", "present.neg.1s", "en").all).toContain("I don't go");
    expect(gloss("to go", "past.1s", "en").all).toContain("I have gone");
  });
  it("Nomen und Adjektive", () => {
    expect(gloss("child", "plural", "en").main).toBe("children");
    expect(gloss("a city", "plural", "en").main).toBe("cities");
    expect(gloss("a book", "indefinite", "en").main).toBe("a book");
    expect(gloss("big", "comparative", "en").main).toBe("bigger");
    expect(gloss("happy", "superlative", "en").main).toBe("the happiest");
    expect(gloss("good", "comparative", "en").main).toBe("better");
    expect(gloss("beautiful", "comparative", "en").main).toBe("more beautiful");
  });
});

describe("Persisch", () => {
  it.each([
    ["رفتن", "present.1s", "من می‌روم", "می‌روم"],
    ["رفتن", "past.3s", "او رفت", "رفت"],
    ["آمدن", "past.neg.1s", "من نیامدم", "نیامدم"],
    ["صحبت کردن", "present.1s", "من صحبت می‌کنم", "صحبت می‌کنم"],
    ["بودن", "present.1p", "ما هستیم", "هستیم"],
  ])("%s, %s", (word, id, main, short) => {
    const result = gloss(word, id, "fa", id.includes("neg") ? fa : de);
    expect(result.main).toBe(main);
    expect(result.all).toContain(short);
  });
  it("Imperativ, Partizip, Steigerung, Plural", () => {
    expect(gloss("رفتن", "imperative.2s", "fa", de).main).toBe("برو");
    expect(gloss("رفتن", "participle", "fa", de).main).toBe("رفته");
    expect(gloss("بزرگ", "comparative", "fa", de).main).toBe("بزرگ‌تر");
    expect(gloss("خوب", "comparative", "fa", de).main).toBe("بهتر");
    expect(gloss("کتاب", "plural", "fa", de).main).toBe("کتاب‌ها");
  });
  it("deutsche Fälle haben keine Entsprechung", () => {
    for (const id of ["accusative", "dative", "genitive"]) expect(gloss("کتاب", id, "fa", de).main).toBeNull();
  });
});

describe("Nullfälle", () => {
  it.each<[string, string, LangCode, GrammarCatalog]>([
    ["eislaufen", "present.1s", "de", fa],
    ["knien", "present.1s", "de", fa],
    ["versuchen zu gehen", "present.1s", "de", fa],
    ["durchschauen", "present.1s", "de", fa],
    ["erschrecken", "past.1s", "de", fa],
    ["Essen", "present.1s", "de", fa],
    ["schnell", "present.1s", "de", fa],
    ["die Wahrheit sagen", "present.neg.1s", "de", fa],
    ["gehen", "present.1s", "es", fa],
    ["gehen", "present.1s", "ja", fa],
    ["gehen", "te", "de", ja],
    ["gehen", "passive", "de", ja],
    ["gehen", "ba", "de", ja],
    ["gehen", "infinitive", "de", de],
    ["Buch", "ezafe", "de", fa],
    ["Buch", "possessive", "de", fa],
    ["die Milch", "plural", "de", fa],
    ["der Sprung", "indefinite", "fa", fa],
    ["to lie", "past.1s", "en", fa],
    ["information", "plural", "en", fa],
    ["رفتن", "present.1s", "de", fa],
    ["", "present.1s", "de", fa],
  ])("%s, %s, %s", (word, id, native, catalog) => {
    expect(gloss(word, id, native, catalog)).toEqual({ main: null, all: [] });
  });
});

describe("alle persischen Lern-Slots", () => {
  const verbs = { de: ["gehen", "kommen"], en: ["to go", "to come"], fa: ["رفتن", "آمدن"] } as const;
  it.each(["de", "en", "fa"] as const)("%s: kein „undefined“, kein doppeltes Leerzeichen", (native) => {
    for (const slot of fa.slots.filter((s) => s.learn)) {
      for (const word of verbs[native]) {
        const { main, all } = formGloss([word], native, slot);
        if (native === "de" && slot.pos === "verb") expect(main, `${word} ${slot.id}`).not.toBeNull();
        for (const text of [main ?? "", ...all]) expect(text, `${word} ${slot.id}`).not.toMatch(/undefined|null| {2}|^ | $/);
      }
    }
  });
});
