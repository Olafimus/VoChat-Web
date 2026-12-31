import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

/** Kennung dieses Builds: Commit (im Docker-Build als APP_COMMIT übergeben, sonst aus git) und Zeitpunkt. */
const commit = () => {
  if (process.env.APP_COMMIT) return process.env.APP_COMMIT;
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch {
    return "";
  }
};
const BUILD = { commit: commit(), builtAt: new Date().toISOString() };

/** Dieselben Sicherheits-Header wie nginx (security-headers.conf) – damit `vite preview` die CSP mittestet. */
const securityHeaders = Object.fromEntries(
  [...readFileSync(new URL("./security-headers.conf", import.meta.url), "utf8").matchAll(/^add_header ([\w-]+) "([^"]+)"/gm)].map((m) => [m[1], m[2]]),
);

// Entwicklung: /api wird ans Backend (Port 41787) weitergeleitet.
export default defineConfig({
  define: { __APP_BUILD__: JSON.stringify(BUILD) },
  plugins: [
    react(),
    // Damit die laufende App vergleichen kann, ob auf dem Server schon eine neuere Version liegt.
    {
      name: "version-json",
      apply: "build",
      generateBundle() {
        this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify(BUILD) });
      },
    },
    // Installierbare Web-App: Manifest + Service Worker (App-Shell offline, Updates auf Nachfrage).
    VitePWA({
      registerType: "prompt",
      injectRegister: false,
      includeAssets: ["logo.svg", "icons/apple-touch-icon.png"],
      manifest: {
        name: "VoChat – Vokabeln lernen",
        short_name: "VoChat",
        description: "Vokabeln lernen mit Chat, Wörterbuch, Foto-Scan und Freunden – funktioniert auch offline.",
        lang: "de",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "any",
        background_color: "#f8f6f2",
        // Android färbt damit die Systemleiste unten; sie kennt das gewählte Farbthema nicht, deshalb neutral statt Violett.
        theme_color: "#14121a",
        categories: ["education", "productivity"],
        icons: [
          { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
          { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
          { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
        shortcuts: [
          { name: "Lernen", short_name: "Lernen", url: "/learn", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
          { name: "Chats", short_name: "Chats", url: "/chat", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
          { name: "Foto scannen", short_name: "Scan", url: "/scan", icons: [{ src: "/icons/icon-192.png", sizes: "192x192" }] },
        ],
      },
      workbox: {
        // Persische Zeichendaten sind klein und kommen mit der App: immer derselbe Stand wie der Code, auch offline.
        globPatterns: ["**/*.{js,css,html,svg,png,woff2}", "glyphs/fa/**/*.json"],
        // Texterkennung (groß) nicht vorab laden, sondern beim ersten Scan zwischenspeichern
        globIgnores: ["tesseract/**", "push-sw.js"],
        // Mitteilungen (Web Push): eigener Teil, den der erzeugte Service Worker mitlädt
        importScripts: ["/push-sw.js"],
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/api\//],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.startsWith("/tesseract/"),
            handler: "CacheFirst",
            options: { cacheName: "ocr", expiration: { maxEntries: 30 } },
          },
          {
            // Zeichendaten (Kana/Kanji, Strichpfade) – blockweise beim ersten Öffnen laden, danach offline.
            // Erst fragen, dann Zwischenspeicher: sonst zeigt die App nach einem Update noch einmal die alten Daten.
            urlPattern: ({ url }) => url.pathname.startsWith("/glyphs/"),
            handler: "NetworkFirst",
            options: { cacheName: "glyphs", networkTimeoutSeconds: 4, expiration: { maxEntries: 60 } },
          },
          {
            // Grammatik-Lektionen und Nomenliste – beim Öffnen der Grammatik geladen, danach offline
            urlPattern: ({ url }) => url.pathname.startsWith("/grammar/") && url.pathname.endsWith(".json"),
            handler: "NetworkFirst",
            options: { cacheName: "grammar", networkTimeoutSeconds: 4, expiration: { maxEntries: 40 } },
          },
          {
            // Bilder und Sprachnachrichten aus Chats: einmal gesehen oder gehört, danach vom Gerät. Der signierte Link bleibt gleich.
            urlPattern: ({ url, sameOrigin }) => sameOrigin && url.pathname.startsWith("/api/media/chat/"),
            handler: "CacheFirst",
            options: { cacheName: "chat-media", expiration: { maxEntries: 1000, purgeOnQuotaError: true }, cacheableResponse: { statuses: [200] } },
          },
          {
            // Öffentliche Aussprache-Aufnahmen (Wikimedia) – einmal geladen, offline abspielbar
            urlPattern: ({ url }) => url.hostname === "upload.wikimedia.org",
            handler: "CacheFirst",
            options: { cacheName: "audio-commons", expiration: { maxEntries: 500, maxAgeSeconds: 60 * 60 * 24 * 90 }, cacheableResponse: { statuses: [0, 200] } },
          },
        ],
      },
      devOptions: { enabled: false },
    }),
  ],
  // Ungewöhnliche feste Ports, damit sich parallel laufende Projekte nicht in die Quere kommen.
  preview: { port: 41740, strictPort: true, headers: securityHeaders },
  server: {
    port: 41730,
    strictPort: true,
    // Zugriff vom Handy über Tailscale (`tailscale serve --bg 41730`, leitet an 127.0.0.1 weiter)
    host: "127.0.0.1",
    allowedHosts: [".ts.net"],
    proxy: {
      "/api": {
        target: process.env.VITE_BACKEND_URL ?? "http://localhost:41787",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
      },
    },
  },
});
