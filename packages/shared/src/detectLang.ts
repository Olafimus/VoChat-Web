import type { LangCode } from "./languages.js";

/**
 * Sprache eines kurzen Texts erkennen, ohne Netz und ohne Modell: Schriftzeichen entscheiden über Persisch und Japanisch,
 * bei lateinischer Schrift zählen häufige Wörter, Sonderzeichen und Endungen. Lieber `null` als falsch geraten, denn an der
 * Sprache hängen Übersetzungen und Auswertungen. Jede Nachricht wird einzeln betrachtet, nie der ganze Chat.
 */
type Latin = "de" | "en" | "es";

const COMMON: Record<Latin, string> = {
  de: `der die das den dem des ein eine einen einem einer eines und oder aber doch nicht kein keine keinen ich du er sie es wir ihr mich mir dich dir ihn ihm uns euch ihnen sich mein meine meinen dein deine sein seine unser unsere
    ist bin bist sind seid war waren wäre hat habe haben hast habt hatte hatten hätte wird werde werden wirst wurde würde kann kannst können konnte muss musst müssen soll sollte will willst wollen wollte möchte mag darf geht gehe gehen geh gibt macht mache machen mach gemacht weiß weißt sagen sagt komm kommt komme kommen lass
    in im am an auf aus bei beim mit nach von vom vor zu zum zur für über unter durch gegen ohne um bis seit als wie wo was wer wann warum wieso welche welcher wenn weil dass ob auch noch schon nur sehr so mehr viel viele heute morgen gestern jetzt gleich immer nie wieder dann denn da hier dort mal ja nein bitte danke hallo tschüss guten gute gut okay klar genau vielleicht wirklich einfach alles nichts etwas man bisschen lange zeit tag abend nacht wort wörter deutsch hey na super schön toll leider gerade eigentlich trotzdem natürlich spät später zuhause arbeit essen`,
  en: `the a an and or but not no yes i you he she it we they me him her us them my your his its our their this that these those there here
    is am are was were be been being have has had do does did don't didn't doesn't can can't could will would should shall may might must won't i'm it's that's you're i'll i've let's isn't
    in on at to of for from with by about into over after before between without under up down out off as than if because so when while where what who why how which
    all any some more most much many very just only also too again now then today tomorrow yesterday tonight always never ever still already maybe really please thanks thank hello hi hey bye good great nice fine well sure okay sorry know think want need like love go going gonna get got come see say said tell make made time day night morning week way thing things people one two first new old little long right left back work home english word words mean means yeah nope cool lol see later soon`,
  es: `el la los las un una unos unas y e o u pero no sí si que qué de del al a en con por para sin sobre entre hasta desde como cómo cuando cuándo donde dónde quien quién cuál porque yo tú él ella nosotros ellos ellas usted ustedes me te se nos le les lo mi mis tu tus su sus nuestro nuestra este esta esto estos estas ese esa eso aquel
    es soy eres somos son era fue ser estar estoy está estás estamos están estaba he has ha hemos han había hay tengo tienes tiene tenemos tienen quiero quieres quiere puedo puedes puede voy vas va vamos van hacer hago haces hace hizo hecho decir dice sé sabes sabe ver veo creo gusta gustan
    muy más menos mucho mucha muchos poco poca todo toda todos nada algo también ya aún todavía siempre nunca ahora hoy mañana ayer noche día días tarde luego después antes aquí allí ahí así bien mal bueno buena buenos buenas hola adiós gracias favor vale claro casa tiempo año años vez dos hombre mujer amigo amiga trabajo palabra español qué tal hasta comí comer`,
};
const LATIN: Latin[] = ["de", "en", "es"];
/** Wort → Sprachen, in denen es häufig ist. „no“ oder „war“ verraten wenig, „nicht“ fast alles. */
const WORDS = new Map<string, Latin[]>();
for (const lang of LATIN) for (const w of new Set(COMMON[lang].split(/\s+/))) WORDS.set(w, [...(WORDS.get(w) ?? []), lang]);

const ENDINGS: Record<Latin, RegExp> = {
  de: /(ung|ungen|lich|liche|lichen|keit|heit|isch|ische|ischen|chen|schaft|eln|ieren|iert|cht|chst|tz)$|^(ge\p{L}{3,}(t|en)|sch|zw|pf|ver\p{L}{3,}|auf\p{L}{3,}|ein\p{L}{3,})/u,
  en: /(ing|tion|ly|ness|ght|ould|ough|ck|sh|th|wn|ful|less|ment|'s|'re|'ve|n't)$|^(wh|th|kn|wr)/u,
  es: /(ción|ciones|dad|mente|ado|ada|ados|adas|ido|idos|ando|iendo|amos|emos|imos|aba|aban|ito|ita|oso|osa|ría|illo|eza)$|^(ll)/u,
};
const MARKS: Record<Latin, RegExp> = { de: /[äöüß]/u, en: /[^\s\S]/u, es: /[áéíóúñ]/u };
const URLS = /\b(?:https?:\/\/|www\.)\S+|\S+@\S+\.\S+|[@#]\p{L}[\p{L}\p{N}_]*/giu;
const WORD = /\p{L}[\p{L}\p{M}\u200c'’-]*/gu;
const ARABIC = /\p{Script=Arabic}/u;
const JAPANESE = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Han}]/u;
/** Kommen nur im Arabischen vor, das die App nicht kennt: كتابة ist kein persisches Wort. */
const ARABIC_ONLY = /[ةىأإ]/u;
const PERSIAN_ONLY = /[پچژگیک]/u;

