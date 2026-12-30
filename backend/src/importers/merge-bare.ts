/**
 * Einträge ohne Wortart (aus Listen, die keine kennen) mit dem Eintrag mit Wortart zusammenführen: Sonst steht das
 * Wort doppelt in der Liste, und Karten am leeren Eintrag bekommen keine Formen.
 *
 * Zusammengeführt wird nur, wenn es eindeutig ist. Homographen mit anderer Bedeutung (گل „Blume“/„Lehm“, شیر
 * „Löwe“/„Milch“) bleiben getrennt. Der leere Eintrag wird ausgeblendet, nicht gelöscht. Erneutes Ausführen ist
 * unbedenklich.
 */
import { lemmaKey } from "@vochat/shared";
import type { Db } from "../db/index.js";
import { addSense } from "./common.js";
import { guessLegacyPos, OTHER_POS } from "./legacy-pos.js";

export interface PosCandidate {
  id: number;
  lemma: string;
  pos: string;
  romanization: string | null;
  /** Sichtbare deutsche Bedeutungen, die wichtigste zuerst. */
  de: string[];
}

export interface BareEntry {
  lemma: string;
  romanization: string | null;
  de: string[];
}

/** Umschrift vergleichbar machen (verschiedene Konventionen der Quellen); â/ā bleibt von a verschieden. */
function romanizations(value: string | null): string[] {
  return (value ?? "")
    .split(/[,;/]|\bor\b/)
    .map((v) =>
      v
        .toLowerCase()
        .replace(/â|aa/g, "ā")
        .replace(/kh/g, "x")
        .replace(/gh|ğ/g, "q")
        .replace(/sh/g, "š")
        .replace(/ch/g, "č")
        .replace(/zh/g, "ž")
        .replace(/ee|ī/g, "i")
        .replace(/oo|ū/g, "u")
        .replace(/o[uw]/g, "ow")
        .replace(/ei/g, "ey")
        .replace(/[^a-zāčšž]/g, "")
        .replace(/eh$/, "e")
        .replace(/(.)\1/g, "$1"),
    )
    .filter(Boolean);
}

