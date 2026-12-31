/* Mitteilungen (Web Push). Wird vom erzeugten Service Worker mit importScripts geladen. */
self.addEventListener("push", (event) => {
  let m = {};
  try {
    m = event.data.json();
  } catch {
    // ohne lesbaren Inhalt trotzdem etwas zeigen, sonst entzieht der Browser die Erlaubnis
  }
  const url = typeof m.url === "string" && m.url.startsWith("/") && !m.url.startsWith("//") ? m.url : "/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      // Dieser Chat ist gerade offen und sichtbar: Die Nachricht steht schon da. WebKit verlangt trotzdem eine Mitteilung.
      const seen = url.startsWith("/chat/") && windows.some((w) => w.focused && w.visibilityState === "visible" && new URL(w.url).pathname === url);
      const webkit = /AppleWebKit/.test(self.navigator.userAgent) && !/Chrom(e|ium)\//.test(self.navigator.userAgent);
      if (seen && !webkit) return;
      await self.registration.showNotification(m.title || "VoChat", {
        body: m.body || "",
        tag: m.tag || undefined,
        renotify: !!m.tag && !seen,
        silent: seen,
        lang: m.lang,
        dir: m.dir || "auto",
        icon: "/icons/icon-192.png",
        badge: "/icons/badge-96.png",
        data: { url },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = event.notification.data?.url || "/";
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const open = windows.find((w) => w.focused) || windows[0];
      if (!open) return self.clients.openWindow(url);
      // Kein Neuladen: Die laufende App wechselt selbst die Seite.
      open.postMessage({ type: "open", url });
      await open.focus().catch(() => undefined);
    })(),
  );
});
