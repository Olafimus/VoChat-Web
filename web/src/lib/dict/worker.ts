import { lemmaKey, type LexemeSummary, type PackForm, type PackWord } from "@vochat/shared";
import { partKey, readValues } from "./store";
import type { BrowseQuery, BrowseSort, Dataset, LookupHit, WordMeaning, WorkerRequest, WorkerResponse } from "./types";

/**
 * Hält die Wörter einer Sprache im Speicher und beantwortet Blättern, Suche und Nachschlagen
 * (Regeln wie backend/src/dictionary.ts). Neben den Tupeln liegen je Wort nur die vorberechneten
 * Suchtexte: Schlüssel stehen zwischen Zeilenumbrüchen, so ist Präfix- und genaue Suche ein `includes`.
 */

type Order = "rank" | "alpha" | "level";

let ds: Dataset | null = null;
let loaded = new Set<number>();
let words: PackWord[] = [];
/** Schlüssel des Stichworts. */
let lemmaKeys: string[] = [];
/** Stichwort und andere Schreibungen. */
let heads: string[] = [];
/** Schlüssel der Formen. */
let formKeys: string[] = [];
/** Umschrift und (muttersprachliche) Bedeutungen, klein geschrieben. */
let texts: string[] = [];
let orders: Partial<Record<Order, Int32Array>> = {};
let idIndex: Map<number, number> | null = null;
let keyIndex: { head: Map<string, number>; form: Map<string, number> } | null = null;

function reset() {
  loaded = new Set();
  words = [];
  lemmaKeys = [];
  heads = [];
  formKeys = [];
  texts = [];
  invalidate();
}

function invalidate() {
  orders = {};
  idIndex = null;
  keyIndex = null;
}

async function ensure(next: Dataset) {
  if (!ds || ds.lang !== next.lang || ds.native !== next.native || ds.gen !== next.gen || ds.rev !== next.rev) reset();
  ds = next;
  const missing = next.parts.filter((n) => !loaded.has(n)).sort((a, b) => a - b);
  if (missing.length === 0) return;
  const chunks = await readValues<PackWord[]>(missing.map((n) => partKey(next.lang, next.native, next.gen, n)));
  chunks.forEach((chunk, i) => {
    if (!chunk) throw new Error("missing-part");
    for (const w of chunk) add(w, next.native);
    loaded.add(missing[i]);
  });
  invalidate();
}

function add(w: PackWord, native: string) {
  const key = lemmaKey(w[1]);
  words.push(w);
  lemmaKeys.push(key);
  heads.push(w[10].length ? `\n${key}\n${w[10].join("\n")}\n` : `\n${key}\n`);
  let forms = "";
  for (const f of w[11]) forms += `\n${lemmaKey(f[0])}`;
  formKeys.push(forms && `${forms}\n`);
  const roman = w[6] ? w[6].toLowerCase() : "";
  texts.push(w[8] === native && w[7].length ? `${roman}\n${w[7].join("\n").toLowerCase()}` : roman);
}

const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const byRank = (a: PackWord, b: PackWord) => (a[5] === null ? (b[5] === null ? 0 : 1) : b[5] === null ? -1 : a[5] - b[5]);

function order(kind: Order): Int32Array {
  const cached = orders[kind];
  if (cached) return cached;
  const compare: Record<Order, (a: number, b: number) => number> = {
    rank: (a, b) => byRank(words[a], words[b]) || words[b][9] - words[a][9] || cmp(lemmaKeys[a], lemmaKeys[b]) || words[a][0] - words[b][0],
    alpha: (a, b) => cmp(lemmaKeys[a], lemmaKeys[b]) || cmp(words[a][1], words[b][1]) || words[a][0] - words[b][0],
    level: (a, b) => {
      const x = words[a];
      const y = words[b];
      const level = x[4] === y[4] ? 0 : x[4] === null ? 1 : y[4] === null ? -1 : cmp(x[4], y[4]);
      return level || byRank(x, y) || x[0] - y[0];
    },
  };
  const list = Array.from({ length: words.length }, (_, i) => i).sort(compare[kind]);
  return (orders[kind] = Int32Array.from(list));
}

function summary(i: number): LexemeSummary {
  const w = words[i];
  return {
    id: w[0],
    lang: ds!.lang,
    lemma: w[1],
    pos: w[2] || null,
    gender: w[3],
    cefr: w[4],
    frequencyRank: w[5],
    romanization: w[6],
    gloss: w[7][0] ?? null,
    glossLang: w[7].length ? w[8] : null,
  };
}

/** Suchbegriff: Wortschlüssel (Präfix) und kleingeschriebener Text (Teilstring in Umschrift/Bedeutung). */
function matcher(q: string) {
  const key = lemmaKey(q);
  const like = q.trim().toLowerCase();
  const prefix = `\n${key}`;
  const exact = `\n${key}\n`;
  return {
    exactHead: (i: number) => !!key && heads[i].includes(exact),
    exactForm: (i: number) => !!key && formKeys[i].includes(exact),
    head: (i: number) => !!key && heads[i].includes(prefix),
    form: (i: number) => !!key && formKeys[i].includes(prefix),
    text: (i: number) => texts[i].includes(like),
    exactText: (i: number) => texts[i].includes(like) && texts[i].split("\n").some((line) => line === like || line.split(/[,;] ?/).includes(like)),
  };
}

