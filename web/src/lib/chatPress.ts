import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";

/** So lange gedrückt halten, bis die Details aufgehen. */
const HOLD_MS = 450;
/** Ab dieser Bewegung ist es Scrollen oder Markieren. */
const SLOP = 10;

/** Der Klick beim Loslassen darf weder ein Wort, Bild oder Link öffnen noch den gerade geöffneten Dialog treffen. */
function swallowNextClick() {
  const off = () => {
    window.removeEventListener("click", stop, true);
    window.removeEventListener("pointerdown", off, true);
    window.removeEventListener("pointerup", release, true);
    window.removeEventListener("pointercancel", release, true);
  };
  const stop = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
    off();
  };
  const release = () => setTimeout(off, 350);
  window.addEventListener("click", stop, true);
  window.addEventListener("pointerdown", off, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
}

/**
 * Gedrückt halten oder Rechtsklick (auch Menütaste) öffnet etwas. Kein `preventDefault` auf Berührungen: Der Verlauf scrollt
 * wie gewohnt, Bewegung oder Scrollen bricht ab.
 */
export function useLongPress(open: () => void) {
  const [pressing, setPressing] = useState(false);
  const press = useRef<{ timer: ReturnType<typeof setTimeout>; x: number; y: number } | null>(null);
  /** Wann zuletzt geöffnet: Android meldet zusätzlich `contextmenu`, das öffnet nicht noch einmal. */
  const opened = useRef(0);

  const cancel = useRef(() => {
    if (!press.current) return;
    clearTimeout(press.current.timer);
    press.current = null;
    window.removeEventListener("scroll", cancel.current, true);
    setPressing(false);
  });
  useEffect(() => cancel.current, []);

  const fire = () => {
    if (press.current) swallowNextClick();
    cancel.current();
    opened.current = Date.now();
    navigator.vibrate?.(10);
    open();
  };
  const latest = useRef(fire);
  latest.current = fire;

  return {
    pressing,
    handlers: {
      onPointerDown: (e: PointerEvent) => {
        cancel.current();
        opened.current = 0;
        if (e.button !== 0 || !e.isPrimary) return;
        press.current = { x: e.clientX, y: e.clientY, timer: setTimeout(() => latest.current(), HOLD_MS) };
        window.addEventListener("scroll", cancel.current, true);
        setPressing(true);
      },
      onPointerMove: (e: PointerEvent) => {
        const p = press.current;
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > SLOP) cancel.current();
      },
      onPointerUp: () => cancel.current(),
      onPointerCancel: () => cancel.current(),
      onPointerLeave: () => cancel.current(),
      onContextMenu: (e: MouseEvent) => {
        e.preventDefault();
        if (Date.now() - opened.current > 1000) fire();
      },
    },
  };
}
