import { Link } from "react-router-dom";
import { writeWordMarks, useWordMarkPrefs } from "../../lib/chatWords";
import { t } from "../../lib/i18n";
import { IconChatWords, IconNotes, IconVocab } from "../icons";
import { Modal } from "../Modal";

/** Menü im Chat-Kopf: Wörter, Notiz und die Hervorhebung unbekannter Wörter. */
export function ChatMenu({ convId, title, onWords, onClose }: { convId: string; title: string; onWords: () => void; onClose: () => void }) {
  const marks = useWordMarkPrefs();
  return (
    <Modal size="sm" label={t("Chat-Menü")} title={title} className="chat-menu" onClose={onClose}>
      <ul className="action-list">
        <li>
          <button type="button" onClick={() => (onClose(), onWords())}>
            <IconChatWords size={19} aria-hidden /> <span>{t("Neue Wörter in diesem Chat")}</span>
          </button>
        </li>
        <li>
          <Link to="/usage/unknown">
            <IconVocab size={19} aria-hidden /> <span>{t("Unbekannte Wörter aus allen Chats")}</span>
          </Link>
        </li>
        <li>
          <Link to={`/notes/new?chat=${encodeURIComponent(convId)}&label=${encodeURIComponent(title)}`}>
            <IconNotes size={19} aria-hidden /> <span>{t("Notiz zu diesem Chat")}</span>
          </Link>
        </li>
      </ul>
      <div className="menu-switches">
        <label>
          <input type="checkbox" checked={marks.on} onChange={(e) => writeWordMarks({ on: e.target.checked })} />
          <span>{t("Unbekannte Wörter hervorheben")}</span>
        </label>
        <label>
          <input type="checkbox" checked={marks.met} onChange={(e) => writeWordMarks({ met: e.target.checked })} />
          <span>{t("Auch nur kennengelernte hervorheben")}</span>
        </label>
      </div>
    </Modal>
  );
}