type Script = "arabic" | "japanese" | "latin" | "other";
const scriptOf = (word: string): Script => (ARABIC.test(word) ? "arabic" : JAPANESE.test(word) ? "japanese" : /\p{Script=Latin}/u.test(word) ? "latin" : "other");

function latinLang(text: string, prefer: readonly string[]): Latin | null {
  const score: Record<Latin, number> = { de: 0, en: 0, es: 0 };
  let words = 0;
  for (const m of text.matchAll(WORD)) {
    if (scriptOf(m[0]) !== "latin") continue;
    words++;
    const raw = m[0].replace(/’/g, "'");
    const word = raw.toLowerCase();
    const known = WORDS.get(word);
    for (const lang of known ?? []) score[lang] += known!.length === 1 ? 2 : 1 / known!.length;
    for (const lang of LATIN) {
      if (MARKS[lang].test(word)) score[lang] += 1.5;
      if (!known && ENDINGS[lang].test(word)) score[lang] += 0.7;
    }
    if (!known && /[^n]o$|[^i]a$|os$|as$/.test(word) && word.length > 3) score.es += 0.3;
    // Großgeschriebenes mitten im Satz: deutsche Nomen (oder Namen).
    if (!known && m.index > 0 && word.length > 2 && /^\p{Lu}\p{Ll}/u.test(raw) && /[\p{Ll},]\s$/u.test(text.slice(0, m.index))) score.de += 0.5;
  }
  if (/[¿¡]/.test(text)) score.es += 3;
  if (!words) return null;
  for (const lang of LATIN) if (score[lang] > 0 && prefer.includes(lang)) score[lang] += 0.4;
  const [best, second] = [...LATIN].sort((a, b) => score[b] - score[a]) as [Latin, Latin, Latin];
  const lead = score[best] - score[second];
  // Zu wenig Hinweise (Namen, „haha“) oder eine andere Sprache in lateinischer Schrift.
  if (score[best] < 0.9 || lead < 0.35 || (words >= 4 && score[best] / words < 0.35)) return null;
  return best;
}

/** Sprache eines Texts; `prefer`: Sprachen der Person, sie geben bei Gleichstand den Ausschlag. */
export function detectLang(text: string, prefer: readonly string[] = []): LangCode | null {
  const plain = text.normalize("NFC").replace(URLS, " ");
  let [arabic, japanese, latin] = [0, 0, 0];
  for (const m of plain.matchAll(WORD)) {
    const script = scriptOf(m[0]);
    if (script === "arabic") arabic += m[0].length;
    // Ein Kanji trägt so viel wie ein ganzes kurzes Wort.
    else if (script === "japanese") japanese += m[0].length * 2;
    else if (script === "latin") latin += m[0].length;
  }
  if (arabic + japanese + latin === 0) return null;
  if (arabic >= japanese && arabic >= latin) return ARABIC_ONLY.test(plain) && !PERSIAN_ONLY.test(plain) ? null : "fa";
  if (japanese >= latin) return "ja";
  return latinLang(plain, prefer);
}

export interface LangSegment {
  lang: LangCode | null;
  text: string;
}

/**
 * Text in Abschnitte je Sprache zerlegen; zusammengesetzt ergeben sie wieder genau den Text. `main` ist die (erkannte oder von
 * Hand gesetzte) Sprache der Nachricht. Persische und japanische Wörter in einem deutschen Satz gehören zu ihrer eigenen
 * Sprache, ebenso ganze Sätze, die eindeutig in einer anderen Sprache stehen.
 */
export function langSegments(text: string, main: LangCode | null, prefer: readonly string[] = []): LangSegment[] {
  const out: LangSegment[] = [];
  const push = (lang: LangCode | null, part: string) => {
    const last = out[out.length - 1];
    if (last && last.lang === lang) last.text += part;
    else if (part) out.push({ lang, text: part });
  };
  // Arabisch kennt die App nicht; es soll nicht als Persisch gelten.
  const arabic = main !== "fa" && ARABIC_ONLY.test(text) && !PERSIAN_ONLY.test(text) ? null : "fa";
  const latinMain = main === "de" || main === "en" || main === "es" ? main : latinLang(text, prefer);
  for (const sentence of text.match(/[^.!?؟。！？\n]*[.!?؟。！？\n]*\s*/gu) ?? []) {
    if (!sentence) continue;
    const own = (sentence.match(WORD)?.length ?? 0) >= 4 ? latinLang(sentence.replace(URLS, " "), latinMain ? [latinMain] : prefer) : null;
    let at = 0;
    for (const m of sentence.matchAll(WORD)) {
      const script = scriptOf(m[0]);
      const lang = script === "arabic" ? arabic : script === "japanese" ? "ja" : script === "latin" ? (own ?? latinMain) : null;
      // Leer- und Satzzeichen bleiben beim Abschnitt davor.
      const gap = sentence.slice(at, m.index);
      if (gap) push(out.length ? out[out.length - 1]!.lang : lang, gap);
      push(lang, m[0]);
      at = m.index + m[0].length;
    }
    if (at < sentence.length) push(out.length ? out[out.length - 1]!.lang : null, sentence.slice(at));
  }
  return out;
}
