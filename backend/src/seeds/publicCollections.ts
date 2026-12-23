/**
 * Legt die gemeinfreien Lied- und Themen-Sammlungen als öffentliche Medien-Sammlungen an.
 * Gespeichert werden nur die vorkommenden Wörter – keine Liedtexte. Lemma, Lesung und Bedeutung kommen nach
 * Möglichkeit aus dem Wörterbuch (vorher Grundausstattung und JMdict importieren), sonst aus der Seed-Datei.
 * Die kuratierte Bedeutung aus der Seed-Datei steht immer vorn; Wörterbuch-Begriffe werden nur ergänzt.
 * Eigentümer ist ein System-Konto ohne Anmeldung.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { collectionSchema, lemmaKey } from "@vochat/shared";
import type { Db } from "../db/index.js";
import { SYSTEM_USER_ID } from "../catalog.js";
import { syncPublicCollection } from "../sync.js";
import { ensureSystemUser } from "../snapshot.js";
import { backendDir } from "./dictionary.js";

export const SEED_DIR = join(backendDir, "data", "seeds");
const SYSTEM_ID = SYSTEM_USER_ID;
const MAX_ALTERNATIVES = 4;
const MAX_EXTRA_LENGTH = 25;

type SeedItem = { lemma: string; gloss: string; pronunciation?: string };
type SeedCollection = { id: string; title: string; mediaType: string; description: string; level: string; lang: string; items: SeedItem[] };
type Candidate = { id: number; lemma: string; pos: string; romanization: string | null; cefr: string | null; de: number; en: number };
const NON_CONTENT = new Set(["auxiliary", "suffix", "prefix", "particle", "counter", "copula"]);

/** Hängt kurze, noch nicht enthaltene Wörterbuch-Begriffe an die kuratierte Bedeutung (höchstens vier Alternativen). */
export function mergeGloss(curated: string, dictTerms: string[]): { gloss: string; added: number } {
  const have = new Set(curated.split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean));
  const extra: string[] = [];
  for (const term of dictTerms) {
    if (have.size >= MAX_ALTERNATIVES) break;
    if (term.length > MAX_EXTRA_LENGTH || have.has(term.toLowerCase())) continue;
    have.add(term.toLowerCase());
    extra.push(term);
  }
  return { gloss: extra.length ? [curated, ...extra].join("; ") : curated, added: extra.length };
}

function loadSeed(seedDir: string): SeedCollection[] {
  // Dateien heißen public-songs-<sprache>.json bzw. public-themes-<sprache>.json; die Sprache ergibt sich aus dem Dateinamen.
  return readdirSync(seedDir).sort().flatMap((file) => {
    const m = /^public-(?:songs|themes)-([a-z]{2})\.json$/.exec(file);
    if (!m) return [];
    const parsed = JSON.parse(readFileSync(join(seedDir, file), "utf8")) as { collections: Omit<SeedCollection, "lang">[] };
    return parsed.collections.map((c) => ({ ...c, lang: m[1] }));
  });
}

