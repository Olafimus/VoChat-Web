import { isLangCode, msg, lemmaKey, type ContentReview, type LangCode, type ReviewLexeme, type ReviewSummary } from "@vochat/shared";
import type { Db, Param } from "./db/index.js";
import { logAudit } from "./audit.js";
import { addSense } from "./importers/common.js";
import { lexemeSearchClause } from "./dictionary.js";
import { markDictionaryDirty } from "./packs.js";

/**
 * Expertenprüfung des Wörterbuchs. Alles gilt als ungeprüft, bis ein Experte der Sprache (oder
 * ein Admin) es prüft – auch importierte Standarddaten. Jede Aktion wird protokolliert.
 * Korrekturen erzeugen „Verdachtsfälle“: Einträge mit derselben (vermutlich ebenfalls falschen)
 * Bedeutung rücken in der Warteschlange nach vorn.
 * Der Prüfstatus gilt je Sprachpaar (Sprache des Lexems -> Bedeutungssprache): Wer Persisch->Deutsch prüft,
 * hat Persisch->Englisch damit nicht geprüft. Verdachtsfälle tragen die Bedeutungssprache ihres Texts
 * (NULL = gilt für jede Sprache).
 */

export type ReviewStatus = "unreviewed" | "approved" | "needs_fix";
export type QueueFilter = "open" | "suspicious" | "needs_fix" | "approved" | "recordings";

const SUSPICION_LIMIT = 50;

async function markSuspicious(db: Db, lexemeIds: number[], reason: string, score: number, auditId: number, now: number, glossLang: string) {
  for (const id of lexemeIds) {
    await db.run(
      `INSERT INTO suspicions (lexeme_id, reason, score, trigger_audit_id, created_at, gloss_lang) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT (lexeme_id, reason, trigger_audit_id) DO NOTHING`,
      [id, reason, score, auditId, now, glossLang],
    );
  }
}

/** Andere Einträge derselben Sprache mit genau dieser sichtbaren Bedeutung (in derselben Bedeutungssprache). */
async function sameGloss(db: Db, lang: string, glossLang: string, gloss: string, exceptLexeme: number): Promise<number[]> {
  const rows = await db.all<{ id: number }>(
    `SELECT DISTINCT s.lexeme_id AS id FROM senses s JOIN lexemes l ON l.id = s.lexeme_id
     WHERE l.lang = ? AND l.hidden = 0 AND s.hidden = 0 AND s.gloss_lang = ? AND s.gloss = ? AND s.lexeme_id <> ? LIMIT ?`,
    [lang, glossLang, gloss, exceptLexeme, SUSPICION_LIMIT],
  );
  return rows.map((r) => Number(r.id));
}

async function lexemeLang(db: Db, lexemeId: number): Promise<string | null> {
  return (await db.get<{ lang: string }>("SELECT lang FROM lexemes WHERE id = ?", [lexemeId]))?.lang ?? null;
}

/* ---------- Warteschlange ---------- */

export interface QueueEntry {
  id: number;
  lang: LangCode;
  lemma: string;
  pos: string | null;
  romanization: string | null;
  frequencyRank: number | null;
  status: ReviewStatus;
  reviewedBy: string | null;
  reviewedAt: number | null;
  suspicions: { reason: string; score: number }[];
  senses: { id: number; glossLang: string; gloss: string; source: string }[];
  examples: { id: number; text: string; translation: string | null; source: string }[];
  /** Eigene Aufnahmen von Nutzern (freigegeben oder ausstehend). */
  recordings: { id: number; url: string; speaker: string | null; status: string; createdAt: number }[];
}

