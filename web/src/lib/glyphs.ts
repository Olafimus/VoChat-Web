import { useEffect, useMemo, useState } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { recordActivity } from "./activity";
import { applyGlyphAnswer, glyphId, type RoadmapStation, type GlyphScript, type GlyphSkill, type Grade, type LangCode, type LocalText } from "@vochat/shared";
import { useSession } from "../session";
import type { Collections, GlyphRow } from "../local/collections";
import { t, uiLocale } from "./i18n";
import { readLearning } from "./learning";
import { prefs } from "./prefs";

/** Ein Zeichen aus web/public/glyphs/<sprache>/index.json (erzeugt von scripts/build-glyph-data.mjs). */
export interface GlyphInfo {
  c: string;
  script: GlyphScript;
  strokes: number;
  block: string;
  /** Kana: Umschrift; Persisch: Laut, Ziffern: Wert */
  romaji?: string;
  row?: string;
  set?: "basic" | "dakuten";
  /** Kanji */
  jlpt?: number | null;
  grade?: number | null;
  freq?: number | null;
  meanings?: string[];
  on?: string[];
  kun?: string[];
  /** Persisch: Buchstabenname, verbundene Formen (Anfang, Mitte, Ende; null = gibt es nicht), Grundbuchstabe, Hinweis, Beispiele */
  name?: string;
  forms?: (string | null)[] | null;
  base?: string;
  note?: LocalText;
  examples?: { w: string; r: string; de: string; en: string }[];
}

const isPersian = (g: Pick<GlyphInfo, "script">) => g.script.startsWith("farsi");
/** Schriftrichtung und Sprache des Zeichens für die Anzeige. */
export const glyphLang = (g: Pick<GlyphInfo, "script">): LangCode => (isPersian(g) ? "fa" : "ja");

interface GlyphIndex {
  lang: string;
  sources: { name: string; url: string; license: string }[];
  glyphs: GlyphInfo[];
}

const indexCache = new Map<string, Promise<GlyphIndex>>();
const blockCache = new Map<string, Promise<Record<string, string[]>>>();

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as T;
}

export function loadGlyphIndex(lang: string): Promise<GlyphIndex> {
  let p = indexCache.get(lang);
  if (!p) {
    p = fetchJson<GlyphIndex>(`/glyphs/${lang}/index.json`);
    p.catch(() => indexCache.delete(lang));
    indexCache.set(lang, p);
  }
  return p;
}

/** Strichpfade (SVG, Raster 109) eines Zeichens in Strichreihenfolge. Lädt den ganzen Block einmal. */
export async function loadStrokes(lang: string, glyph: Pick<GlyphInfo, "c" | "block">): Promise<string[]> {
  const key = `${lang}/${glyph.block}`;
  let p = blockCache.get(key);
  if (!p) {
    p = fetchJson<Record<string, string[]>>(`/glyphs/${lang}/strokes/${glyph.block}.json`);
    p.catch(() => blockCache.delete(key));
    blockCache.set(key, p);
  }
  const block = await p;
  const strokes = block[glyph.c];
  if (!strokes) throw new Error(t("Keine Strichdaten für {char}", { char: glyph.c }));
  return strokes;
}

export function useGlyphIndex(lang: string): { glyphs: GlyphInfo[] | null; sources: GlyphIndex["sources"]; error: string | null } {
  const [state, setState] = useState<{ data: GlyphIndex | null; error: string | null }>({ data: null, error: null });
  useEffect(() => {
    let alive = true;
    setState({ data: null, error: null });
    loadGlyphIndex(lang).then(
      (data) => alive && setState({ data, error: null }),
      () => alive && setState({ data: null, error: t("Zeichendaten konnten nicht geladen werden (offline und noch nie geöffnet?).") }),
    );
    return () => {
      alive = false;
    };
  }, [lang]);
  return { glyphs: state.data?.glyphs ?? null, sources: state.data?.sources ?? [], error: state.error };
}

export function useGlyphStrokes(lang: string, glyph: GlyphInfo | null | undefined): string[] | null {
  const [strokes, setStrokes] = useState<{ c: string; paths: string[] } | null>(null);
  useEffect(() => {
    if (!glyph) return;
    let alive = true;
    loadStrokes(lang, glyph).then(
      (paths) => alive && setStrokes({ c: glyph.c, paths }),
      () => alive && setStrokes(null),
    );
    return () => {
      alive = false;
    };
  }, [lang, glyph?.c, glyph?.block]);
  return glyph && strokes?.c === glyph.c ? strokes.paths : null;
}