export async function seedPublicCollections(
  db: Db,
  opts: { seedDir?: string; log?: (line: string) => void } = {},
): Promise<{ collections: number; linked: number; unmatched: number }> {
  const log = opts.log ?? (() => undefined);
  const collections = loadSeed(opts.seedDir ?? SEED_DIR);
  const now = Date.now();
  const stats = { linked: 0, extended: 0, unmatched: [] as string[] };

  /**
   * Ordnet ein Lied-Wort dem Wörterbuch zu (Lemma, Lesung, Wortart, deutsche Begriffe), damit es dem Wort entspricht,
   * das Lernende selbst anlegen würden. Ohne Treffer bleibt das Wort aus dem Lied mit der Bedeutung aus der Seed-Datei.
   */
  async function resolveItem(lang: string, item: SeedItem) {
    const key = lemmaKey(item.lemma);
    const candidates = await db.all<Candidate>(
      `SELECT l.id, l.lemma, l.pos, l.romanization, l.cefr,
         (SELECT COUNT(*) FROM senses s WHERE s.lexeme_id = l.id AND s.hidden = 0 AND s.gloss_lang = 'de') AS de,
         (SELECT COUNT(*) FROM senses s WHERE s.lexeme_id = l.id AND s.hidden = 0 AND s.gloss_lang = 'en') AS en
       FROM lexemes l
       WHERE l.hidden = 0
         AND l.id IN (
           -- Drei Suchen über je einen Index statt eines ODER über die ganze Sprache (bei 200.000 japanischen Einträgen sonst Sekunden je Wort).
           SELECT id FROM lexemes WHERE lang = ? AND lemma = ?
           UNION SELECT id FROM lexemes WHERE lang = ? AND lemma_key = ?
           UNION SELECT lexeme_id FROM lexeme_forms WHERE lang = ? AND form_key = ?)`,
      [lang, item.lemma, lang, key, lang, key],
    );
    const verbLike = lang === "ja" && /[るうくぐすつぬぶむ]$/.test(item.lemma);
    const scored = candidates
      .map((c) => {
        const exact = c.lemma === item.lemma || lemmaKey(c.lemma) === key;
        // Nur Japanisch: Lesung aus der Seed-Datei gegen die Lesung des Eintrags (bei Kana-Lemma das Lemma selbst).
        const reading = lang === "ja" && !!item.pronunciation && (c.romanization === item.pronunciation || c.lemma === item.pronunciation);
        const score =
          (exact ? 6 : 0) + (reading ? 4 : 0) + (NON_CONTENT.has(c.pos) ? 0 : 2) + (verbLike && c.pos === "verb" ? 3 : 0) + (Number(c.de) > 0 ? 2 : 0) + (Number(c.en) > 0 ? 1 : 0);
        return { c, score, ok: exact || reading };
      })
      .filter((x) => x.ok)
      .sort((a, b) => b.score - a.score || a.c.id - b.c.id);
    const best = scored[0]?.c;
    if (!best) return null;
    const senses = await db.all<{ gloss: string }>(
      "SELECT gloss FROM senses WHERE lexeme_id = ? AND hidden = 0 AND gloss_lang = 'de' ORDER BY position, id LIMIT 3",
      [best.id],
    );
    // Kurz halten: die ersten vier verschiedenen Begriffe aus den ersten Bedeutungen.
    const terms = [...new Set(senses.flatMap((r) => r.gloss.split(";").map((x) => x.trim())).filter((x) => x && x.length <= 40))].slice(0, 4);
    return { id: Number(best.id), lemma: best.lemma, romanization: best.romanization, cefr: best.cefr, terms };
  }

  async function resolveItems(lang: string, items: SeedItem[]) {
    const out: { lemma: string; lang: string; lexemeId: number | null; gloss: string; pronunciation: string | null; cefr: string | null }[] = [];
    const seenIds = new Set<number>();
    for (const i of items) {
      const hit = await resolveItem(lang, i);
      if (!hit) {
        stats.unmatched.push(i.lemma);
        out.push({ lemma: i.lemma, lang, lexemeId: null, gloss: i.gloss, pronunciation: i.pronunciation ?? null, cefr: null });
        continue;
      }
      if (seenIds.has(hit.id)) continue;
      seenIds.add(hit.id);
      stats.linked++;
      const merged = mergeGloss(i.gloss, hit.terms);
      if (merged.added) stats.extended++;
      out.push({ lemma: hit.lemma, lang, lexemeId: hit.id, gloss: merged.gloss, pronunciation: i.pronunciation ?? hit.romanization ?? null, cefr: hit.cefr });
    }
    return out;
  }

  // Zuordnung vor der Transaktion: nur Lesezugriffe auf das Wörterbuch.
  const resolved = new Map<string, Awaited<ReturnType<typeof resolveItems>>>();
  for (const c of collections) resolved.set(c.id, await resolveItems(c.lang, c.items));

  await db.tx(async (t) => {
    await ensureSystemUser(t, now);
    for (const c of collections) {
      const row = collectionSchema.parse({
        id: c.id,
        kind: "media",
        mediaType: c.mediaType,
        title: c.title,
        description: c.description,
        lang: c.lang,
        level: c.level,
        visibility: "public",
        ownerName: "VoChat",
        glossLang: "de", // kuratierte Bedeutungen der Seed-Dateien sind deutsch
        items: resolved.get(c.id)!,
        createdAt: now,
        updatedAt: now,
        deleted: false,
      });
      const seq = (await t.get<{ value: number }>("UPDATE counters SET value = value + 1 WHERE name = 'seq' RETURNING value"))!.value;
      await t.run(
        `INSERT INTO sync_rows (user_id, entity, id, data, attr, updated_at, deleted, seq) VALUES (?, 'collections', ?, ?, NULL, ?, 0, ?)
         ON CONFLICT (user_id, entity, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, seq = excluded.seq`,
        [SYSTEM_ID, c.id, JSON.stringify(row), now, seq],
      );
      await syncPublicCollection(t, SYSTEM_ID, row);
    }
  });
  log(`${collections.length} Sammlungen angelegt.`);
  log(`Wörter: ${stats.linked} mit Wörterbuch verknüpft (${stats.extended} mit zusätzlichen Begriffen aus dem Wörterbuch ergänzt), ${stats.unmatched.length} ohne Treffer.`);
  if (process.env.SEED_VERBOSE) log(`Ohne Treffer: ${stats.unmatched.join(" ")}`);
  return { collections: collections.length, linked: stats.linked, unmatched: stats.unmatched.length };
}
