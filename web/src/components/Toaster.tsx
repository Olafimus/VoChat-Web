import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { dismissToast, useToasts, type ToastItem } from "../lib/toast";
import { t } from "../lib/i18n";
import { Avatar } from "./Avatar";
import { IconClose } from "./icons";
import "./toaster.css";

const DURATION = 6000;

/** Einblendungen unten mittig, auch über Dialogen. Der Behälter steht immer, damit Screenreader Neues melden. */
export function Toaster() {
  const items = useToasts();
  return createPortal(
    <div className="toaster" role="status" aria-live="polite">
      {items.map((item) => (
        <Toast key={item.key} item={item} />
      ))}
    </div>,
    document.body,
  );
}

function Toast({ item }: { item: ToastItem }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const swiped = useRef(false);
  const left = useRef(item.duration ?? DURATION);
  const paused = hover || focus || !!drag;

  // Ersetzt (neue id): Dauer von vorn.
  useEffect(() => {
    left.current = item.duration ?? DURATION;
  }, [item.id, item.duration]);
  useEffect(() => {
    if (paused) return;
    const from = Date.now();
    const timer = setTimeout(() => dismissToast(item.key), left.current);
    return () => {
      clearTimeout(timer);
      left.current = Math.max(1000, left.current - (Date.now() - from));
    };
  }, [paused, item.id, item.key]);

  // Auf dem Handy nach unten oder zur Seite wegwischen.
  const down = (e: PointerEvent) => {
    swiped.current = false;
    if (e.pointerType === "touch") start.current = { x: e.clientX, y: e.clientY };
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    if (!start.current) return;
    const x = e.clientX - start.current.x;
    const y = Math.max(0, e.clientY - start.current.y);
    if (!swiped.current && Math.hypot(x, y) < 10) return;
    if (!swiped.current) e.currentTarget.setPointerCapture(e.pointerId);
    swiped.current = true;
    setDrag({ x, y });
  };
  const up = () => {
    start.current = null;
    if (drag && (Math.abs(drag.x) > 80 || drag.y > 30)) dismissToast(item.key);
    setDrag(null);
  };
  /** Nach dem Wischen löst das Loslassen keinen Klick aus. */
  const swallow = (e: MouseEvent) => {
    if (!swiped.current) return;
    swiped.current = false;
    e.preventDefault();
    e.stopPropagation();
  };

  const content = (
    <>
      {item.avatar && <Avatar name={item.avatar.name} url={item.avatar.url} size={40} />}
      <span className="toast-text">
        <b dir="auto">{item.title}</b>
        {item.body && <span className="toast-body" dir="auto">{item.body}</span>}
      </span>
    </>
  );
  return (
    <div
      className={`toast toast-${item.tone ?? "info"}`}
      style={drag ? { transform: `translate(${drag.x}px, ${drag.y}px)` } : undefined}
      onPointerEnter={(e) => e.pointerType !== "touch" && setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onClickCapture={swallow}
    >
      {item.to ? (
        <Link className="toast-main" to={item.to} draggable={false} onClick={() => dismissToast(item.key)}>{content}</Link>
      ) : (
        <button type="button" className="toast-main" onClick={() => dismissToast(item.key)}>{content}</button>
      )}
      <button type="button" className="toast-close" onClick={() => dismissToast(item.key)} aria-label={t("Schließen")}>
        <IconClose size={18} aria-hidden />
      </button>
    </div>
  );
}
