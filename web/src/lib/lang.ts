import { useSyncExternalStore } from "react";
import { isLangCode, type LangCode } from "@vochat/shared";
import { useSession } from "../session";
import { prefs } from "./prefs";

/** Sprachen mit Grammatik-Lektionen. */
export const GRAMMAR_LESSONS: LangCode[] = ["de", "ja", "fa"];

const KEY = "vochat.activeLang";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};
const read = () => prefs.get(KEY);

/** Setzt die aktive Lernsprache für alle Komponenten (z. B. vor einem Link auf /paths). */
export function setActiveLang(lang: LangCode): void {
  prefs.set(KEY, lang);
  listeners.forEach((fn) => fn());
}

/** Aktive Lernsprache (geräteweit gemerkt, in allen Komponenten synchron). Fällt auf die erste Lernsprache zurück. */
export function useActiveLang(): [LangCode, (lang: LangCode) => void, LangCode[]] {
  const { user } = useSession();
  const learning = user.learnLangs.map((l) => l.lang);
  const stored = useSyncExternalStore(subscribe, read, read);
  const lang = stored && isLangCode(stored) && learning.includes(stored) ? stored : (learning[0] ?? "es");
  return [lang, setActiveLang, learning];
}
