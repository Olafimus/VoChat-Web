/**
 * Sichtbarer Bereich bei offener Bildschirmtastatur: schreibt Höhe (`--app-h`) und Versatz (`--app-top`) aus dem
 * `visualViewport` ans Dokument und setzt `kb-open`, solange die Tastatur Platz wegnimmt.
 */

/** So viel kleiner als sonst muss die Höhe sein, damit es die Tastatur ist (nicht die Adressleiste). */
const KEYBOARD_MIN = 120;

const NO_TEXT = new Set(["button", "checkbox", "color", "file", "image", "radio", "range", "reset", "submit"]);

function typing(): boolean {
  const el = document.activeElement;
  if (el instanceof HTMLTextAreaElement) return true;
  if (el instanceof HTMLInputElement) return !NO_TEXT.has(el.type);
  return el instanceof HTMLElement && el.isContentEditable;
}

export function initViewport(): void {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  /** Größte Höhe je Fensterbreite, also je Ausrichtung; die Tastatur ändert die Breite nicht. */
  const largest = new Map<number, number>();
  let frame = 0;
  const apply = () => {
    frame = 0;
    // Mit zwei Fingern vergrößert: Der Ausschnitt sagt nichts über die Tastatur.
    if (vv.scale > 1.01) return;
    const height = Math.round(vv.height);
    const width = window.innerWidth;
    const max = Math.max(largest.get(width) ?? 0, height);
    largest.set(width, max);
    root.style.setProperty("--app-h", `${height}px`);
    root.style.setProperty("--app-top", `${Math.round(vv.offsetTop)}px`);
    root.classList.toggle("kb-open", typing() && max - height > KEYBOARD_MIN);
  };
  const schedule = () => {
    frame ||= requestAnimationFrame(apply);
  };
  vv.addEventListener("resize", schedule);
  vv.addEventListener("scroll", schedule);
  document.addEventListener("focusin", schedule);
  document.addEventListener("focusout", schedule);
  apply();
}
