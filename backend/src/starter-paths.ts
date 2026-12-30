import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { levelLabel, type Cefr, type LangCode, type LocalText, type GlyphScript } from "@vochat/shared";
import { loadThemes, themeId, themeLevel, type ThemeLang } from "./themes.js";

/**
 * Lernpfade: kleine, aufeinander aufbauende Einheiten, so gewählt, dass sich schon nach Einheit 1 einfache Sätze bilden
 * lassen. Sprachen mit Stufen-Dateien (`reference/paths/<sprache>/a1.json` …) decken ganze Niveaus ab; die japanischen
 * Schritte unten sind nur der Rückfall, solange `reference/paths/ja` fehlt. Bitte von Muttersprachlern gegenprüfen lassen.
 */
export type PathLevel = Cefr;
type GlossLang = "de" | "en" | "fa";

export interface StarterWord {
  lemma: string;
  /** Kana (Japanisch) bzw. Umschrift (Persisch); leer, wenn sie dem Lemma entspricht. */
  reading?: string | null;
  pos?: string;
  gender?: string;
  /** Kuratierte Bedeutungen; fehlt die der Muttersprache, kommt sie aus dem Wörterbuch. */
  gloss: Partial<Record<GlossLang, string>>;
  example?: { text: string; de?: string; en?: string; fa?: string };
}

/** Wort einer Einheit: als Objekt oder im alten Format "Lemma|Lesung|Deutsch" (siehe `parseStarterWord`). */
export type StarterEntry = string | StarterWord;

/** Beispielsatz im Original mit Übersetzungen. */
export type StarterSentence = { text: string } & Partial<Record<GlossLang, string>>;

export interface StarterStep {
  title: LocalText;
  description: LocalText;
  level: PathLevel;
  sentences: StarterSentence[];
  words: StarterEntry[];
  /** Geübte Formen (Slot-IDs des Grammatik-Katalogs). */
  grammar?: string[];
}

/** Eine Einheit, wie sie in Dateien und Code steht: im alten Format mit deutschen Texten und Sätzen [Original, Deutsch, Englisch]. */
interface RawStep {
  id?: string;
  title: string | LocalText;
  description: string | LocalText;
  level?: PathLevel;
  sentences: ([text: string, de: string, en: string] | StarterSentence)[];
  words: StarterEntry[];
  grammar?: string[];
}

export function parseStarterWord(raw: StarterEntry): { lemma: string; reading: string | null; de: string; pos?: string; glosses: Partial<Record<GlossLang, string>> } {
  if (typeof raw === "string") {
    const [lemma, reading, de] = raw.split("|");
    const meaning = (de ?? "").trim();
    return { lemma: lemma.trim(), reading: reading?.trim() || null, de: meaning, glosses: meaning ? { de: meaning } : {} };
  }
  return { lemma: raw.lemma, reading: raw.reading || null, de: raw.gloss.de ?? "", ...(raw.pos ? { pos: raw.pos } : {}), glosses: raw.gloss };
}

/** Übersetzungen der Titel und Beschreibungen für Dateien im alten Format (`texts.json`, je Einheiten-ID). */
type Texts = Record<string, { title?: Omit<LocalText, "de">; description?: Omit<LocalText, "de"> }>;

function toStep(raw: RawStep, level: PathLevel, texts: Texts = {}): StarterStep {
  const extra = raw.id ? texts[raw.id] : undefined;
  return {
    title: typeof raw.title === "string" ? { ...extra?.title, de: raw.title } : raw.title,
    description: typeof raw.description === "string" ? { ...extra?.description, de: raw.description } : raw.description,
    level,
    sentences: raw.sentences.map((s) => (Array.isArray(s) ? { text: s[0], de: s[1], en: s[2] } : s)),
    words: raw.words.map((w) => (typeof w === "string" ? fromLine(w) : w)),
    ...(raw.grammar ? { grammar: raw.grammar } : {}),
  };
}

function fromLine(line: string): StarterWord {
  const { lemma, reading, glosses } = parseStarterWord(line);
  return { lemma, reading, gloss: glosses };
}

