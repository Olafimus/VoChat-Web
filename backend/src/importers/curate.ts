import { readFileSync } from "node:fs";
import { lemmaKey, type LangCode } from "@vochat/shared";
import type { Db, Param } from "../db/index.js";
import { ownEntries, romKey } from "../catalog.js";
import { parseStarterWord, STARTER_PATHS } from "../starter-paths.js";
import { recordRun } from "./common.js";
import { linkBaseForms } from "./forms.js";
import { humanEditedLexemes } from "./human-edits.js";
import { mergeBareEntries, mergePairs } from "./merge-bare.js";
import { normalizeRomanizationFa } from "./romanization-fa.js";

/**
 * Letzter Schritt für Persisch, nach allen Importen und Ergänzungen. Die Wörter der Lernpfade sind durchgesehen, die Einträge
 * aus den freien Quellen nicht: Dort steht oft eine Randbedeutung vorn (کجا „weil“), gehört zu einem anderen Wort
 * (متر „Erbse“) oder die Umschrift folgt einem anderen System. Karten aus einem Lernpfad bekämen dann laufend falsche
 * Korrekturvorschläge. Deshalb:
 *
 * 1. Umschriften aller Einträge in die Schreibweise der Lernpfade bringen;
 * 2. Korrekturliste anwenden (`data/sources/corrections-fa.jsonl`): falsche Bedeutungen entfernen, Hauptbedeutung setzen;
 * 3. Bedeutung und Umschrift jedes Lernpfad-Worts an den Anfang seines Eintrags stellen, fehlende Wörter anlegen.
 *
 * Idempotent; IDs der Wörter bleiben. Einträge, die Menschen in der App geprüft oder geändert haben, bleiben unberührt
 * (importers/human-edits.ts).
 *
 * Zeile der Korrekturliste: {"lemma":"متر","pos":"noun","drop":["Erbse"],"main":"Meter","rom":"metr"}
 * - `drop`: genau diese deutschen Bedeutungen entfernen; "*" entfernt alle aus freien Quellen (nur zusammen mit `main`).
 * - ohne `pos` gilt die Zeile für alle Einträge dieser Schreibung; `setPos` berichtigt die Wortart
 *   (gibt es den Eintrag damit schon, werden beide zusammengeführt).
 * - {"dropEverywhere":["Goatn", …]}: Mundartwörter aus Übersetzungstabellen, die bei keinem Eintrag stehen sollen.
 */
export interface Correction {
  lemma: string;
  setPos?: string;
  pos?: string;
  drop?: string[];
  main?: string;
  rom?: string;
}

export type CurateResult = { romanizations: number; dropped: number; mains: number; words: number; created: number; merged: number; unmatched: string[] };

export const curatedSource = (lang: string) => `ai:paths-${lang}`;

type Sense = { id: number; lexeme_id: number; gloss: string; position: number; source: string; hidden: number };
const plain = (g: string) => g.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim().toLowerCase();
/** Einzelausdrücke einer Bedeutungszeile („er, sie; ihn“ → er · sie · ihn). */
const parts = (g: string) => new Set([plain(g), ...plain(g).split(/[,;]/).map((x) => x.trim())].filter(Boolean));
const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
const marks = (n: number) => Array(n).fill("?").join(", ");

/** Stichwort ohne Reste der Übersetzungstabellen; `null`, wenn nichts Persisches übrig bleibt. */
export function cleanLemmaFa(lemma: string): string | null {
  if (!/[,;،‚/()<]|[a-zäöüšžčǧ]/.test(lemma)) return lemma;
  const first = lemma.split(/[,;،‚/()<]|[a-zäöüšžčǧ]/)[0].replace(/\[.*?\]/g, "").trim();
  return /[\u0600-\u06ff]/.test(first) ? first : null;
}

function guessPos(lemma: string, de: string): string {
  if (/\s(کردن|شدن|زدن|دادن|گرفتن|داشتن|بودن|خوردن|کشیدن|گذاشتن|رفتن|آمدن|آوردن|گفتن|خواندن)$/.test(lemma) || (/[دت]ن$/.test(lemma) && /^[a-zäöü].*(en|ern|eln)\b/.test(de))) return "verb";
  if (/\s/.test(lemma)) return "phrase";
  return /^[A-ZÄÖÜ]/.test(de) ? "noun" : "";
}

