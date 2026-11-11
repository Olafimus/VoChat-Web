import type { LangCode } from "@vochat/shared";

/**
 * Kuratierte Einstiegspfade: kleine, aufeinander aufbauende Schritte (~100 Wörter), so gewählt,
 * dass sich schon nach Schritt 1 einfache Sätze bilden lassen – Pronomen, „sein/haben“,
 * Fragewörter, Partikeln bzw. Präpositionen, Grundverben, ein paar Nomen und Adjektive.
 *
 * Wortformat: "Lemma|Lesung|Bedeutung". Lesung = Kana (Japanisch) bzw. Umschrift (Persisch);
 * leer, wenn sie dem Lemma entspricht. Bedeutungen sind deutsch; für andere Muttersprachen
 * kommt die Bedeutung aus dem Wörterbuch. Bitte von Muttersprachlern gegenprüfen lassen.
 */
export interface StarterStep {
  title: string;
  description: string;
  level: "A1" | "A2";
  sentences: [text: string, de: string][];
  words: string[];
}

const JA: StarterStep[] = [
  {
    title: "Erste Sätze",
    description: "Ich, du, das hier – sagen, wer du bist, was du magst und Fragen stellen.",
    level: "A1",
    sentences: [
      ["私は学生です。", "Ich bin Student(in)."],
      ["これは何ですか。", "Was ist das?"],
      ["水をお願いします。", "Wasser, bitte."],
      ["日本語が分かりますか。", "Verstehst du Japanisch?"],
      ["私は猫が好きです。", "Ich mag Katzen."],
      ["明日、学校に行きます。", "Morgen gehe ich zur Schule."],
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
      ["毎朝コーヒーを飲みます。", "Jeden Morgen trinke ich Kaffee."],
      ["駅はどこですか。", "Wo ist der Bahnhof?"],
      ["今日はとても暑いです。", "Heute ist es sehr heiß."],
      ["母と一緒に晩ご飯を作ります。", "Ich koche mit meiner Mutter Abendessen."],
      ["まだ仕事があります。", "Ich habe noch Arbeit."],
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
      ["駅の近くにホテルがあります。", "In der Nähe des Bahnhofs gibt es ein Hotel."],
      ["右に曲がってください。", "Bitte biegen Sie rechts ab."],
      ["この切符はいくらですか。", "Wie viel kostet diese Fahrkarte?"],
      ["頭が痛いです。", "Ich habe Kopfschmerzen."],
      ["日本語が少しできます。", "Ich kann ein bisschen Japanisch."],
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

const FA: StarterStep[] = [
  {
    title: "Erste Sätze",
    description: "Ich, du, das hier – sagen, wer du bist, was du magst und Fragen stellen.",
    level: "A1",
    sentences: [
      ["من دانشجو هستم.", "Ich bin Student(in)."],
      ["این چیست؟", "Was ist das?"],
      ["اسم من … است.", "Mein Name ist …"],
      ["من چای می‌خواهم.", "Ich möchte Tee."],
      ["فارسی می‌فهمی؟", "Verstehst du Persisch?"],
      ["فردا به مدرسه می‌روم.", "Morgen gehe ich zur Schule."],
    ],
    words: [
      "من|man|ich", "تو|to|du", "او|u|er, sie, es", "ما|mā|wir", "شما|šomā|ihr, Sie", "آنها|ānhā|sie (Plural)",
      "این|in|dies, das (hier)", "آن|ān|das, jenes", "اینجا|injā|hier", "آنجا|ānjā|dort",
      "چه|če|was", "چی|či|was (umgangssprachlich)", "کی|ki|wer; wann (umgangssprachlich)", "کجا|kojā|wo",
      "چرا|čerā|warum", "چطور|četor|wie", "چند|čand|wie viele, wie viel",
      "بله|bale|ja", "نه|na|nein", "است|ast|ist", "هستم|hastam|ich bin",
      "بودن|budan|sein", "داشتن|dāštan|haben, besitzen", "رفتن|raftan|gehen", "آمدن|āmadan|kommen", "کردن|kardan|machen, tun",
      "خوردن|xordan|essen; trinken", "نوشیدن|nušidan|trinken", "دیدن|didan|sehen", "گفتن|goftan|sagen",
      "شنیدن|šenidan|hören", "خواندن|xāndan|lesen; singen", "نوشتن|neveštan|schreiben", "خریدن|xaridan|kaufen",
      "خواستن|xāstan|wollen, möchten", "دانستن|dānestan|wissen", "فهمیدن|fahmidan|verstehen, begreifen", "دوست داشتن|dust dāštan|mögen, lieben",
      "صحبت کردن|sohbat kardan|sprechen, reden",
      "و|va|und", "یا|yā|oder", "اما|ammā|aber", "هم|ham|auch", "را|rā|Objektmarker (bestimmtes Objekt)",
      "در|dar|in", "به|be|zu, nach", "از|az|von, aus", "با|bā|mit", "برای|barāye|für",
      "سلام|salām|Hallo, Guten Tag", "خداحافظ|xodāhāfez|Auf Wiedersehen, Tschüss", "ممنون|mamnun|danke, vielen Dank", "مرسی|mersi|danke (umgangssprachlich)",
      "لطفاً|lotfan|bitte", "ببخشید|bebaxšid|Entschuldigung, Verzeihung",
      "خوب|xub|gut", "بد|bad|schlecht, schlimm", "بزرگ|bozorg|groß", "کوچک|kučak|klein", "نو|now|neu", "قدیمی|qadimi|alt (Dinge)",
      "گران|gerān|teuer", "ارزان|arzān|billig, günstig", "خوشمزه|xošmaze|lecker, schmackhaft", "خیلی|xeyli|sehr", "کمی|kami|ein bisschen, ein wenig",
      "یک|yek|eins", "دو|do|zwei", "سه|se|drei", "چهار|čahār|vier", "پنج|panj|fünf", "شش|šeš|sechs", "هفت|haft|sieben",
      "هشت|hašt|acht", "ده|dah|zehn",
      "آدم|ādam|Mensch", "اسم|esm|Name", "ایران|irān|Iran", "فارسی|fārsi|Persisch", "آلمان|ālmān|Deutschland",
      "آلمانی|ālmāni|Deutsch, deutsch", "دانشجو|dānešju|Student(in)", "معلم|moallem|Lehrer(in)", "دوست|dust|Freund(in)",
      "خانه|xāne|Haus, Zuhause", "مدرسه|madrese|Schule", "آب|āb|Wasser", "چای|čāy|Tee", "غذا|qazā|Essen", "نان|nān|Brot",
      "کتاب|ketāb|Buch", "مرد|mard|Mann", "زن|zan|Frau", "بچه|bačče|Kind", "گربه|gorbe|Katze", "سگ|sag|Hund",
      "حالا|hālā|jetzt", "امروز|emruz|heute", "فردا|fardā|morgen", "دیروز|diruz|gestern",
    ],
  },
  {
    title: "Alltag",
    description: "Tagesablauf, Familie, Essen und Orte – erzählen, was du jeden Tag machst.",
    level: "A1",
    sentences: [
      ["هر روز صبح قهوه می‌خورم.", "Jeden Morgen trinke ich Kaffee."],
      ["ایستگاه کجاست؟", "Wo ist die Haltestelle?"],
      ["امروز هوا خیلی گرم است.", "Heute ist es sehr heiß."],
      ["با مادرم شام درست می‌کنم.", "Ich mache mit meiner Mutter Abendessen."],
      ["هنوز کار دارم.", "Ich habe noch Arbeit."],
    ],
    words: [
      "صبح|sobh|Morgen (Tageszeit)", "ظهر|zohr|Mittag", "شب|šab|Abend, Nacht", "روز|ruz|Tag", "هر|har|jeder",
      "وقت|vaqt|Zeit", "ساعت|sā'at|Stunde, Uhr", "هفته|hafte|Woche", "ماه|māh|Monat, Mond", "سال|sāl|Jahr",
      "خانواده|xānevāde|Familie", "پدر|pedar|Vater", "مادر|mādar|Mutter", "برادر|barādar|Bruder", "خواهر|xāhar|Schwester",
      "پسر|pesar|Sohn, Junge", "دختر|doxtar|Tochter, Mädchen",
      "گوشت|gušt|Fleisch", "ماهی|māhi|Fisch", "برنج|berenj|Reis", "سبزی|sabzi|Kräuter, Gemüse", "میوه|mive|Obst, Frucht",
      "تخم‌مرغ|toxm-e morq|Ei", "قهوه|qahve|Kaffee", "شیر|šir|Milch, Löwe", "صبحانه|sobhāne|Frühstück",
      "ناهار|nāhār|Mittagessen", "شام|šām|Abendessen",
      "ایستگاه|istgāh|Haltestelle, Bahnhof", "مغازه|maqāze|Laden, Geschäft", "شرکت|šerkat|Firma", "اتاق|otāq|Zimmer",
      "شهر|šahr|Stadt", "کشور|kešvar|Land", "بیمارستان|bimārestān|Krankenhaus", "بانک|bānk|Bank",
      "دستشویی|dastšuyi|Toilette", "رستوران|resturān|Restaurant",
      "تلفن|telefon|Telefon", "ماشین|māšin|Auto, Wagen", "پول|pul|Geld", "کار|kār|Arbeit", "هوا|havā|Wetter, Luft",
      "باران|bārān|Regen", "لباس|lebās|Kleidung", "میز|miz|Tisch", "فیلم|film|Film", "موسیقی|musiqi|Musik",
      "کلمه|kalame|Wort", "زبان|zabān|Sprache, Zunge",
      "بیدار شدن|bidār šodan|aufwachen", "خوابیدن|xābidan|schlafen", "کار کردن|kār kardan|arbeiten",
      "زندگی کردن|zendegi kardan|leben, wohnen", "منتظر ماندن|montazer māndan|warten", "برگشتن|bargaštan|zurückkehren, zurückkommen",
      "وارد شدن|vāred šodan|hineingehen, eintreten", "بیرون رفتن|birun raftan|hinausgehen", "ملاقات کردن|molāqāt kardan|treffen",
      "درست کردن|dorost kardan|machen, zubereiten", "استفاده کردن|estefāde kardan|benutzen, verwenden, gebrauchen", "شناختن|šenāxtan|kennen",
      "فکر کردن|fekr kardan|denken", "یاد گرفتن|yād gereftan|lernen", "استراحت کردن|esterāhat kardan|sich ausruhen",
      "بازی کردن|bāzi kardan|spielen", "پیاده رفتن|piyāde raftan|zu Fuß gehen", "شستن|šostan|waschen",
      "باز کردن|bāz kardan|öffnen, aufmachen", "بستن|bastan|schließen, zumachen", "شدن|šodan|werden",
      "گرم|garm|warm, heiß", "سرد|sard|kalt", "خسته|xaste|müde", "شاد|šād|fröhlich, froh", "سخت|saxt|schwierig, hart, schwer",
      "آسان|āsān|einfach, leicht", "زود|zud|früh", "دیر|dir|spät", "زیاد|ziyād|viel", "بلند|boland|lang; hoch; laut",
      "خوشحال|xošhāl|froh, glücklich, fröhlich", "آرام|ārām|ruhig", "معروف|ma'ruf|berühmt, bekannt", "مشغول|mašqul|beschäftigt",
      "همیشه|hamiše|immer", "اغلب|aqlab|oft", "گاهی|gāhi|manchmal", "هنوز|hanuz|noch", "دیگر|digar|anderer, nicht mehr",
      "با هم|bā ham|zusammen", "تا|tā|bis", "همه|hame|alle, alles", "چیز|čiz|Ding, Sache", "جا|jā|Ort, Platz",
    ],
  },
  {
    title: "Unterwegs & Gespräche",
    description: "Wege, Fahrkarten, Einkaufen, Körper und Nachfragen – zurechtkommen auf Reisen.",
    level: "A2",
    sentences: [
      ["ببخشید، ایستگاه مترو کجاست؟", "Entschuldigung, wo ist die U-Bahn-Station?"],
      ["مستقیم بروید، بعد به راست بپیچید.", "Gehen Sie geradeaus, dann biegen Sie rechts ab."],
      ["این بلیت چقدر است؟", "Wie viel kostet dieses Ticket?"],
      ["سرم درد می‌کند.", "Ich habe Kopfschmerzen."],
      ["می‌توانم کمی فارسی صحبت کنم.", "Ich kann ein bisschen Persisch sprechen."],
    ],
    words: [
      "کدام|kodām|welcher, welche, welches", "چقدر|čeqadr|wie viel", "اگر|agar|wenn, falls", "چون|čun|weil, da", "ولی|vali|aber",
      "بعد|ba'd|danach, später", "قبل|qabl|vorher, früher", "شاید|šāyad|vielleicht", "واقعاً|vāqean|wirklich, tatsächlich",
      "مثلاً|masalan|zum Beispiel", "برای همین|barāye hamin|deshalb, deswegen", "باید|bāyad|müssen, man muss",
      "راست|rāst|rechts, wahr", "چپ|čap|links", "مستقیم|mostaqim|geradeaus, direkt", "جلو|jelow|vorne, vor", "عقب|aqab|hinten",
      "بالا|bālā|oben", "پایین|pāyin|unten", "داخل|dāxel|innen, drinnen", "بیرون|birun|draußen", "نزدیک|nazdik|nah",
      "دور|dur|weit, fern", "راه|rāh|Weg", "خیابان|xiyābān|Straße", "چهارراه|čahārrāh|Kreuzung", "سمت|samt|Richtung, Seite",
      "نقشه|naqše|Karte, Plan", "آدرس|ādres|Adresse",
      "قطار|qatār|Zug", "اتوبوس|otobus|Bus", "مترو|metro|U-Bahn", "هواپیما|havāpeymā|Flugzeug", "تاکسی|tāksi|Taxi",
      "بلیت|belit|Fahrkarte, Ticket", "هتل|hotel|Hotel", "فرودگاه|forudgāh|Flughafen", "سفر|safar|Reise",
      "صد|sad|hundert", "هزار|hezār|tausend", "تومان|tomān|Toman (Währung)", "ریال|riyāl|Rial", "نیم|nim|halb",
      "دقیقه|daqiqe|Minute", "خرید|xarid|Einkauf, Einkaufen", "قیمت|qeymat|Preis", "باز|bāz|offen, geöffnet", "تعطیل|ta'til|geschlossen, Feiertag",
      "ناراحت|nārāhat|traurig, betrübt, verärgert", "درد|dard|Schmerz, Schmerzen", "سر|sar|Kopf", "چشم|češm|Auge", "دست|dast|Hand",
      "پا|pā|Fuß, Bein", "بدن|badan|Körper", "مریض|mariz|krank", "دارو|dāru|Medikament, Arznei", "دکتر|doktor|Arzt, Ärztin, Doktor",
      "کمک|komak|Hilfe",
      "معنی|ma'ni|Bedeutung, Sinn", "سؤال|so'āl|Frage", "جواب|javāb|Antwort", "داستان|dāstān|Geschichte, Erzählung",
      "سوار شدن|savār šodan|einsteigen", "پیاده شدن|piyāde šodan|aussteigen", "پیچیدن|pičidan|abbiegen",
      "رسیدن|residan|ankommen, erreichen", "گشتن|gaštan|suchen; herumlaufen", "پیدا کردن|peydā kardan|finden",
      "یاد دادن|yād dādan|beibringen, lehren", "به یاد آوردن|be yād āvardan|sich erinnern", "فراموش کردن|farāmuš kardan|vergessen",
      "شروع شدن|šoru šodan|beginnen, anfangen", "تمام شدن|tamām šodan|enden, zu Ende gehen", "پرداختن|pardāxtan|bezahlen",
      "فرستادن|ferestādan|schicken, senden", "نگه داشتن|negah dāštan|halten, behalten", "صدا کردن|sedā kardan|rufen",
      "کمک کردن|komak kardan|helfen", "توانستن|tavānestan|können", "لازم داشتن|lāzem dāštan|brauchen, benötigen",
      "دادن|dādan|geben", "گرفتن|gereftan|nehmen, bekommen", "نشستن|nešastan|sich setzen, sitzen", "ایستادن|istādan|stehen",
      "عجله کردن|ajale kardan|sich beeilen", "خطرناک|xatarnāk|gefährlich", "مهم|mohem|wichtig", "راحت|rāhat|bequem, leicht",
    ],
  },
];

export const STARTER_PATHS: Partial<Record<LangCode, StarterStep[]>> = { ja: JA, fa: FA };

/**
 * Empfohlene Reihenfolge: Schrift, Wort-Schritte (Nummer aus STARTER_PATHS) und Sammlungen (Lied,
 * Thema; per ID, fehlt sie in der Datenbank, wird die Station übersprungen).
 */
export type StationSpec = { glyphs: "hiragana" | "katakana" | "kanji" } | { words: number } | { collection: string; note: string };

export const ROADMAPS: Partial<Record<LangCode, StationSpec[]>> = {
  ja: [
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
  ],
  fa: [
    { words: 1 },
    { collection: "theme-fa-colors", note: "Kleines Thema zum Auflockern" },
    { words: 2 },
    { collection: "theme-fa-weekdays", note: "Wochentage und Jahreszeiten" },
    { words: 3 },
    { collection: "seed-fa-behet-qol-midam", note: "Ein erstes Lied – langsam und gut verständlich" },
  ],
};

export function parseStarterWord(raw: string): { lemma: string; reading: string | null; de: string } {
  const [lemma, reading, de] = raw.split("|");
  return { lemma: lemma.trim(), reading: reading?.trim() || null, de: (de ?? "").trim() };
}