/** Lernstand aller Zeichen einer Sprache, nach Zeichen. */
export function useGlyphProgress(lang: string): Map<string, GlyphRow> {
  const { collections } = useSession();
  const rows = (useLiveQuery(() => collections.glyphs).data ?? []) as GlyphRow[];
  return useMemo(() => new Map(rows.filter((r) => !r.deleted && r.lang === lang).map((r) => [r.char, r])), [rows, lang]);
}

function upsertGlyph(collections: Collections, lang: string, glyph: GlyphInfo, change: (row: GlyphRow) => void): void {
  const now = Date.now();
  const id = glyphId(lang, glyph.c);
  const existing = (collections.glyphs.toArray as GlyphRow[]).find((r) => r.id === id);
  if (existing) {
    collections.glyphs.update(id, (d) => {
      change(d as GlyphRow);
      d.deleted = false;
      d.updatedAt = now;
    });
    return;
  }
  const row: GlyphRow = { id, lang, char: glyph.c, script: glyph.script, read: null, write: null, traces: 0, createdAt: now, updatedAt: now, deleted: false };
  change(row);
  void collections.glyphs.insert(row);
}

/** Antwort in einer Fertigkeit (Erkennen = read, Masterclass = write) ins Gedächtnismodell übernehmen. */
export function recordGlyphAnswer(collections: Collections, lang: string, glyph: GlyphInfo, skill: GlyphSkill, grade: Grade, mistakes = 0): void {
  const retention = readLearning().retention;
  upsertGlyph(collections, lang, glyph, (row) => {
    row[skill] = applyGlyphAnswer(row[skill] ?? null, grade, Date.now(), retention, row.id + skill, mistakes);
  });
  recordActivity(collections, "glyphs", lang, grade !== "again");
}

export function recordTrace(collections: Collections, lang: string, glyph: GlyphInfo): void {
  upsertGlyph(collections, lang, glyph, (row) => {
    row.traces = (row.traces ?? 0) + 1;
  });
}

export function resetGlyph(collections: Collections, lang: string, glyph: GlyphInfo): void {
  upsertGlyph(collections, lang, glyph, (row) => {
    row.read = null;
    row.write = null;
    row.traces = 0;
  });
}

// ---------- Kategorien ----------

export interface GlyphCategory {
  id: string;
  label: string;
  group: string;
  hint?: string;
  /** Zeichen in Lernreihenfolge. */
  pick: (all: GlyphInfo[]) => GlyphInfo[];
}

const KANA_ROWS: [string, string][] = [
  ["a", "あ"], ["ka", "か"], ["sa", "さ"], ["ta", "た"], ["na", "な"], ["ha", "は"], ["ma", "ま"], ["ya", "や"], ["ra", "ら"], ["wa", "わ"],
  ["ga", "が"], ["za", "ざ"], ["da", "だ"], ["ba", "ば"], ["pa", "ぱ"],
];

/** Häufige Buchstaben zuerst, damit früh echte Wörter lesbar sind (آب, بابا, نان …). */
const PERSIAN_STEPS = ["آ ا ب ن", "د ر م ت", "س ی و ه", "ک گ ل ز", "ش خ پ چ", "ج ف ق ح", "ع غ ص ط", "ژ ذ ث ض ظ"].map((s) => s.split(" "));
const PERSIAN_FAMILIES = ["ب پ ت ث", "ج چ ح خ", "د ذ ر ز ژ", "س ش ص ض", "ط ظ ع غ", "ف ق ک گ"].map((s) => s.split(" "));

const byFreq = (a: GlyphInfo, b: GlyphInfo) => (a.freq ?? 9999) - (b.freq ?? 9999);

export const SCRIPT_LABEL: Record<GlyphScript, string> = { hiragana: t("Hiragana"), katakana: t("Katakana"), kanji: t("Kanji"), farsi: t("Buchstaben"), farsi_forms: t("Verbundene Formen"), farsi_digits: t("Ziffern") };

