import { describe, expect, it } from "vitest";
import {
  dueForms,
  formId,
  formsActive,
  judgeForm,
  formProgressSchema,
  mixForms,
  nextForms,
  persianHalfSpace,
  pickForm,
  unlockable,
  type FormAnswer,
  type FormCandidate,
  type FormCard,
  type FormProgress,
  type GrammarSlot,
  type GlyphTrack,
} from "../src/index.js";

const slot = (id: string, stage: number, learn = true): GrammarSlot => ({ id, label: id, hint: "", pos: "verb", tags: [], stage, cefr: "A1", learn });
const SLOTS = [slot("past.1s", 1), slot("past.3s", 1), slot("present.1s", 2), slot("imperative", 3), slot("rare", 3, false)];
const cand = (slotId: string, form: string): FormCandidate => ({ slot: slotId, form, reading: null });
const CANDIDATES = [cand("past.1s", "رفتم"), cand("past.3s", "رفت"), cand("present.1s", "می‌روم"), cand("imperative", "برو"), cand("rare", "رفتندی")];

const card = (patch: Partial<FormCard> = {}): FormCard => ({ id: "card-0001", lang: "fa", lemma: "رفتن", status: "review", stability: 10, ...patch });
const track = (patch: Partial<GlyphTrack> = {}): GlyphTrack => ({ stability: 4, difficulty: 5, lastReviewAt: 1, lastGrade: "good", dueAt: 100, reps: 1, lapses: 0, lastMistakes: 0, ...patch });
const row = (slotId: string, patch: Partial<FormProgress> = {}): FormProgress => ({
  id: formId(patch.cardId ?? "card-0001", slotId),
  cardId: "card-0001",
  lang: "fa",
  slot: slotId,
  lemma: "رفتن",
  form: CANDIDATES.find((c) => c.slot === slotId)?.form ?? slotId,
  reading: null,
  track: track(),
  createdAt: 1,
  updatedAt: 1,
  deleted: false,
  ...patch,
});
const slotsOf = (items: { slot: string }[]) => items.map((i) => i.slot);
const map = (...ids: string[]) => new Map(ids.map((id) => [id, CANDIDATES]));

