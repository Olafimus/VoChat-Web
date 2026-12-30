/** Faustregeln zum Genus deutscher Nomen nach der Endung. */
export type Gender = "m" | "f" | "n";

export interface GenderRule {
  suffix: string;
  gender: Gender;
  /** true = gilt fast ausnahmslos („sind“), sonst „sind meistens“. */
  always: boolean;
}

const rule = (suffix: string, gender: Gender, always = false): GenderRule => ({ suffix, gender, always });

/** Reihenfolge zählt: längere und genauere Endungen zuerst. */
const RULES: GenderRule[] = [
  rule("schaft", "f", true),
  rule("ismus", "m", true),
  rule("chen", "n", true),
  rule("lein", "n", true),
  rule("heit", "f", true),
  rule("keit", "f", true),
  rule("tion", "f", true),
  rule("sion", "f", true),
  rule("ling", "m", true),
  rule("ung", "f"),
  rule("tät", "f", true),
  rule("ment", "n"),
  rule("enz", "f"),
  rule("anz", "f"),
  rule("ik", "f"),
  rule("ur", "f"),
  rule("ei", "f"),
  rule("ie", "f"),
  rule("um", "n"),
  rule("or", "m"),
  rule("ig", "m"),
  rule("ist", "m"),
  rule("ant", "m"),
  rule("er", "m"),
  rule("e", "f"),
];

/**
 * Passende Faustregel – nur, wenn sie das Genus dieses Wortes richtig vorhersagt (Ausnahmen wie
 * „der Kuchen“, „der Baum“ oder „das Fenster“ bekommen keine Regel).
 */
export function genderRule(lemma: string, gender: string): GenderRule | null {
  const word = lemma.toLowerCase();
  // Die Endung braucht einen Stamm davor („Ei“, „Tier“ und „Chor“ sind keine Ableitungen).
  const found = RULES.find((r) => word.endsWith(r.suffix) && word.length >= r.suffix.length + (r.suffix.length < 3 ? 3 : 2));
  return found && found.gender === gender ? found : null;
}
