import { groupForms, lemmaKey, parseTags } from "@vochat/shared";
import type { Db, Param } from "../db/index.js";
import { formMatchesScript } from "./common.js";
import { germanFormOf } from "./supplement.js";

/**
 * Wortformen unter ihrem Grundwort zusammenfassen: Lexeme, die nur eine Form eines anderen sind (کنم, کردم → کردن),
 * bekommen `base_id` (und `base_label`, die grammatische Beschreibung). Wörterbuch und Suche zeigen dann nur das
 * Grundwort; die Formen stehen in dessen Detailansicht. Läuft idempotent: jeder Lauf setzt die Zuordnung der Sprache neu.
 *
 * a) Verweis-Einträge: mindestens eine Bedeutung ist ein Verweis („first-person singular present subjunctive of کردن“,
 *    englisch; daraus abgeleitetes Deutsch `derived:<sprache>` zählt als Verweis) und das Ziel ist ein anderes Lexem
 *    derselben Sprache; verlinkt wird das Ende der Kette (Root). Sind alle übrigen Bedeutungen auch Bedeutungen des Roots,
 *    ist es eine reine Form (eingeklappt); sonst ein Homograph mit eigener Bedeutung (`base_own = 1`, bleibt sichtbar).
 * b) Formen ohne eigene Bedeutung (z. B. aus Häufigkeitslisten): der Wortschlüssel ist eine bekannte Form eines
 *    Lexems mit Bedeutung (Beugungstabelle oder Suchformen); bei mehreren Kandidaten gewinnt der häufigste.
 * Keine Selbstverweise, keine Ketten (das Ziel wird zu dessen Grundwort aufgelöst).
 */
export async function linkBaseForms(db: Db, lang: string): Promise<number> {
  const r = await linkBaseFormsParts(db, lang);
  return r.byGloss + r.byForm;
}

type Link = { base: number; label: string | null; own?: boolean; kind?: RefKind };

/**
 * Art eines Verweises, nach dem deutschen Label aus `germanFormOf`:
 * - Beugung: Plural, Steigerung, Verbformen, Stämme, Partizipien, Verneinung, Ezāfe – gehört unter das Grundwort;
 * - Variante: Nebenform, Schreib-, Mundart-, Dichter-, Kurzformen … – gleiches Wort, nur reine Varianten werden eingeklappt;
 * - keine Form: Synonym, weibliche Form, Verkleinerung, Verbalsubstantiv – eigene Wörter, nie verlinkt.
 */
export type RefKind = "inflection" | "variant" | "none";
const NOT_A_FORM_LABEL = /^(gleichbedeutend mit|weibliche Form|Verkleinerungsform|Verbalsubstantiv)/;
const INFLECTION_LABEL = /^(Plural|Singular|Komparativ|Superlativ|Partizip|Verneinung|Ezāfe)|Person|stamm$|Präsens|Präteritum|perfekt|Aorist|Imperativ|Konjunktiv|Indikativ|Futur|Optativ|verneint|Verlaufsform/i;
export function refKind(label: string | null): RefKind {
  if (!label) return "variant";
  if (NOT_A_FORM_LABEL.test(label)) return "none";
  return INFLECTION_LABEL.test(label) ? "inflection" : "variant";
}
const KIND_STRENGTH: Record<RefKind, number> = { inflection: 2, variant: 1, none: 0 };

/** Bedeutung zum Vergleichen: klein, ohne Klammerzusätze und überzählige Leerzeichen. */
const normGloss = (g: string) => g.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim().toLowerCase();

const rankOf = (r: number | null | undefined) => (r === null || r === undefined ? Number.POSITIVE_INFINITY : Number(r));

/** UPDATE in Paketen mit CASE (ein Statement je ~150 Lexeme statt eines je Lexem). */
async function applyLinks(db: Db, links: Map<number, Link>): Promise<void> {
  const entries = [...links];
  for (let i = 0; i < entries.length; i += 150) {
    const chunk = entries.slice(i, i + 150);
    const params: Param[] = [];
    const baseCase = chunk.map(([id, l]) => (params.push(id, l.base), "WHEN ? THEN ?")).join(" ");
    const labelCase = chunk.map(([id, l]) => (params.push(id, l.label), "WHEN ? THEN ?")).join(" ");
    const ownCase = chunk.map(([id, l]) => (params.push(id, l.own ? 1 : 0), "WHEN ? THEN ?")).join(" ");
    params.push(...chunk.map(([id]) => id));
    await db.run(
      `UPDATE lexemes SET base_id = CASE id ${baseCase} ELSE base_id END, base_label = CASE id ${labelCase} ELSE base_label END,
         base_own = CASE id ${ownCase} ELSE base_own END
       WHERE id IN (${chunk.map(() => "?").join(", ")})`,
      params,
    );
  }
}

