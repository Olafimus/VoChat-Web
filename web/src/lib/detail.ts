import { useCallback, useEffect, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";

/* Detailseiten haben auf dem Handy keine untere Leiste, sondern oben einen Zurück-Pfeil. */

/** Seiten, die schon an der Adresse als Detail zu erkennen sind. */
export function isDetail(pathname: string, search: string): boolean {
  if (/^\/(lang|chat|notes|users)\/[^/]+\/?$/.test(pathname)) return true;
  if (/^\/grammar\/(trainer\/)?[^/]+\/?$/.test(pathname)) return true;
  if (pathname === "/usage/unknown") return true;
  const params = new URLSearchParams(search);
  if (pathname === "/learn") return params.has("list") || params.has("mode");
  if (pathname === "/collections") return params.has("open");
  if (pathname === "/community") return params.has("challenge");
  return false;
}

/** So viele eingehängte Komponenten melden gerade einen Detailzustand ohne eigene Adresse. */
let count = 0;
const listeners = new Set<() => void>();
const change = (by: number) => {
  count += by;
  listeners.forEach((fn) => fn());
};
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

/** Solange die Komponente eingehängt (und `active`) ist, gilt die Seite als Detailseite. */
export function useDetailView(active = true): void {
  useEffect(() => {
    if (!active) return;
    change(1);
    return () => change(-1);
  }, [active]);
}

export const useHasDetailView = (): boolean => useSyncExternalStore(subscribe, () => count > 0);

/** Zurück: innerhalb der App einen Schritt im Verlauf, beim direkten Einstieg zum Ziel `fallback`. */
export function useGoBack(fallback: string): () => void {
  const navigate = useNavigate();
  return useCallback(() => {
    // Position im Verlauf laut Router; 0 = hier eingestiegen, dann gäbe es in der App nichts davor.
    const at = (window.history.state as { idx?: number } | null)?.idx ?? 0;
    if (at > 0) navigate(-1);
    else navigate(fallback, { replace: true });
  }, [navigate, fallback]);
}
