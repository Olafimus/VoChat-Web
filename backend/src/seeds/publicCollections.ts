/**
 * Legt die gemeinfreien Lied- und Themen-Sammlungen als öffentliche Medien-Sammlungen an.
 * Gespeichert werden nur die vorkommenden Wörter – keine Liedtexte. Lemma, Lesung und Bedeutung kommen nach
 * Möglichkeit aus dem Wörterbuch (vorher Grundausstattung und JMdict importieren), sonst aus der Seed-Datei.
 * Die kuratierte Bedeutung aus der Seed-Datei steht immer vorn; Wörterbuch-Begriffe werden nur ergänzt.
 * Eigentümer ist ein System-Konto ohne Anmeldung.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { collectionSchema, lemmaKey, type LocalText } from "@vochat/shared";
import type { Db } from "../db/index.js";
import { SYSTEM_USER_ID } from "../catalog.js";
import { headword, matchLexeme } from "../importers/course.js";
import { syncPublicCollection } from "../sync.js";
import { ensureSystemUser } from "../snapshot.js";
import { loadThemes, themeId, themeLevel, type ThemeLang } from "../themes.js";
import { backendDir } from "./dictionary.js";

export const SEED_DIR = join(backendDir, "data", "seeds");
const SYSTEM_ID = SYSTEM_USER_ID;
const MAX_ALTERNATIVES = 4;
const MAX_EXTRA_LENGTH = 25;

type Glosses = Partial<Record<ThemeLang, string>>;
type SeedItem = { lemma: string; gloss: string; glossLang?: ThemeLang; glosses?: Glosses; pronunciation?: string; pos?: string; cefr?: string | null };
type SeedCollection = {
  id: string;
  title: string;
  titleText?: Partial<LocalText>;
  descriptionText?: Partial<LocalText>;
  group?: string;
  mediaType: string;
  description: string;
  level: string | null;
  lang: string;
  items: SeedItem[];
  /** Aus themes.json: Bedeutungen sind fertig kuratiert, nichts aus dem Wörterbuch anhängen. */
  theme?: boolean;
};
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

/** Titel und Beschreibung in allen Sprachen; das Deutsche steht schon in `title`/`description`. */
const localized = (de: string, rest: Partial<LocalText> | undefined): LocalText | undefined => (rest ? { ...rest, de } : undefined);

const GLOSS_LANGS = ["de", "en", "fa", "ja"] as const;

/** Sammlungen aus themes.json: je Lernsprache eine, die Wörter der anderen Sprachen sind die Bedeutungen. */
function themeCollections(seedDir: string): SeedCollection[] {
  return loadThemes(seedDir).flatMap((theme) =>
    theme.langs.map((lang) => ({
      id: themeId(theme, lang),
      lang,
      title: theme.title.de,
      titleText: theme.title,
      description: theme.description.de,
      descriptionText: theme.description,
      group: theme.group,
      mediaType: "topic",
      level: themeLevel(theme, lang),
      theme: true,
      items: theme.words.flatMap((w): SeedItem[] => {
        const own = w[lang];
        if (!own) return [];
        const glosses: Glosses = {};
        for (const other of GLOSS_LANGS) if (other !== lang && w[other]) glosses[other] = w[other].lemma;
        // Hauptbedeutung Deutsch; wer Deutsch lernt, bekommt Englisch als Rückfall.
        const main = GLOSS_LANGS.find((l) => glosses[l]);
        if (!main) return [];
        // Schreibung wie im Wörterbuch (Kurs-Import): englische Verben ohne „to“.
        return [{ lemma: headword(lang, own.lemma, w.pos ?? ""), pronunciation: own.reading, pos: w.pos, cefr: own.cefr, gloss: glosses[main]!, glossLang: main, glosses }];
      }),
    })),
  );
}

