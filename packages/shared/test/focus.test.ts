import { describe, expect, it } from "vitest";
import { focusEntries, focusKey, type FocusCard } from "../src/index.js";

const card = (id: string, lemma: string, extra: Partial<FocusCard> = {}): FocusCard => ({ id, lemma, lang: "de", dueAt: 0, lastReviewAt: null, deleted: false, ...extra });
const item = (lemma: string, lexemeId: number | null = null) => ({ lemma, lang: "de", lexemeId });
const NOW = 1000;

describe("focusEntries", () => {
  it("offers due words first, then new ones in list order, then words that are not due yet", () => {
    const cards = [
      card("a", "Apfel", { lastReviewAt: 1, dueAt: 5000 }),
      card("b", "Birne", { lastReviewAt: 1, dueAt: 900 }),
      card("c", "Citrus", { lastReviewAt: 1, dueAt: 100 }),
      card("e", "Erbse"),
    ];
    const out = focusEntries(["Apfel", "Birne", "Dattel", "Citrus", "Erbse"].map((l) => item(l)), cards, NOW);
    expect(out.map((e) => [e.item.lemma, e.kind, e.card?.id ?? null])).toEqual([
      ["Citrus", "due", "c"],
      ["Birne", "due", "b"],
      ["Dattel", "new", null],
      ["Erbse", "new", "e"],
      ["Apfel", "ahead", "a"],
    ]);
  });

  it("counts a word once and leaves out ignored and already practised words", () => {
    const cards = [card("a", "Apfel", { lexemeId: 7 }), card("b", "Birne", { ignored: true }), card("x", "Citrus", { deleted: true })];
    const items = [item("Äpfel", 7), item("apfel"), item("Birne"), item("Citrus"), item("Dattel")];
    expect(focusEntries(items, cards, NOW).map((e) => e.item.lemma)).toEqual(["Äpfel", "Citrus", "Dattel"]);
    expect(focusEntries(items, cards, NOW, new Set([focusKey(items[4])])).map((e) => e.item.lemma)).toEqual(["Äpfel", "Citrus"]);
  });

  it("prefers the card that has already been learned", () => {
    const cards = [card("neu", "Apfel"), card("alt", "Apfel", { lastReviewAt: 1, dueAt: 10 })];
    expect(focusEntries([item("Apfel")], cards, NOW)[0]).toMatchObject({ kind: "due", card: { id: "alt" } });
  });

  it("finds the learned duplicate even if only the spelling matches", () => {
    const cards = [card("neu", "Apfel", { lexemeId: 7 }), card("alt", "Apfel", { lastReviewAt: 1, dueAt: 10 }), card("anders", "Apfel", { lexemeId: 9, lastReviewAt: 1 })];
    expect(focusEntries([item("Apfel", 7)], cards, NOW)[0]).toMatchObject({ card: { id: "alt" } });
    const met = [card("neu", "Apfel", { lexemeId: 7 }), card("gesehen", "Apfel", { introducedAt: 5 })];
    expect(focusEntries([item("Apfel", 7)], met, NOW)[0]).toMatchObject({ card: { id: "gesehen" } });
  });

  it("can be limited to brand new or to only introduced words", () => {
    const cards = [card("a", "Apfel", { introducedAt: 5 }), card("b", "Birne"), card("c", "Citrus", { lastReviewAt: 1 })];
    const items = ["Apfel", "Birne", "Citrus", "Dattel"].map((l) => item(l));
    const words = (stage: "new" | "met") => focusEntries(items, cards, NOW, new Set(), stage).map((e) => e.item.lemma);
    expect(words("new")).toEqual(["Birne", "Dattel"]);
    expect(words("met")).toEqual(["Apfel"]);
  });
});