const JA_FALLBACK: (RawStep & { level: PathLevel })[] = [
  {
    title: "Erste Sätze",
    description: "Ich, du, das hier – sagen, wer du bist, was du magst und Fragen stellen.",
    level: "A1",
    sentences: [
      ["私は学生です。", "Ich bin Student(in).", "I'm a student."],
      ["これは何ですか。", "Was ist das?", "What is this?"],
      ["水をお願いします。", "Wasser, bitte.", "Water, please."],
      ["日本語が分かりますか。", "Verstehst du Japanisch?", "Do you understand Japanese?"],
      ["私は猫が好きです。", "Ich mag Katzen.", "I like cats."],
      ["明日、学校に行きます。", "Morgen gehe ich zur Schule.", "I'm going to school tomorrow."],
    ],
    words: [
      "私|わたし|ich", "あなた||du, Sie", "彼|かれ|er", "彼女|かのじょ|sie (Singular), Freundin", "私たち|わたしたち|wir",
      "これ||dies, das (hier)", "それ||das (da)", "あれ||das (dort drüben)", "ここ||hier", "そこ||da, dort", "あそこ||dort, da drüben",
      "何|なに|was", "誰|だれ|wer", "どこ||wo", "いつ||wann", "どう||wie", "いくら||wie viel, wie teuer",
      "はい||ja", "いいえ||nein", "です||ist, bin, sind (höflich)",
      "は||Themenpartikel (Satzthema)", "が||Subjektpartikel", "を||Objektpartikel", "に||nach, zu; um (Zeit)",
      "で||in, an (Ort einer Handlung); mit", "の||von, Genitivpartikel", "も||auch", "と||und; mit", "か||Fragepartikel",
      "こんにちは||Hallo, guten Tag", "おはよう||Guten Morgen", "こんばんは||Guten Abend", "さようなら||Auf Wiedersehen, Tschüss",
      "ありがとう||danke, vielen Dank", "すみません||Entschuldigung, Verzeihung", "お願いします|おねがいします|bitte (um etwas bitten)",
      "ある||es gibt, da sein (Dinge)", "いる||da sein, sich befinden (Lebewesen)", "行く|いく|gehen, fahren", "来る|くる|kommen",
      "する||machen, tun", "食べる|たべる|essen", "飲む|のむ|trinken", "見る|みる|sehen, schauen, ansehen", "聞く|きく|hören, fragen",
      "話す|はなす|sprechen, reden", "言う|いう|sagen", "読む|よむ|lesen", "書く|かく|schreiben", "買う|かう|kaufen",
      "分かる|わかる|verstehen, begreifen", "好き|すき|mögen, gern haben",
      "人|ひと|Mensch, Person", "男|おとこ|Mann", "女|おんな|Frau", "子供|こども|Kind", "名前|なまえ|Name",
      "日本|にほん|Japan", "日本語|にほんご|Japanisch (Sprache)", "ドイツ||Deutschland", "ドイツ語|ドイツご|Deutsch (Sprache)",
      "学生|がくせい|Student(in)", "先生|せんせい|Lehrer(in)", "友達|ともだち|Freund(in)", "家|いえ|Haus, Zuhause",
      "学校|がっこう|Schule", "水|みず|Wasser", "お茶|おちゃ|Tee", "ご飯|ごはん|Reis, Mahlzeit", "本|ほん|Buch",
      "猫|ねこ|Katze", "犬|いぬ|Hund",
      "今|いま|jetzt", "今日|きょう|heute", "明日|あした|morgen", "昨日|きのう|gestern",
      "一|いち|eins", "二|に|zwei", "三|さん|drei", "四|よん|vier", "五|ご|fünf", "六|ろく|sechs", "七|なな|sieben",
      "八|はち|acht", "九|きゅう|neun", "十|じゅう|zehn",
      "いい||gut", "悪い|わるい|schlecht, schlimm", "大きい|おおきい|groß", "小さい|ちいさい|klein", "新しい|あたらしい|neu",
      "古い|ふるい|alt (Dinge)", "高い|たかい|teuer, hoch", "安い|やすい|billig, günstig", "おいしい||lecker, schmackhaft",
      "とても||sehr", "少し|すこし|ein bisschen, ein wenig", "そう||so", "ない||nicht, nicht vorhanden", "でも||aber", "そして||und dann, und",
    ],
  },
  {
    title: "Alltag",
    description: "Tagesablauf, Familie, Essen und Orte – erzählen, was du jeden Tag machst.",
    level: "A1",
    sentences: [
      ["毎朝コーヒーを飲みます。", "Jeden Morgen trinke ich Kaffee.", "I drink coffee every morning."],
      ["駅はどこですか。", "Wo ist der Bahnhof?", "Where is the station?"],
      ["今日はとても暑いです。", "Heute ist es sehr heiß.", "It's very hot today."],
      ["母と一緒に晩ご飯を作ります。", "Ich koche mit meiner Mutter Abendessen.", "I make dinner with my mother."],
      ["まだ仕事があります。", "Ich habe noch Arbeit.", "I still have work to do."],
    ],
    words: [
      "朝|あさ|Morgen (Tageszeit)", "昼|ひる|Mittag", "夜|よる|Abend, Nacht", "毎日|まいにち|jeden Tag, täglich",
      "毎朝|まいあさ|jeden Morgen", "時間|じかん|Zeit, Stunde", "週|しゅう|Woche", "月|つき|Monat, Mond", "年|とし|Jahr",
      "家族|かぞく|Familie", "父|ちち|(mein) Vater", "母|はは|(meine) Mutter", "兄|あに|älterer Bruder",
      "姉|あね|ältere Schwester", "弟|おとうと|jüngerer Bruder", "妹|いもうと|jüngere Schwester",
      "食べ物|たべもの|Essen, Lebensmittel", "飲み物|のみもの|Getränk", "肉|にく|Fleisch", "魚|さかな|Fisch",
      "野菜|やさい|Gemüse", "果物|くだもの|Obst", "パン||Brot", "卵|たまご|Ei", "コーヒー||Kaffee",
      "牛乳|ぎゅうにゅう|Milch", "ビール||Bier", "朝ご飯|あさごはん|Frühstück", "晩ご飯|ばんごはん|Abendessen",
      "駅|えき|Bahnhof", "店|みせ|Laden, Geschäft", "会社|かいしゃ|Firma", "部屋|へや|Zimmer, Raum", "町|まち|Stadt",
      "国|くに|Land", "病院|びょういん|Krankenhaus", "銀行|ぎんこう|Bank", "トイレ||Toilette, WC", "レストラン||Restaurant",
      "電話|でんわ|Telefon", "車|くるま|Auto, Wagen", "お金|おかね|Geld", "仕事|しごと|Arbeit", "天気|てんき|Wetter",
      "雨|あめ|Regen", "服|ふく|Kleidung", "机|つくえ|Tisch, Schreibtisch", "映画|えいが|Film", "音楽|おんがく|Musik",
      "言葉|ことば|Wort, Sprache",
      "起きる|おきる|aufstehen, aufwachen", "寝る|ねる|schlafen gehen", "働く|はたらく|arbeiten", "住む|すむ|wohnen",
      "待つ|まつ|warten", "帰る|かえる|nach Hause gehen, zurückkehren", "入る|はいる|hineingehen, eintreten", "出る|でる|hinausgehen, verlassen",
      "会う|あう|treffen", "作る|つくる|machen, herstellen, kochen", "使う|つかう|benutzen, verwenden, gebrauchen", "知る|しる|kennen, erfahren, wissen",
      "思う|おもう|denken, meinen, glauben", "勉強する|べんきょうする|lernen, studieren", "休む|やすむ|sich ausruhen, Pause machen", "遊ぶ|あそぶ|spielen",
      "歩く|あるく|zu Fuß gehen, laufen", "洗う|あらう|waschen", "開ける|あける|öffnen, aufmachen", "閉める|しめる|schließen, zumachen",
      "暑い|あつい|heiß (Wetter)", "寒い|さむい|kalt (Wetter)", "忙しい|いそがしい|beschäftigt",
      "楽しい|たのしい|lustig, schön, unterhaltsam", "難しい|むずかしい|schwierig, schwer", "易しい|やさしい|leicht, einfach",
      "早い|はやい|früh", "遅い|おそい|spät, langsam", "多い|おおい|viel(e)", "長い|ながい|lang",
      "元気|げんき|gesund, munter, fit", "静か|しずか|ruhig, still", "有名|ゆうめい|berühmt, bekannt", "大丈夫|だいじょうぶ|in Ordnung, okay",
      "いつも||immer", "よく||oft; gut", "時々|ときどき|manchmal", "まだ||noch", "もう||schon, bereits",
      "一緒に|いっしょに|zusammen, gemeinsam", "から||von, ab; weil", "まで||bis", "ちょっと||ein wenig, ein bisschen", "全部|ぜんぶ|alles, alle",
    ],
  },
  {
    title: "Unterwegs & Gespräche",
    description: "Wege, Fahrkarten, Einkaufen, Körper und Nachfragen – zurechtkommen auf Reisen.",
    level: "A2",
    sentences: [
      ["駅の近くにホテルがあります。", "In der Nähe des Bahnhofs gibt es ein Hotel.", "There is a hotel near the station."],
      ["右に曲がってください。", "Bitte biegen Sie rechts ab.", "Please turn right."],
      ["この切符はいくらですか。", "Wie viel kostet diese Fahrkarte?", "How much is this ticket?"],
      ["頭が痛いです。", "Ich habe Kopfschmerzen.", "I have a headache."],
      ["日本語が少しできます。", "Ich kann ein bisschen Japanisch.", "I can speak a little Japanese."],
    ],
    words: [
      "この||dieser (+ Nomen)", "その||der da (+ Nomen)", "どれ||welches", "どの||welcher (+ Nomen)",
      "どちら||welche(r) von beiden; wohin", "なぜ||warum", "どうして||warum, wieso, weshalb", "何時|なんじ|wie viel Uhr",
      "右|みぎ|rechts", "左|ひだり|links", "前|まえ|vorne, vor", "後ろ|うしろ|hinten", "上|うえ|oben", "下|した|unten",
      "中|なか|innen, in", "外|そと|draußen", "近く|ちかく|Nähe", "近い|ちかい|nah", "遠い|とおい|weit, fern",
      "道|みち|Weg, Straße", "地図|ちず|Landkarte, Karte",
      "電車|でんしゃ|Zug", "バス||Bus", "飛行機|ひこうき|Flugzeug", "タクシー||Taxi", "切符|きっぷ|Fahrkarte, Ticket",
      "ホテル||Hotel", "空港|くうこう|Flughafen", "旅行|りょこう|Reise",
      "百|ひゃく|hundert", "千|せん|tausend", "万|まん|zehntausend", "円|えん|Yen", "半|はん|halb",
      "時|じ|Uhr (Uhrzeit)", "分|ふん|Minute",
      "買い物|かいもの|Einkauf, Einkaufen", "ください||bitte, geben Sie mir", "一つ|ひとつ|eins (Stück)", "二つ|ふたつ|zwei (Stück)",
      "三つ|みっつ|drei (Stück)",
      "嬉しい|うれしい|froh, glücklich, erfreut", "悲しい|かなしい|traurig", "痛い|いたい|schmerzhaft, tut weh", "疲れる|つかれる|müde werden, erschöpft sein",
      "頭|あたま|Kopf", "目|め|Auge", "手|て|Hand", "足|あし|Fuß, Bein", "体|からだ|Körper",
      "病気|びょうき|Krankheit, krank", "薬|くすり|Medikament, Arznei",
      "本当|ほんとう|wirklich, wahr", "多分|たぶん|vielleicht, wahrscheinlich", "例えば|たとえば|zum Beispiel", "だから||deshalb, daher",
      "けど||aber", "意味|いみ|Bedeutung, Sinn", "質問|しつもん|Frage", "答え|こたえ|Antwort", "話|はなし|Gespräch, Geschichte",
      "次|つぎ|nächste(r)", "最初|さいしょ|zuerst, Anfang", "後で|あとで|später, danach", "前に|まえに|vorher, davor",
      "乗る|のる|einsteigen, fahren (mit)", "降りる|おりる|aussteigen", "曲がる|まがる|abbiegen", "着く|つく|ankommen",
      "探す|さがす|suchen", "見つける|みつける|finden", "教える|おしえる|unterrichten, beibringen, zeigen",
      "習う|ならう|lernen (bei jemandem)", "覚える|おぼえる|sich merken, behalten", "忘れる|わすれる|vergessen",
      "始まる|はじまる|beginnen, anfangen", "終わる|おわる|enden, aufhören", "払う|はらう|bezahlen", "送る|おくる|schicken, senden",
      "持つ|もつ|halten, besitzen, tragen", "呼ぶ|よぶ|rufen", "手伝う|てつだう|helfen", "困る|こまる|in Schwierigkeiten sein, Probleme haben",
      "できる||können", "欲しい|ほしい|haben wollen, begehren", "要る|いる|brauchen", "座る|すわる|sich setzen",
      "立つ|たつ|stehen, aufstehen", "止まる|とまる|anhalten, stehenbleiben", "急ぐ|いそぐ|sich beeilen, eilen", "開く|あく|aufgehen, offen sein",
      "危ない|あぶない|gefährlich", "便利|べんり|praktisch, bequem", "簡単|かんたん|einfach, leicht", "大切|たいせつ|wichtig, wertvoll",
    ],
  },
];

