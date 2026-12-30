/**
 * Romaji, Furigana und Wortgrenzen für japanische Sätze: Beispielsätze, Sätze der Lernpfade und Grammatik-Lektionen.
 *
 *   node --import tsx scripts/build-romaji.mjs <ordner mit node_modules/kuromoji> [snapshot.jsonl.gz]
 *
 * Sätze enthalten Kanji, deren Lesung nur im Zusammenhang feststeht. Die liefert kuromoji (Apache-2.0, IPADIC) – nur beim
 * Erzeugen, das Paket gehört nicht zum Projekt (`npm i kuromoji@0.1.2` in einem leeren Ordner). Ergebnis:
 *   backend/data/sources/ja-romaji.jsonl.gz      [Satz, Romaji, Satz mit Furigana] für das Wörterbuch (Seed-Schritt „romaji“)
 *   backend/reference/examples/ja-romaji.json    Sätze der Lernpfade
 *   web/public/grammar/ja/readings.json          Lektionen: Beispiele, Tabellen, Übungen; dazu Japanisches in den Erklärungen
 */
import { createReadStream, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";
import { createGunzip, gzipSync } from "node:zlib";
import { furiganaParts, withFurigana, WORD_BREAK } from "../packages/shared/src/furigana.ts";
import { foldRomaji, kanaToRomaji } from "../packages/shared/src/romaji.ts";

const [tool, snapshot = "backend/data/snapshot/vochat-content.jsonl.gz"] = process.argv.slice(2);
if (!tool || !existsSync(join(tool, "node_modules/kuromoji"))) throw new Error("Ordner mit node_modules/kuromoji angeben");
const kuromoji = createRequire(join(resolve(tool), "x.js"))("kuromoji");
const tokenizer = await new Promise((ok, no) => kuromoji.builder({ dicPath: join(tool, "node_modules/kuromoji/dict") }).build((e, t) => (e ? no(e) : ok(t))));

const JA = /[\u3040-\u30ff\u3400-\u9fff々]/;
/** Übliche Aussprache, wo IPADIC die förmliche oder eine seltenere Lesung nennt. */
const USUAL = { 日本: "にほん", 日本人: "にほんじん", 日本語: "にほんご", 堪え: "たえ", 降り: "ふり", 降っ: "ふっ", 降る: "ふる", 日ごと: "ひごと" };
/** Zahl + Zählwort mit eigener Lesung. */
const PAIRS = {
  一人: ["ひと", "り"], 二人: ["ふた", "り"], 四人: ["よ", "にん"], 四年: ["よ", "ねん"], 四時: ["よ", "じ"], 七時: ["しち", "じ"], 九時: ["く", "じ"],
  四月: ["し", "がつ"], 七月: ["しち", "がつ"], 九月: ["く", "がつ"], 三本: ["さん", "ぼん"], 三杯: ["さん", "ばい"], 三匹: ["さん", "びき"], 三階: ["さん", "がい"],
  二十歳: ["はた", "ち"], 一つ: ["ひと", "つ"],
};
const COUNT = { 一: "いっ", 六: "ろっ", 八: "はっ", 十: "じゅっ" };

/** Zählwörter und kurze Bausteine, die IPADIC ohne Kanji nicht erkennt. */
const FIXED = Object.fromEntries(
  `ろくじ rokuji|しちじ shichiji|はちじ hachiji|くじ kuji|よじ yoji|じゅうじ juuji|いちまい ichimai|さんまい sanmai|にまい nimai|いつつ itsutsu|ななつ nanatsu|ここのつ kokonotsu|さんにん sannin|よにん yonin|よんにん yonnin|しにん shinin|ろくにん rokunin|しちにん shichinin|ななにん nananin|ははにん hahanin|はちにん hachinin|きゅうにん kyuunin|じゅうにん juunin|なんにん nannin|ににん ninin|さんぼん sanbon|さんぽん sanpon|さんほん sanhon|よんほん yonhon|ろっぽん roppon|ななほん nanahon|きゅうほん kyuuhon|なんぼん nanbon|ろくまい rokumai|ななまい nanamai|はちまい hachimai|きゅうまい kyuumai|じゅうまい juumai`
    .split("|").map((x) => x.split(" ")),
);

const json = (file) => JSON.parse(readFileSync(file, "utf8"));
const levels = readdirSync("backend/reference/paths/ja").filter((f) => /^[abc]\d\.json$/.test(f));
/** Lesungen der Anfängerwörter: Reine Hiragana-Sätze zerlegt IPADIC sonst falsch (まいあさ → まい・あ・さ). */
const basicWords = ["a1", "a2", "b1"].flatMap((l) => json(`backend/reference/paths/ja/${l}.json`).units.flatMap((u) => u.words))
  .filter((w) => /^(noun|pronoun|adjective|adverb|name|proper noun)$/.test(w.pos) && /^[ぁ-ん]{2,}$/.test(w.reading ?? w.lemma) && !/^(そう|よう|こと|どうか|ともに|はず|もの|しょう|かない|しない|むいか|はなし|なら|きょうし)$/.test(w.reading ?? w.lemma));
const BASIC = new Set(basicWords.map((w) => w.reading ?? w.lemma).concat("にん", "にち", "ほん", "なに", "なん"));
/** Lange, eindeutige Nomen in Texten ohne Kanji vor dem Zerlegen als Kanji einsetzen (べんきょうします → 勉強します). */
const SPELL = basicWords.filter((w) => w.pos === "noun" && w.reading?.length >= 3 && /^[\u3400-\u9fff々]+$/.test(w.lemma))
  .map((w) => [w.reading, w.lemma])
  .concat(Object.entries({
    わたし: "私", にほんご: "日本語", いぬ: "犬", さかな: "魚", くるま: "車", べんり: "便利", かいしゃいん: "会社員", かいもの: "買い物", ゆうめい: "有名", りんご: "林檎",
    さむい: "寒い", いかない: "行かない", いきたい: "行きたい", おいしい: "美味しい", おいしそう: "美味しそう", おくれて: "遅れて", いそぎ: "急ぎ", ごがつ: "五月", やすみ: "休み",
    はなす: "話す", はなして: "話して", はなします: "話します", かんこく: "韓国", ちゅうごく: "中国", すわない: "吸わない", ねぼう: "寝坊", いただけ: "頂け", かのじょ: "彼女", るす: "留守", たなか: "田中", にほん: "日本", まいにち: "毎日", ちち: "父", にわ: "庭", にくも: "肉も", えきの: "駅の", いただき: "頂き", ついたち: "一日", りょこう: "旅行", べんきょう: "勉強",
  }))
  // Bei gleicher Länge die Ergänzungen von Hand zuerst.
  .reverse()
  .sort((a, b) => b[0].length - a[0].length);
const POLISH = [["doushi te", "doushite"], ["ma dewa", "made wa"], ["ma made", "mama de"], ["ouji te", "oujite"], ["ne boushi te", "neboushite"], ["ru su", "rusu"], ["machi te", "machite"], ["ma nde", "mande"]];
const SPELLED = new Map(SPELL.map(([kana, kanji]) => [kanji, kana]));
// Nur in Abschnitten ganz ohne Kanji, und nichts innerhalb eines schon eingesetzten Worts.
const spell = (text) =>
  text.replace(/[ぁ-んー]+/g, (run, at) => {
    if (/[\u3400-\u9fff々]/.test((text[at - 1] ?? "") + (text[at + run.length] ?? ""))) return run;
    for (const [kana, kanji] of SPELL) run = run.replaceAll(kana, kanji);
    return run;
  });

/** Zerlegte Hiragana-Wörter wieder zusammensetzen, längstes zuerst. */
function mergeBasic(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i++) {
    let found = 0;
    if (!/^助/.test(tokens[i].pos) || i === 0) {
      for (let n = Math.min(5, tokens.length - i); n > 1 && !found; n--) {
        const part = tokens.slice(i, i + n);
        const word = part.map((t) => t.surface_form).join("");
        if (part.some((t) => t.surface_form.length === 1) && BASIC.has(word)) {
          out.push({ surface_form: word, reading: word, pos: "名詞", pos_detail_1: "一般" });
          found = n;
        }
      }
    }
    if (found) i += found - 1;
    else out.push(tokens[i]);
  }
  return out;
}