function loadSeed(seedDir: string): SeedCollection[] {
  // Dateien heißen public-songs-<sprache>.json bzw. public-themes-<sprache>.json; die Sprache ergibt sich aus dem Dateinamen.
  const files = readdirSync(seedDir).sort().flatMap((file) => {
    const m = /^public-(?:songs|themes)-([a-z]{2})\.json$/.exec(file);
    if (!m) return [];
    const parsed = JSON.parse(readFileSync(join(seedDir, file), "utf8")) as { collections: Omit<SeedCollection, "lang">[] };
    return parsed.collections.map((c) => ({ ...c, lang: m[1] }));
  });
  // Die gepflegten Sammlungen gewinnen gegen gleichnamige Themen.
  const have = new Set(files.map((c) => c.id));
  return [...files, ...themeCollections(seedDir).filter((c) => !have.has(c.id))];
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

  /** Themenbegriffe wie beim Kurs-Import zuordnen (`importers/course.ts`), damit beide dasselbe Lexem treffen. */
  async function resolveTerm(lang: string, item: SeedItem) {
    const rows = await db.all<{ id: number; lemma: string; pos: string; romanization: string | null; cefr: string | null }>(
      "SELECT id, lemma, pos, romanization, cefr FROM lexemes WHERE lang = ? AND lemma_key = ? AND hidden = 0 ORDER BY id",
      [lang, lemmaKey(item.lemma)],
    );
    const known = rows.filter((r) => r.lemma === item.lemma).map((r) => ({ ...r, id: Number(r.id) }));
    // Japanisch: Gibt es Schreibung und Wortart nur mit anderer Lesung, hat der Import diesen Eintrag benutzt.
    const hit = matchLexeme(known, item.pos ?? "", lang === "ja" ? item.pronunciation : undefined) ?? known.find((r) => r.pos === item.pos);
    return hit ? { ...hit, cefr: known.find((r) => r.id === hit.id)!.cefr, terms: [] as string[] } : null;
  }

  async function resolveItems(lang: string, items: SeedItem[], theme: boolean) {
    const out: { lemma: string; lang: string; lexemeId: number | null; gloss: string; glossLang: string | null; glosses?: Glosses; pronunciation: string | null; cefr: string | null }[] = [];
    const seenIds = new Set<number>();
    for (const i of items) {
      const hit = theme ? await resolveTerm(lang, i) : await resolveItem(lang, i);
      const curated = { gloss: i.gloss, glossLang: i.glossLang ?? null, ...(i.glosses ? { glosses: i.glosses } : {}) };
      const unlinked = { lemma: i.lemma, lang, lexemeId: null, ...curated, pronunciation: i.pronunciation ?? null, cefr: i.cefr ?? null };
      if (!hit) {
        stats.unmatched.push(i.lemma);
        out.push(unlinked);
        continue;
      }
      if (seenIds.has(hit.id)) {
        // Themen zeigen jeden Begriff; der zweite Treffer auf denselben Eintrag bleibt unverknüpft.
        if (theme) out.push(unlinked);
        continue;
      }
      seenIds.add(hit.id);
      stats.linked++;
      if (theme) {
        out.push({ ...unlinked, lexemeId: hit.id, pronunciation: i.pronunciation ?? hit.romanization ?? null, cefr: i.cefr ?? hit.cefr });
        continue;
      }
      const merged = mergeGloss(i.gloss, hit.terms);
      if (merged.added) stats.extended++;
      out.push({ lemma: hit.lemma, lang, lexemeId: hit.id, ...curated, gloss: merged.gloss, pronunciation: i.pronunciation ?? hit.romanization ?? null, cefr: hit.cefr });
    }
    return out;
  }

  // Zuordnung vor der Transaktion: nur Lesezugriffe auf das Wörterbuch.
  const resolved = new Map<string, Awaited<ReturnType<typeof resolveItems>>>();
  for (const c of collections) resolved.set(c.id, await resolveItems(c.lang, c.items, !!c.theme));

  await db.tx(async (t) => {
    await ensureSystemUser(t, now);
    for (const c of collections) {
      const row = collectionSchema.parse({
        id: c.id,
        kind: "media",
        mediaType: c.mediaType,
        title: c.title,
        description: c.description,
        titleText: localized(c.title, c.titleText),
        descriptionText: localized(c.description, c.descriptionText),
        group: c.group,
        lang: c.lang,
        level: c.level,
        visibility: "public",
        ownerName: "VoChat",
        // Kuratierte Bedeutungen sind deutsch, in Themen für Deutschlernende englisch.
        glossLang: c.theme && c.lang === "de" ? "en" : "de",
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