export async function curateDictionary(db: Db, opts: { lang: LangCode; corrections: string; file: string; words?: string[]; log?: (line: string) => void }): Promise<CurateResult> {
  const { lang } = opts;
  const source = curatedSource(lang);
  const result: CurateResult = { romanizations: 0, dropped: 0, mains: 0, words: 0, created: 0, merged: 0, unmatched: [] };

  const words = new Map((opts.words ?? (STARTER_PATHS[lang] ?? []).flatMap((s) => s.words)).map(parseStarterWord).filter((w) => w.de).reverse().map((w) => [w.lemma, w] as const));
  result.words = words.size;

  await db.tx(async (t) => {
    const human = await humanEditedLexemes(t, lang);

    // 1. Umschriften
    if (lang === "fa") {
      const rows = await t.all<{ id: number; lemma: string; romanization: string }>("SELECT id, lemma, romanization FROM lexemes WHERE lang = ? AND romanization IS NOT NULL", [lang]);
      const changed = rows.flatMap((r) => {
        const next = normalizeRomanizationFa(r.lemma, r.romanization);
        return next !== r.romanization && words.get(r.lemma)?.reading !== r.romanization && !human.has(Number(r.id)) ? [[Number(r.id), next] as const] : [];
      });
      result.romanizations += changed.length;
      await setRomanizations(t, changed);
      // Mit einheitlicher Umschrift findet die Zusammenführung mehr doppelte Einträge ohne Wortart.
      result.merged += (await mergeBareEntries(t, lang)).merged.length;
    }

    // Mehrere Wörter oder Umschrift in einem Stichwort („قرار, وقت ملاقات“, „šekar“): auf das erste kürzen, sonst ausblenden.
    if (lang === "fa") {
      for (const l of await t.all<{ id: number; lemma: string; pos: string }>("SELECT id, lemma, pos FROM lexemes WHERE lang = ? AND hidden = 0 AND pos <> 'phrase' AND pos <> ''", [lang])) {
        const lemma = cleanLemmaFa(l.lemma);
        if (lemma === l.lemma || human.has(Number(l.id))) continue;
        const taken = !lemma || (await t.get("SELECT id FROM lexemes WHERE lang = ? AND lemma_key = ? AND id <> ?", [lang, lemmaKey(lemma), l.id]));
        if (taken) await t.run("UPDATE lexemes SET hidden = 1 WHERE id = ?", [l.id]);
        else await t.run("UPDATE lexemes SET lemma = ?, lemma_key = ? WHERE id = ?", [lemma!, lemmaKey(lemma!), l.id]);
      }
    }

    // 2. Korrekturliste; vorher abgeschnittene Bedeutungen der alten Liste glätten („ertragen...“).
    await t.run("UPDATE senses SET gloss = trim(replace(gloss, '...', '')) WHERE gloss_lang = 'de' AND gloss LIKE '_%...' AND source LIKE 'legacy%' AND lexeme_id IN (SELECT id FROM lexemes WHERE lang = ?)", [lang]);
    for (const line of opts.corrections.split("\n")) {
      if (!line.trim()) continue;
      const c = JSON.parse(line) as Correction & { dropEverywhere?: string[] };
      if (c.dropEverywhere) {
        for (const g of c.dropEverywhere) {
          const r = await t.run("DELETE FROM senses WHERE gloss_lang = 'de' AND gloss = ? AND source LIKE 'wiktionary%' AND hidden = 0 AND lexeme_id IN (SELECT id FROM lexemes WHERE lang = ?)", [g, lang]);
          result.dropped += Number((r as { changes?: number })?.changes ?? 0);
        }
        continue;
      }
      const rows = (await t.all<{ id: number; pos: string }>("SELECT id, pos FROM lexemes WHERE lang = ? AND lemma_key = ? AND hidden = 0", [lang, lemmaKey(c.lemma)])).filter((r) => c.pos === undefined || r.pos === c.pos);
      if (rows.length === 0) result.unmatched.push(c.lemma);
      for (const r of rows) {
        const id = Number(r.id);
        if (human.has(id)) continue;
        const senses = await sensesOf(t, [id]);
        const drop = new Set((c.drop ?? []).map((d) => d.toLowerCase()));
        const gone = senses.filter((s) => (drop.has("*") || drop.has(s.gloss.toLowerCase()) || drop.has(plain(s.gloss))) && s.gloss !== c.main);
        await deleteSenses(t, gone);
        result.dropped += gone.length;
        if (c.main) {
          await putMain(t, [{ id, gloss: c.main }], senses.filter((s) => !gone.includes(s)), source);
          result.mains++;
        }
        if (c.rom) await setRomanizations(t, [[id, c.rom]]);
        if (c.setPos) {
          const same = await t.get<{ id: number }>("SELECT id FROM lexemes WHERE lang = ? AND lemma_key = ? AND pos = ? AND hidden = 0 AND id <> ?", [lang, lemmaKey(c.lemma), c.setPos, id]);
          if (same) await mergePairs(t, [{ from: id, to: Number(same.id) }]);
          else await t.run("UPDATE lexemes SET pos = ? WHERE id = ?", [c.setPos, id]);
        }
      }
    }

    // 3. Lernpfad-Wörter
    const linked = await ownEntries(t, lang, [...words.values()], "de");
    const roms: [number, string][] = [];
    const mains = new Map<number, string>();
    for (const w of words.values()) {
      let id = linked.get(w.lemma)?.id;
      if (id === undefined) {
        const row = await t.get<{ id: number }>(
          "INSERT INTO lexemes (lang, lemma, lemma_key, pos) VALUES (?, ?, ?, ?) ON CONFLICT (lang, lemma, pos) DO UPDATE SET hidden = 0 RETURNING id",
          [lang, w.lemma, lemmaKey(w.lemma), guessPos(w.lemma, w.de)],
        );
        id = Number(row!.id);
        result.created++;
      }
      if (human.has(id) || mains.has(id)) continue;
      mains.set(id, w.de);
      if (w.reading) roms.push([id, w.reading]);
    }
    await setRomanizations(t, roms);
    // Derselbe Eintrag noch einmal ohne Wortart (gleiche Schreibung und Lesung): unter das Lernpfad-Wort nehmen.
    const reading = new Map(roms.map(([id, r]) => [id, romKey(r)]));
    const twins: { from: number; to: number }[] = [];
    for (const part of chunks([...reading.keys()], 500)) {
      const rows = await t.all<{ id: number; bare: number; romanization: string | null }>(
        `SELECT p.id, b.id AS bare, b.romanization FROM lexemes p JOIN lexemes b ON b.lang = p.lang AND b.lemma_key = p.lemma_key AND b.id <> p.id
         WHERE p.id IN (${marks(part.length)}) AND p.pos <> '' AND b.pos = '' AND b.hidden = 0`,
        part,
      );
      for (const r of rows) {
        const [id, bare] = [Number(r.id), Number(r.bare)];
        if (!human.has(bare) && !mains.has(bare) && (r.romanization === null || romKey(r.romanization) === reading.get(id))) twins.push({ from: bare, to: id });
      }
    }
    await mergePairs(t, [...new Map(twins.map((m) => [m.from, m])).values()]);
    result.merged += twins.length;
    for (const part of chunks([...mains], 500)) {
      await putMain(t, part.map(([id, gloss]) => ({ id, gloss })), await sensesOf(t, part.map(([id]) => id)), source);
    }
    result.mains += mains.size;

    await linkBaseForms(t, lang);
    await recordRun(t, "curate", lang, opts.file, result.words);
  });
  opts.log?.(
    `  ${result.words} Lernpfad-Wörter (${result.created} neu angelegt), ${result.romanizations} Umschriften vereinheitlicht, ${result.merged} doppelte Einträge zusammengeführt, ${result.dropped} falsche Bedeutungen entfernt` +
      (result.unmatched.length ? `, ohne Eintrag: ${result.unmatched.join(", ")}` : ""),
  );
  return result;
}