/** Lesungen, die sich erst aus den Nachbarn ergeben. */
function correct(tokens) {
  tokens.forEach((t, i) => {
    const [before, next] = [tokens[i - 1], tokens[i + 1]];
    if (USUAL[t.surface_form]) t.reading = USUAL[t.surface_form];
    // 十二人 bleibt „juuninin“; nur eine einzelne Zahl hat die Sonderlesung.
    const pair = next && before?.pos_detail_1 !== "数" ? PAIRS[t.surface_form + next.surface_form.slice(0, 1)] : undefined;
    if (pair) {
      t.reading = pair[0];
      if (next.surface_form.length === 1) next.reading = pair[1];
    }
    if (t.surface_form === "間" && (before?.pos === "動詞" || before?.pos === "助動詞" || before?.surface_form === "の")) t.reading = "あいだ";
    if (t.surface_form === "後" && before?.surface_form === "の") t.reading = "あと";
    // 学校に通う „kayou“, aber 道を通る „tooru“.
    if (/^通っ/.test(t.surface_form) && before && /^(に|も|へ)$/.test(before.surface_form)) t.reading = "かよっ";
    if (t.surface_form === "者" && before?.surface_form === "たる") t.reading = "もの";
  });
  return tokens;
}
/** 一本 „ippon“, 六回 „rokkai“: Lesung der Zahl vor dem Zählwort. */
const spokenOf = (t, next) => {
  if (COUNT[t.surface_form] && next && /^(本|杯|分|匹|回|階|個|冊|歳|才|週間|か月|ヶ月|カ月)/.test(next.surface_form) && !(t.surface_form === "六" && /^(冊|歳|才|週間)/.test(next.surface_form))) return COUNT[t.surface_form];
  return t.reading && t.reading !== "*" ? t.reading : t.surface_form;
};

