import { msg } from "@vochat/shared";
import { prefs } from "./prefs";

export type Theme = "system" | "light" | "dark";
const KEY = "vochat.theme";
const ACCENT_KEY = "vochat.accent";
const SECONDARY_KEY = "vochat.accent2";

export const getTheme = (): Theme => {
  const v = prefs.get(KEY);
  return v === "light" || v === "dark" ? v : "system";
};

/** Setzt das Farbschema auf dem Dokument. "system" folgt den Betriebssystem-Einstellungen. */
export function applyTheme(theme: Theme = getTheme()): void {
  if (theme === "system") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", theme);
  applyAccent();
}

export function setTheme(theme: Theme): void {
  prefs.set(KEY, theme === "system" ? null : theme);
  applyTheme(theme);
}

/* ---------- Farbthema (Hauptfarbe) ---------- */

/** Vorgefertigte Hauptfarben. Die erste ist der Standard (ohne gespeicherten Wert). */
export const ACCENT_PRESETS = [
  { name: msg("Violett"), color: "#5b3df5" },
  { name: msg("Ozean"), color: "#1d6fe0" },
  { name: msg("Petrol"), color: "#0f8a8a" },
  { name: msg("Smaragd"), color: "#16924f" },
  { name: msg("Bernstein"), color: "#d4790b" },
  { name: msg("Koralle"), color: "#e5484d" },
  { name: msg("Rose"), color: "#d6338a" },
  { name: msg("Graphit"), color: "#5c5f66" },
] as const;

export const DEFAULT_ACCENT = ACCENT_PRESETS[0].color;

export const getAccent = (): string => {
  const v = prefs.get(ACCENT_KEY);
  return v && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : DEFAULT_ACCENT;
};

export function setAccent(color: string): void {
  prefs.set(ACCENT_KEY, color.toLowerCase() === DEFAULT_ACCENT ? null : color.toLowerCase());
  applyAccent(color);
}

/** Zweitfarbe (Koralle im Standard); null = automatisch aus der Hauptfarbe abgeleitet. */
export const getSecondary = (): string | null => {
  const v = prefs.get(SECONDARY_KEY);
  return v && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : null;
};

export function setSecondary(color: string | null): void {
  prefs.set(SECONDARY_KEY, color?.toLowerCase() ?? null);
  applyAccent();
}

/**
 * Überträgt die Hauptfarbe auf die CSS-Variablen: --h (Farbton in OKLCH) und --cs (Sättigungsfaktor).
 * Alle übrigen Farben leiten sich in index.css daraus ab; Helligkeiten bleiben fest.
 */
export function applyAccent(color: string = getAccent()): void {
  const root = document.documentElement;
  if (color.toLowerCase() === DEFAULT_ACCENT) {
    root.style.removeProperty("--h");
    root.style.removeProperty("--cs");
  } else {
    const { c, h } = toOklch(color);
    // +5: im Standard liegt die Akzentfarbe 5° unter dem Grundton (siehe index.css).
    root.style.setProperty("--h", (h + 5).toFixed(1));
    // Volle Sättigung ab Chroma 0,18; graue Farben ergeben ein fast neutrales Thema.
    root.style.setProperty("--cs", Math.min(1, c / 0.18).toFixed(2));
  }
  // Eigene Zweitfarbe: nur ihr Farbton zählt (--h2), Helligkeit und Sättigung bleiben wie bei der Koralle.
  const secondary = getSecondary();
  if (secondary) root.style.setProperty("--h2", toOklch(secondary).h.toFixed(1));
  else root.style.removeProperty("--h2");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", color);
}

/** sRGB-Hex → OKLCH (Helligkeit 0–1, Chroma, Farbton in Grad). */
export function toOklch(hex: string): { l: number; c: number; h: number } {
  const lin = (i: number) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  };
  const [r, g, b] = [lin(0), lin(1), lin(2)];
  const l_ = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m_ = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s_ = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const l = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  const h = (Math.atan2(bb, a) * 180) / Math.PI;
  return { l, c: Math.hypot(a, bb), h: h < 0 ? h + 360 : h };
}
