import type { FillArea, Gender, GenderRule, Kase } from "@vochat/shared";
import { t } from "../../lib/i18n";

/** Deutsches Wort innerhalb eines Satzes in der Oberflächensprache (Unicode-Isolat, links nach rechts). */
export const isolate = (text: string): string => `\u2066${text}\u2069`;

export const genderName = (g: Gender): string => (g === "m" ? t("maskulin") : g === "f" ? t("feminin") : t("neutral"));

export const kaseName = (k: Kase): string => (k === "nom" ? t("Nominativ") : k === "akk" ? t("Akkusativ") : k === "dat" ? t("Dativ") : t("Genitiv"));

export const areaName = (a: FillArea): string =>
  ({
    indef: t("ein, eine, einen …"),
    pronoun: t("einer, eine, eins"),
    kein: t("kein-"),
    possessive: t("mein-, dein-, sein-, ihr-"),
    definite: t("der, die, das in allen Fällen"),
    adjective: t("Adjektivendungen"),
    preposition: t("Präposition und Artikel"),
  })[a];

export function ruleText(rule: GenderRule): string {
  // Endung als eigene Schreibrichtung, damit der Strich in persischem Text vorn bleibt
  const params = { suffix: isolate(`-${rule.suffix}`), gender: genderName(rule.gender) };
  if (rule.suffix === "er") return t("Nomen auf {suffix} sind meistens {gender} (vor allem Personen und Geräte).", params);
  return rule.always ? t("Nomen auf {suffix} sind {gender}.", params) : t("Nomen auf {suffix} sind meistens {gender}.", params);
}
