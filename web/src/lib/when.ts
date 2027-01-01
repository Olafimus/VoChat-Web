import { t, uiLocale } from "./i18n";

const startOf = (at: number) => new Date(at).setHours(0, 0, 0, 0);

/** „heute“, „gestern“, sonst Wochentag und Datum. */
export function dayName(at: number, long = false): string {
  const days = Math.round((startOf(Date.now()) - startOf(at)) / 86_400_000);
  if (days === 0) return t("Heute");
  if (days === 1) return t("Gestern");
  const d = new Date(at);
  const year = d.getFullYear() === new Date().getFullYear() ? undefined : "numeric";
  return d.toLocaleDateString(uiLocale(), long ? { weekday: "long", day: "numeric", month: "long", year } : { day: "numeric", month: "short", year });
}

export const clock = (at: number) => new Date(at).toLocaleTimeString(uiLocale(), { hour: "2-digit", minute: "2-digit" });
