import { describe, expect, it } from "vitest";
import { GRAMMAR, lemmaKey, slotFor } from "../src/index.js";

const forms = (lemma: string, reading: string) => {
  const out = new Map<string, string>();
  const readings = new Map<string, string | null>();
  for (const f of GRAMMAR.fa!.generate!(lemma, { pos: "verb", reading, inflection: null })) {
    const slot = slotFor("fa", f.tags);
    expect(slot, `${f.form} ${f.tags}`).toBeTruthy();
    expect(out.has(slot!.id), slot!.id).toBe(false);
    out.set(slot!.id, f.form.replace(/\u200c/g, "-"));
    readings.set(slot!.id, f.reading);
  }
  return { get: (...ids: string[]) => ids.map((id) => out.get(id)), read: (...ids: string[]) => ids.map((id) => readings.get(id)), size: out.size };
};

describe("persische Verbformen", () => {
  it("deckt alle Stufen ab (رفتن)", () => {
    const f = forms("رفتن", "raftan");
    expect(f.get("present.1s", "present.neg.1s", "past.3s", "past.neg.1s", "imperative.2s", "imperative.neg.2s", "subjunctive.1s", "imperfect.1s", "imperfect.neg.3p", "perfect.1s", "pluperfect.3s", "future.1s")).toEqual([
      "می-روم", "نمی-روم", "رفت", "نرفتم", "برو", "نرو", "بروم", "می-رفتم", "نمی-رفتند", "رفته-ام", "رفته بود", "خواهم رفت"]);
    expect(f.read("present.1s", "present.neg.1s", "past.neg.1s", "imperative.2s", "imperfect.1s")).toEqual(["mi-ravam", "nemi-ravam", "naraftam", "boro", "mi-raftam"]);
  });

  it("setzt Bindelaute vor Vokale", () => {
    expect(forms("آمدن", "āmadan").get("past.neg.1s", "imperative.2s", "subjunctive.1s", "imperative.neg.2s")).toEqual(["نیامدم", "بیا", "بیایم", "نیا"]);
    expect(forms("افتادن", "oftādan").get("past.neg.3s", "subjunctive.3s")).toEqual(["نیفتاد", "بیفتد"]);
    expect(forms("افتادن", "oftādan").read("past.neg.3s", "subjunctive.3s")).toEqual(["nayoftād", "biyoftad"]);
    expect(forms("ایستادن", "istādan").get("past.neg.3s", "imperative.2s")).toEqual(["نایستاد", "بایست"]);
  });

  it("beugt nur das Verb am Ende und trennt Vorsilben", () => {
    expect(forms("زنگ زدن", "zang zadan").get("present.1s", "subjunctive.1s", "future.3s")).toEqual(["زنگ می-زنم", "زنگ بزنم", "زنگ خواهد زد"]);
    expect(forms("صحبت کردن", "sohbat kardan").get("subjunctive.1s", "imperative.neg.2s")).toEqual(["صحبت کنم", "صحبت نکن"]);
    const back = forms("برگشتن", "bargaštan");
    expect(back.get("present.1s", "present.neg.1s", "past.neg.1s", "imperative.2s")).toEqual(["برمی-گردم", "برنمی-گردم", "برنگشتم", "برگرد"]);
    expect(back.read("present.1s", "past.neg.1s")).toEqual(["barmi-gardam", "barnagaštam"]);
    expect(forms("بردن", "bordan").get("present.1s", "imperative.2s")).toEqual(["می-برم", "ببر"]);
    expect(forms("برداشتن", "bardāštan").get("present.1s")).toEqual(["برمی-دارم"]);
  });

  it("kennt haben und sein", () => {
    expect(forms("دوست داشتن", "dust dāštan").get("present.1s", "present.neg.1s", "subjunctive.1s", "imperfect.1s")).toEqual(["دوست دارم", "دوست ندارم", "دوست داشته باشم", undefined]);
    expect(forms("بودن", "budan").get("past.1s", "past.neg.1s", "present.1s", "imperfect.1s")).toEqual(["بودم", "نبودم", undefined, undefined]);
  });

  it("rät keine Präsensstämme und erfindet keine Umschrift", () => {
    expect(forms("سرشتن", "sereštan").get("present.1s", "past.1s")).toEqual([undefined, "سرشتم"]);
    expect(forms("رساندن", "resāndan").get("present.1s", "imperative.2s")).toEqual(["می-رسانم", "برسان"]);
    expect(forms("رساندن", "resāndan").read("present.1s")).toEqual(["mi-resānam"]);
    expect(forms("برانگیختن", "barangixtan").get("present.3s", "past.neg.3s")).toEqual(["برمی-انگیزد", "برنینگیخت"]);
    expect(forms("خریدن", "xaridan").get("present.1s")).toEqual(["می-خرم"]);
    expect(forms("زنگ زدن", "zadan").read("past.1s")).toEqual([null]);
    expect(GRAMMAR.fa!.generate!("کتاب", { pos: "verb", reading: null, inflection: null })).toEqual([]);
  });

  it("wird von der eigenen Analyse wiedererkannt", () => {
    for (const [lemma, reading] of [["رفتن", "raftan"], ["گفتن", "goftan"], ["خریدن", "xaridan"], ["نوشتن", "neveštan"]] as const)
      for (const f of GRAMMAR.fa!.generate!(lemma, { pos: "verb", reading, inflection: null }).filter((x) => !x.form.includes(" ")))
        expect(GRAMMAR.fa!.analyze(f.form).map((a) => a.key), f.form).toContain(lemmaKey(lemma));
  });
});