function browse(o: BrowseQuery): { total: number; items: LexemeSummary[] } {
  const sort: BrowseSort = o.sort ?? "rank";
  const list = order(sort === "alpha_desc" ? "alpha" : sort);
  const m = o.q?.trim() ? matcher(o.q) : null;
  // Bei einer Suche nach Häufigkeit stehen genaue Treffer vorne.
  const exactFirst = !!m && sort === "rank";
  const exact: number[] = [];
  const rest: number[] = [];
  const end = o.offset + o.limit;
  let total = 0;
  for (let n = 0; n < list.length; n++) {
    const i = list[sort === "alpha_desc" ? list.length - 1 - n : n];
    const w = words[i];
    if (o.glossed && w[7].length === 0) continue;
    if (o.cefr && w[4] !== o.cefr) continue;
    if (m && !(m.head(i) || m.form(i) || m.text(i))) continue;
    total++;
    if (exactFirst && (m.exactHead(i) || m.exactForm(i) || m.exactText(i))) exact.push(i);
    else if (rest.length < end) rest.push(i);
  }
  return { total, items: exact.concat(rest).slice(o.offset, end).map(summary) };
}

/** Genaues Stichwort, genaue Form, genaue Bedeutung, dann Präfix- und Teiltreffer; darin nach Häufigkeit. */
function search(q: string, limit: number): LexemeSummary[] {
  if (!q.trim()) return [];
  const m = matcher(q);
  const tiers = [m.exactHead, m.exactForm, m.exactText, m.head, m.form, m.text];
  const found: number[][] = tiers.map(() => []);
  const list = order("rank");
  for (let n = 0; n < list.length && found[0].length < limit; n++) {
    const i = list[n];
    if (!(m.head(i) || m.form(i) || m.text(i))) continue;
    const tier = tiers.findIndex((test) => test(i));
    if (found[tier].length < limit) found[tier].push(i);
  }
  return found.flat().slice(0, limit).map(summary);
}

function ids() {
  if (!idIndex) {
    idIndex = new Map();
    for (let i = 0; i < words.length; i++) idIndex.set(words[i][0], i);
  }
  return idIndex;
}

/** Schlüssel → häufigstes Wort, getrennt nach Stichwort/Schreibung und Form. */
function index() {
  if (keyIndex) return keyIndex;
  const head = new Map<string, number>();
  const form = new Map<string, number>();
  for (const i of order("rank")) {
    for (const k of heads[i].split("\n")) if (k && !head.has(k)) head.set(k, i);
    if (formKeys[i]) for (const k of formKeys[i].split("\n")) if (k && !form.has(k)) form.set(k, i);
  }
  return (keyIndex = { head, form });
}

function lookup(keys: string[]): Record<string, LookupHit> {
  const { head, form } = index();
  const out: Record<string, LookupHit> = {};
  for (const raw of keys) {
    const key = lemmaKey(raw);
    const i = head.get(key) ?? form.get(key);
    if (i === undefined) continue;
    out[key] = { lexeme: summary(i), forms: words[i][11].filter((f: PackForm) => lemmaKey(f[0]) === key) };
  }
  return out;
}

function handle(req: WorkerRequest): unknown {
  switch (req.op) {
    case "browse":
      return browse(req.args);
    case "search":
      return search(req.args.q, req.args.limit);
    case "byIds":
      return req.args.ids.map((id) => ids().get(id)).filter((i): i is number => i !== undefined).map(summary);
    case "lookup":
      return lookup(req.args.keys);
    case "word": {
      const i = ids().get(req.args.id);
      return i === undefined ? null : { lexeme: summary(i), glosses: words[i][7], glossLang: words[i][8], forms: words[i][11] };
    }
    case "meanings": {
      const needle = `\n${req.args.key}\n`;
      const hits: WordMeaning[] = [];
      heads.forEach((h, i) => {
        if (h.includes(needle)) hits.push({ id: words[i][0], lemma: words[i][1], glosses: words[i][7] });
      });
      return hits;
    }
    case "warm":
      order("rank");
      // Die alphabetische Reihenfolge kostet bei großen Sprachen spürbar: im Leerlauf vorbereiten.
      setTimeout(() => order("alpha"), 50);
      return words.length;
  }
}

const reply = (res: WorkerResponse) => self.postMessage(res);
// Nacheinander abarbeiten, damit ein Laden nicht von einer zweiten Anfrage überholt wird.
let queue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<WorkerRequest>) => {
  const req = e.data;
  queue = queue.then(async () => {
    try {
      await ensure(req.ds);
      reply({ id: req.id, result: handle(req) });
    } catch (err) {
      reset();
      reply({ id: req.id, error: err instanceof Error ? err.message : String(err) });
    }
  });
};
