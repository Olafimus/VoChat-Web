import { useSyncExternalStore } from "react";
import {
  baseGuesses,
  commonVerb,
  formLabel,
  lemmaKey,
  parseTags,
  type CatalogCollection,
  type LangCode,
  type LexemeDetail,
  type LexemeSummary,
  type PackCatalog,
} from "@vochat/shared";
import { api, ApiError, extract, lexemesBatch, resolveWords } from "../../api/client";
import { callWorker } from "./client";
import { getPacks, openPacks, subscribePacks, type PackMeta } from "./packs";
import { catalogKey, packKey, readValue } from "./store";
import type { BrowseQuery, Dataset, LookupHit, WordMeaning } from "./types";

export * from "./packs";
export type { LookupHit } from "./types";

/** Treffer zu einem Wort aus einem Text; `label` beschreibt die Form („Plural“), wenn bekannt. */
export interface WordHit {
  lexeme: LexemeSummary;
  label: string | null;
}

/**
 * Zugriff auf Wörterbuch und Katalog: liegt die Sprache auf dem Gerät, lokal – sonst wie bisher über die API.
 */

export function usePacks() {
  return useSyncExternalStore(subscribePacks, getPacks, getPacks);
}

async function meta(lang: LangCode, native: LangCode): Promise<PackMeta | null> {
  await openPacks();
  const m = getPacks().metas[packKey(lang, native)];
  return m && m.done.includes(0) ? m : null;
}

const dataset = (m: PackMeta): Dataset => ({ lang: m.lang, native: m.native, gen: m.gen, rev: m.rev, parts: m.done });

/** Lokal antworten, wenn möglich; scheitert der Worker (z. B. Daten vom Browser verworfen), fragt die API. */
async function local<T>(m: PackMeta | null, run: (ds: Dataset) => Promise<T>, remote: () => Promise<T>): Promise<T> {
  if (!m) return remote();
  try {
    return await run(dataset(m));
  } catch (err) {
    return remote().catch(() => {
      throw err;
    });
  }
}

/** Ältere Sprachpakete kennen `words` in den Listen noch nicht: aus den mitgelieferten Wortlisten ergänzen. */
function withWords(c: PackCatalog): PackCatalog {
  const add = (x: CatalogCollection): CatalogCollection => (x.words || !c.details[x.id]?.items ? x : { ...x, words: c.details[x.id]!.items!.map((i) => i.lexemeId ?? i.lemma) });
  return { ...c, collections: c.collections.map(add), roadmap: c.roadmap.map((s) => (s.kind === "collection" ? { ...s, collection: add(s.collection) } : s)) };
}

async function catalog(lang: LangCode, native: LangCode): Promise<PackCatalog | null> {
  const m = await meta(lang, native);
  if (!m?.catalog) return null;
  const key = `${m.gen}:${m.rev}:${packKey(lang, native)}`;
  if (cache?.key !== key) cache = { key, value: readValue<PackCatalog>(catalogKey(lang, native, m.gen)).then((c) => (c ? withWords(c) : null)) };
  return cache.value;
}
let cache: { key: string; value: Promise<PackCatalog | null> } | null = null;

const unreachable = (err: unknown) => err instanceof ApiError && (err.status === 0 || err.status >= 500);

