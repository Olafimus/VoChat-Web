import { t } from "../lib/i18n";
import type { CardRow } from "../local/collections";
import { CardEditor } from "./CardEditor";
import { CardLearning } from "./CardLearning";
import { Modal } from "./Modal";
import { IconEdit, IconStats } from "./icons";

/** Optionen zu einem Wort während des Lernens: eigene Angaben bearbeiten und selbst über den Lernweg entscheiden. */
export function WordOptions({ card, hint, onClose }: { card: CardRow; hint?: string; onClose: () => void }) {
  return (
    <Modal
      label={t("Optionen für {word}", { word: card.lemma })}
      subtitle={hint}
      sections={[
        { id: "edit", label: t("Bearbeiten"), icon: <IconEdit size={18} aria-hidden />, content: <CardEditor key={card.id} card={card} onDone={onClose} /> },
        { id: "learning", label: t("Lernstand"), icon: <IconStats size={18} aria-hidden />, content: <CardLearning card={card} /> },
      ]}
      onClose={onClose}
    />
  );
}
