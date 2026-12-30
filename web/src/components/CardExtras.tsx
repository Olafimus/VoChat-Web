import { useLiveQuery } from "@tanstack/react-db";
import { Link } from "react-router-dom";
import { wordRefKey, type LangCode } from "@vochat/shared";
import { useSession } from "../session";
import { t } from "../lib/i18n";
import type { CardRow, NoteRow } from "../local/collections";
import { foreignGlossLang, learnGlosses } from "../lib/cards";
import { GlossLangTag, Sentence } from "./ui";
import { IconNotes } from "./icons";

/** Notizen, die auf diese Karte verweisen – über die ID oder Sprache + Wortschlüssel. */
export function useNotesFor(card: Pick<CardRow, "id" | "lang" | "lemma">): NoteRow[] {
  const { collections } = useSession();
  const notes = (useLiveQuery(() => collections.notes).data ?? []) as NoteRow[];
  const key = wordRefKey(card.lang, card.lemma);
  return notes.filter((n) => !n.deleted && n.links.some((l) => l.type === "card" && (l.id === card.id || l.key === key)));
}

/**
 * Persönliche Zusatzangaben einer Karte: weitere Übersetzungen, eigene Beispielsätze, Notiz
 * und verlinkte Notizen. Zeigt nichts an, wenn nichts vorhanden ist. `showExamples={false}`, wenn die Sätze woanders stehen.
 */
export function CardExtras({ card, showNote = true, showExamples = true }: { card: CardRow; showNote?: boolean; showExamples?: boolean }) {
  const notes = useNotesFor(card);
  const { user } = useSession();
  const foreign = foreignGlossLang(card, user.nativeLang);
  const shown = new Set(learnGlosses(card));
  const glosses = (card.glosses ?? []).filter((g) => shown.has(g));
  const examples = showExamples ? (card.examples ?? []) : [];
  const note = showNote ? card.note.trim() : "";
  if (!glosses.length && !examples.length && !note && !notes.length) return null;
  return (
    <div className="card-extras stack small">
      {glosses.length > 0 && (
        <div className="chips" aria-label={t("Weitere Übersetzungen")}>
          {glosses.map((g) => (
            <span key={g} className="chip">{foreign && <><GlossLangTag lang={foreign} />{" "}</>}{g}</span>
          ))}
        </div>
      )}
      {examples.length > 0 && (
        <ul className="examples">
          {examples.map((e, i) => (
            <li key={i}>
              <Sentence lang={card.lang as LangCode} text={e.text} />
              {e.translation && <div className="muted small">{e.translation}</div>}
            </li>
          ))}
        </ul>
      )}
      {note && <div className="card-note">{note}</div>}
      {notes.length > 0 && (
        <div className="row">
          <IconNotes size={15} aria-hidden />
          {notes.map((n) => (
            <Link key={n.id} to={`/notes/${n.id}`} className="badge">{n.title || t("Ohne Titel")}</Link>
          ))}
        </div>
      )}
    </div>
  );
}