/** Status und Verdachtsfälle gelten für das Sprachpaar `lang` -> `glossLang`. */
export async function reviewQueue(db: Db, opts: { lang: LangCode; glossLang: LangCode; filter: QueueFilter; limit: number; offset: number }): Promise<QueueEntry[]> {
  const where = ["l.lang = ?", "l.hidden = 0"];
  const params: Param[] = [opts.lang];
  // Nur Einträge mit Inhalt (Bedeutung oder Aussprache) – reine Häufigkeitszeilen lohnen keine Prüfung.
  if (opts.filter !== "recordings") where.push(`(l.romanization IS NOT NULL
    OR EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = l.id AND s.hidden = 0))`);
  if (opts.filter === "open") where.push("(r.status IS NULL OR r.status = 'needs_fix' OR sp.score IS NOT NULL)");
  if (opts.filter === "suspicious") where.push("sp.score IS NOT NULL");
  if (opts.filter === "needs_fix") where.push("r.status = 'needs_fix'");
  if (opts.filter === "approved") where.push("r.status = 'approved'");
  if (opts.filter === "recordings") where.push("EXISTS (SELECT 1 FROM lexeme_audio a WHERE a.lexeme_id = l.id AND a.status = 'pending')");

  const rows = await db.all<{
    id: number;
    lang: string;
    lemma: string;
    pos: string;
    romanization: string | null;
    frequency_rank: number | null;
    status: string | null;
    reviewer: string | null;
    reviewed_at: number | null;
    score: number | null;
  }>(
    `SELECT l.id, l.lang, l.lemma, l.pos, l.romanization, l.frequency_rank,
            r.status, u.name AS reviewer, r.reviewed_at, sp.score
     FROM lexemes l
     LEFT JOIN entry_reviews r ON r.lexeme_id = l.id AND r.gloss_lang = ?
     LEFT JOIN users u ON u.id = r.reviewer_id
     LEFT JOIN (SELECT lexeme_id, MAX(score) AS score FROM suspicions WHERE resolved = 0 AND (gloss_lang IS NULL OR gloss_lang = ?) GROUP BY lexeme_id) sp
       ON sp.lexeme_id = l.id
     WHERE ${where.join(" AND ")}
     ORDER BY CASE WHEN sp.score IS NULL THEN 1 ELSE 0 END, sp.score DESC, CASE WHEN r.status = 'needs_fix' THEN 0 ELSE 1 END,
              CASE WHEN l.frequency_rank IS NULL THEN 1 ELSE 0 END, l.frequency_rank, l.id
     LIMIT ? OFFSET ?`,
    [opts.glossLang, opts.glossLang, ...params, opts.limit, opts.offset],
  );
  if (rows.length === 0) return [];
  const ids = rows.map((r) => Number(r.id));
  const marks = ids.map(() => "?").join(",");
  const [senses, examples, suspicions, recordings] = await Promise.all([
    db.all<{ id: number; lexeme_id: number; gloss_lang: string; gloss: string; source: string }>(
      `SELECT id, lexeme_id, gloss_lang, gloss, source FROM senses WHERE hidden = 0 AND lexeme_id IN (${marks}) ORDER BY lexeme_id, gloss_lang, position`,
      ids,
    ),
    db.all<{ id: number; lexeme_id: number; text: string; translation: string | null; source: string }>(
      `SELECT id, lexeme_id, text, translation, source FROM examples WHERE hidden = 0 AND lexeme_id IN (${marks}) ORDER BY lexeme_id, id`,
      ids,
    ),
    db.all<{ lexeme_id: number; reason: string; score: number }>(
      `SELECT lexeme_id, reason, MAX(score) AS score FROM suspicions WHERE resolved = 0 AND (gloss_lang IS NULL OR gloss_lang = ?) AND lexeme_id IN (${marks}) GROUP BY lexeme_id, reason`,
      [opts.glossLang, ...ids],
    ),
    db.all<{ id: number; lexeme_id: number; url: string; speaker: string | null; status: string; created_at: number }>(
      `SELECT a.id, a.lexeme_id, a.url, u.name AS speaker, a.status, a.created_at FROM lexeme_audio a LEFT JOIN users u ON u.id = a.user_id
       WHERE a.user_id IS NOT NULL AND a.status <> 'hidden' AND a.lexeme_id IN (${marks}) ORDER BY a.lexeme_id, a.id`,
      ids,
    ),
  ]);
  const by = <T extends { lexeme_id: number }>(list: T[], id: number) => list.filter((x) => Number(x.lexeme_id) === id);
  return rows.map((r) => {
    const id = Number(r.id);
    return {
      id,
      lang: r.lang as LangCode,
      lemma: r.lemma,
      pos: r.pos || null,
      romanization: r.romanization,
      frequencyRank: r.frequency_rank === null ? null : Number(r.frequency_rank),
      status: (r.status as ReviewStatus | null) ?? "unreviewed",
      reviewedBy: r.reviewer,
      reviewedAt: r.reviewed_at === null ? null : Number(r.reviewed_at),
      suspicions: by(suspicions, id).map((s) => ({ reason: s.reason, score: Number(s.score) })),
      senses: by(senses, id).map((s) => ({ id: Number(s.id), glossLang: s.gloss_lang, gloss: s.gloss, source: s.source })),
      examples: by(examples, id).slice(0, 5).map((e) => ({ id: Number(e.id), text: e.text, translation: e.translation, source: e.source })),
      recordings: by(recordings, id).map((a) => ({ id: Number(a.id), url: a.url, speaker: a.speaker, status: a.status, createdAt: Number(a.created_at) })),
    };
  });
}

