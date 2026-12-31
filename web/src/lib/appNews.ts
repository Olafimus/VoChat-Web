import { useState, useSyncExternalStore } from "react";
import { RELEASE_NEWS, type LangCode } from "@vochat/shared";
import { localText, t } from "./i18n";
import { prefs } from "./prefs";

/** Neue Funktionen und Inhalte der App. Neue Einträge kommen in `RELEASE_NEWS` (@vochat/shared), damit sie auch als Push-Mitteilung gehen. */
export interface AppNews {
  id: string;
  text: string;
  to: string;
  /** Nur für diese Lernsprachen (fehlt = für alle). */
  langs?: LangCode[];
  lang?: LangCode;
}

const ITEMS: AppNews[] = [
  ...RELEASE_NEWS.map((n) => ({ ...n, text: localText(n.text) })),
  { id: "2026-12-favorites", text: t("Neu: Wichtige oder schwierige Wörter mit dem Stern als Favorit merken, sie kommen dann öfter dran"), to: "/vocab?fav=1" },
  { id: "2026-12-navigation", text: t("Neu: Lernpfad in der Leiste unten, Suche und Glocke im Kopf – im Profil unter „Navigation“ frei einstellbar"), to: "/profile#navigation" },
  { id: "2026-12-word-search", text: t("Neu: Die Lupe findet jedes Wort sofort, zuerst in deinem Wortschatz, dann im Wörterbuch"), to: "/vocab" },
  { id: "2026-12-messages", text: t("Neu: Schreib auch Leuten, mit denen du nicht befreundet bist (im Profil abschaltbar)"), to: "/community" },
  { id: "2026-12-fullscreen", text: t("Neu: Vollbild, einschaltbar im Profil unter „Darstellung“ und auf dem Handy im Menü „Mehr“"), to: "/profile" },
  { id: "2026-12-lang-page", text: t("Neu: eine eigene Seite für jede Sprache mit nächsten Schritten, Stand und Zielen"), to: "/lang" },
  { id: "2026-12-word-groups", text: t("Neu: Die Statistik zeigt jetzt alle Wörter, auch neue und solche im Aufbau"), to: "/stats" },
  { id: "2026-12-tap-words", text: t("Neu: Wörter in Beispielsätzen antippen, übersetzen und gleich kennenlernen"), to: "/learn?mode=intro" },
  { id: "2026-12-ja-romaji", text: t("Neu: Japanisch mit Furigana über den Kanji und in Romaji, auch zum Eintippen (abschaltbar beim Lernen und im Profil)"), to: "/learn", langs: ["ja"], lang: "ja" },
  { id: "2026-12-ja-start", text: t("Neu: sanfter Einstieg in Japanisch – erste Wörter, Hiragana, Katakana, dann die ersten Kanji"), to: "/paths", langs: ["ja"], lang: "ja" },
  { id: "2026-12-fa-examples", text: t("Neu: zu jedem Wort im persischen Lernpfad ein einfacher und ein längerer Beispielsatz"), to: "/learn?mode=intro", langs: ["fa"], lang: "fa" },
  { id: "2026-12-draw-words", text: t("Neu: ganze Wörter malen statt tippen (beim Lernen unter „Antwort“)"), to: "/learn", langs: ["fa", "ja"] },
  { id: "2026-12-fa-forms", text: t("Neu: verbundene persische Buchstaben auch selbst schreiben"), to: "/glyphs?script=farsi_forms", langs: ["fa"], lang: "fa" },
  { id: "2026-12-fa-alphabet", text: t("Neu: das persische Alphabet kennenlernen, lesen und selbst schreiben"), to: "/glyphs?script=farsi", langs: ["fa"], lang: "fa" },
  { id: "2026-12-themes", text: t("Neu: über 100 Themen-Sammlungen, z. B. Haushalt, Reisen und Hobbys"), to: "/collections" },
  { id: "2026-12-grammar", text: t("Neu: Grammatik-Lektionen mit Übungen"), to: "/grammar", langs: ["de", "fa", "ja"] },
  { id: "2026-12-articles", text: t("Neu: Artikel-Trainer für der, die und das"), to: "/grammar", langs: ["de"], lang: "de" },
  { id: "2026-12-de-path", text: t("Neu: Lernpfad Deutsch von A1 bis C2"), to: "/paths", langs: ["de"], lang: "de" },
  { id: "2026-12-ja-path", text: t("Neu: Lernpfad Japanisch von N5 bis N1"), to: "/paths", langs: ["ja"], lang: "ja" },
  { id: "2026-12-intro", text: t("Neu: neue Wörter erst kennenlernen, dann abfragen"), to: "/learn?mode=intro" },
  { id: "2026-12-ui-lang", text: t("Neu: VoChat auf Deutsch, Englisch und Persisch"), to: "/profile" },
];

const KEY = "vochat.appNews";
const READ_KEY = "vochat.appNewsRead";
const KEEP_MS = 30 * 86_400_000;

/** Gelesene Meldungen. Beim ersten Start gilt alles bisherige als gelesen: Für neue Nutzer ist nichts davon „neu“. */
let read: ReadonlySet<string> = (() => {
  try {
    const stored = prefs.get(READ_KEY);
    if (stored) return new Set(JSON.parse(stored) as string[]);
  } catch {
    // beschädigt: neu anlegen
  }
  const known = prefs.get(KEY) ? Object.keys(firstSeen()) : ITEMS.map((n) => n.id);
  prefs.set(READ_KEY, JSON.stringify(known));
  return new Set(known);
})();
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Alle Meldungen gelten als gelesen. */
export function markAppNewsRead(): void {
  if (ITEMS.every((n) => read.has(n.id))) return;
  read = new Set(ITEMS.map((n) => n.id));
  prefs.set(READ_KEY, JSON.stringify([...read]));
  listeners.forEach((fn) => fn());
}

function firstSeen(): Record<string, number> {
  try {
    return JSON.parse(prefs.get(KEY) ?? "{}") as Record<string, number>;
  } catch {
    return {};
  }
}

/**
 * Meldungen für die Lernsprachen des Nutzers. „Neu“ zählt ab dem Moment, in dem dieses Gerät die Meldung zum ersten Mal zeigt
 * (also nach dem Update), und bleibt markiert, bis die Liste angesehen wurde; nach 30 Tagen verschwindet sie.
 */
export function useAppNews(langs: LangCode[]): (AppNews & { at: number; unread: boolean })[] {
  const [before] = useState(firstSeen);
  const done = useSyncExternalStore(subscribe, () => read);
  const [now] = useState(Date.now);
  const mine = ITEMS.filter((n) => !n.langs || n.langs.some((l) => langs.includes(l)));
  if (mine.some((n) => !(n.id in before))) {
    const known = firstSeen();
    const next = { ...Object.fromEntries(mine.map((n) => [n.id, now])), ...known };
    if (Object.keys(next).length !== Object.keys(known).length) prefs.set(KEY, JSON.stringify(next));
  }
  return mine.map((n) => ({ ...n, at: before[n.id] ?? now, unread: !done.has(n.id) })).filter((n) => now - n.at < KEEP_MS);
}
