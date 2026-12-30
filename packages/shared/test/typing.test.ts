import { describe, expect, it } from "vitest";
import { answerVariants, judgeAnswer, normalizeAnswer, editDistance, sharedMeaning, splitAnswers } from "../src/typing.js";

describe("splitAnswers", () => {
  it("splits on ; , and spaced slash", () => {
    expect(splitAnswers("Haus; Gebäude, Heim / Dach")).toEqual(["Haus", "Gebäude", "Heim", "Dach"]);
  });

  it("does not split inside parentheses, brackets or quotes", () => {
    expect(splitAnswers("schwarz (bei Haaren, Kleidung); weiß")).toEqual(["schwarz (bei Haaren, Kleidung)", "weiß"]);
    expect(splitAnswers("a [x; y], b")).toEqual(["a [x; y]", "b"]);
    expect(splitAnswers("sagt „ja, bitte“, nickt")).toEqual(["sagt „ja, bitte“", "nickt"]);
    expect(splitAnswers('er sagt "a, b"; c')).toEqual(['er sagt "a, b"', "c"]);
  });
});

describe("answerVariants", () => {
  const has = (gloss: string, ...expected: string[]) => {
    const v = answerVariants(gloss);
    for (const e of expected) expect(v).toContain(e);
    return v;
  };

  it("treats spaced parentheses as explanation", () => {
    const v = has("Objektmarker (bestimmtes Objekt)", "Objektmarker", "Objektmarker bestimmtes Objekt");
    expect(v[0]).toBe("Objektmarker");
    expect(has("(mein) Vater", "Vater", "mein Vater")[0]).toBe("Vater");
    expect(has("wie viel (Preis)", "wie viel", "wie viel Preis")[0]).toBe("wie viel");
  });

  it("treats attached parentheses as optional word parts", () => {
    const v = has("Student(in)", "Student", "Studentin");
    expect(v[0]).toBe("Student");
    has("viel(e)", "viel", "viele");
    has("Angestellte(r)", "Angestellte", "Angestellter");
    has("Schuh(e)", "Schuh", "Schuhe");
    const t = has("(Luft-)Temperatur", "Temperatur", "Lufttemperatur");
    expect(t[0]).toBe("Temperatur");
  });

  it("makes a leading article or particle optional", () => {
    has("sich setzen", "sich setzen", "setzen");
    has("to go", "to go", "go");
    has("(to) go", "go", "to go");
    has("der Hund", "der Hund", "Hund");
    expect(answerVariants("die")).toEqual(["die"]);
    expect(answerVariants("to")).toEqual(["to"]);
  });

  it("splits alternatives at top level only", () => {
    const v = has("schwarz (bei Haaren, Kleidung, Gegenständen)", "schwarz");
    expect(v[0]).toBe("schwarz");
    expect(v).not.toContain("Kleidung");
    has("Kirsche / Kirschblüte", "Kirsche", "Kirschblüte");
    has("du, Sie", "du", "Sie");
    const a = has("Arzt, Ärztin (umgangssprachlich); Doktor", "Arzt", "Ärztin", "Doktor");
    expect(a[0]).toBe("Arzt");
    has("Polizei; Polizist(in)", "Polizei", "Polizist", "Polizistin");
  });

  it("accepts anything inside parentheses of an explanation", () => {
    const v = has("kommen (Präsens: ā-)", "kommen");
    expect(v[0]).toBe("kommen");
  });

  it("splits slash without spaces only between real words", () => {
    has("er/sie/es", "er", "sie", "es");
    has("Kleiner/Kleine", "Kleiner", "Kleine");
    expect(answerVariants("welche/r")).toEqual(["welche/r"]);
  });

  it("returns plain glosses unchanged and nothing for empty input", () => {
    expect(answerVariants("Haus")).toEqual(["Haus"]);
    expect(answerVariants("")).toEqual([]);
    expect(answerVariants("  ;  , ")).toEqual([]);
  });

  it("works with judgeAnswer", () => {
    const accepted = answerVariants("Objektmarker (bestimmtes Objekt)");
    expect(judgeAnswer(accepted, "objektmarker").verdict).toBe("correct");
    expect(judgeAnswer(answerVariants("Student(in)"), "Studentin").verdict).toBe("correct");
  });
});

describe("judgeAnswer", () => {
  it("accepts exact answers ignoring case, punctuation and spacing", () => {
    expect(judgeAnswer(["Haus"], " haus. ").verdict).toBe("correct");
  });

  it("tolerates typos in longer words", () => {
    // "Schmetterling" (13) -> 2 Fehler erlaubt
    expect(judgeAnswer(["Schmetterling"], "Schmetterlng").verdict).toBe("typo");
    expect(judgeAnswer(["Schmetterling"], "Schmeterlng").verdict).toBe("typo");
    // Vertauschte Buchstaben zählen als ein Fehler (Damerau).
    expect(judgeAnswer(["Gehirnwindung"], "Gehirnwindnug").verdict).toBe("typo");
    expect(judgeAnswer(["Gehirnwindung"], "Gehirnwndg").verdict).toBe("wrong");
  });

  it("requires exact spelling for short words", () => {
    expect(judgeAnswer(["Haus"], "Hous").verdict).toBe("wrong");
    expect(judgeAnswer(["Haus"], "Hau").verdict).toBe("wrong");
  });

  it("allows one error from five letters and two from twelve", () => {
    expect(judgeAnswer(["sieben"], "seiben").verdict).toBe("typo");
    expect(judgeAnswer(["abcde"], "abcdx").verdict).toBe("typo");
    expect(judgeAnswer(["abcdefghijk"], "abcdefghixx").verdict).toBe("wrong");
    expect(judgeAnswer(["abcdefghijkl"], "abcdefghijxx").verdict).toBe("typo");
  });

  it("matches any of several accepted meanings", () => {
    expect(judgeAnswer(splitAnswers("Haus; Gebäude, Heim"), "Gebäude").verdict).toBe("correct");
  });

  it("treats transposed letters as one error", () => {
    expect(editDistance("haus", "hasu")).toBe(1);
  });

  it("unifies Arabic and Persian letter variants and drops diacritics", () => {
    expect(normalizeAnswer("كتاب")).toBe(normalizeAnswer("کتاب"));
    expect(judgeAnswer(["کِتاب"], "کتاب").verdict).toBe("correct");
  });
});

describe("sharedMeaning", () => {
  it("finds the meaning two words have in common", () => {
    expect(sharedMeaning(["danke"], ["dankbar, danke"])).toBe("danke");
    expect(sharedMeaning(["das Haus; Heim"], ["Haus (Gebäude)"])).toBe("Haus");
  });
  it("returns null for words that only look related", () => {
    expect(sharedMeaning(["danke"], ["bitte", "gern geschehen"])).toBeNull();
    expect(sharedMeaning([], ["danke"])).toBeNull();
  });
});