/**
 * Niveau-Pfade: eine Datei je Stufe (`reference/paths/<sprache>/a1.json` …), aufgeteilt in thematische Einheiten.
 * Zusammen decken die Einheiten einer Stufe deren ganze Wortliste ab. Prüfen: `node scripts/check-level-paths.mjs <sprache>`.
 */
function levelSteps(lang: LangCode): StarterStep[] {
  const dir = fileURLToPath(new URL(`../reference/paths/${lang}/`, import.meta.url));
  const textsFile = join(dir, "texts.json");
  const texts = existsSync(textsFile) ? (JSON.parse(readFileSync(textsFile, "utf8")) as Texts) : {};
  return (["A1", "A2", "B1", "B2", "C1", "C2"] as const).flatMap((level) => {
    const file = join(dir, `${level.toLowerCase()}.json`);
    if (!existsSync(file)) return [];
    const { units } = JSON.parse(readFileSync(file, "utf8")) as { units: RawStep[] };
    return units.map((u) => toStep(u, level, texts));
  });
}

const FILE_PATHS = (["fa", "de", "ja"] as const).map((lang) => [lang, levelSteps(lang)] as const).filter(([, steps]) => steps.length);

/** Sprachen, deren Schritte ganze Niveaus abdecken: Pfad nach Stufen, und die Niveau-Prüfung nutzt dieselben Wörter. */
export const LEVEL_PATHS: ReadonlySet<LangCode> = new Set<LangCode>(FILE_PATHS.map(([lang]) => lang));

