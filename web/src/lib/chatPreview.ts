import { msg, t } from "./i18n";

/** Vorschautexte, die der Server selbst erzeugt; alles andere ist Text der Schreibenden. */
const SERVER_PREVIEWS = new Set<string>([msg("Nachricht gelöscht"), msg("📷 Bild"), msg("🎤 Sprachnachricht")]);
export const chatPreview = (text: string) => (SERVER_PREVIEWS.has(text) ? t(text) : text);
