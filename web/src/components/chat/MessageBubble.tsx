import { memo, useMemo, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { langSegments, type LangCode } from "@vochat/shared";
import { apiUrl } from "../../api/client";
import type { LocalMessage } from "../../lib/chatStore";
import { messageLang } from "../../lib/chatLang";
import { useLongPress } from "../../lib/chatPress";
import type { WordClass } from "../../lib/chatWords";
import { num, t, uiLocale } from "../../lib/i18n";
import { isEmojiOnly, linkify } from "../../lib/linkify";
import { DiffText } from "../DiffText";
import { TapWords } from "../TapWords";
import { VoicePlayer } from "./VoicePlayer";
import { IconAlert, IconCheck, IconCheckCheck, IconClock, IconEdit } from "../icons";

export interface BubbleActions {
  /** Detailfenster mit allen Aktionen (gedrückt halten, Rechtsklick, Eingabetaste). */
  details(m: LocalMessage): void;
  reply(m: LocalMessage): void;
  react(m: LocalMessage, emoji: string): void;
  edit(m: LocalMessage): void;
  remove(m: LocalMessage): void;
  correct(m: LocalMessage): void;
  learn(m: LocalMessage): void;
  /** Korrektur in die eigene Nachricht übernehmen. */
  accept(m: LocalMessage): void;
  /** Sprache der eigenen Nachricht setzen; `null` = automatisch. */
  setLang(m: LocalMessage, lang: LangCode | null): void;
  openImage(url: string): void;
  jumpTo(id: number): void;
  retry(m: LocalMessage): void;
}

const time = (at: number) => new Date(at).toLocaleTimeString(uiLocale(), { hour: "2-digit", minute: "2-digit" });
export const mediaSrc = (m: LocalMessage) => (m.media ? (m.localUrl && m.media.url === m.localUrl ? m.localUrl : apiUrl(m.media.url)) : "");

/** Nachrichtentext: Wörter in anderen Sprachen als der eigenen lassen sich antippen, Links bleiben Links. */
export function MessageText({ text, lang, prefer, native, classFor }: { text: string; lang: LangCode | null; prefer: readonly string[]; native: LangCode; classFor?: WordClass }) {
  return useMemo(
    () =>
      linkify(text, (part) =>
        langSegments(part, lang, prefer).map((s, i) => {
          const l = s.lang;
          return l && l !== native ? (
            <span key={i} lang={l}><TapWords lang={l} text={s.text} context={text} plain classFor={classFor && ((word) => classFor(l, word))} /></span>
          ) : (
            <span key={i}>{s.text}</span>
          );
        }),
      ),
    [text, lang, prefer, native, classFor],
  );
}

/** Lesestand einer eigenen Nachricht in Worten. */
export const sendState = (m: LocalMessage, read: boolean) =>
  m.pending === "sending" ? t("wird gesendet") : m.pending === "failed" ? t("nicht gesendet") : read ? t("gelesen") : t("gesendet");

/**
 * Eine Nachricht. Text wird nie als HTML eingesetzt: Links erkennt `linkify` (nur http/https),
 * alles andere escaped React. Memoisiert: ändert sich nur eine Nachricht, rendert nur sie neu.
 */
export const MessageBubble = memo(function MessageBubble({
  m,
  mine,
  authorName,
  showAuthor,
  read,
  flash,
  correctorName,
  prefer,
  native,
  classFor,
  actions,
}: {
  m: LocalMessage;
  mine: boolean;
  authorName: string;
  showAuthor: boolean;
  read: boolean;
  /** Angesprungene Nachricht kurz hervorheben. */
  flash: boolean;
  correctorName: string | null;
  /** Lernsprachen und Muttersprache, zum Erkennen der Sprache. */
  prefer: readonly string[];
  native: LangCode;
  classFor?: WordClass;
  actions: BubbleActions;
}) {
  const lang = useMemo(() => messageLang(m, prefer), [m, prefer]);
  const { pressing, handlers } = useLongPress(() => actions.details(m));
  if (m.deleted) {
    return (
      <div className={`msg ${mine ? "mine" : "theirs"}`}>
        <div className="bubble deleted">{t("Nachricht gelöscht")}</div>
      </div>
    );
  }
  const emojiOnly = m.kind === "text" && isEmojiOnly(m.body);
  const ratio = m.media?.width && m.media?.height ? m.media.height / m.media.width : 0.75;
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || e.key !== "Enter") return;
    e.preventDefault();
    actions.details(m);
  };
  const meta = (
    <span className="msg-meta">
      <span>{time(m.createdAt)}</span>
      {mine && (
        <span className="ticks" aria-label={sendState(m, read)}>
          {m.pending === "sending" ? <IconClock size={13} /> : m.pending === "failed" ? <IconAlert size={13} /> : read ? <IconCheckCheck size={14} /> : <IconCheck size={14} />}
        </span>
      )}
    </span>
  );
  const body = m.body && <div className="msg-text" dir="auto"><MessageText text={m.body} lang={lang} prefer={prefer} native={native} classFor={classFor} /></div>;

  return (
    <div className={`msg ${mine ? "mine" : "theirs"}`} data-id={m.id}>
      {showAuthor && !mine && (
        <div className="msg-author">
          {m.authorId ? <Link to={`/users/${m.authorId}`} aria-label={t("Profil von {name}", { name: authorName })}>{authorName}</Link> : authorName}
        </div>
      )}
      <div
        className={`bubble ${emojiOnly ? "emoji-only" : ""} ${m.kind !== "text" ? `kind-${m.kind}` : ""} ${m.pending ? `pending-${m.pending}` : ""} ${pressing ? "pressing" : ""} ${flash ? "flash" : ""}`}
        tabIndex={0}
        role="group"
        aria-label={t("Nachricht von {name}, {time}", { name: mine ? t("Du") : authorName, time: time(m.createdAt) })}
        onKeyDown={onKey}
        {...handlers}
      >
        {m.replyTo && (
          <button type="button" className="reply-quote" onClick={() => actions.jumpTo(m.replyTo!.id)}>
            {/* i18n-ok: Vergleich mit dem Server-Text */}
            {m.replyTo.preview === "Nachricht gelöscht" ? t("Nachricht gelöscht") : m.replyTo.preview || "…"}
          </button>
        )}
        {m.kind === "image" && m.media && (
          <button type="button" className="msg-image" style={{ aspectRatio: `${1 / ratio}` }} onClick={() => actions.openImage(mediaSrc(m))}>
            <img src={mediaSrc(m)} alt={m.body || t("Bild")} loading="lazy" decoding="async" draggable={false} width={m.media.width} height={m.media.height} />
          </button>
        )}
        {m.kind === "voice" && m.media && <VoicePlayer src={mediaSrc(m)} durationMs={m.media.durationMs} />}
        {!m.correction && <div className="msg-body">{body}{meta}</div>}
        {m.correction && (
          <>
            {body}
            <div className="msg-correction">
              <span className="small muted icon-line"><IconEdit size={13} aria-hidden /> {correctorName ? t("Korrektur von {name}:", { name: correctorName }) : t("Korrektur:")}</span>
              <div dir="auto">
                <DiffText before={m.body} after={m.correction.body} />
              </div>
            </div>
            <div className="msg-body">{meta}</div>
          </>
        )}
      </div>
      {m.pending === "failed" && (
        <button type="button" className="link small danger" onClick={() => actions.retry(m)}>
          {t("Nicht gesendet – erneut versuchen")}
        </button>
      )}
      {m.reactions.length > 0 && (
        <div className="reactions">
          {m.reactions.map((r) => (
            <button key={r.emoji} type="button" className={`reaction ${r.mine ? "mine" : ""}`} onClick={() => actions.react(m, r.emoji)} aria-pressed={r.mine}>
              {r.emoji} {r.count > 1 ? num(r.count) : ""}
            </button>
          ))}
        </div>
      )}
    </div>
  );
});
