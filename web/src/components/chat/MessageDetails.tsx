import { useState, type ReactNode } from "react";
import { LANG_CODES, type LangCode, type Note } from "@vochat/shared";
import type { LocalMessage } from "../../lib/chatStore";
import { messageLang } from "../../lib/chatLang";
import type { WordClass } from "../../lib/chatWords";
import { langName, t, uiLocale } from "../../lib/i18n";
import { newId } from "../../lib/ids";
import { toast } from "../../lib/toast";
import type { NoteRow } from "../../local/collections";
import { useSession } from "../../session";
import { DiffText } from "../DiffText";
import { IconChatWords, IconCheck, IconCopy, IconEdit, IconGrammar, IconNotes, IconReply, IconTrash } from "../icons";
import { Modal } from "../Modal";
import { QUICK_REACTIONS } from "./EmojiPicker";
import { MessageText, mediaSrc, sendState, type BubbleActions } from "./MessageBubble";
import { VoicePlayer } from "./VoicePlayer";

/** So lange lässt der Server eine Nachricht ändern. */
const EDIT_MS = 24 * 3_600_000;
const when = (at: number) => new Date(at).toLocaleString(uiLocale(), { weekday: "short", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" });
const cut = (text: string, max: number) => {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};

function Action({ icon, label, danger, onClick }: { icon: ReactNode; label: string; danger?: boolean; onClick: () => void }) {
  return (
    <li>
      <button type="button" className={danger ? "danger" : ""} onClick={onClick}>
        {icon} <span>{label}</span>
      </button>
    </li>
  );
}

/** Alles zu einer Nachricht: reagieren, Wörter antippen, Angaben und Aktionen. Auf dem Handy ein Blatt von unten. */
export function MessageDetails({ m, mine, authorName, correctorName, read, prefer, native, classFor, actions, convId, convTitle, onClose }: {
  m: LocalMessage;
  mine: boolean;
  authorName: string;
  correctorName: string | null;
  read: boolean;
  prefer: readonly string[];
  native: LangCode;
  classFor?: WordClass;
  actions: BubbleActions;
  convId: string;
  convTitle: string;
  onClose: () => void;
}) {
  const { collections } = useSession();
  const [langs, setLangs] = useState(false);
  /** Bemerkung zur neuen Notiz; null = Feld geschlossen. */
  const [note, setNote] = useState<string | null>(null);
  const lang = messageLang(m, prefer);
  /** Noch nicht gesendete Nachrichten kennt der Server nicht. */
  const sent = m.id > 0;
  /** Erst schließen, dann handeln: Wer den Fokus braucht (Eingabe, nächster Dialog), bekommt ihn. */
  const run = (action: () => void) => () => {
    onClose();
    action();
  };

  const saveNote = () => {
    const id = newId();
    const now = Date.now();
    const link: Note["links"][number] = { type: "chat", id: convId, label: convTitle.slice(0, 200), messageId: m.id, ...(m.body ? { quote: m.body.slice(0, 4000) } : {}) };
    const row: NoteRow = { id, title: cut(m.body || convTitle, 80), body: (note ?? "").trim(), lang, links: [link], pinned: false, createdAt: now, updatedAt: now, deleted: false };
    void collections.notes.insert(row);
    toast({ title: t("Als Notiz gespeichert"), body: row.title, to: `/notes/${id}`, tone: "ok" });
    onClose();
  };

  return (
    <Modal label={t("Nachricht")} className="msg-details" onClose={onClose}>
      {sent && (
        <div className="quick-reactions" role="group" aria-label={t("Reaktionen")}>
          {QUICK_REACTIONS.map((e) => {
            const on = m.reactions.some((r) => r.emoji === e && r.mine);
            return (
              <button key={e} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={run(() => actions.react(m, e))} aria-label={t("Mit {emoji} reagieren", { emoji: e })}>
                {e}
              </button>
            );
          })}
        </div>
      )}

      <div className={`details-msg ${mine ? "mine" : "theirs"}`}>
        {m.kind === "image" && m.media && <img src={mediaSrc(m)} alt={m.body || t("Bild")} />}
        {m.kind === "voice" && m.media && <VoicePlayer src={mediaSrc(m)} durationMs={m.media.durationMs} />}
        {m.body && <div className="msg-text" dir="auto"><MessageText text={m.body} lang={lang} prefer={prefer} native={native} classFor={classFor} /></div>}
      </div>
      {m.correction && (
        <div className={`details-msg msg-correction ${mine ? "mine" : "theirs"}`}>
          <span className="small muted icon-line"><IconEdit size={13} aria-hidden /> {correctorName ? t("Korrektur von {name}:", { name: correctorName }) : t("Korrektur:")}</span>
          <div dir="auto"><DiffText before={m.body} after={m.correction.body} /></div>
        </div>
      )}

      <dl className="msg-facts">
        <dt>{t("Von")}</dt>
        <dd>{mine ? t("Du") : authorName}</dd>
        <dt>{t("Zeitpunkt")}</dt>
        <dd>{when(m.createdAt)}</dd>
        {mine && (
          <>
            <dt>{t("Status")}</dt>
            <dd>{sendState(m, read)}</dd>
          </>
        )}
        {m.editedAt && (
          <>
            <dt>{t("bearbeitet")}</dt>
            <dd>{when(m.editedAt)}</dd>
          </>
        )}
        {m.body && (
          <>
            <dt>{t("Sprache")}</dt>
            <dd>
              {lang ? langName(lang) : t("nicht erkannt")}
              {mine && sent && <button type="button" className="link small" aria-expanded={langs} onClick={() => setLangs(!langs)}>{t("Ändern")}</button>}
            </dd>
          </>
        )}
      </dl>
      {langs && (
        <div className="chips msg-langs" role="group" aria-label={t("Sprache der Nachricht")}>
          <button type="button" className={`chip ${m.langManual ? "" : "on"}`} aria-pressed={!m.langManual} onClick={() => (actions.setLang(m, null), setLangs(false))}>{t("Automatisch")}</button>
          {LANG_CODES.map((l) => (
            <button key={l} type="button" className={`chip ${m.langManual && l === lang ? "on" : ""}`} aria-pressed={!!m.langManual && l === lang} onClick={() => (actions.setLang(m, l), setLangs(false))}>{langName(l)}</button>
          ))}
        </div>
      )}

      {note === null ? (
        <ul className="action-list">
          {sent && <Action icon={<IconReply size={19} aria-hidden className="flip-rtl" />} label={t("Antworten")} onClick={run(() => actions.reply(m))} />}
          {m.kind === "text" && <Action icon={<IconCopy size={19} aria-hidden />} label={t("Kopieren")} onClick={run(() => void navigator.clipboard?.writeText(m.body))} />}
          {sent && m.body && <Action icon={<IconChatWords size={19} aria-hidden />} label={t("Wörter dieser Nachricht")} onClick={run(() => actions.learn(m))} />}
          {sent && !mine && m.kind === "text" && <Action icon={<IconGrammar size={19} aria-hidden />} label={t("Korrigieren")} onClick={run(() => actions.correct(m))} />}
          {sent && mine && m.correction && Date.now() - m.createdAt < EDIT_MS && <Action icon={<IconCheck size={19} aria-hidden />} label={t("Korrektur übernehmen")} onClick={run(() => actions.accept(m))} />}
          {sent && mine && m.kind === "text" && <Action icon={<IconEdit size={19} aria-hidden />} label={t("Bearbeiten")} onClick={run(() => actions.edit(m))} />}
          {sent && <Action icon={<IconNotes size={19} aria-hidden />} label={t("Als Notiz speichern")} onClick={() => setNote("")} />}
          {sent && mine && <Action icon={<IconTrash size={19} aria-hidden />} label={t("Löschen")} danger onClick={run(() => actions.remove(m))} />}
        </ul>
      ) : (
        <form className="stack note-form" onSubmit={(e) => (e.preventDefault(), saveNote())}>
          <textarea autoFocus rows={3} value={note} maxLength={20000} onChange={(e) => setNote(e.target.value)} placeholder={t("Bemerkung (optional)")} aria-label={t("Bemerkung (optional)")} dir="auto" />
          <div className="note-form-actions">
            <button type="button" onClick={() => setNote(null)}>{t("Abbrechen")}</button>
            <button type="submit" className="primary">{t("Speichern")}</button>
          </div>
        </form>
      )}
    </Modal>
  );
}