export const STARTER_PATHS: Partial<Record<LangCode, StarterStep[]>> = {
  ja: JA_FALLBACK.map((s) => toStep(s, s.level)),
  ...Object.fromEntries(FILE_PATHS),
};

/** Titel mit vorangestellter Stufe („A1 · Erste Sätze“, Japanisch „N5 · …“) in allen Sprachen. */
export function levelTitle(lang: LangCode, step: StarterStep): LocalText {
  const label = levelLabel(lang, step.level);
  const { de, en, fa } = step.title;
  return { de: `${label} · ${de}`, ...(en ? { en: `${label} · ${en}` } : {}), ...(fa ? { fa: `${label} · ${fa}` } : {}) };
}

/**
 * Empfohlene Reihenfolge: Schrift, Wort-Schritte (Nummer aus STARTER_PATHS) und Sammlungen (Lied,
 * Thema; per ID, fehlt sie in der Datenbank, wird die Station übersprungen).
 */
export type StationSpec =
  | { glyphs: GlyphScript; /** Nur diese Auswahl (Kategorie-ID der Zeichenseite, web/src/lib/glyphs.ts). */ cat?: string }
  | { words: number }
  | { collection: string; note: string; noteText?: LocalText };

/** Lied oder Thema nach der n-ten Einheit einer Stufe (weniger Einheiten: am Ende der Stufe). */
type Extra = { level: PathLevel; after: number; collection: string; note: LocalText };
const extra = (level: PathLevel, after: number, collection: string, de: string, en: string, fa: string): Extra => ({ level, after, collection, note: { de, en, fa } });
const song = (level: PathLevel, after: number, id: string, name: string): Extra =>
  extra(level, after, id, `Lied zum Zuhören: ${name}`, `A song to listen to: ${name}`, `آهنگی برای شنیدن: ${name}`);