describe("Freischaltung der Formen", () => {
  it("beginnt erst, wenn das Grundwort sitzt", () => {
    const unlock = (c: FormCard) => unlockable([c], [], SLOTS, map(c.id), { newPerDay: 5, today: 0 });
    expect(slotsOf(unlock(card()))).toEqual(["past.1s"]);
    expect(unlock(card({ status: "mastered", stability: 100 }))).toHaveLength(1);
    for (const patch of [{ stability: 6 }, { status: "learning" as const }, { ignored: true }, { deleted: true }]) expect(unlock(card(patch))).toEqual([]);
  });

  it("öffnet die nächste Stufe erst, wenn die eingeführten Formen sitzen", () => {
    const next = (rows: FormProgress[]) => slotsOf(nextForms(card(), rows, SLOTS, CANDIDATES));
    expect(next([])).toEqual(["past.1s", "past.3s"]);
    expect(next([row("past.1s")])).toEqual(["past.3s"]);
    expect(next([row("past.1s"), row("past.3s", { track: null })])).toEqual([]);
    expect(next([row("past.1s"), row("past.3s", { track: track({ stability: 2 }) })])).toEqual([]);
    expect(next([row("past.1s"), row("past.3s", { track: track({ lastGrade: "again" }) })])).toEqual([]);
    expect(next([row("past.1s"), row("past.3s")])).toEqual(["present.1s"]);
    // learn: false wird nie eingeführt
    expect(next([row("past.1s"), row("past.3s"), row("present.1s")])).toEqual(["imperative"]);
  });

  it("überspringt gleich geschriebene Formen und fehlende Stufen", () => {
    const next = nextForms(card({ lemma: "رفت" }), [], SLOTS, [cand("past.1s", "رفتم"), cand("past.3s", "رفتم"), cand("imperative", "برو")]);
    expect(slotsOf(next)).toEqual(["past.1s"]);
    expect(slotsOf(nextForms(card({ lemma: "رفت" }), [], SLOTS, [cand("past.3s", "رفت"), cand("imperative", "برو")]))).toEqual(["imperative"]);
    // wie eine schon gelernte Form (auch mit ZWNJ)
    expect(nextForms(card(), [row("past.1s")], SLOTS, [cand("past.3s", "رف‌تم")])).toEqual([]);
  });

  it("begrenzt neue Formen je Tag, eine je Wort, häufige Wörter zuerst", () => {
    const cards = [card({ id: "card-rare", rank: 900 }), card({ id: "card-none" }), card({ id: "card-top", rank: 3 })];
    const candidates = map("card-rare", "card-none", "card-top");
    const all = unlockable(cards, [], SLOTS, candidates, { newPerDay: 5, today: 0 });
    expect(all.map((i) => i.cardId)).toEqual(["card-top", "card-rare", "card-none"]);
    expect(unlockable(cards, [], SLOTS, candidates, { newPerDay: 2, today: 0 })).toHaveLength(2);
    expect(unlockable(cards, [], SLOTS, candidates, { newPerDay: 0, today: 0 })).toEqual([]);
    // heute Angelegtes zählt gegen das Limit, Älteres nicht
    const rows = [row("past.1s", { cardId: "card-top", createdAt: 50 })];
    expect(unlockable(cards, rows, SLOTS, candidates, { newPerDay: 2, today: 40 })).toHaveLength(1);
    expect(unlockable(cards, rows, SLOTS, candidates, { newPerDay: 2, today: 60 })).toHaveLength(2);
  });

  it("pausiert fällige Formen, solange das Grundwort nicht sitzt", () => {
    const rows = [row("past.1s", { track: track({ dueAt: 50 }) }), row("past.3s", { track: track({ dueAt: 10, lastGrade: "again" }) }), row("present.1s", { track: null }), row("imperative", { track: track({ dueAt: 500 }) })];
    expect(slotsOf(dueForms([card()], rows, 100))).toEqual(["past.3s", "present.1s", "past.1s"]);
    // unter 7 Tagen Stabilität, aber noch in Wiederholung: weiter üben
    expect(dueForms([card({ stability: 2 })], rows, 100)).toHaveLength(3);
    expect(dueForms([card({ status: "learning" })], rows, 100)).toEqual([]);
    expect(dueForms([card({ deleted: true })], rows, 100)).toEqual([]);
  });

  it("bildet stabile IDs, die ins Schema passen", () => {
    const long = "c".repeat(64);
    expect(formId(long, "past.1s")).toHaveLength(61);
    expect(formId(long, "past.1s")).not.toBe(formId(long, "past.3s"));
    expect(formProgressSchema.safeParse(row("past.1s", { id: formId(long, "past.1s"), cardId: long })).success).toBe(true);
  });
});

describe("Auswahl bei mehreren Formen je Slot", () => {
  const listed = ["می‌روم", "بروید"];
  const stems = ["رو", "روب", "رفت"];

  it("nimmt die Form mit eigenem Eintrag, sonst die ohne unbelegten Stamm", () => {
    // Die Schreibung des eigenen Eintrags (mit Halbabstand) gewinnt.
    expect(pickForm(["میروبم", "میروم", "میرم"], listed, stems)).toBe("می‌روم");
    expect(pickForm(["بروبم", "بروم"], listed, stems)).toBe("بروم");
    expect(pickForm(["برو", "بروب"], listed, stems)).toBe("برو");
    expect(pickForm(["بروبم", "بروم"], [], stems)).toBe("بروبم");
  });

  it("setzt den persischen Halbabstand wieder ein", () => {
    expect(persianHalfSpace("میروم", ["present", "indicative"])).toBe("می\u200cروم");
    expect(persianHalfSpace("دارم نمیروم", ["present"])).toBe("دارم نمی\u200cروم");
    expect(persianHalfSpace("رفتهام", ["present", "perfect"])).toBe("رفته\u200cام");
    for (const [form, tags] of [["رفتم", ["past"]], ["برو", ["imperative"]], ["می\u200cرود", ["present"]], ["خواهم رفت", ["future"]]] as const)
      expect(persianHalfSpace(form, tags)).toBe(form);
  });
});