export async function reviewStats(db: Db, lang: LangCode, glossLang: LangCode) {
  const row = await db.get<{ approved: number; needs_fix: number; suspicious: number }>(
    `SELECT
       (SELECT COUNT(*) FROM entry_reviews r JOIN lexemes l ON l.id = r.lexeme_id WHERE l.lang = ? AND r.gloss_lang = ? AND r.status = 'approved') AS approved,
       (SELECT COUNT(*) FROM entry_reviews r JOIN lexemes l ON l.id = r.lexeme_id WHERE l.lang = ? AND r.gloss_lang = ? AND r.status = 'needs_fix') AS needs_fix,
       (SELECT COUNT(DISTINCT s.lexeme_id) FROM suspicions s JOIN lexemes l ON l.id = s.lexeme_id
         WHERE l.lang = ? AND s.resolved = 0 AND (s.gloss_lang IS NULL OR s.gloss_lang = ?)) AS suspicious`,
    [lang, glossLang, lang, glossLang, lang, glossLang],
  );
  return { approved: Number(row?.approved ?? 0), needsFix: Number(row?.needs_fix ?? 0), suspicious: Number(row?.suspicious ?? 0) };
}

/* ---------- Alle Vokabeln (durchsuchbar) ---------- */

export interface ReviewListOpts {
  lang: LangCode;
  glossLang: LangCode;
  q?: string;
  status: "all" | ReviewStatus;
  gloss: "any" | "missing" | "present";
  /** `ai`: nur Einträge mit maschinell geschriebenen Bedeutungen oder Beispielen. */
  origin: "any" | "ai";
  level?: string;
  sort: "rank" | "alpha";
  limit: number;
  offset: number;
}

const VISIBLE_GLOSS = "EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = l.id AND s.hidden = 0 AND s.gloss_lang = ?)";

function listWhere(opts: ReviewListOpts): { where: string[]; params: Param[] } {
  const where = ["l.lang = ?", "l.hidden = 0"];
  const params: Param[] = [opts.lang];
  if (opts.status === "unreviewed") where.push("r.status IS NULL");
  else if (opts.status !== "all") {
    where.push("r.status = ?");
    params.push(opts.status);
  }
  if (opts.gloss === "missing") {
    where.push(`NOT ${VISIBLE_GLOSS}`);
    params.push(opts.glossLang);
  } else if (opts.gloss === "present") {
    where.push(VISIBLE_GLOSS);
    params.push(opts.glossLang);
  }
  if (opts.origin === "ai") {
    where.push(`(EXISTS (SELECT 1 FROM senses s WHERE s.lexeme_id = l.id AND s.hidden = 0 AND s.source LIKE 'ai:%')
      OR EXISTS (SELECT 1 FROM examples e WHERE e.lexeme_id = l.id AND e.hidden = 0 AND e.source LIKE 'ai:%'))`);
  }
  if (opts.level) {
    where.push("l.cefr = ?");
    params.push(opts.level);
  }
  // Wortschlüssel (Lemma und gebeugte Formen) als Präfix; Aussprache und Bedeutungen als Teilstring.
  const search = lexemeSearchClause(opts.q, opts.glossLang, opts.lang);
  if (search) {
    where.push(search.sql);
    params.push(...search.params);
  }
  return { where, params };
}

/** Der erste Parameter ist die Bedeutungssprache des Sprachpaars, dessen Prüfstatus gelesen wird. */
const LIST_FROM = `FROM lexemes l LEFT JOIN entry_reviews r ON r.lexeme_id = l.id AND r.gloss_lang = ?`;