const FA_EXTRAS: Extra[] = [
  extra("A1", 3, "theme-fa-opposites", "Gegensatzpaare – groß und klein, heiß und kalt", "Pairs of opposites – big and small, hot and cold", "جفت‌های متضاد – بزرگ و کوچک، گرم و سرد"),
  extra("A1", 8, "theme-fa-colors", "Kleines Thema zum Auflockern", "A small topic for a change of pace", "یک موضوع کوتاه برای تنوع"),
  extra("A1", 12, "theme-fa-small-words", "Fragewörter, Präpositionen und Bindewörter im Überblick", "Question words, prepositions and conjunctions at a glance", "مروری بر کلمه‌های پرسشی، حروف اضافه و حروف ربط"),
  extra("A1", 99, "seed-fa-behet-qol-midam", "Ein erstes Lied – langsam und gut verständlich", "A first song – slow and easy to follow", "اولین آهنگ – آرام و قابل‌فهم"),
  extra("A2", 6, "theme-fa-fruit-vegetables", "Obst und Gemüse für Markt und Küche", "Fruit and vegetables for market and kitchen", "میوه و سبزی برای بازار و آشپزخانه"),
  extra("A2", 12, "seed-fa-sobhet-bekheyr-azizam", "Zweites Lied (Moein) – etwas anspruchsvoller", "Second song (Moein) – a bit more demanding", "آهنگ دوم (معین) – کمی سخت‌تر"),
  extra("A2", 19, "theme-fa-colloquial", "So klingt Persisch im Alltag", "How Persian sounds in everyday life", "فارسی در زندگی روزمره این‌طور شنیده می‌شود"),
  extra("A2", 99, "theme-fa-politeness", "Höfliche Wendungen und Ta'arof – damit klingst du im Gespräch natürlich", "Polite phrases and ta'arof – sound natural in conversation", "عبارت‌های مؤدبانه و تعارف – برای اینکه در گفتگو طبیعی باشید"),
  extra("B1", 5, "theme-fa-storytelling", "Wörter, mit denen Geschichten zusammenhängen", "Words that hold stories together", "کلمه‌هایی که داستان را به هم پیوند می‌دهند"),
  extra("B1", 14, "seed-fa-koochooloo", "Lied von Aref – Alltagssprache aus einem Popsong", "A song by Aref – everyday language from a pop song", "آهنگی از عارف – زبان روزمره در یک ترانهٔ پاپ"),
  extra("B1", 99, "theme-fa-festivals", "Nouruz, Yalda und andere Feste", "Nowruz, Yalda and other festivals", "نوروز، یلدا و جشن‌های دیگر"),
  extra("B2", 10, "theme-fa-literature", "Wortschatz für Romane und Märchen", "Vocabulary for novels and fairy tales", "واژگان برای رمان و افسانه"),
  extra("B2", 20, "theme-fa-idioms", "Redewendungen, die man nicht wörtlich nehmen darf", "Idioms you must not take literally", "اصطلاح‌هایی که نباید تحت‌اللفظی فهمید"),
  extra("B2", 99, "seed-fa-gole-yakh", "Anspruchsvolles Lied von Kourosh Yaghmaei – zum Abschluss", "A demanding song by Kourosh Yaghmaei to finish with", "آهنگی دشوار از کوروش یغمایی برای پایان"),
];