describe("Mischung im Lernblock", () => {
  const isNew = (x: string) => x.startsWith("n");
  const words = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

  it("streut etwa jede vierte Karte ein und hält die Blockgröße", () => {
    const out = mixForms([...words("r", 4), ...words("n", 4)], words("F", 5), 8, isNew);
    expect(out).toEqual(["r0", "r1", "r2", "F0", "r3", "n0", "n1", "F1"]);
  });

  it("verdrängt nie Wiederholungen", () => {
    expect(mixForms(words("r", 8), words("F", 3), 8, isNew)).toEqual(words("r", 8));
    expect(mixForms([...words("r", 7), "n0"], words("F", 3), 8, isNew)).toEqual(["r0", "r1", "r2", "F0", "r3", "r4", "r5", "r6"]);
  });

  it("füllt freie Plätze und lässt Formen allein kommen", () => {
    expect(mixForms(["r0"], words("F", 3), 8, isNew)).toEqual(["r0", "F0", "F1", "F2"]);
    expect(mixForms([], words("F", 3), 8, isNew)).toEqual(words("F", 3));
    expect(mixForms([], words("F", 12), 8, isNew)).toHaveLength(8);
    expect(mixForms(words("r", 3), words("F", 2), Number.POSITIVE_INFINITY, isNew)).toEqual(["r0", "r1", "r2", "F0", "F1"]);
  });
});

describe("ausdrücklich gewähltes Formentraining", () => {
  it("genügt, dass das Grundwort in Wiederholung ist", () => {
    const young = card({ stability: 1 });
    const options = { newPerDay: 5, today: 0 };
    expect(unlockable([young], [], SLOTS, map(young.id), options)).toEqual([]);
    expect(slotsOf(unlockable([young], [], SLOTS, map(young.id), { ...options, ready: formsActive }))).toEqual(["past.1s"]);
    const learning = card({ status: "learning" });
    expect(unlockable([learning], [], SLOTS, map(learning.id), { ...options, ready: formsActive })).toEqual([]);
  });
});

describe("getippte Antwort zu einer Form", () => {
  const first = { tags: ["present", "first-person", "singular"] } as Pick<GrammarSlot, "tags">;
  const recognize = (typed: string, patch: Partial<FormAnswer> = {}) =>
    judgeForm({
      direction: "recognize", typed, lang: "fa", slot: first, form: "می‌آیم", lemma: "آمدن", meanings: ["kommen"],
      gloss: { main: "ich komme", all: ["ich komme"] }, glossLang: "de", ...patch,
    });
  const produce = (typed: string, patch: Partial<FormAnswer> = {}) =>
    judgeForm({ direction: "produce", typed, lang: "fa", slot: first, form: "می‌روم", lemma: "رفتن", meanings: ["gehen"], gloss: { main: "ich gehe", all: ["ich gehe"] }, glossLang: "de", ...patch });

  it("erkennt die Übersetzung der Form, mit und ohne Pronomen", () => {
    expect(recognize("ich komme").verdict).toBe("correct");
    expect(recognize("komme").verdict).toBe("correct");
    expect(recognize("kome")).toMatchObject({ verdict: "typo", expected: "ich komme" });
    expect(recognize("gehen").verdict).toBe("wrong");
  });

  it("meldet das Grundwort als solches, bevor die Tippfehlertoleranz greift", () => {
    expect(recognize("kommen").verdict).toBe("base");
    expect(recognize("آمدن").verdict).toBe("base");
    // Die exakt richtige Form geht vor.
    expect(recognize("kommen", { gloss: { main: "kommen", all: ["kommen"] } }).verdict).toBe("correct");
    // Ohne Übersetzung der Form ist die Grundbedeutung wie bisher richtig.
    expect(recognize("kommen", { gloss: { main: null, all: [] } }).verdict).toBe("correct");
  });

  it("verlangt beim Bilden die Form und erlaubt das Pronomen davor", () => {
    expect(produce("می‌روم").verdict).toBe("correct");
    expect(produce("من می‌روم").verdict).toBe("correct");
    expect(produce("رفتن").verdict).toBe("base");
    expect(produce("می‌ره").verdict).toBe("wrong");
    expect(produce("ich komme", { lang: "de", form: "komme", lemma: "kommen" }).verdict).toBe("correct");
    expect(produce("kommen", { lang: "de", form: "komme", lemma: "kommen" }).verdict).toBe("base");
  });

  it("zählt eine Form, die wie das Grundwort geschrieben wird", () => {
    const we = { tags: ["present", "first-person", "plural"] } as Pick<GrammarSlot, "tags">;
    expect(produce("kommen", { lang: "de", slot: we, form: "kommen", lemma: "kommen" }).verdict).toBe("correct");
    expect(produce("wir kommen", { lang: "de", slot: we, form: "kommen", lemma: "kommen" }).verdict).toBe("correct");
  });
});
