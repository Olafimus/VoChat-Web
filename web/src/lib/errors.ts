import { ApiError } from "../api/client";
import { msg, t } from "./i18n";

const LOGIN_EXPIRED = msg("Anmeldung abgelaufen – bitte neu anmelden");
const TOO_MANY = msg("Zu viele Versuche – bitte warte ein paar Minuten.");
const NOT_FOUND = msg("Nicht gefunden – vielleicht wurde es inzwischen gelöscht.");
const FORBIDDEN = msg("Dafür fehlt dir die Berechtigung.");
const INVALID = msg("Das hat nicht geklappt. Bitte prüfe deine Eingaben.");
const TOO_LARGE = msg("Die Datei ist zu groß.");
const TOO_LONG = msg("Der Text ist zu lang.");
const SPEECH_OFF = msg("Die erzeugte Aussprache ist auf diesem Server abgeschaltet.");
const MAIL_OFF = msg("Auf diesem Server ist kein E-Mail-Versand eingerichtet.");

/** Fehlercodes des Servers (backend/src, `error:` bzw. `fail()`) → Meldung für die Oberfläche. */
const MESSAGES: Record<string, string> = {
  offline: msg("Keine Verbindung zum Server."),
  internal: msg("Fehler auf dem Server. Bitte versuch es später nochmal."),
  unauthorized: LOGIN_EXPIRED,
  forbidden: FORBIDDEN,
  "not found": NOT_FOUND,
  "target not found": NOT_FOUND,
  "user not found": msg("Diesen Nutzer gibt es nicht."),
  "sense not found": NOT_FOUND,
  "recording not found": NOT_FOUND,
  "invalid input": INVALID,
  "invalid id": INVALID,
  "invalid body": INVALID,
  "invalid payload": INVALID,
  "invalid action": INVALID,
  "invalid target": INVALID,
  "invalid message": INVALID,
  "invalid title": msg("Bitte gib einen gültigen Titel ein."),
  "invalid emoji": msg("Dieses Emoji geht nicht."),
  "payload too large": TOO_LARGE,
  "file too large": TOO_LARGE,
  "file too small": msg("Die Datei ist leer oder beschädigt."),
  "unsupported format": msg("Dieses Dateiformat wird nicht unterstützt."),
  "kind must be image or voice": msg("Dieses Dateiformat wird nicht unterstützt."),
  "email already registered": msg("Diese E-Mail ist bereits registriert."),
  "invalid credentials": msg("E-Mail oder Passwort falsch."),
  "account disabled": msg("Dieses Konto ist gesperrt."),
  "wrong password": msg("Falsches Passwort."),
  "too many attempts, try later": TOO_MANY,
  "too many requests": TOO_MANY,
  "slow down": msg("Nicht so schnell – bitte warte einen Moment."),
  "invalid or expired token": msg("Der Link ist ungültig oder abgelaufen. Fordere bitte einen neuen an."),
  "link expired or invalid": msg("Der Link ist ungültig oder abgelaufen."),
  "mail not configured": MAIL_OFF,
  "mail disabled": MAIL_OFF,
  "mail failed": msg("Die E-Mail konnte nicht gesendet werden."),
  "image too large or empty": msg("Das Bild ist zu groß (max. 2 MB)."),
  "unsupported image type (png, jpeg, webp)": msg("Nur PNG, JPEG oder WebP."),
  "media storage not configured": msg("Auf diesem Server ist noch kein Medienspeicher eingerichtet."),
  "recordings are not enabled on this server": msg("Aufnahmen sind auf diesem Server nicht aktiviert."),
  "recording too large": msg("Die Aufnahme ist zu groß."),
  "recording too short": msg("Die Aufnahme ist zu kurz."),
  "recording too long": msg("Die Aufnahme ist zu lang."),
  "voice message too long": msg("Die Aufnahme ist zu lang."),
  "unsupported audio format": msg("Dieses Audioformat wird nicht unterstützt."),
  "daily limit reached": msg("Das Tageslimit ist erreicht. Morgen geht es weiter."),
  "lang and text required": INVALID,
  "lang and 1-100 texts required": INVALID,
  "nothing to say": msg("Hier gibt es nichts vorzulesen."),
  "speech synthesis disabled": SPEECH_OFF,
  "a duel needs exactly one friend": msg("Ein Duell braucht genau einen Freund."),
  "only friends can be invited": msg("Nur Freunde können eingeladen werden."),
  "no items in this language": msg("In dieser Sprache gibt es dafür keine Wörter."),
  "cannot chat with yourself": msg("Mit dir selbst kannst du nicht chatten."),
  "only friends can chat": msg("Chatten geht nur mit Freunden."),
  "1–30 members": msg("Eine Gruppe braucht 1 bis 30 Mitglieder."),
  "only friends can be added": msg("Nur Freunde können hinzugefügt werden."),
  "empty message": msg("Die Nachricht ist leer."),
  "message too long": TOO_LONG,
  "too long": TOO_LONG,
  "only text can be edited": msg("Nur Textnachrichten lassen sich bearbeiten."),
  "too late to edit": msg("Zum Bearbeiten ist es zu spät."),
  "too many reactions": msg("Zu viele Reaktionen auf diese Nachricht."),
  "cannot correct your own message": msg("Eigene Nachrichten kannst du nicht korrigieren."),
  "only text can be corrected": msg("Nur Textnachrichten lassen sich korrigieren."),
  "no change": msg("Es wurde nichts geändert."),
  "too many comments": msg("Zu viele Kommentare. Bitte warte etwas."),
  "parent not in this thread": INVALID,
  "own comment": msg("Deinen eigenen Kommentar kannst du nicht bewerten."),
  "too many pending contributions": msg("Du hast schon sehr viele offene Vorschläge."),
  "own contribution": msg("Du kannst deinen eigenen Beitrag nicht bewerten."),
  "already decided": msg("Darüber wurde schon entschieden."),
  "only verified contributions can be revoked": msg("Nur bestätigte Beiträge lassen sich zurückziehen."),
  "expert needs a language": msg("Eine Expertenrolle braucht eine Sprache."),
  "cannot remove the last admin": msg("Der letzte Admin kann nicht entfernt werden."),
  "cannot disable yourself": msg("Dich selbst kannst du nicht sperren."),
  "cannot delete yourself": msg("Dich selbst kannst du hier nicht löschen."),
  "cannot follow yourself": msg("Dir selbst kannst du nicht folgen."),
  "cannot befriend yourself": msg("Du kannst dir selbst keine Freundschaftsanfrage schicken."),
  "a seed job is already running": msg("Es läuft bereits ein Import."),
  "task unavailable": msg("Diese Aufgabe ist gerade nicht verfügbar."),
  "version outdated": msg("Die Daten haben sich geändert. Bitte lade die Seite neu."),
};

/** Falls der Server (oder ein Proxy davor) keinen bekannten Code liefert. */
const BY_STATUS: Record<number, string> = {
  0: MESSAGES.offline!,
  401: LOGIN_EXPIRED,
  403: FORBIDDEN,
  404: NOT_FOUND,
  413: TOO_LARGE,
  429: TOO_MANY,
};

/** Verständliche Meldung zu einem Fehler, in der Oberflächensprache. */
export function errorText(e: unknown): string {
  const found = e instanceof ApiError ? (e.status === 0 ? MESSAGES.offline : (MESSAGES[e.message] ?? BY_STATUS[e.status])) : undefined;
  return t(found ?? "Das hat nicht geklappt.");
}