const JA_EXTRAS: Extra[] = [
  extra("A1", 3, "seed-ja-chouchou", "Ein einfaches Kinderlied – zum ersten Mal echte Sprache verstehen", "A simple children's song – understand real language for the first time", "یک ترانهٔ کودکانهٔ ساده – برای اولین بار زبان واقعی را بفهمید"),
  extra("A1", 6, "theme-ja-colors", "Kleines Thema zum Auflockern", "A small topic for a change of pace", "یک موضوع کوتاه برای تنوع"),
  extra("A1", 9, "theme-ja-weekdays", "Wochentage und Monate – dabei die ersten Kanji wiedererkennen", "Weekdays and months – spot your first kanji along the way", "روزهای هفته و ماه‌ها – اولین کانجی‌ها را بشناسید"),
  extra("A1", 14, "theme-ja-animals", "Haus- und Wildtiere", "Pets and wild animals", "حیوانات خانگی و وحشی"),
  song("A1", 99, "seed-ja-sakura", "さくら さくら"),
  extra("A2", 3, "theme-ja-weather", "Jahreszeiten und Wetter – Smalltalk-Klassiker", "Seasons and weather – classic small talk", "فصل‌ها و آب‌وهوا – موضوع همیشگی گپ‌زدن"),
  extra("A2", 8, "theme-ja-clothes", "Kleidung zum Einkaufen und Beschreiben", "Clothes for shopping and describing", "لباس برای خرید و توصیف"),
  extra("A2", 13, "theme-ja-jobs", "Berufe – sagen, was du und andere machen", "Jobs – say what you and others do", "شغل‌ها – بگویید خودتان و دیگران چه‌کاره‌اید"),
  song("A2", 99, "seed-ja-secret-base", "secret base"),
  song("B1", 6, "seed-ja-suzume", "すずめ"),
  song("B1", 99, "seed-ja-lemon", "Lemon"),
  song("B2", 10, "seed-ja-idol", "アイドル"),
  song("B2", 99, "seed-ja-gurenge", "紅蓮華"),
];

