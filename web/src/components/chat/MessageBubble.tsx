import { memo, useMemo, useState } from "react";
import { LANG_CODES, langSegments, type LangCode } from "@vochat/shared";
import { apiUrl } from "../../api/client";
import type { LocalMessage } from "../../lib/chatStore";
import { messageLang } from "../../lib/chatLang";
import { langName, num, t, uiLocale } from "../../lib/i18n";
import { isEmojiOnly, linkify } from "../../lib/linkify";
import { DiffText } from "../DiffText";
import { TapWords } from "../TapWords";
import { QUICK_REACTIONS } from "./EmojiPicker";
import { VoicePlayer } from "./VoicePlayer";
import { IconAlert, IconCheck, IconCheckCheck, IconClock, IconEdit, IconMore } from "../icons";

export interface BubbleActions {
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
/** So lange lässt der Server eine Nachricht ändern. */
const EDIT_MS = 24 * 3_600_000;
const mediaSrc = (m: LocalMessage) => (m.media ? (m.localUrl && m.media.url === m.localUrl ? m.localUrl : apiUrl(m.media.url)) : "");

/** Nachrichtentext: Wörter in anderen Sprachen als der eigenen lassen sich antippen, Links bleiben Links. */
function MessageText({ text, lang, prefer, native }: { text: string; lang: LangCode | null; prefer: readonly string[]; native: LangCode }) {
  return useMemo(
    () =>
      linkify(text, (part) =>
        langSegments(part, lang, prefer).map((s, i) =>
          s.lang && s.lang !== native ? <span key={i} lang={s.lang}><TapWords lang={s.lang} text={s.text} context={text} plain /></span> : <span key={i}>{s.text}</span>,
        ),
      ),
    [text, lang, prefer, native],
  );
}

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
  correctorName,
  prefer,
  native,
  actions,
}: {
  m: LocalMessage;
  mine: boolean;
  authorName: string;
  showAuthor: boolean;
  read: boolean;
  correctorName: string | null;
  /** Lernsprachen und Muttersprache, zum Erkennen der Sprache. */
  prefer: readonly string[];
  native: LangCode;
  actions: BubbleActions;
}) {
  const [menu, setMenuOpen] = useState(false);
  const [langs, setLangs] = useState(false);
  const setMenu = (open: boolean) => {
    setMenuOpen(open);
    setLangs(false);
  };
  const lang = useMemo(() => messageLang(m, prefer), [m, prefer]);
  if (m.deleted) {
    return (
      <div className={`msg ${mine ? "mine" : "theirs"}`}>
        <div className="bubble deleted">{t("Nachricht gelöscht")}</div>
      </div>
    );
  }
  const emojiOnly = m.kind === "text" && isEmojiOnly(m.body);
  const ratio = m.media?.width && m.media?.height ? m.media.height / m.media.width : 0.75;

  return (
    <div className={`msg ${mine ? "mine" : "theirs"}`} data-id={m.id}>
      {showAuthor && !mine && <div className="msg-author">{authorName}</div>}
      <div
        className={`bubble ${emojiOnly ? "emoji-only" : ""} ${m.kind !== "text" ? `kind-${m.kind}` : ""} ${m.pending ? `pending-${m.pending}` : ""}`}
        onContextMenu={(e) => {
          e.preventDefault();
          setMenu(true);
        }}
      >
        {m.replyTo && (
          <button type="button" className="reply-quote" onClick={() => actions.jumpTo(m.replyTo!.id)}>
            {/* i18n-ok: Vergleich mit dem Server-Text */}
            {m.replyTo.preview === "Nachricht gelöscht" ? t("Nachricht gelöscht") : m.replyTo.preview || "…"}
          </button>
        )}
        {m.kind === "image" && m.media && (
          <button type="button" className="msg-image" style={{ aspectRatio: `${1 / ratio}` }} onClick={() => actions.openImage(mediaSrc(m))}>
            <img src={mediaSrc(m)} alt={m.body || t("Bild")} loading="lazy" decoding="async" width={m.media.width} height={m.media.height} />
          </button>
        )}
        {m.kind === "voice" && m.media && <VoicePlayer src={mediaSrc(m)} durationMs={m.media.durationMs} />}
        {m.body && <div className="msg-text" dir="auto"><MessageText text={m.body} lang={lang} prefer={prefer} native={native} /></div>}
        {m.correction && (
          <div className="msg-correction">
            <span className="small muted icon-line"><IconEdit size={13} aria-hidden /> {correctorName ? t("Korrektur von {name}:", { name: correctorName }) : t("Korrektur:")}</span>
            <div dir="auto">
              <DiffText before={m.body} after={m.correction.body} />
            </div>
          </div>
        )}
        <div className="msg-meta">
          {lang && lang !== native && !emojiOnly && <span className="msg-lang">{langName(lang)} · </span>}
          {m.editedAt && <span>{t("bearbeitet")} · </span>}
          <span>{time(m.createdAt)}</span>
          {mine && (
            <span className="ticks" aria-label={m.pending === "sending" ? t("wird gesendet") : m.pending === "failed" ? t("nicht gesendet") : read ? t("gelesen") : t("gesendet")}>
              {m.pending === "sending" ? <IconClock size={13} /> : m.pending === "failed" ? <IconAlert size={13} /> : read ? <IconCheckCheck size={14} /> : <IconCheck size={14} />}
            </span>
          )}
        </div>
        <button type="button" className="msg-more" aria-label={t("Aktionen")} aria-expanded={menu} onClick={() => setMenu(!menu)}>
          <IconMore size={16} />
        </button>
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
      {menu && m.id > 0 && (
        <div className="msg-menu" role="menu" onMouseLeave={() => !langs && setMenu(false)}>
          <div className="quick-reactions">
            {QUICK_REACTIONS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => {
                  actions.react(m, e);
                  setMenu(false);
                }}
                aria-label={t("Mit {emoji} reagieren", { emoji: e })}
              >
                {e}
              </button>
            ))}
          </div>
          <MenuItem label={t("Antworten")} onClick={() => (actions.reply(m), setMenu(false))} />
          {m.kind === "text" && <MenuItem label={t("Kopieren")} onClick={() => (void navigator.clipboard?.writeText(m.body), setMenu(false))} />}
          {mine && m.correction && Date.now() - m.createdAt < EDIT_MS && <MenuItem label={t("Korrektur übernehmen")} onClick={() => (actions.accept(m), setMenu(false))} />}
          {m.body && <MenuItem label={t("Wörter lernen")} onClick={() => (actions.learn(m), setMenu(false))} />}
          {!mine && m.kind === "text" && <MenuItem label={t("Korrigieren")} onClick={() => (actions.correct(m), setMenu(false))} />}
          {mine && m.kind === "text" && <MenuItem label={t("Bearbeiten")} onClick={() => (actions.edit(m), setMenu(false))} />}
          {mine && m.body && (
            <button type="button" role="menuitem" className="menu-item" aria-expanded={langs} onClick={() => setLangs(!langs)}>
              {t("Sprache: {lang}", { lang: lang ? langName(lang) : t("nicht erkannt") })}
            </button>
          )}
          {langs && (
            <div className="chips msg-langs" role="group" aria-label={t("Sprache der Nachricht")}>
              <button type="button" className={`chip ${m.langManual ? "" : "on"}`} aria-pressed={!m.langManual} onClick={() => (actions.setLang(m, null), setMenu(false))}>{t("Automatisch")}</button>
              {LANG_CODES.map((l) => (
                <button key={l} type="button" className={`chip ${m.langManual && l === lang ? "on" : ""}`} aria-pressed={!!m.langManual && l === lang} onClick={() => (actions.setLang(m, l), setMenu(false))}>{langName(l)}</button>
              ))}
            </div>
          )}
          {mine && <MenuItem label={t("Löschen")} danger onClick={() => (actions.remove(m), setMenu(false))} />}
          <MenuItem label={t("Schließen")} onClick={() => setMenu(false)} />
        </div>
      )}
    </div>
  );
});

function MenuItem({ label, onClick, danger }: { label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" role="menuitem" className={`menu-item ${danger ? "danger" : ""}`} onClick={onClick}>
      {label}
    </button>
  );
}