export async function linkBaseFormsParts(db: Db, lang: string): Promise<{ byGloss: number; byForm: number; own: number }> {
  await db.run("UPDATE lexemes SET base_id = NULL, base_label = NULL, base_own = 0 WHERE lang = ? AND (base_id IS NOT NULL OR base_label IS NOT NULL OR base_own <> 0)", [lang]);

  // --- a) Verweis-Einträge ---
  const senseRows = await db.all<{ id: number; gloss_lang: string; gloss: string; source: string }>(
    `SELECT s.lexeme_id AS id, s.gloss_lang, s.gloss, s.source FROM senses s JOIN lexemes l ON l.id = s.lexeme_id
     WHERE l.lang = ? AND l.hidden = 0 AND s.hidden = 0 ORDER BY s.lexeme_id, s.position, s.id`,
    [lang],
  );
  const derived = `derived:${lang}`;
  const refs = new Map<number, { key: string; label: string | null; kind: RefKind }[]>();
  /** Bedeutungen je Lexem ohne Verweise (normalisiert), nur für den Vergleich mit dem Root. */
  const own = new Map<number, Set<string>>();
  const all = new Map<number, Set<string>>();
  for (const s of senseRows) {
    const id = Number(s.id);
    const norm = normGloss(s.gloss);
    if (norm) (all.get(id) ?? all.set(id, new Set()).get(id)!).add(norm);
    if (s.gloss_lang === "de" && s.source === derived) continue;
    const parsed = s.gloss_lang === "en" ? germanFormOf(s.gloss) : null;
    const key = parsed?.target ? lemmaKey(parsed.target) : "";
    if (!parsed || !key) {
      if (norm) (own.get(id) ?? own.set(id, new Set()).get(id)!).add(norm);
      continue;
    }
    const list = refs.get(id) ?? [];
    list.push({ key, label: parsed.label, kind: refKind(parsed.label) });
    refs.set(id, list);
  }

  const lexemes = await db.all<{ id: number; lemma_key: string; frequency_rank: number | null }>(
    "SELECT id, lemma_key, frequency_rank FROM lexemes WHERE lang = ? AND hidden = 0",
    [lang],
  );
  // Kandidaten je Wortschlüssel: Einträge, die selbst nur Verweise sind, zuletzt; dann häufigste zuerst.
  const byKey = new Map<string, { id: number; rank: number; isForm: boolean }[]>();
  for (const l of lexemes) {
    const id = Number(l.id);
    const list = byKey.get(l.lemma_key) ?? [];
    list.push({ id, rank: rankOf(l.frequency_rank), isForm: refs.has(id) });
    byKey.set(l.lemma_key, list);
  }
  for (const list of byKey.values()) list.sort((a, b) => Number(a.isForm) - Number(b.isForm) || a.rank - b.rank || a.id - b.id);
  const target = (key: string, self: number) => byKey.get(key)?.find((c) => c.id !== self)?.id;

  const direct = new Map<number, Link>();
  for (const [id, list] of refs) {
    // Der stärkste auflösbare Verweis zuerst (Beugung vor Variante vor „keine Form“).
    const first = list.filter((r) => target(r.key, id) !== undefined).sort((a, b) => KIND_STRENGTH[b.kind] - KIND_STRENGTH[a.kind])[0];
    if (!first || first.kind === "none") continue;
    const base = target(first.key, id)!;
    const same = list.filter((r) => target(r.key, id) === base && r.kind !== "none");
    const labels = [...new Set(same.filter((r) => r.label).map((r) => r.label as string))];
    direct.set(id, { base, label: labels.length > 0 ? labels.join("; ") : null, kind: first.kind });
  }
  // Ketten auflösen: das Ziel eines Verweises ist selbst ein Verweis → dessen Grundwort; Zyklen bleiben unverlinkt.
  const links = new Map<number, Link>();
  for (const [id, link] of direct) {
    let base = link.base;
    let depth = 0;
    while (direct.has(base) && base !== id && depth++ < 6) base = direct.get(base)!.base;
    if (base === id || direct.has(base)) continue;
    // Eigene (Nicht-Verweis-)Bedeutungen, die der Root nicht auch hat: Homograph mit eigener Bedeutung.
    const rootSenses = all.get(base);
    const isOwn = [...(own.get(id) ?? [])].some((g) => !rootSenses?.has(g));
    // Mit eigener Bedeutung nur bei Beugung verlinken; Varianten und Synonyme sind dann eigene Wörter.
    if (isOwn && link.kind !== "inflection") continue;
    links.set(id, { base, label: link.label, own: isOwn });
  }
  await applyLinks(db, links);
  const byGloss = links.size;
  const ownCount = [...links.values()].filter((l) => l.own).length;

  // --- b) Formen ohne eigene Bedeutung ---
  const pairs = (await db.all<{ sid: number; cid: number; rank: number | null; lemma: string }>(
    `SELECT DISTINCT s.id AS sid, c.id AS cid, c.frequency_rank AS rank, s.lemma AS lemma
     FROM lexemes s
     JOIN lexeme_forms f ON f.lang = s.lang AND f.form_key = s.lemma_key
     JOIN lexemes c ON c.id = f.lexeme_id
     WHERE s.lang = ? AND s.hidden = 0 AND s.base_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM senses x WHERE x.lexeme_id = s.id AND x.hidden = 0)
       AND c.hidden = 0 AND c.id <> s.id AND c.lemma_key <> s.lemma_key
       AND c.base_id IS NULL
       AND EXISTS (SELECT 1 FROM senses y WHERE y.lexeme_id = c.id AND y.hidden = 0)`,
    [lang],
  )).filter((p) => formMatchesScript(lang, p.lemma));
  const best = new Map<number, { cid: number; rank: number }>();
  for (const p of pairs) {
    const sid = Number(p.sid);
    const cid = Number(p.cid);
    const rank = rankOf(p.rank);
    const cur = best.get(sid);
    if (!cur || rank < cur.rank || (rank === cur.rank && cid < cur.cid)) best.set(sid, { cid, rank });
  }
  if (best.size === 0) return { byGloss, byForm: 0, own: ownCount };

  // Beschriftung aus den Beugungs-Tags des Grundworts (nur dessen Formen mit gleichem Wortschlüssel).
  const cids = [...new Set([...best.values()].map((b) => b.cid))];
  const inflections = new Map<number, { form: string; tags: string }[]>();
  for (let i = 0; i < cids.length; i += 400) {
    const chunk = cids.slice(i, i + 400);
    const rows = await db.all<{ lexeme_id: number; form: string; tags: string }>(
      `SELECT lexeme_id, form, tags FROM lexeme_inflections WHERE lexeme_id IN (${chunk.map(() => "?").join(", ")}) ORDER BY lexeme_id, position`,
      chunk,
    );
    for (const r of rows) {
      const id = Number(r.lexeme_id);
      const list = inflections.get(id) ?? [];
      list.push({ form: r.form, tags: r.tags });
      inflections.set(id, list);
    }
  }
  const keyOf = new Map<number, string>();
  for (const l of lexemes) keyOf.set(Number(l.id), l.lemma_key);
  const formLinks = new Map<number, Link>();
  for (const [sid, { cid }] of best) {
    const key = keyOf.get(sid) ?? "";
    const labels = new Set<string>();
    for (const inf of inflections.get(cid) ?? []) {
      if (lemmaKey(inf.form) !== key) continue;
      const g = groupForms([{ form: inf.form, tags: parseTags(inf.tags) }], lang)[0];
      if (!g || g.title === "Weitere Formen") continue;
      const row = g.rows[0]?.label;
      labels.add(row ? `${g.title} (${row})` : g.title);
    }
    formLinks.set(sid, { base: cid, label: labels.size > 0 ? [...labels].join("; ") : null });
  }
  await applyLinks(db, formLinks);
  return { byGloss, byForm: formLinks.size, own: ownCount };
}
