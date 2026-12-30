import { lemmaKey } from "./keys.js";

/** Sammlungen als Baum: Buch → Band → Seite. Jede Ebene ist eine gewöhnliche Sammlung und darf eigene Wörter haben. */
export interface TreeItem {
  lemma: string;
  lang: string;
  lexemeId?: number | null;
  gloss: string | null;
  glossLang?: string | null;
}
export interface TreeNode {
  id: string;
  title: string;
  lang: string;
  deleted: boolean;
  parentId?: string | null;
  glossLang?: string | null;
  items: TreeItem[];
}

export const PATH_SEPARATOR = " › ";

const byTitle = (a: TreeNode, b: TreeNode) => a.title.localeCompare(b.title, "de", { numeric: true, sensitivity: "base" });

/**
 * Baum über die nicht gelöschten Sammlungen. Fehlt die übergeordnete Sammlung (gelöscht, noch nicht synchronisiert) oder
 * ergeben zwei Geräte zusammen einen Kreis, steht die Sammlung ganz oben – sie geht nie verloren.
 */
export function collectionTree<T extends TreeNode>(rows: readonly T[]) {
  const live = new Map(rows.filter((r) => !r.deleted).map((r) => [r.id, r]));
  const inCycle = (row: T) => {
    const seen = new Set<string>();
    let at: T | undefined = row;
    while (at?.parentId && !seen.has(at.id)) {
      seen.add(at.id);
      at = live.get(at.parentId);
      if (at?.id === row.id) return true;
    }
    return false;
  };
  const parentOf = new Map<string, T>();
  const childrenOf = new Map<string, T[]>();
  const roots: T[] = [];
  for (const row of live.values()) {
    const parent = row.parentId ? live.get(row.parentId) : undefined;
    if (!parent || inCycle(row)) roots.push(row);
    else {
      parentOf.set(row.id, parent);
      childrenOf.set(parent.id, [...(childrenOf.get(parent.id) ?? []), row]);
    }
  }
  for (const list of childrenOf.values()) list.sort(byTitle);

  const children = (id: string): T[] => childrenOf.get(id) ?? [];
  const parent = (id: string): T | null => parentOf.get(id) ?? null;
  /** Von ganz oben bis zur Sammlung selbst. */
  const path = (id: string): T[] => {
    const out: T[] = [];
    for (let at = live.get(id); at; at = parentOf.get(at.id)) out.unshift(at);
    return out;
  };
  const label = (id: string): string => path(id).map((n) => n.title).join(PATH_SEPARATOR);
  /** Die Sammlung und alles darunter. */
  const branch = (id: string): T[] => {
    const self = live.get(id);
    return self ? [self, ...children(id).flatMap((c) => branch(c.id))] : [];
  };
  /** Alle Wörter der Sammlung samt Teilen, ohne Doppelte; `parts` nennt die Teile, in denen das Wort steht. */
  const words = (id: string): (T["items"][number] & { parts: string[] })[] => {
    const depth = path(id).length;
    const out: (T["items"][number] & { parts: string[] })[] = [];
    const byId = new Map<number, number>();
    const byWord = new Map<string, number>();
    for (const node of branch(id)) {
      const part = path(node.id).slice(depth).map((n) => n.title).join(PATH_SEPARATOR);
      for (const item of node.items) {
        const key = `${item.lang}:${lemmaKey(item.lemma)}`;
        const same = byWord.get(key);
        // Gleiche Schreibung ist nur dann ein anderes Wort, wenn beide zu verschiedenen Einträgen gehören.
        const at = item.lexemeId ? (byId.get(item.lexemeId) ?? (same !== undefined && !out[same]!.lexemeId ? same : undefined)) : same;
        if (at === undefined) {
          if (item.lexemeId) byId.set(item.lexemeId, out.length);
          if (same === undefined) byWord.set(key, out.length);
          out.push({ ...item, glossLang: item.glossLang ?? node.glossLang ?? null, parts: part ? [part] : [] });
          continue;
        }
        const known = out[at]!;
        const parts = part && !known.parts.includes(part) ? [...known.parts, part] : known.parts;
        if (item.lexemeId && !known.lexemeId) {
          byId.set(item.lexemeId, at);
          out[at] = { ...item, glossLang: item.glossLang ?? node.glossLang ?? null, parts };
        } else known.parts = parts;
      }
    }
    return out;
  };
  /** Mögliche übergeordnete Sammlungen derselben Sprache; `moving` und alles darunter scheidet aus. */
  const parentOptions = (lang: string, moving?: string): { id: string; label: string }[] => {
    const blocked = new Set(moving ? branch(moving).map((n) => n.id) : []);
    return [...live.values()]
      .filter((n) => n.lang === lang && !blocked.has(n.id))
      .map((n) => ({ id: n.id, label: label(n.id) }))
      .sort((a, b) => a.label.localeCompare(b.label, "de", { numeric: true }));
  };
  return { roots, get: (id: string): T | null => live.get(id) ?? null, children, parent, path, label, branch, words, parentOptions };
}

/** Vorschlag für den nächsten Teil: nach „Seite 12“ kommt „Seite 13“. Ohne nummerierte Teile leer. */
export function nextPartTitle(titles: readonly string[]): string {
  let best: { prefix: string; n: number } | null = null;
  for (const title of titles) {
    const m = /^(.*?)(\d{1,6})$/u.exec(title.trim());
    if (m && (!best || Number(m[2]) > best.n)) best = { prefix: m[1]!, n: Number(m[2]) };
  }
  return best ? `${best.prefix}${best.n + 1}` : "";
}