/** Kurze Ausdrücke einer deutschen Bedeutung („gehen, weggehen“ -> gehen, weggehen). */
function terms(gloss: string): string[] {
  return gloss
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/[,;/]/)
    .map((t) => t.replace(/[.!?…„“"]/g, "").trim().replace(/^(sich|der|die|das|ein|eine) /, "").replace(/\s+/g, " "))
    .filter(Boolean);
}

/**
 * Der Eintrag mit Wortart, zu dem ein Eintrag ohne Wortart gehört; `null`, wenn das nicht eindeutig ist.
 * `partners` sind die sichtbaren Einträge mit Wortart und gleichem Wortschlüssel.
 */
export function chooseTarget(bare: BareEntry, partners: readonly PosCandidate[]): PosCandidate | null {
  const own = romanizations(bare.romanization);
  const compatible = partners.filter((p) => {
    const other = romanizations(p.romanization);
    return !own.length || !other.length || other.some((r) => own.includes(r));
  });
  if (compatible.length === 0) return null;
  // Ohne Bedeutung am leeren Eintrag kann nichts verwechselt werden.
  if (bare.de.length === 0) return partners.length === 1 ? compatible[0] : null;

  const guess = guessLegacyPos(bare.lemma, bare.de);
  const fits = (pos: string) => (guess === "other" ? OTHER_POS.has(pos) : guess === "noun" ? pos === "noun" || pos === "name" : pos === guess);
  const wanted = new Set(bare.de.flatMap(terms));
  // Nur die erste (wichtigste) Bedeutung zählt: „Milch“ steht auch weit hinten beim „Löwen“.
  const overlapping = compatible.filter((p) => p.de.length > 0 && terms(p.de[0]).some((t) => wanted.has(t)));
  if (overlapping.length === 1) return overlapping[0];
  if (overlapping.length > 1) {
    const sameKind = overlapping.filter((p) => fits(p.pos));
    return sameKind.length === 1 ? sameKind[0] : null;
  }

  // Gibt es nur einen Eintrag mit Wortart, genügt eine Überschneidung an beliebiger Stelle („Pfanne“/„Bratpfanne“).
  if (partners.length === 1) {
    const others = compatible[0].de.flatMap(terms);
    const related = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 5 && (a.includes(b) || b.includes(a)));
    if (others.some((o) => [...wanted].some((w) => related(o, w)))) return compatible[0];
  }

  // Persische Infinitive: gleich geschriebene Verben gibt es praktisch nicht.
  if (guess === "verb" && /[دت]ن$/u.test(bare.lemma)) {
    const verbs = compatible.filter((p) => p.pos === "verb");
    if (verbs.length === 1) return verbs[0];
  }

  // Ohne deutsche Bedeutung zum Vergleichen: nur ein einziger Partner mit passender Wortart und gleicher Umschrift.
  const [only] = compatible;
  if (partners.length !== 1 || only.de.length > 0 || !fits(only.pos)) return null;
  return own.length && romanizations(only.romanization).length ? only : null;
}

interface Row {
  id: number;
  lemma: string;
  lemma_key: string;
  pos: string;
  romanization: string | null;
  base_id: number | null;
}

const marks = (n: number) => Array.from({ length: n }, () => "?").join(", ");

export interface MergeResult {
  /** Einträge ohne Wortart, zu deren Schreibung es einen mit Wortart gibt. */
  pairs: number;
  merged: { from: number; to: number; lemma: string }[];
}

/** Im Aufrufer in einer Transaktion ausführen. `dryRun` ändert nichts. */
export async function mergeBareEntries(db: Db, lang = "fa", opts: { dryRun?: boolean } = {}): Promise<MergeResult> {
  const rows = await db.all<Row>(
    `SELECT l.id, l.lemma, l.lemma_key, l.pos, l.romanization, l.base_id FROM lexemes l
     WHERE l.lang = ? AND l.hidden = 0 AND EXISTS
       (SELECT 1 FROM lexemes b WHERE b.lang = l.lang AND b.lemma_key = l.lemma_key AND b.pos = '' AND b.hidden = 0)
     ORDER BY l.id`,
    [lang],
  );
  const groups = new Map<string, Row[]>();
  for (const r of rows) {
    const list = groups.get(r.lemma_key) ?? [];
    list.push({ ...r, id: Number(r.id), base_id: r.base_id === null ? null : Number(r.base_id) });
    groups.set(r.lemma_key, list);
  }
  const relevant = [...groups.values()].filter((g) => g.some((r) => r.pos !== ""));
  const ids = relevant.flatMap((g) => g.map((r) => r.id));
  const german = new Map<number, string[]>();
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    const senses = await db.all<{ lexeme_id: number; gloss: string }>(
      `SELECT lexeme_id, gloss FROM senses WHERE gloss_lang = 'de' AND hidden = 0 AND lexeme_id IN (${marks(chunk.length)}) ORDER BY lexeme_id, position, id`,
      chunk,
    );
    for (const s of senses) german.set(Number(s.lexeme_id), [...(german.get(Number(s.lexeme_id)) ?? []), s.gloss]);
  }

  const result: MergeResult = { pairs: 0, merged: [] };
  for (const group of relevant) {
    const partners = group.filter((r) => r.pos !== "").map((r) => ({ ...r, de: german.get(r.id) ?? [] }));
    for (const bare of group.filter((r) => r.pos === "")) {
      result.pairs++;
      const target = chooseTarget({ ...bare, de: german.get(bare.id) ?? [] }, partners);
      // Ist der leere Eintrag selbst eine Wortform eines anderen Worts, ist er nicht derselbe.
      if (!target || (bare.base_id !== null && bare.base_id !== target.id)) continue;
      result.merged.push({ from: bare.id, to: target.id, lemma: bare.lemma });
    }
  }
  if (opts.dryRun || result.merged.length === 0) return result;

  await mergePairs(db, result.merged);
  return result;
}