/**
 * Alle Einheiten in ihrer Reihenfolge, die festen Extras dazwischen; dazu nach jeder vierten Einheit einer Stufe das
 * nächste noch nicht verwendete Thema, dessen Wörter überwiegend zu dieser Stufe gehören (Reihenfolge wie in themes.json).
 */
function levelRoadmap(lang: ThemeLang, extras: Extra[], placed: Extra[] = []): StationSpec[] {
  const steps = STARTER_PATHS[lang] ?? [];
  const used = new Set([...extras, ...placed].map((e) => e.collection));
  const themes = loadThemes().filter((t) => t.langs.includes(lang));
  const station = (collection: string, note: LocalText): StationSpec => ({ collection, note: note.de, noteText: note });
  return steps.flatMap((step, i): StationSpec[] => {
    const inLevel = steps.slice(0, i + 1).filter((s) => s.level === step.level).length;
    const last = steps[i + 1]?.level !== step.level;
    const out: StationSpec[] = [{ words: i + 1 }];
    for (const e of extras) if (e.level === step.level && (e.after === inLevel || (last && e.after > inLevel))) out.push(station(e.collection, e.note));
    const theme = inLevel % 4 === 0 ? themes.find((t) => !used.has(themeId(t, lang)) && themeLevel(t, lang) === step.level) : undefined;
    if (theme) {
      used.add(themeId(theme, lang));
      out.push(station(themeId(theme, lang), theme.description));
    }
    return out;
  });
}