/** Schritte im Lernpfad: Titel, Beschreibung, Anzahl der Zeichen. */
export const SCRIPT_STEP: Record<GlyphScript, { title: string; description: string; total: number }> = {
  hiragana: { title: t("Hiragana – die Grundschrift"), description: t("46 Zeichen, mit denen sich jedes japanische Wort schreiben lässt. Lerne sie zuerst – dann kannst du alle Lesungen lesen."), total: 46 },
  katakana: { title: t("Katakana – Lehnwörter"), description: t("Die zweite Silbenschrift, z. B. für コーヒー (Kaffee) oder ドイツ (Deutschland)."), total: 46 },
  kanji: { title: t("Erste Kanji"), description: t("Die 79 Kanji der Stufe N5 – mit Bedeutung, Lesungen und Strichreihenfolge."), total: 79 },
  farsi: { title: t("Das persische Alphabet"), description: t("Alle Buchstaben kennenlernen, lesen und selbst schreiben – am besten vor den ersten Wörtern."), total: 33 },
  farsi_forms: { title: t("Buchstaben im Wort"), description: t("Wie die Buchstaben am Anfang, in der Mitte und am Ende eines Wortes aussehen."), total: 82 },
  farsi_digits: { title: t("Persische Ziffern"), description: t("۰ bis ۹ lesen und schreiben, z. B. für Preise und Uhrzeiten."), total: 10 },
};

/** Die ersten Kanji im Lernpfad: Zahlen, Wochentage und ein paar Bilder. */
export const FIRST_KANJI = [..."一二三四五六七八九十日月火水木金土山川人"];

export type GlyphStation = Extract<RoadmapStation, { kind: "glyphs" }>;

/** Angaben zu einer Zeichen-Station des Lernpfads, auch wenn sie nur einen Teil der Schrift meint. */
export function glyphStation(s: GlyphStation): { key: string; label: string; title: string; description: string; total: number; to: string } {
  const step = SCRIPT_STEP[s.script];
  const base = { key: `${s.script}:${s.cat ?? ""}`, label: SCRIPT_LABEL[s.script], ...step, to: `/glyphs?script=${s.script}${s.cat ? `&cat=${s.cat}` : ""}` };
  if (s.script !== "kanji") return base;
  if (s.cat === "first") return { ...base, label: t("Erste Kanji"), title: t("Die ersten 20 Kanji"), description: t("Zahlen, Wochentage und einfache Bilder wie 山 (Berg) – mit Strichreihenfolge."), total: FIRST_KANJI.length };
  return s.cat === "n5" ? { ...base, title: t("Kanji der Stufe N5") } : base;
}

/** Wie viele Zeichen der Station schon vorgestellt oder geübt sind. */
export function stationSeen(s: GlyphStation, rows: Iterable<GlyphRow>): number {
  let n = 0;
  for (const r of rows) if (r.script === s.script && glyphSeen(r) && (s.cat !== "first" || FIRST_KANJI.includes(r.char))) n++;
  return Math.min(n, glyphStation(s).total);
}

/** Schrift laut Einführung schon bekannt: Der Lernpfad schickt dann nicht mehr zu den Schrift-Stationen (Kanji bleiben). */
const KNOWN_KEY = "vochat.scriptKnown";
export const readScriptKnown = (lang: string): boolean => (prefs.get(KNOWN_KEY) ?? "").split(",").includes(lang);
export function writeScriptKnown(lang: string, known: boolean): void {
  const rest = (prefs.get(KNOWN_KEY) ?? "").split(",").filter((l) => l && l !== lang);
  prefs.set(KNOWN_KEY, (known ? [...rest, lang] : rest).join(","));
}
export const isBasicScript = (s: GlyphStation): boolean => s.script !== "kanji";

/** Zahl ohne Tausendertrennung („Top 1000“). */
const plain = (n: number) => n.toLocaleString(uiLocale(), { useGrouping: false });

