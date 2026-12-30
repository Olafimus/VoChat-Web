/**
 * Oberflächensprache. Der deutsche Text ist zugleich der Schlüssel: `t("Lernblock starten")`.
 * Im Deutschen wird er unverändert gezeigt, für andere Sprachen kommt die Übersetzung aus dem geladenen Katalog
 * (`web/src/i18n/<sprache>/*.json`). Fehlt sie, erscheint der deutsche Text; fehlende Einträge meldet
 * `node scripts/check-i18n.mjs`.
 *
 * Der Katalog wird vor dem ersten Rendern gesetzt und danach nicht mehr gewechselt (die Web-App lädt beim Umstellen neu).
 */
export const UI_LANGS = ["de", "en", "fa"] as const;
export type UiLang = (typeof UI_LANGS)[number];
export const isUiLang = (value: unknown): value is UiLang => UI_LANGS.includes(value as UiLang);

/** Übersetzung; Mehrzahl-Texte (`tn`) stehen unter dem Mehrzahl-Schlüssel mit beiden Formen. */
export type UiMessage = string | { one: string; other: string };
export type Messages = Record<string, UiMessage>;
export type Params = Record<string, string | number>;

/** Inhaltstexte (Titel, Erklärungen) in mehreren Sprachen; Deutsch ist immer vorhanden. */
export type LocalText = { de: string; en?: string; fa?: string };

const LOCALES: Record<UiLang, string> = { de: "de-DE", en: "en-GB", fa: "fa-IR" };

let lang: UiLang = "de";
let messages: Messages = {};
let numbers = new Intl.NumberFormat(LOCALES.de, { maximumFractionDigits: 2 });

export function setMessages(next: UiLang, dict: Messages): void {
  lang = next;
  messages = dict;
  numbers = new Intl.NumberFormat(LOCALES[next], { maximumFractionDigits: 2 });
}

export const uiLang = (): UiLang => lang;
/** Gebietsschema für `Intl.*` und `toLocaleString` (Persisch: persische Ziffern und Kalender). */
export const uiLocale = (): string => LOCALES[lang];
export const uiDir = (): "ltr" | "rtl" => (lang === "fa" ? "rtl" : "ltr");
export const num = (n: number): string => numbers.format(n);

const fill = (text: string, params?: Params): string =>
  params ? text.replace(/\{(\w+)\}/g, (all, key: string) => (key in params ? (typeof params[key] === "number" ? num(params[key]) : String(params[key])) : all)) : text;

/** Übersetzt einen Text; `{name}` wird ersetzt, Zahlen in der Schreibweise der Sprache. */
export function t(text: string, params?: Params): string {
  const found = messages[text];
  return fill(typeof found === "object" ? found.other : (found ?? text), params);
}

/** Einzahl/Mehrzahl: `tn(3, "{n} Wort", "{n} Wörter")`. `{n}` ist immer die Anzahl. */
export function tn(n: number, one: string, other: string, params?: Params): string {
  const found = messages[other];
  const pair = typeof found === "object" ? found : found ? { one: found, other: found } : { one, other };
  return fill(n === 1 ? pair.one : pair.other, { n, ...params });
}

/** Text in der Oberflächensprache, sonst Englisch, sonst Deutsch. */
export function localText(text: LocalText | string, to: string = lang): string {
  if (typeof text === "string") return text;
  if (to === "de") return text.de;
  return (to === "fa" ? text.fa : undefined) ?? text.en ?? text.de;
}

let patterns: { regex: RegExp; keys: string[]; key: string }[] | null = null;
let patternsOf: Messages | null = null;

/** Fertige deutsche Meldung (z. B. vom Server) übersetzen – auch, wenn schon Werte eingesetzt sind. */
export function translateMessage(text: string): string {
  if (lang === "de") return text;
  if (text in messages) return t(text);
  if (patternsOf !== messages) {
    patternsOf = messages;
    patterns = Object.keys(messages)
      .filter((key) => /\{\w+\}/.test(key) && key.replace(/\{\w+\}/g, "").trim().length >= 6)
      .map((key) => {
        const keys: string[] = [];
        const source = key.split(/(\{\w+\})/).map((part) => {
          const name = /^\{(\w+)\}$/.exec(part);
          if (!name) return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          keys.push(name[1]!);
          return "(.+?)";
        });
        return { regex: new RegExp(`^${source.join("")}$`, "s"), keys, key };
      });
  }
  for (const p of patterns ?? []) {
    const hit = p.regex.exec(text);
    if (hit) return t(p.key, Object.fromEntries(p.keys.map((k, i) => [k, hit[i + 1]!])));
  }
  return text;
}

/** Markiert einen Text, der erst bei der Anzeige mit `t()` übersetzt wird (Konstanten auf Modulebene, Server-Texte). */
export const msg = <T extends string>(text: T): T => text;
