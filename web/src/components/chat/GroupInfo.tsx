import { Link } from "react-router-dom";
import type { ChatMemberView } from "../../api/client";
import { t, tn } from "../../lib/i18n";
import { Avatar } from "../Avatar";
import { Modal } from "../Modal";

/** Mitglieder einer Gruppe; jede Zeile führt zum Profil. */
export function GroupInfo({ title, members, me, onClose }: { title: string; members: ChatMemberView[]; me: string; onClose: () => void }) {
  return (
    <Modal label={t("Gruppeninfo")} title={title} subtitle={tn(members.length, "{n} Mitglieder", "{n} Mitglieder")} onClose={onClose}>
      <ul className="group-members">
        {members.map((m) => (
          <li key={m.id}>
            <Link to={`/users/${m.id}`}>
              <Avatar name={m.name} url={m.avatarUrl} size={40} /> <span dir="auto">{m.id === me ? t("Du") : m.name}</span>
            </Link>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