/** Einträge zusammenführen (`from` wird ausgeblendet) und Verweise in Karten und Sammlungen umhängen. */
export async function mergePairs(db: Db, pairs: { from: number; to: number }[]): Promise<void> {
  if (pairs.length === 0) return;
  for (const m of pairs) await mergeInto(db, m.from, m.to);
  await repointDocuments(db, new Map(pairs.map((m) => [m.from, m.to])));
}

/** Zeilen umhängen, sofern es am Ziel nicht schon dieselbe gibt (Rest bleibt am ausgeblendeten Eintrag). */
async function move(db: Db, table: string, same: string[], from: number, to: number): Promise<void> {
  await db.run(
    `UPDATE ${table} SET lexeme_id = ? WHERE lexeme_id = ? AND NOT EXISTS
       (SELECT 1 FROM ${table} o WHERE o.lexeme_id = ? AND ${same.map((c) => `o.${c} = ${table}.${c}`).join(" AND ")})`,
    [to, from, to],
  );
}

async function mergeInto(db: Db, from: number, to: number): Promise<void> {
  const senses = await db.all<{ gloss_lang: string; gloss: string; source: string }>(
    "SELECT gloss_lang, gloss, source FROM senses WHERE lexeme_id = ? AND hidden = 0 ORDER BY gloss_lang, position, id",
    [from],
  );
  for (const s of senses) await addSense(db, to, s.gloss_lang, s.gloss, s.source);

  await move(db, "examples", ["text"], from, to);
  await move(db, "lexeme_audio", ["url"], from, to);
  await move(db, "lexeme_forms", ["form_key"], from, to);
  await move(db, "lexeme_inflections", ["form", "tags"], from, to);
  await move(db, "lexeme_relations", ["kind", "target_key"], from, to);
  await move(db, "lexeme_categories", ["category_id"], from, to);
  await move(db, "entry_reviews", ["gloss_lang"], from, to);
  await move(db, "suspicions", ["reason", "trigger_audit_id"], from, to);
  await db.run("UPDATE audit_log SET lexeme_id = ? WHERE lexeme_id = ?", [to, from]);
  await db.run("UPDATE contributions SET result_lexeme_id = ? WHERE result_lexeme_id = ?", [to, from]);
  // Wortformen, die am leeren Eintrag hingen, gehören zum Ziel.
  await db.run("UPDATE lexemes SET base_id = ? WHERE base_id = ? AND id <> ?", [to, from, to]);
  await db.run("UPDATE lexemes SET base_id = NULL, base_label = NULL, base_own = 0 WHERE id = ? AND base_id = ?", [to, from]);

  const old = await db.get<{ frequency_rank: number | null; frequency_count: number | null; common: number; romanization: string | null; cefr: string | null; gender: string | null; ipa: string | null }>(
    "SELECT frequency_rank, frequency_count, common, romanization, cefr, gender, ipa FROM lexemes WHERE id = ?",
    [from],
  );
  if (old) {
    await db.run(
      `UPDATE lexemes SET
         frequency_rank = CASE WHEN frequency_rank IS NULL OR frequency_rank > COALESCE(CAST(? AS INTEGER), frequency_rank) THEN CAST(? AS INTEGER) ELSE frequency_rank END,
         frequency_count = COALESCE(frequency_count, CAST(? AS INTEGER)),
         common = CASE WHEN common = 1 OR CAST(? AS INTEGER) = 1 THEN 1 ELSE common END,
         romanization = COALESCE(romanization, ?), cefr = COALESCE(cefr, ?), gender = COALESCE(gender, ?), ipa = COALESCE(ipa, ?)
       WHERE id = ?`,
      [old.frequency_rank, old.frequency_rank, old.frequency_count, old.common, old.romanization, old.cefr, old.gender, old.ipa, to],
    );
  }
  await db.run("UPDATE lexemes SET hidden = 1 WHERE id = ?", [from]);
}

