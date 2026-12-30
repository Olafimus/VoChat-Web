import { describe, expect, it } from "vitest";
import { collectionSchema, collectionTree, nextPartTitle, type TreeItem, type TreeNode } from "../src/index.js";

const w = (lemma: string, lexemeId: number | null = null): TreeItem => ({ lemma, lang: "fa", lexemeId, gloss: null });
const node = (id: string, title: string, parentId: string | null = null, items: TreeItem[] = [], extra: Partial<TreeNode> = {}): TreeNode => ({ id, title, lang: "fa", deleted: false, parentId, items, ...extra });

const book = [
  node("p10", "Seite 10", "b1", [w("نان", 3)]),
  node("p2", "Seite 2", "b1", [w("کتاب", 1), w("آب")]),
  node("p1", "Seite 1", "b1", [w("کتاب", 1), w("آب", 2)], { glossLang: "de" }),
  node("b1", "Band 1", "hp"),
  node("hp", "Mein Buch", null, [w("سحر")]),
  node("x", "Lied"),
];

describe("collectionTree", () => {
  const t = collectionTree(book);
  it("ordnet Teile und sortiert Seiten nach Zahl", () => {
    expect(t.roots.map((r) => r.id)).toEqual(["hp", "x"]);
    expect(t.children("b1").map((c) => c.title)).toEqual(["Seite 1", "Seite 2", "Seite 10"]);
    expect(t.label("p2")).toBe("Mein Buch › Band 1 › Seite 2");
    expect(t.parent("p2")?.id).toBe("b1");
  });
  it("sammelt alle Wörter ohne Doppelte und nennt die Teile", () => {
    expect(t.words("hp").map((i) => [i.lemma, i.parts])).toEqual([
      ["سحر", []],
      ["کتاب", ["Band 1 › Seite 1", "Band 1 › Seite 2"]],
      ["آب", ["Band 1 › Seite 1", "Band 1 › Seite 2"]],
      ["نان", ["Band 1 › Seite 10"]],
    ]);
    expect(t.words("b1")[0]).toMatchObject({ parts: ["Seite 1", "Seite 2"], glossLang: "de" });
    expect(book[2]!.items[0]).not.toHaveProperty("parts");
  });
  it("übernimmt den Eintrag, auch wenn das Wort zuerst ohne vorkam; gleich geschriebene Einträge bleiben getrennt", () => {
    const s = collectionTree([node("a", "A", null, [w("شیر")]), node("b", "B", "a", [w("شیر", 7), w("شیر", 8)])]);
    expect(s.words("a").map((i) => [i.lexemeId, i.parts])).toEqual([[7, ["B"]], [8, ["B"]]]);
  });
  it("bietet sich selbst und eigene Teile nicht als Ziel an", () => {
    expect(t.parentOptions("fa", "b1").map((o) => o.id).sort()).toEqual(["hp", "x"]);
    expect(t.parentOptions("de")).toEqual([]);
  });
  it("verliert nichts bei fehlender oder gelöschter Ebene und bei Kreisen", () => {
    const s = collectionTree([node("a", "A", "b"), node("b", "B", "a"), node("c", "C", "a"), node("d", "D", "weg"), node("e", "E", "g"), node("g", "G", null, [], { deleted: true })]);
    expect(s.roots.map((r) => r.id).sort()).toEqual(["a", "b", "d", "e"]);
    expect(s.children("a").map((r) => r.id)).toEqual(["c"]);
    expect(s.label("c")).toBe("A › C");
  });
});

describe("nextPartTitle", () => {
  it("zählt weiter", () => {
    expect(nextPartTitle(["Seite 9", "Seite 10", "Vorwort"])).toBe("Seite 11");
    expect(nextPartTitle(["Vorwort"])).toBe("");
  });
});

describe("collectionSchema.parentId", () => {
  const row = { id: "12345678", kind: "media", mediaType: "book", title: "T", description: "", lang: "fa", level: null, visibility: "private", ownerName: "", items: [], createdAt: 1, updatedAt: 1, deleted: false };
  it("fehlt bei älteren Sammlungen und bleibt sonst beim Abgleich erhalten", () => {
    expect(collectionSchema.parse(row).parentId).toBeNull();
    expect(collectionSchema.parse({ ...row, parentId: "87654321" }).parentId).toBe("87654321");
    expect(collectionSchema.safeParse({ ...row, parentId: row.id }).success).toBe(true);
  });
});
