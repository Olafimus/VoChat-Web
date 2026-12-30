import { Fragment, type ReactNode } from "react";
import { isUiLang, LANGUAGES, setMessages, t, uiDir, type LangCode, type Messages, type UiLang } from "@vochat/shared";
import { ONBOARDED_KEY, prefs } from "./prefs";

export { localText, msg, num, t, tn, translateMessage, uiDir, uiLang, uiLocale } from "@vochat/shared";

const KEY = "vochat.uiLang";

/** Kataloge je Bereich; geladen wird nur die gewählte Sprache. */
const FILES = {
  en: import.meta.glob<{ default: Messages }>("../i18n/en/*.json"),
  fa: import.meta.glob<{ default: Messages }>("../i18n/fa/*.json"),
};

/** Gewählte Oberflächensprache, sonst die des Browsers (Unbekanntes: Englisch). */
export function preferredUiLang(): UiLang {
  const stored = prefs.get(KEY);
  if (isUiLang(stored)) return stored;
  // Bestehende Nutzer kennen die App auf Deutsch; nur neue bekommen die Sprache ihres Browsers.
  if (prefs.get(ONBOARDED_KEY)) return "de";
  const wanted = navigator.languages.map((l) => l.slice(0, 2).toLowerCase()).find(isUiLang);
  return wanted ?? "en";
}

/** Vor dem ersten Rendern aufrufen: Katalog laden, Sprache und Schreibrichtung am Dokument setzen. */
export async function loadUiLang(): Promise<void> {
  let lang = preferredUiLang();
  let messages: Messages = {};
  if (lang !== "de") {
    try {
      const parts = await Promise.all(Object.values(FILES[lang]).map((load) => load()));
      messages = Object.assign({}, ...parts.map((p) => p.default)) as Messages;
    } catch {
      // Katalog nicht erreichbar (offline vor dem ersten Laden): deutsch starten statt gar nicht
      lang = "de";
    }
  }
  setMessages(lang, messages);
  document.documentElement.lang = lang;
  document.documentElement.dir = uiDir();
}

/** Sprache umstellen: merken und neu laden, damit auch fest berechnete Texte stimmen. */
export function switchUiLang(lang: UiLang): void {
  prefs.set(KEY, lang);
  location.reload();
}

/** Name einer Sprache in der Oberflächensprache („Persisch“, „Persian“, „فارسی“). */
export const langName = (code: string): string => t(LANGUAGES[code as LangCode]?.name ?? code);

/** Übersetzung mit Elementen: `tx("Noch keine Wörter. Starte mit dem {link}.", { link: <Link …/> })`. */
export function tx(text: string, parts: Record<string, ReactNode>): ReactNode {
  return t(text)
    .split(/(\{\w+\})/)
    .map((piece, i) => {
      const name = /^\{(\w+)\}$/.exec(piece)?.[1];
      return <Fragment key={i}>{name && name in parts ? parts[name] : piece}</Fragment>;
    });
}
