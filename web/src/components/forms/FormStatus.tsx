import { useEffect, useState } from "react";
import { formBaseReady, formPassed, nextForms, slotLabel, type FormCandidate, type LangCode } from "@vochat/shared";
import { useSession } from "../../session";
import { hasForms, loadCandidates, slotsFor, toFormCard, useFormRows } from "../../lib/forms";
import { useLearningSettings } from "../../lib/learning";
import { t } from "../../lib/i18n";
import type { CardRow } from "../../local/collections";
import "./forms.css";

/** Stand der Formen eines Worts: gelernt, in Arbeit, als Nächstes. */
export function FormStatus({ card, title = t("Formen") }: { card: CardRow; title?: string }) {
  const { user } = useSession();
  const settings = useLearningSettings();
  const rows = useFormRows(card.lang).filter((r) => r.cardId === card.id);
  const slots = slotsFor(card.lang);
  const [candidates, setCandidates] = useState<FormCandidate[] | null>(null);
  useEffect(() => {
    let alive = true;
    setCandidates(null);
    loadCandidates(card, user.nativeLang as LangCode).then(
      (c) => alive && setCandidates(c),
      () => alive && setCandidates([]),
    );
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [card.lexemeId, card.lang, user.nativeLang]);

  if (slots.length === 0 || (!hasForms(card) && rows.length === 0)) return null;
  if (candidates && candidates.length === 0 && rows.length === 0) return null;

  const order = new Map(slots.map((s, i) => [s.id, i]));
  const labelOf = (id: string) => {
    const label = slots.find((s) => s.id === id)?.label;
    return label ? slotLabel(label) : id;
  };
  const sorted = [...rows].sort((a, b) => (order.get(a.slot) ?? 0) - (order.get(b.slot) ?? 0));
  const next = candidates ? nextForms(toFormCard(card), rows, slots, candidates) : [];
  const ready = formBaseReady(toFormCard(card));
  const groups = [
    { title: t("Gelernt"), items: sorted.filter(formPassed) },
    { title: t("In Arbeit"), items: sorted.filter((r) => !formPassed(r)) },
  ].filter((g) => g.items.length > 0);

  return (
    <section className="stack form-status">
      <b>{title}</b>
      {!settings.forms && <div className="muted small">{t("„Formen mitlernen“ ist in den Einstellungen ausgeschaltet.")}</div>}
      {groups.map((g) => (
        <div key={g.title}>
          <div className="muted small">{g.title}</div>
          <ul>
            {g.items.map((r) => (
              <li key={r.id}>
                <span lang={card.lang}>{r.form}</span>
                <span className="muted small">{labelOf(r.slot)}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {!ready ? (
        <div className="muted small">
          {rows.length ? t("Pausiert, bis das Grundwort wieder sitzt.") : t("Formen kommen dazu, sobald das Grundwort sitzt.")}
        </div>
      ) : next.length > 0 ? (
        <div>
          <div className="muted small">{t("Als Nächstes")}</div>
          <div className="small">{next.map((c) => labelOf(c.slot)).join(" · ")}</div>
        </div>
      ) : (
        candidates === null && <div className="muted small">{t("Formen werden geladen …")}</div>
      )}
    </section>
  );
}
