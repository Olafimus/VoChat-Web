import "@fontsource-variable/figtree";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/vazirmatn";
import "./index.css";
import { applyTheme } from "./lib/theme";
import { registerServiceWorker } from "./lib/pwa";
import { initFullscreen } from "./lib/fullscreen";
import { initViewport } from "./lib/viewport";
import { loadUiLang } from "./lib/i18n";

applyTheme();
initFullscreen();
initViewport();
void registerServiceWorker();

// Erst die Oberflächensprache, dann die App: Texte auf Modulebene werden beim Import übersetzt.
void loadUiLang()
  .then(() => import("./start"))
  .then(({ start }) => start());
