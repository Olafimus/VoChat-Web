import { useEffect, useState } from "react";
import { isSubstantialChange } from "@vochat/shared";
import { review, type HistoryEntry } from "../api/client";
import { useSession } from "../session";
import { langName, t, uiLocale } from "../lib/i18n";
import type { CardRow } from "../local/collections";
import { acceptUpdate, cardGlossLang, ignoreUpdate } from "../lib/cards";
import { updateSignature } from "../lib/linker";
import { DiffText } from "./DiffText";
import { WordView } from "./WordView";
import { IconEdit } from "./icons";

const FIELD_LABEL = { gloss: t("Bedeutung"), pronunciation: t("Aussprache"), cefr: t("Niveau") } as const;
const ACTION_LABEL: Record<string, string> = {
  "sense.edit": t("hat die Bedeutung korrigiert"),
  "sense.hide": t("hat eine Bedeutung entfernt"),
  "sense.add": t("hat eine Bedeutung ergänzt"),
  "translation.add": t("hat eine Übersetzung ergänzt"),
  "translation.hide": t("hat eine Übersetzung entfernt"),
  "pronunciation.set": t("hat die Aussprache gesetzt"),
  "contribution.verified": t("Community-Vorschlag verifiziert"),
  "review.approve": t("hat den Eintrag geprüft"),
};

/** Liste vorgeschlagener Korrekturen für Wörter der eigenen Sammlung – mit Diff und Entscheidung je Wort. */
export function CardUpdates({ cards }: { cards: CardRow[] }) {
  const pending = cards.filter((c) => !c.deleted && c.pendingUpdate && Object.keys(c.pendingUpdate.fields).length > 0);
  const { collections } = useSession();
  if (pending.length === 0) return null;
  return (
    <section className="card stack updates" aria-label={t("Korrekturen")}>
      <div className="row">
        <h3 style={{ margin: 0 }} className="icon-title"><IconEdit size={18} aria-hidden /> {t("Korrekturen für deine Wörter ({n})", { n: pending.length })}</h3>
        <span className="spacer" />
        {pending.length > 1 && (
          <button className="small-btn" onClick={() => pending.forEach((c) => acceptUpdate(collections, c, { resetLearning: false }))}>
            {t("Alle übernehmen (Lernstand behalten)")}
          </button>
        )}
      </div>
      <p className="muted small">
        {t("Das Wörterbuch wurde geändert. Du entscheidest je Wort, ob du die Korrektur übernimmst – und ob dein bisheriger Lernstand bleibt.")}
      </p>
      <ul className="list">
        {pending.map((c) => (
          <UpdateItem key={c.id} card={c} />
        ))}
      </ul>
    </section>
  );
}

function UpdateItem({ card }: { card: CardRow }) {
  const { collections, user } = useSession();
  const fields = card.pendingUpdate!.fields;
  // Bedeutung wechselt die Sprache (z. B. war nur englisch da, jetzt gibt es sie in der Muttersprache)
  const newLang = fields.gloss ? card.pendingUpdate!.glossLang ?? null : null;
  const langChanged = !!newLang && newLang !== cardGlossLang(card, user.nativeLang);
  const meaningChanged = !!fields.gloss && isSubstantialChange(fields.gloss.from, fields.gloss.to);
  const [reset, setReset] = useState(meaningChanged && card.reps > 0);
  const [why, setWhy] = useState<HistoryEntry | null>(null);
  useEffect(() => {
    if (!card.lexemeId) return;
    review
      .history(card.lexemeId)
      .then((h) => setWhy(h.find((e) => e.action in ACTION_LABEL && e.action !== "review.approve") ?? h[0] ?? null))
      .catch(() => setWhy(null));
  }, [card.lexemeId]);

  return (
    <li className="update-item stack">
      <WordView lexemeId={card.lexemeId} lemma={card.lemma} lang={card.lang as never} pronunciation={card.pronunciation} />
      {(Object.keys(fields) as (keyof typeof fields)[]).map((f) => (
        <div key={f} className="small">
          {f === "gloss" && langChanged ? (
            <>
              <span className="muted">{t("Bedeutung jetzt auf {lang} verfügbar:", { lang: langName(newLang!) })} </span>
              <b>{fields[f]!.to}</b>
              <span className="muted"> {t("(bisher: {value})", { value: fields[f]!.from ?? "" })}</span>
            </>
          ) : (
            <>
              <span className="muted">{FIELD_LABEL[f]}: </span>
              <DiffText before={fields[f]!.from ?? ""} after={fields[f]!.to ?? ""} />
            </>
          )}
        </div>
      ))}
      {why && (
        <div className="muted small">
          {why.actor?.name ?? t("Wörterbuch")} {ACTION_LABEL[why.action] ?? why.action} · {new Date(why.at).toLocaleDateString(uiLocale())}
        </div>
      )}
      {card.reps > 0 && (
        <label className="inline small">
          <input type="checkbox" checked={reset} onChange={(e) => setReset(e.target.checked)} />
          {t("Lernstand zurücksetzen")}{meaningChanged ? ` ${t("(empfohlen: die Bedeutung hat sich geändert)")}` : ""}
        </label>
      )}
      <div className="row">
        <button className="small-btn primary" onClick={() => acceptUpdate(collections, card, { resetLearning: reset })}>{t("Übernehmen")}</button>
        <button className="small-btn" onClick={() => ignoreUpdate(collections, card, updateSignature(fields))}>{t("Ignorieren")}</button>
      </div>
    </li>
  );
}