const sensesOf = async (db: Db, ids: number[]): Promise<Sense[]> =>
  (await db.all<Sense>(`SELECT id, lexeme_id, gloss, position, source, hidden FROM senses WHERE gloss_lang = 'de' AND lexeme_id IN (${marks(ids.length)}) ORDER BY lexeme_id, position, id`, ids)).map((s) => ({
    ...s,
    id: Number(s.id),
    lexeme_id: Number(s.lexeme_id),
    position: Number(s.position),
    hidden: Number(s.hidden),
  }));

async function deleteSenses(db: Db, list: Sense[]): Promise<void> {
  for (const part of chunks(list, 500)) await db.run(`DELETE FROM senses WHERE id IN (${marks(part.length)})`, part.map((s) => s.id));
}

async function setRomanizations(db: Db, list: (readonly [number, string | null])[]): Promise<void> {
  for (const part of chunks(list, 300)) {
    const params: Param[] = part.flatMap(([id, r]) => [id, r]);
    await db.run(`UPDATE lexemes SET romanization = CASE id ${part.map(() => "WHEN ? THEN ?").join(" ")} END WHERE id IN (${marks(part.length)})`, [...params, ...part.map(([id]) => id)]);
  }
}

/** Hauptbedeutungen setzen: eine Zeile vorn; Einträge, die nur einen Teil davon wiederholen, entfallen. */
async function putMain(db: Db, mains: { id: number; gloss: string }[], senses: Sense[], source: string): Promise<void> {
  const byLexeme = new Map<number, Sense[]>();
  for (const s of senses) byLexeme.set(s.lexeme_id, [...(byLexeme.get(s.lexeme_id) ?? []), s]);
  const gone: Sense[] = [];
  const insert: Param[] = [];
  let n = 0;
  for (const m of mains) {
    const list = byLexeme.get(m.id) ?? [];
    const cover = parts(m.gloss);
    // Von Experten ausgeblendete Zeilen bleiben, sonst käme die Bedeutung beim nächsten Import wieder.
    const covered = (s: Sense) => s.source === source || (!s.hidden && cover.has(plain(s.gloss)));
    gone.push(...list.filter(covered));
    const first = list.filter((s) => !covered(s)).reduce((min, s) => Math.min(min, s.position), 1);
    insert.push(m.id, first - 1, m.gloss, source);
    n++;
  }
  await deleteSenses(db, gone);
  if (n) await db.run(`INSERT INTO senses (lexeme_id, position, gloss_lang, gloss, source) VALUES ${Array(n).fill("(?, ?, 'de', ?, ?)").join(", ")}`, insert);
}

export const readCorrections = (path: string): string => readFileSync(path, "utf8");