/** Ersetzt `lexemeId`-Verweise (beliebig verschachtelt); true, wenn sich etwas geändert hat. */
export function repoint(value: unknown, map: Map<number, number>): boolean {
  if (!value || typeof value !== "object") return false;
  let changed = false;
  const object = value as Record<string, unknown>;
  for (const [key, child] of Object.entries(object)) {
    if (key === "lexemeId" && typeof child === "number" && map.has(child)) {
      object[key] = map.get(child);
      changed = true;
    } else if (repoint(child, map)) changed = true;
  }
  return changed;
}

/** Verweise in JSON: öffentliche Sammlungen, synchronisierte Daten (Karten, Sammlungen …) und offene Vorschläge. */
export async function repointDocuments(db: Db, map: Map<number, number>): Promise<void> {
  const now = Date.now();
  const collections = await db.all<{ id: string; items: string }>("SELECT id, items FROM public_collections WHERE items LIKE '%\"lexemeId\"%'");
  for (const c of collections) {
    const items = JSON.parse(c.items) as unknown;
    if (repoint(items, map)) await db.run("UPDATE public_collections SET items = ?, updated_at = ? WHERE id = ?", [JSON.stringify(items), now, c.id]);
  }

  const synced = await db.all<{ user_id: string; entity: string; id: string; data: string; updated_at: number }>(
    "SELECT user_id, entity, id, data, updated_at FROM sync_rows WHERE data LIKE '%\"lexemeId\"%'",
  );
  for (const row of synced) {
    const data = JSON.parse(row.data) as Record<string, unknown>;
    if (!repoint(data, map)) continue;
    // Gerade eben neuer als der bisherige Stand: Geräte übernehmen es, spätere eigene Änderungen gehen vor.
    const updatedAt = Number(row.updated_at) + 1;
    data.updatedAt = updatedAt;
    const seq = (await db.get<{ value: number }>("UPDATE counters SET value = value + 1 WHERE name = 'seq' RETURNING value"))!.value;
    const refId = row.entity === "cards" && typeof data.lexemeId === "number" ? data.lexemeId : null;
    await db.run(
      "UPDATE sync_rows SET data = ?, updated_at = ?, seq = ?, ref_id = COALESCE(CAST(? AS INTEGER), ref_id) WHERE user_id = ? AND entity = ? AND id = ?",
      [JSON.stringify(data), updatedAt, seq, refId, row.user_id, row.entity, row.id],
    );
  }

  const pending = await db.all<{ id: number; payload: string }>("SELECT id, payload FROM contributions WHERE status = 'pending'");
  for (const c of pending) {
    const payload = JSON.parse(c.payload) as Record<string, unknown>;
    let changed = repoint(payload, map);
    if (payload.target === "lexeme" && typeof payload.targetId === "number" && map.has(payload.targetId)) {
      payload.targetId = map.get(payload.targetId);
      changed = true;
    }
    if (changed) await db.run("UPDATE contributions SET payload = ? WHERE id = ?", [JSON.stringify(payload), c.id]);
  }
}

/** Für Importe ohne Wortart: passender Eintrag mit Wortart zu (Wort, deutsche Bedeutungen), sonst `null`. */
export async function findPosEntry(db: Db, lang: string, lemma: string, romanization: string | null, de: string[]): Promise<number | null> {
  const partners = await db.all<{ id: number; lemma: string; pos: string; romanization: string | null }>(
    "SELECT id, lemma, pos, romanization FROM lexemes WHERE lang = ? AND lemma_key = ? AND pos <> '' AND hidden = 0 ORDER BY id",
    [lang, lemmaKey(lemma)],
  );
  if (partners.length === 0) return null;
  const senses = await db.all<{ lexeme_id: number; gloss: string }>(
    `SELECT lexeme_id, gloss FROM senses WHERE gloss_lang = 'de' AND hidden = 0 AND lexeme_id IN (${marks(partners.length)}) ORDER BY position, id`,
    partners.map((p) => Number(p.id)),
  );
  const candidates = partners.map((p) => ({ ...p, id: Number(p.id), de: senses.filter((s) => Number(s.lexeme_id) === Number(p.id)).map((s) => s.gloss) }));
  return chooseTarget({ lemma, romanization, de }, candidates)?.id ?? null;
}