export const dict = {
  async browse(o: BrowseQuery & { lang: LangCode; native: LangCode }): Promise<{ total: number; items: LexemeSummary[] }> {
    const { lang, native, ...query } = o;
    let m = await meta(lang, native);
    // Während des ersten Ladens ist nur die Standardliste vollständig; Suche und Filter fragen dann den Server.
    if (m && !m.complete && navigator.onLine && (query.q || query.cefr || (query.sort ?? "rank") !== "rank")) m = null;
    return local(m, (ds) => callWorker(ds, "browse", query), () => api.browse(o));
  },

  async search(lang: LangCode, q: string, native: LangCode, limit = 8): Promise<LexemeSummary[]> {
    let m = await meta(lang, native);
    if (m && !m.complete && navigator.onLine) m = null;
    return local(m, (ds) => callWorker(ds, "search", { q, limit }), () => api.search(lang, q, native));
  },

  async byIds(lang: LangCode, ids: number[], native: LangCode): Promise<LexemeSummary[]> {
    return local(await meta(lang, native), (ds) => callWorker(ds, "byIds", { ids }), () => lexemesBatch(ids, native));
  },

  /** Wörter/Formen nachschlagen (Schlüssel über `lemmaKey`); null, wenn die Sprache nicht geladen ist. */
  async lookup(lang: LangCode, words: string[], native: LangCode): Promise<Record<string, LookupHit> | null> {
    const m = await meta(lang, native);
    return m ? callWorker(dataset(m), "lookup", { keys: words.map(lemmaKey).filter(Boolean) }) : null;
  },

  /**
   * Ein Wort, wie es im Text steht, samt Beugung nachschlagen; meist ein Treffer, bei Zusammensetzungen ihre Teile. Online
   * mit der vollen Formenanalyse, sonst aus dem Sprachpaket. Wirft, wenn beides nicht geht. `reading`: Lesung im Satz (Kana);
   * sie entscheidet zwischen gleich geschriebenen Wörtern (私: わたし, nicht し).
   */
  async words(lang: LangCode, word: string, native: LangCode, reading?: string | null): Promise<WordHit[]> {
    const wanted = commonVerb(lang, word) ?? word;
    const tries = [wanted, ...baseGuesses(lang, wanted)];
    if (reading) {
      const key = lemmaKey(word);
      const same = await dict.search(lang, word, native).catch(() => []);
      const exact = same.find((l) => lemmaKey(l.lemma) === key && l.romanization === reading);
      if (exact) return [{ lexeme: exact, label: null }];
    }
    try {
      // Japanisch nicht noch einmal zerlegen: Die Wortgrenze steht schon fest.
      if (lang === "ja") {
        const found = await resolveWords(lang, tries, native);
        const lexeme = tries.map((w) => found[lemmaKey(w)]).find(Boolean);
        if (lexeme) return [{ lexeme, label: null }];
      }
      const { matches, forms } = await extract(lang, wanted, native);
      return matches.map((lexeme) => ({ lexeme, label: forms?.[lexeme.id]?.[0]?.label ?? null }));
    } catch (err) {
      const found = unreachable(err) ? await dict.lookup(lang, tries, native) : null;
      if (!found) throw err;
      const hit = tries.map((w) => found[lemmaKey(w)]).find(Boolean);
      const form = hit?.forms[0];
      return hit ? [{ lexeme: hit.lexeme, label: form ? (form[2] ?? formLabel(lang, parseTags(form[1]))) : null }] : [];
    }
  },

  /** Alle Wörter in genau dieser Schreibung mit ihren Bedeutungen (auch Homographen und andere Schreibungen). */
  async meanings(lang: LangCode, word: string, native: LangCode): Promise<WordMeaning[]> {
    const key = lemmaKey(word);
    if (!key) return [];
    return local(await meta(lang, native), (ds) => callWorker(ds, "meanings", { key }), async () => {
      const same = (await api.search(lang, word, native)).filter((l) => lemmaKey(l.lemma) === key).slice(0, 4);
      const details = await Promise.all(same.map((l) => api.lexeme(l.id, native)));
      return details.map((d) => ({ id: d.id, lemma: d.lemma, glosses: d.senses.map((s) => s.gloss) }));
    });
  },

  /** Volle Ansicht: online vom Server (mit Beispielen), ohne Verbindung aus dem Paket (Bedeutungen, Formen). */
  async lexeme(lang: LangCode, id: number, native: LangCode): Promise<LexemeDetail & { offline?: boolean }> {
    try {
      return await api.lexeme(id, native);
    } catch (err) {
      const m = unreachable(err) ? await meta(lang, native) : null;
      const word = m ? await callWorker(dataset(m), "word", { id }) : null;
      if (!word) throw err;
      return {
        ...word.lexeme,
        offline: true,
        senses: word.glosses.map((gloss, position) => ({ position, gloss, glossLang: word.glossLang ?? native, source: "pack" })),
        examples: [],
        categories: [],
        forms: word.forms.map(([form, tags]) => ({ form, tags: parseTags(tags) })),
      };
    }
  },

  async roadmap(lang: LangCode, native: LangCode) {
    return (await catalog(lang, native))?.roadmap ?? api.roadmap(lang);
  },
  async paths(lang: LangCode, native: LangCode) {
    return (await catalog(lang, native))?.paths ?? api.paths(lang);
  },
  async levels(lang: LangCode, native: LangCode) {
    return (await catalog(lang, native))?.levels ?? api.levels(lang, native);
  },
  async pathDetail(lang: LangCode, id: string, native: LangCode): Promise<CatalogCollection> {
    return (await catalog(lang, native))?.details[id] ?? api.pathDetail(id, native);
  },

  /** Geteilte Sammlungen ändern sich laufend: online vom Server, ohne Verbindung die VoChat-Sammlungen vom Gerät. */
  async publicCollections(
    params: Parameters<typeof api.publicCollections>[0],
    lang: LangCode,
    native: LangCode,
    token?: string | null,
  ): Promise<CatalogCollection[]> {
    try {
      return await api.publicCollections(params, token);
    } catch (err) {
      const c = unreachable(err) ? await catalog(lang, native) : null;
      if (!c) throw err;
      const q = lemmaKey(params.q ?? "");
      return c.collections.filter(
        (x) => (!params.kind || x.kind === params.kind) && (!params.mediaType || x.mediaType === params.mediaType) && (!q || lemmaKey(x.title).includes(q)),
      );
    }
  },
  async publicCollection(lang: LangCode, id: string, native: LangCode, token?: string | null): Promise<CatalogCollection & { myRating: number | null }> {
    try {
      return await api.publicCollection(id, native, token);
    } catch (err) {
      const found = unreachable(err) ? (await catalog(lang, native))?.details[id] : null;
      if (!found) throw err;
      return { ...found, myRating: null };
    }
  },
};

/** Worker beim Start vorbereiten, damit Liste und Suche sofort antworten. */
export async function warmDictionary(lang: LangCode, native: LangCode): Promise<void> {
  const m = await meta(lang, native);
  if (m?.complete) await callWorker(dataset(m), "warm", null).catch(() => 0);
}
