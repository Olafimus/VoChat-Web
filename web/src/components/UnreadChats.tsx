import { Link } from "react-router-dom";
import type { ConversationView } from "../api/client";
import { num, t } from "../lib/i18n";
import { chatPreview } from "../lib/chatPreview";
import { useSession } from "../session";

/** Chats mit ungelesenen Nachrichten, je mit der letzten Zeile. */
export function UnreadChats({ list, onNavigate }: { list: ConversationView[]; onNavigate?: () => void }) {
  const { user } = useSession();
  return (
    <ul className="conv-list card" aria-label={t("Neue Nachrichten")}>
      {list.map((c) => (
        <li key={c.id}>
          <Link to={`/chat/${c.id}`} className="conv-item unread" onClick={onNavigate}>
            <span className="conv-main">
              <span className="row conv-top">
                <b className="conv-name">{c.title}</b>
                <span className="spacer" />
                <span className="unread-badge" aria-label={t("{n} ungelesen", { n: c.unread })}>{num(c.unread)}</span>
              </span>
              <span className="conv-preview muted small">
                {c.lastMessage?.authorId === user.id ? `${t("Du:")} ` : ""}
                {c.lastMessage && chatPreview(c.lastMessage.preview)}
              </span>
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