export async function reviewLexemes(db: Db, opts: ReviewListOpts): Promise<{ total: number; items: ReviewLexeme[] }> {
  const { where, params } = listWhere(opts);
  const totalRow = await db.get<{ n: number }>(`SELECT COUNT(*) AS n ${LIST_FROM} WHERE ${where.join(" AND ")}`, [opts.glossLang, ...params]);
  const total = Number(totalRow?.n ?? 0);
  const order =
    opts.sort === "alpha"
      ? "ORDER BY l.lemma_key, l.lemma, l.id"
      : "ORDER BY CASE WHEN l.frequency_rank IS NULL THEN 1 ELSE 0 END, l.frequency_rank, l.id";
  const rows = await db.all<{
    id: number;
    lang: string;
    lemma: string;
    pos: string;
    romanization: string | null;
    cefr: string | null;
    frequency_rank: number | null;
    status: string | null;
    note: string | null;
    reviewed_at: number | null;
  }>(
    `SELECT l.id, l.lang, l.lemma, l.pos, l.romanization, l.cefr, l.frequency_rank, r.status, r.note, r.reviewed_at
     ${LIST_FROM} WHERE ${where.join(" AND ")} ${order} LIMIT ? OFFSET ?`,
    [opts.glossLang, ...params, opts.limit, opts.offset],
  );
  if (rows.length === 0) return { total, items: [] };
  const ids = rows.map((r) => Number(r.id));
  const marks = ids.map(() => "?").join(",");
  const senses = await db.all<{ id: number; lexeme_id: number; position: number; gloss_lang: string; gloss: string; source: string }>(
    `SELECT id, lexeme_id, position, gloss_lang, gloss, source FROM senses
     WHERE hidden = 0 AND gloss_lang IN (?, 'en') AND lexeme_id IN (${marks}) ORDER BY lexeme_id, position, id`,
    [opts.glossLang, ...ids],
  );
  const examples = await db.all<{ id: number; lexeme_id: number; text: string; translation: string | null; translation_lang: string | null; source: string }>(
    `SELECT id, lexeme_id, text, translation, translation_lang, source FROM examples WHERE hidden = 0 AND lexeme_id IN (${marks}) ORDER BY lexeme_id, id`,
    ids,
  );
  const items = rows.map((r): ReviewLexeme => {
    const id = Number(r.id);
    const mine = senses.filter((s) => Number(s.lexeme_id) === id);
    // Englisch nur als Rückfall zum Übersetzen, wenn es keine Bedeutung in der Prüfsprache gibt.
    const inLang = mine.filter((s) => s.gloss_lang === opts.glossLang);
    return {
      id,
      lang: r.lang as LangCode,
      lemma: r.lemma,
      pos: r.pos || null,
      romanization: r.romanization,
      cefr: r.cefr,
      frequencyRank: r.frequency_rank === null ? null : Number(r.frequency_rank),
      status: (r.status as ReviewStatus | null) ?? "unreviewed",
      note: r.note,
      reviewedAt: r.reviewed_at === null ? null : Number(r.reviewed_at),
      senses: (inLang.length > 0 ? inLang : mine).map((s) => ({ id: Number(s.id), position: Number(s.position), glossLang: s.gloss_lang, gloss: s.gloss, source: s.source })),
      examples: pickExamples(examples.filter((e) => Number(e.lexeme_id) === id), opts.glossLang),
    };
  });
  return { total, items };
}

/** Jeder Satz einmal, mit der Übersetzung in der Prüfsprache; Sätze ohne sie stehen hinten. */
function pickExamples(rows: { id: number; text: string; translation: string | null; translation_lang: string | null; source: string }[], glossLang: string): ReviewLexeme["examples"] {
  const fits = (r: (typeof rows)[number]) => r.translation !== null && (r.translation_lang === null || r.translation_lang === glossLang);
  const seen = new Set<string>();
  return [...rows.filter(fits), ...rows.filter((r) => !fits(r))]
    .filter((r) => !seen.has(r.text) && seen.add(r.text))
    .slice(0, 3)
    .map((r) => ({ id: Number(r.id), text: r.text, translation: r.translation, source: r.source }));
}

/* ---------- Lektionen und Schriftzeichen ---------- */