/** Welche Teile gehören zum Wort davor? Endungen, Hilfsverben und Satzzeichen. */
const joinedTokens = (tokens) => {
  const open = (t) => t.pos === "動詞" || t.pos === "形容詞" || t.pos === "助動詞";
  const glue = (t, next) => /[ッっ]$/.test(spokenOf(t, next)) || t.pos === "接頭詞" || /^[「『（(]$/.test(t.surface_form);
  return tokens.map((t, i) => {
    const last = tokens[i - 1];
    return !!last && (
      t.pos === "記号" && !/^[「『（(]$/.test(t.surface_form) ||
      /^(なさい|たる)$/.test(t.surface_form) && open(last) ||
      // Vergangenheit nach ん (飲んだ), nicht das „ist“ in 本だ.
      t.pos === "助動詞" && t.conjugated_type === "特殊・タ" && open(last) ||
      t.pos === "助動詞" && !/^(です|でし|でしょ|だ|だっ|だろ|な|じゃ|らしい|みたい)$/.test(t.surface_form) && open(last) ||
      t.pos_detail_1 === "接続助詞" && /^(て|で|ば|ちゃ|じゃ)$/.test(t.surface_form) ||
      t.pos_detail_1 === "接尾" ||
      glue(last, t));
  });
};

/** Zerlegt wie für die Umschrift: auch reine Hiragana-Sätze richtig getrennt. */
const wordTokens = (text) => {
  const tokens = mergeBasic(tokenizer.tokenize(spell(text.replace(/\*\*/g, "").trim())));
  for (const t of tokens) if (SPELLED.has(t.surface_form) && !text.includes(t.surface_form)) t.reading = SPELLED.get(t.surface_form);
  return correct(tokens);
};

/** Stellen, an denen im Text ohne `**` ein Wort beginnt; leer, wenn die Zerlegung nicht zum Text passt. */
function wordStarts(text) {
  const plain = text.replace(/\*\*/g, "");
  const tokens = wordTokens(text);
  const joined = joinedTokens(tokens);
  const starts = new Set();
  let at = plain.length - plain.trimStart().length;
  for (const [i, t] of tokens.entries()) {
    // Vor dem Zerlegen eingesetzte Kanji stehen im Satz als Hiragana.
    const kana = (t.reading ?? "").replace(/[ァ-ヶ]/g, (c) => String.fromCodePoint(c.codePointAt(0) - 0x60));
    const shown = [t.surface_form, kana].find((s) => s && plain.startsWith(s, at));
    if (!shown) return new Set();
    // Zahl und Zählwort bleiben zusammen.
    if (!joined[i] && at > 0 && !/[0-9０-９]/.test(plain[at - 1])) starts.add(at);
    at += shown.length;
  }
  return starts;
}

/** Satz mit Furigana, dazwischen die Wortgrenzen (`breaks`); `**` bleibt an seiner Stelle. null, wenn nichts dazukommt. */
export function sentenceFurigana(text, breaks = true) {
  if (!breaks && !/[\u3400-\u9fff]/.test(text)) return null;
  const starts = breaks ? wordStarts(text) : new Set();
  const marks = [];
  const plain = text.replace(/\*\*/g, (_, at) => (marks.push(at - marks.length * 2), ""));
  const tokens = correct(tokenizer.tokenize(plain));
  if (tokens.map((t) => t.surface_form).join("") !== plain) return null;
  let at = 0;
  let out = "";
  tokens.forEach((t, i) => {
    for (const part of furiganaParts(withFurigana(t.surface_form, spokenOf(t, tokens[i + 1])))) {
      const end = at + part.text.length;
      const inside = marks.some((m) => m > at && m < end);
      let chunk = "";
      for (let k = 0; k < part.text.length; k++) chunk += (starts.has(at + k) && (k === 0 || !part.ruby) ? WORD_BREAK : "") + "**".repeat(marks.filter((m) => m === at + k).length) + part.text[k];
      out += chunk + (part.ruby && !inside ? `[${part.ruby}]` : "");
      at = end;
    }
  });
  out += "**".repeat(marks.filter((m) => m >= at).length);
  // 1.–10., 14., 20. und 24. eines Monats heißen anders (ついたち, とおか …): lieber keine als die falsche Lesung.
  out = out.replace(/(?<![0-9０-９])([1-9１-９]|[1１][0０4４]|[2２][0０4４])日\[にち\]/g, "$1日");
  return out === text ? null : out;
}

/** Wörter getrennt, Endungen und Hilfsverben am Wort: 食べました → „tabemashita“. */
export function sentenceRomaji(text) {
  const tokens = wordTokens(text);
  const joined = joinedTokens(tokens);
  const words = [];
  if (/[ぁ-ん]にん|まい|ほん|ぼん|ぽん|じ|つ/.test(text) && text.length < 20) {
    const parts = text.replace(/\*\*/g, "").split(/([・、→ ]+|に$)/);
    if (parts.some((p) => FIXED[p]) && parts.every((p, i) => i % 2 || !p || FIXED[p])) {
      const line = parts.map((p, i) => (i % 2 ? (p === "に" ? " ni" : p.replace("・", " / ").replace("、", ", ")) : (FIXED[p] ?? ""))).join("");
      return line[0].toUpperCase() + line.slice(1);
    }
  }
  tokens.forEach((t, i) => {
    const kana = t.reading && t.reading !== "*" ? t.reading : t.surface_form;
    const particle = t.pos === "助詞";
    let sound = particle && t.surface_form === "は" ? "wa" : particle && t.surface_form === "へ" ? "e" : null;
    // では・には・とは als ein Token; こんにちは
    if (!sound && (particle || t.pos === "感動詞" || t.pos === "接続詞") && /.は$/.test(t.surface_form)) sound = kanaToRomaji(kana.slice(0, -1)) + "wa";
    const next = tokens[i + 1];
    const spoken = spokenOf(t, next);
    if (joined[i]) {
      const last = words.at(-1);
      if (sound || last.sound) {
        last.sound = (last.sound ?? kanaToRomaji(last.kana)) + (sound ?? kanaToRomaji(spoken));
      } else last.kana += spoken;
    } else words.push({ kana: spoken, sound });
  });
  const line = words.map((w) => w.sound ?? kanaToRomaji(w.kana)).join(" ").replace(/\s+([.,?!”])/g, "$1").replace(/([“])\s+/g, "$1").replace(/([,?!.])(?=[^\s.,?!”])/g, "$1 ").replace(/\s*(_{3,})\s*/g, " $1 ").replace(/([（(]) /g, "$1").replace(/ ([）)：:,.?!])/g, "$1").replace(/\s+/g, " ").trim();
  // Zeichen ohne bekannte Lesung: lieber gar nichts als halbes Romaji.
  return JA.test(line) ? null : POLISH.reduce((s, [a, b]) => s.replace(new RegExp(`\\b${a}\\b`, "gi"), b), line).replace(/^[a-zāīūēō]/, (c) => c.toUpperCase());
}

/** Text → [Romaji, mit Furigana und Wortgrenzen]. */
const both = (texts) => Object.fromEntries(Object.entries(map(texts)).map(([t, r]) => [t, [r, sentenceFurigana(t)].filter(Boolean)]));
const map = (texts) => Object.fromEntries([...new Set(texts)].filter((t) => JA.test(t)).map((t) => [t, sentenceRomaji(t)]).filter(([, r]) => r));
const write = (file, data) => {
  writeFileSync(file, `{\n${Object.entries(data).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(",\n")}\n}\n`);
  console.log(`${file}: ${Object.keys(data).length}`);
};

// ---- Lernpfade ----
const units = levels.flatMap((f) => json(join("backend/reference/paths/ja", f)).units);
write("backend/reference/examples/ja-romaji.json", both(units.flatMap((u) => u.sentences.map((s) => s.text))));

// ---- Grammatik (mit Gegenprobe an den vorhandenen Kana-Lesungen) ----
const strings = [];
const runs = new Set();
let same = 0;
const wrong = [];
const walk = (value) => {
  if (typeof value === "string") strings.push(value);
  else if (Array.isArray(value)) value.forEach(walk);
  else if (value && typeof value === "object") {
    if (typeof value.text === "string" && typeof value.reading === "string") {
      const [a, b] = [sentenceRomaji(value.text), kanaToRomaji(value.reading)].map((r) => foldRomaji(r ?? "").replace(/wa|ha/g, "wa").replace(/he|e/g, "e"));
      if (a === b) same++;
      else wrong.push(`${value.text} | ${sentenceRomaji(value.text)} | ${value.reading}`);
    }
    // Aus Erklärungen in de/en/fa nur die japanischen Stellen. Einzelne Kanji und solche mit Lesung dahinter bleiben ohne.
    for (const k of ["de", "en", "fa"]) if (typeof value[k] === "string") for (const m of value[k].matchAll(/[ぁ-ヿ㐀-鿿々]{2,}(?!\s*[（(][ぁ-ん])/g)) runs.add(m[0]);
    for (const [k, v] of Object.entries(value)) if (!["de", "en", "fa", "reading", "id", "topic"].includes(k)) walk(v);
  }
};
for (const f of readdirSync("web/public/grammar/ja").filter((x) => /^[abc]\d\.json$/.test(x))) walk(json(join("web/public/grammar/ja", f)).lessons);
const annotated = Object.fromEntries([...runs].map((r) => [r, sentenceFurigana(r, false)]).filter(([, f]) => f));
writeFileSync("web/public/grammar/ja/readings.json", JSON.stringify({ texts: both(strings), runs: annotated }).replace(/([}\]"]),"/g, '$1,\n"') + "\n");
console.log(`readings.json: ${strings.length} Texte, ${Object.keys(annotated).length} Stellen in Erklärungen`);
console.log(`Gegenprobe: ${same} von ${same + wrong.length} Lesungen gleich`);
if (process.env.SHOW) console.log(wrong.filter((_, i) => i % Math.ceil(wrong.length / Number(process.env.SHOW)) === 0).join("\n"));

// ---- Wörterbuch ----
if (!process.env.ONLY_CHECK) {
  const lexemes = new Set();
  const texts = new Set();
  let table = "";
  let at = {};
  for await (const line of createInterface({ input: createReadStream(snapshot).pipe(createGunzip()) })) {
    if (!line.startsWith("[")) {
      const head = JSON.parse(line);
      if (head.table) [table, at] = [head.table, Object.fromEntries(head.columns.map((c, i) => [c, i]))];
    } else if (table === "lexemes" || table === "examples") {
      const row = JSON.parse(line);
      if (table === "lexemes" && row[at.lang] === "ja") lexemes.add(row[at.id]);
      if (table === "examples" && lexemes.has(row[at.lexeme_id])) texts.add(row[at.text]);
    }
  }
  const rows = Object.entries(both(texts)).map(([t, r]) => [t, ...r]);
  const file = "backend/data/sources/ja-romaji.jsonl.gz";
  writeFileSync(file, gzipSync(rows.map((r) => JSON.stringify(r)).join("\n") + "\n", { level: 9 }));
  console.log(`${file}: ${rows.length} von ${texts.size} Sätzen`);
}