const JA_FIRST_WORDS = extra("A1", 0, "theme-ja-erste-woerter-japanisch", "Zum Reinkommen: lesen und antworten in Romaji, noch ganz ohne japanische Schrift", "To get started: read and answer in romaji, no Japanese script needed yet", "برای شروع: خواندن و پاسخ دادن با روماجی، هنوز بدون خط ژاپنی");
const JA_KATAKANA_WORDS = extra("A1", 0, "theme-ja-erste-katakana-woerter", "Die neuen Zeichen gleich an Wörtern üben, die du fast schon kennst", "Practise the new characters on words you almost know already", "نویسه‌های تازه را با کلمه‌هایی که تقریباً بلدید تمرین کنید");

/**
 * Japanisch: erste Wörter in Romaji, dann Hiragana, zwei Einheiten, Katakana mit Lehnwörtern, zwanzig einfache Kanji;
 * danach Einheiten, Themen und Lieder im Wechsel, nach der sechsten Einheit alle Kanji der Stufe N5.
 */
function japaneseRoadmap(): StationSpec[] {
  const collection = (e: Extra): StationSpec => ({ collection: e.collection, note: e.note.de, noteText: e.note });
  const out: StationSpec[] = [collection(JA_FIRST_WORDS), { glyphs: "hiragana" }, ...levelRoadmap("ja", JA_EXTRAS, [JA_FIRST_WORDS, JA_KATAKANA_WORDS])];
  const after = (n: number, ...stations: StationSpec[]) => {
    const at = out.findIndex((s) => "words" in s && s.words === n);
    out.splice(at < 0 ? out.length : at + 1, 0, ...stations);
  };
  after(2, { glyphs: "katakana" }, collection(JA_KATAKANA_WORDS), { glyphs: "kanji", cat: "first" });
  after(6, { glyphs: "kanji", cat: "n5" });
  return out;
}

let romaji: Record<string, [string, string?]> | undefined;
/** Umschrift und Furigana der Sätze in den japanischen Einheiten (scripts/build-romaji.mjs). */
export function pathRomaji(): Record<string, [string, string?]> {
  if (!romaji) {
    const file = fileURLToPath(new URL("../reference/examples/ja-romaji.json", import.meta.url));
    romaji = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, [string, string?]>) : {};
  }
  return romaji;
}

/** Persisch: erst das Alphabet, dann die verbundenen Formen; die Ziffern nach der zweiten Einheit. */
function persianRoadmap(): StationSpec[] {
  const out: StationSpec[] = [{ glyphs: "farsi" }, { glyphs: "farsi_forms" }, ...levelRoadmap("fa", FA_EXTRAS)];
  const at = out.findIndex((s) => "words" in s && s.words === 2);
  out.splice(at < 0 ? out.length : at + 1, 0, { glyphs: "farsi_digits" });
  return out;
}

/** Solange es keine japanischen Stufen-Dateien gibt. */
const JA_FALLBACK_ROADMAP: StationSpec[] = [
  { glyphs: "hiragana" },
  { words: 1 },
  { glyphs: "katakana" },
  { collection: "seed-ja-chouchou", note: "Ein einfaches Kinderlied – zum ersten Mal echte Sprache verstehen" },
  { collection: "theme-ja-colors", note: "Kleines Thema zum Auflockern" },
  { words: 2 },
  { glyphs: "kanji" },
  { collection: "theme-ja-weekdays", note: "Wochentage und Jahreszeiten – dabei gleich die ersten Kanji wiedererkennen" },
  { words: 3 },
  { collection: "seed-ja-sakura", note: "Zweites Lied, etwas anspruchsvoller" },
];

export const ROADMAPS: Partial<Record<LangCode, StationSpec[]>> = {
  ja: LEVEL_PATHS.has("ja") ? japaneseRoadmap() : JA_FALLBACK_ROADMAP,
  ...(LEVEL_PATHS.has("fa") ? { fa: persianRoadmap() } : {}),
  ...(LEVEL_PATHS.has("de") ? { de: levelRoadmap("de", []) } : {}),
};