/** Prüfstände aller Lektionen und Zeichen einer Sprache. Die Inhalte selbst liegen als Dateien in der App. */
export async function contentReviews(db: Db, lang: LangCode, glossLang: LangCode): Promise<ContentReview[]> {
  const rows = await db.all<{ kind: string; item_id: string; status: string; note: string | null; hash: string; reviewer: string | null; reviewed_at: number }>(
    `SELECT r.kind, r.item_id, r.status, r.note, r.hash, u.name AS reviewer, r.reviewed_at
     FROM content_reviews r LEFT JOIN users u ON u.id = r.reviewer_id
     WHERE r.lang = ? AND r.gloss_lang = ? ORDER BY r.kind, r.item_id`,
    [lang, glossLang],
  );
  return rows.map((r) => ({
    kind: r.kind as ContentReview["kind"],
    itemId: r.item_id,
    status: r.status as ContentReview["status"],
    note: r.note,
    hash: r.hash,
    reviewedBy: r.reviewer,
    reviewedAt: Number(r.reviewed_at),
  }));
}

export async function reviewContent(
  db: Db,
  actorId: string,
  r: { kind: ContentReview["kind"]; lang: LangCode; itemId: string; glossLang: LangCode; status: ContentReview["status"]; note: string | null; hash: string },
  now: number,
): Promise<void> {
  await db.tx(async (t) => {
    await t.run(
      `INSERT INTO content_reviews (kind, lang, item_id, gloss_lang, status, note, hash, reviewer_id, reviewed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (kind, lang, item_id, gloss_lang) DO UPDATE SET status = excluded.status, note = excluded.note, hash = excluded.hash,
         reviewer_id = excluded.reviewer_id, reviewed_at = excluded.reviewed_at`,
      [r.kind, r.lang, r.itemId, r.glossLang, r.status, r.note, r.hash, actorId, now],
    );
    const action = r.status === "approved" ? "review.approve" : "review.flag";
    await logAudit(t, { actorId, action, lang: r.lang, itemType: r.kind, itemId: r.itemId, details: { glossLang: r.glossLang, note: r.note } }, now);
  });
}

