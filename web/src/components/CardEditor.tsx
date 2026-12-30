import { useState } from "react";
import { Link } from "react-router-dom";
import { lemmaKey } from "@vochat/shared";
import { useSession, useSyncStatus } from "../session";
import { ApiError, community } from "../api/client";
import { cardGlossLang, editCard, resetField, uniqueByKey, type EditableField } from "../lib/cards";
import { t } from "../lib/i18n";
import type { CardRow } from "../local/collections";
import { IconPlus, IconTrash } from "./icons";

const FIELD_LABEL: Record<EditableField, string> = {
  lemma: t("Wort"),
  gloss: t("Bedeutung"),
  pronunciation: t("Aussprache"),
  cefr: t("Niveau"),
};

/** Eigene Angaben zu einem Wort ändern: Wort, Bedeutungen, Aussprache, Beispielsätze, Notiz. */
export function CardEditor({ card, onDone }: { card: CardRow; onDone: () => void }) {
  const { collections, token, user } = useSession();
  const status = useSyncStatus();
  const [form, setForm] = useState({
    lemma: card.lemma,
    gloss: card.gloss ?? "",
    pronunciation: card.pronunciation ?? "",
    note: card.note,
  });
  const [glosses, setGlosses] = useState<string[]>(card.glosses ?? []);
  const [examples, setExamples] = useState<{ text: string; translation: string }[]>(
    (card.examples ?? []).map((e) => ({ text: e.text, translation: e.translation ?? "" })),
  );
  const [msg, setMsg] = useState<string | null>(null);
  const custom = new Set(card.custom ?? []);

  const save = () => {
    editCard(collections, card, {
      lemma: form.lemma.trim() || card.lemma,
      gloss: form.gloss.trim() || null,
      pronunciation: form.pronunciation.trim() || null,
      note: form.note,
      // gleiche Übersetzung („Haus“/„haus“) nur einmal, und nicht noch einmal neben der Hauptbedeutung
      glosses: uniqueByKey([form.gloss, ...glosses]).filter((g) => lemmaKey(g) !== lemmaKey(form.gloss)),
      examples: examples
        .map((e) => ({ text: e.text.trim(), translation: e.translation.trim() || null }))
        .filter((e) => e.text),
    }, user.nativeLang);
    onDone();
  };

  const suggest = async (payload: Record<string, unknown>, label: string) => {
    if (!token) return setMsg(t("Für Vorschläge bitte unter Profil ein Konto anlegen."));
    try {
      await community.submit(token, payload);
      setMsg(t("{what} vorgeschlagen. Nach der Prüfung erscheint es im Wörterbuch und verknüpft sich automatisch.", { what: label }));
    } catch (err) {
      setMsg(err instanceof ApiError && err.status === 0 ? t("Offline – Vorschlag nicht gesendet.") : t("Vorschlag fehlgeschlagen."));
    }
  };

  const field = (key: "lemma" | "gloss" | "pronunciation", label: string) => {
    const inputId = `edit-${card.id}-${key}`;
    return (
      <div className="field">
        <div className="row field-head">
          <label htmlFor={inputId}>{label}</label>
          {custom.has(key) && card.lexemeId && (
            <>
              <span className="badge subtle">{t("eigener Wert")}</span>
              <button
                type="button"
                className="link small"
                onClick={() => {
                  resetField(collections, card, key);
                  setMsg(t("{field} folgt wieder dem Wörterbuch (beim nächsten Abgleich).", { field: FIELD_LABEL[key] }));
                }}
              >
                {t("↺ Wörterbuchwert")}
              </button>
            </>
          )}
        </div>
        <input
          id={inputId}
          value={form[key]}
          onChange={(e) => setForm({ ...form, [key]: e.target.value })}
          dir={key === "lemma" ? (card.lang === "fa" ? "rtl" : "ltr") : "auto"}
        />
      </div>
    );
  };

  return (
    <div className="stack card-editor">
      {field("lemma", t("Wort"))}
      {field("gloss", t("Bedeutung"))}
      {field("pronunciation", t("Aussprache"))}
      <div className="field">
        <div className="row field-head"><label>{t("Weitere Übersetzungen")}</label></div>
        {glosses.map((g, i) => (
          <div className="row nowrap" key={i}>
            <input value={g} dir="auto" aria-label={t("Übersetzung {n}", { n: i + 2 })} onChange={(e) => setGlosses(glosses.map((x, j) => (j === i ? e.target.value : x)))} />
            <button type="button" className="small-btn danger" aria-label={t("Übersetzung entfernen")} onClick={() => setGlosses(glosses.filter((_, j) => j !== i))}><IconTrash size={15} /></button>
          </div>
        ))}
        <button type="button" className="small-btn" onClick={() => setGlosses([...glosses, ""])} disabled={glosses.length >= 20}><IconPlus size={15} aria-hidden /> {t("Übersetzung")}</button>
      </div>
      <div className="field">
        <div className="row field-head"><label>{t("Beispielsätze")}</label></div>
        {examples.map((e, i) => (
          <div className="stack example-edit" key={i}>
            <div className="row nowrap">
              <input
                value={e.text}
                aria-label={t("Beispielsatz {n}", { n: i + 1 })}
                placeholder={t("Satz in der Lernsprache")}
                dir={card.lang === "fa" ? "rtl" : "ltr"}
                onChange={(ev) => setExamples(examples.map((x, j) => (j === i ? { ...x, text: ev.target.value } : x)))}
              />
              <button type="button" className="small-btn danger" aria-label={t("Beispielsatz entfernen")} onClick={() => setExamples(examples.filter((_, j) => j !== i))}><IconTrash size={15} /></button>
            </div>
            <input
              value={e.translation}
              dir="auto"
              aria-label={t("Übersetzung Beispielsatz {n}", { n: i + 1 })}
              placeholder={t("Übersetzung (optional)")}
              onChange={(ev) => setExamples(examples.map((x, j) => (j === i ? { ...x, translation: ev.target.value } : x)))}
            />
          </div>
        ))}
        <button type="button" className="small-btn" onClick={() => setExamples([...examples, { text: "", translation: "" }])} disabled={examples.length >= 20}><IconPlus size={15} aria-hidden /> {t("Beispielsatz")}</button>
      </div>
      <label>
        {t("Persönliche Notiz")}
        <textarea className="note" value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} maxLength={2000} placeholder={t("Eselsbrücke, Kontext, woher du das Wort kennst …")} />
      </label>
      <CardExtrasNotes card={card} />
      <div className="row ce-actions">
        <button className="primary small-btn" onClick={save}>{t("Speichern")}</button>
        <button className="small-btn" onClick={onDone}>{t("Abbrechen")}</button>
      </div>
      <div className="muted small">
        {card.lexemeId
          ? t("Verknüpft mit dem Wörterbuch. Deine Änderungen gelten nur für dich; nicht geänderte Felder übernehmen neue Wörterbuchwerte.")
          : t("Dieses Wort fehlt im Wörterbuch. Sobald es dort auftaucht, wird es automatisch verknüpft.")}
      </div>
      <div className="row">
        {!card.lexemeId && (
          <button
            className="small-btn"
            disabled={!status.online || !card.gloss}
            title={!card.gloss ? t("Zuerst eine Bedeutung eintragen") : undefined}
            onClick={() =>
              suggest(
                { kind: "lexeme", lang: card.lang, lemma: card.lemma, pos: "", glossLang: cardGlossLang(card, user.nativeLang), gloss: card.gloss, romanization: card.pronunciation },
                t("Wort"),
              )
            }
          >
            {t("Ins Wörterbuch vorschlagen")}
          </button>
        )}
        {card.lexemeId && custom.has("gloss") && card.gloss && (
          <button className="small-btn" disabled={!status.online} onClick={() => suggest({ kind: "sense", lexemeId: card.lexemeId, glossLang: cardGlossLang(card, user.nativeLang), gloss: card.gloss }, t("Bedeutung"))}>
            {t("Bedeutung fürs Wörterbuch vorschlagen")}
          </button>
        )}
        {card.lexemeId && custom.has("pronunciation") && card.pronunciation && (
          <button className="small-btn" disabled={!status.online} onClick={() => suggest({ kind: "pronunciation", lexemeId: card.lexemeId, romanization: card.pronunciation }, t("Aussprache"))}>
            {t("Aussprache vorschlagen")}
          </button>
        )}
      </div>
      {msg && <div className="muted small" role="status">{msg}</div>}
    </div>
  );
}

/** Im Editor: verlinkte Notizen der Karte (Anlegen/Verknüpfen geschieht auf der Notizen-Seite). */
function CardExtrasNotes({ card }: { card: CardRow }) {
  return (
    <div className="muted small">
      <Link to={`/notes/new?card=${card.id}`}>{t("Allgemeine Notiz zu diesem Wort anlegen")}</Link>
    </div>
  );
}
