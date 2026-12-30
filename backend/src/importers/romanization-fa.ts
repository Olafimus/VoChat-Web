/**
 * Persische Umschriften vereinheitlichen. Die Quellen mischen drei Systeme: Lernpfade (ā, š, č, j = dsch, y, v, q, ow),
 * Wiktionary (â, ġ, ou …) und die Legacy-Liste (ğ = dsch, j = y, w = v, ġ für ق und غ). Ziel ist überall die Schreibweise
 * der Lernpfade, damit dasselbe Wort auf Karte, in der Suche und im Wörterbuch gleich aussieht.
 *
 * Ob ein „j“ dsch oder y meint, entscheidet die persische Schreibung: ohne ج im Wort ist es ein y.
 */
const PLAIN: Record<string, string> = {
  â: "ā", æ: "a", ă: "a", ê: "e", ë: "e", ə: "e", ĭ: "i", ī: "i", î: "i", ô: "o", ö: "o", û: "u", ū: "u", ŭ: "u",
  ġ: "q", ḡ: "q", ğ: "j", ṭ: "t", ḍ: "z", ẓ: "z", ẕ: "z", ḏ: "z", ṣ: "s", ṯ: "s", ḥ: "h", ḫ: "x", ḇ: "b", ḃ: "b", ş: "š", ç: "č",
  "ʿ": "'", "ʾ": "'", "ʼ": "'", "ʻ": "'", "’": "'", "‘": "'", "`": "'",
};

/** `null`: keine brauchbare Umschrift (Platzhalter der Quelle). */
export function normalizeRomanizationFa(lemma: string, romanization: string): string | null {
  let r = romanization.normalize("NFC").trim();
  if (!r || /translit/i.test(r)) return null;
  // Varianten und Zusätze der Quellen: „mehrabān/mehr-bān“, „šak(k)“, „pād(e)šāh“, „/me“, „dobāre!“.
  r = r.replace(/^\/|\s*\/-?$/g, "").split(/\/|, | or /)[0].replace(/[()!?]/g, "").replace(/(?<=\p{L})\.(?=\p{L}{2})/gu, "").replace(/\.$/, "").trim();
  const jim = (lemma.match(/ج/g) ?? []).length;
  const letters = (r.match(/j/gi) ?? []).length;
  // Legacy-System: dort steht dsch als ğ, ein j ist dann immer y.
  if (/ğ/i.test(r) || letters > jim) {
    if (/ğ/i.test(r) || jim === 0) r = r.replace(/j/g, "y").replace(/J/g, "Y");
  }
  r = [...r].map((c) => PLAIN[c] ?? (PLAIN[c.toLowerCase()] ? PLAIN[c.toLowerCase()].toUpperCase() : c)).join("");
  const V = "aāeiou";
  // Lange Vokale der Quellen: ē und ō sind im heutigen Iranisch i und u, außer vor y bzw. w.
  r = r.replace(/ē(?=y)/g, "e").replace(/ē/g, "i").replace(/ō(?=[wu])/g, "o").replace(/ō/g, "u");
  // ou/au/aw vor Konsonant oder am Ende ist der Doppellaut ow; ei/ai entsprechend ey.
  r = r.replace(new RegExp(`(?:ou|au|aw|ov)(?![${V}wv])`, "g"), "ow").replace(new RegExp(`(?:ei|ai)(?![${V}y])`, "g"), "ey");
  // Jedes andere w ist ein v.
  r = r.replace(new RegExp(`(?<!o)w|w(?=[${V}w])`, "g"), "v").replace(/vw|wv/g, "vv");
  return r.replace(/^'+/, "").replace(/\s+/g, " ") || null;
}