export async function reviewSummary(db: Db, lang: LangCode, glossLang: LangCode): Promise<ReviewSummary> {
  const row = await db.get<{ total: number; approved: number; needs_fix: number; missing: number }>(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN r.status = 'approved' THEN 1 ELSE 0 END), 0) AS approved,
            COALESCE(SUM(CASE WHEN r.status = 'needs_fix' THEN 1 ELSE 0 END), 0) AS needs_fix,
            COALESCE(SUM(CASE WHEN ${VISIBLE_GLOSS} THEN 0 ELSE 1 END), 0) AS missing
     ${LIST_FROM} WHERE l.lang = ? AND l.hidden = 0`,
    [glossLang, glossLang, lang],
  );
  const total = Number(row?.total ?? 0);
  const approved = Number(row?.approved ?? 0);
  const needsFix = Number(row?.needs_fix ?? 0);
  return { total, approved, needsFix, unreviewed: total - approved - needsFix, missingGloss: Number(row?.missing ?? 0) };
}

/* ---------- Aktionen ---------- */

export type ExpertAction =
  | { action: "approve"; glossLang: string; note?: string }
  | { action: "flag"; glossLang: string; note: string }
  | { action: "hideSense"; senseId: number; reason?: string }
  | { action: "editSense"; senseId: number; gloss: string }
  | { action: "addSense"; glossLang: string; gloss: string }
  | { action: "setPronunciation"; romanization: string | null }
  | { action: "approveRecording"; recordingId: number }
  | { action: "hideRecording"; recordingId: number };

export type ActionResult = { ok: true; suspicious: number } | { ok: false; status: number; error: string };

/**
 * Führt eine Expertenaktion an einem Lexem aus (in einer Transaktion), protokolliert sie und
 * markiert verwandte Einträge als verdächtig. Rückgabe: Anzahl neu markierter Einträge.
 */
export async function expertAction(db: Db, actorId: string, lexemeId: number, a: ExpertAction, now: number): Promise<ActionResult> {
  let changedLang: string | null = null;
  const result = await db.tx(async (t): Promise<ActionResult> => {
    const lang = await lexemeLang(t, lexemeId);
    changedLang = lang;
    if (!lang) return { ok: false, status: 404, error: "not found" };
    const audit = (action: string, details: Record<string, unknown>, itemType = "lexeme", itemId: string | number = lexemeId) =>
      logAudit(t, { actorId, action, lang, lexemeId, itemType, itemId, details }, now);
    let suspicious = 0;

    switch (a.action) {
      case "approve":
      case "flag": {
        if (!isLangCode(a.glossLang)) return { ok: false, status: 400, error: "invalid input" };
        const status = a.action === "approve" ? "approved" : "needs_fix";
        await t.run(
          `INSERT INTO entry_reviews (lexeme_id, gloss_lang, status, reviewer_id, reviewed_at, note) VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (lexeme_id, gloss_lang) DO UPDATE SET status = excluded.status, reviewer_id = excluded.reviewer_id,
             reviewed_at = excluded.reviewed_at, note = excluded.note`,
          [lexemeId, a.glossLang, status, actorId, now, a.note ?? null],
        );
        // Geprüft: offene Verdachtsfälle zu diesem Sprachpaar (und sprachunabhängige) sind erledigt.
        if (status === "approved") {
          await t.run("UPDATE suspicions SET resolved = 1 WHERE lexeme_id = ? AND resolved = 0 AND (gloss_lang IS NULL OR gloss_lang = ?)", [lexemeId, a.glossLang]);
        }
        await audit(`review.${a.action}`, { glossLang: a.glossLang, note: a.note ?? null });
        break;
      }
      case "hideSense":
      case "editSense": {
        const sense = await t.get<{ gloss: string; gloss_lang: string; position: number }>(
          "SELECT gloss, gloss_lang, position FROM senses WHERE id = ? AND lexeme_id = ? AND hidden = 0",
          [a.senseId, lexemeId],
        );
        if (!sense) return { ok: false, status: 404, error: "sense not found" };
        await t.run("UPDATE senses SET hidden = 1 WHERE id = ?", [a.senseId]);
        let auditId: number;
        if (a.action === "editSense") {
          await addSense(t, lexemeId, sense.gloss_lang, a.gloss, `expert:${actorId}`);
          // Die korrigierte Bedeutung übernimmt den Platz der alten (sonst rückt eine andere nach vorn).
          await t.run(
            "UPDATE senses SET position = ? WHERE lexeme_id = ? AND gloss_lang = ? AND gloss = ? AND hidden = 0 AND source = ?",
            [sense.position, lexemeId, sense.gloss_lang, a.gloss, `expert:${actorId}`],
          );
          auditId = await audit("sense.edit", { from: sense.gloss, to: a.gloss, glossLang: sense.gloss_lang }, "sense", a.senseId);
        } else {
          auditId = await audit("sense.hide", { gloss: sense.gloss, reason: a.reason ?? null }, "sense", a.senseId);
        }
        const related = await sameGloss(t, lang, sense.gloss_lang, sense.gloss, lexemeId);
        const reason = msg("Gleiche Bedeutung „{gloss}“ wurde bei einem anderen Eintrag korrigiert").replace("{gloss}", () => sense.gloss);
        await markSuspicious(t, related, reason, 3, auditId, now, sense.gloss_lang);
        suspicious = related.length;
        break;
      }
      case "addSense": {
        if (!isLangCode(a.glossLang) || !a.gloss.trim()) return { ok: false, status: 400, error: "invalid input" };
        await addSense(t, lexemeId, a.glossLang, a.gloss, `expert:${actorId}`);
        await audit("sense.add", { gloss: a.gloss.trim(), glossLang: a.glossLang });
        break;
      }
      case "approveRecording":
      case "hideRecording": {
        const rec = await t.get<{ status: string }>("SELECT status FROM lexeme_audio WHERE id = ? AND lexeme_id = ? AND user_id IS NOT NULL", [
          a.recordingId,
          lexemeId,
        ]);
        if (!rec) return { ok: false, status: 404, error: "recording not found" };
        const status = a.action === "approveRecording" ? "approved" : "hidden";
        await t.run("UPDATE lexeme_audio SET status = ? WHERE id = ?", [status, a.recordingId]);
        await audit(`recording.${status === "approved" ? "approve" : "hide"}`, { from: rec.status, to: status }, "recording", a.recordingId);
        break;
      }
      case "setPronunciation": {
        const old = await t.get<{ romanization: string | null }>("SELECT romanization FROM lexemes WHERE id = ?", [lexemeId]);
        const value = a.romanization?.trim() || null;
        await t.run("UPDATE lexemes SET romanization = ? WHERE id = ?", [value, lexemeId]);
        await audit("pronunciation.set", { from: old?.romanization ?? null, to: value });
        break;
      }
    }
    return { ok: true, suspicious };
  });
  // Offline-Pakete bald neu veröffentlichen (außerhalb der Transaktion).
  if (result.ok && changedLang) markDictionaryDirty(db, changedLang);
  return result;
}