export function categoriesFor(script: GlyphScript): GlyphCategory[] {
  const of = (all: GlyphInfo[]) => all.filter((g) => g.script === script);
  if (script === "farsi_digits") return [{ id: "all", label: t("Alle"), group: t("Auswahl"), pick: of }];
  if (script === "farsi_forms") {
    return [
      { id: "all", label: t("Alle"), group: t("Auswahl"), pick: of },
      ...([["start", t("Am Anfang")], ["middle", t("In der Mitte")], ["end", t("Am Ende")]] as const).map(([row, label]) => ({ id: `pos-${row}`, label, group: t("Auswahl"), pick: (a: GlyphInfo[]) => of(a).filter((g) => g.row === row) })),
    ];
  }
  if (script === "farsi") {
    return [
      { id: "all", label: t("Alle"), group: t("Auswahl"), pick: of },
      ...PERSIAN_STEPS.map((chars, i) => ({ id: `step-${i + 1}`, label: t("Schritt {n}", { n: i + 1 }), group: t("In kleinen Schritten"), hint: chars.join(" "), pick: (a: GlyphInfo[]) => chars.flatMap((c) => of(a).filter((g) => g.c === c)) })),
      ...PERSIAN_FAMILIES.map((chars) => ({ id: `shape-${chars[0]}`, label: chars.join(" "), group: t("Gleiche Grundform"), pick: (a: GlyphInfo[]) => of(a).filter((g) => chars.includes(g.c)) })),
    ];
  }
  if (script !== "kanji") {
    const toKata = (s: string) => (script === "katakana" ? String.fromCodePoint(s.codePointAt(0)! + 0x60) : s);
    return [
      { id: "all", label: t("Alle"), group: t("Auswahl"), pick: of },
      { id: "basic", label: t("Grundzeichen"), group: t("Auswahl"), hint: t("46 Zeichen der Gojūon-Tafel"), pick: (a) => of(a).filter((g) => g.set === "basic") },
      { id: "dakuten", label: t("Dakuten ゛゜"), group: t("Auswahl"), hint: t("stimmhafte Varianten (が, ぱ …)"), pick: (a) => of(a).filter((g) => g.set === "dakuten") },
      ...KANA_ROWS.map(([row, c]) => ({ id: `row-${row}`, label: t("{kana}-Reihe", { kana: toKata(c) }), group: t("Reihen"), pick: (a: GlyphInfo[]) => of(a).filter((g) => g.row === row) })),
    ];
  }
  const jlpt = [5, 4, 3, 2, 1].map((n) => ({
    id: `n${n}`,
    label: `N${n}`,
    group: "JLPT",
    hint: n === 5 ? t("Einstieg") : n === 1 ? t("höchste Stufe") : undefined,
    pick: (a: GlyphInfo[]) => of(a).filter((g) => g.jlpt === n),
  }));
  const grades = [1, 2, 3, 4, 5, 6].map((n) => ({
    id: `g${n}`,
    label: t("{n}. Klasse", { n }),
    group: t("Schuljahr (Kyōiku)"),
    pick: (a: GlyphInfo[]) => of(a).filter((g) => g.grade === n).sort(byFreq),
  }));
  const freq = [100, 250, 500, 1000, 2500].map((n) => ({
    id: `top${n}`,
    label: t("Top {count}", { count: plain(n) }),
    group: t("Häufigkeit"),
    hint: t("nach Häufigkeit in Zeitungstexten"),
    pick: (a: GlyphInfo[]) => of(a).filter((g) => g.freq != null).sort(byFreq).slice(0, n),
  }));
  return [
    { id: "first", label: t("Erste 20"), group: t("Einstieg"), hint: t("Zahlen, Wochentage und einfache Bilder"), pick: (a) => FIRST_KANJI.flatMap((c) => of(a).filter((g) => g.c === c)) },
    ...jlpt,
    ...freq,
    ...grades,
    { id: "secondary", label: t("Mittelstufe (Jōyō)"), group: t("Schuljahr (Kyōiku)"), hint: t("übrige Jōyō-Kanji"), pick: (a) => of(a).filter((g) => g.grade === 8).sort(byFreq) },
    { id: "all", label: t("Alle"), group: t("Weitere"), pick: of },
  ];
}

/** Antwort beim Erkennen: Kana → Romaji, Kanji → erste Bedeutung, persische Buchstaben → Name und Laut, Ziffern → Wert. */
export const glyphAnswer = (g: GlyphInfo): string =>
  g.script === "kanji" ? (g.meanings?.[0] ?? "") : g.script === "farsi" || g.script === "farsi_forms" ? `${g.name} · ${g.romaji}` : (g.romaji ?? "");

/** Schon einmal vorgestellt, geübt oder als bekannt markiert. */
export const glyphSeen = (row: GlyphRow | undefined): boolean => !!row && (!!row.read || !!row.write || (row.traces ?? 0) > 0);

/** „Schon bekannt“: gilt wie eine sichere Antwort, bei schreibbaren Zeichen in beiden Fertigkeiten. */
export function markGlyphKnown(collections: Collections, lang: string, glyph: GlyphInfo): void {
  recordGlyphAnswer(collections, lang, glyph, "read", "easy");
  recordGlyphAnswer(collections, lang, glyph, "write", "easy");
}

/** Kun-Lesung lesbar: „ひと.つ“ → „ひと(つ)“, „-び“ bleibt. */
export const formatKun = (k: string): string => k.replace(/\.(.+)$/, "($1)");
