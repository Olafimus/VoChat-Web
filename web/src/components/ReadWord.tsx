import { useId, useState, type ReactNode } from "react";
import { LANGUAGES, cleanReading, wordContext, type LangCode } from "@vochat/shared";
import { Lemma } from "./ui";
import { t } from "../lib/i18n";

/** Der Satz aus dem Text, in dem das Wort steht; das Wort ist hervorgehoben. */
function Context({ text, word, lang }: { text: string; word: string; lang: LangCode }) {
  const found = wordContext(text, word);
  if (!found) return null;
  return (
    <p className="read-context">
      <span lang={lang} dir={LANGUAGES[lang].dir}>
        {found.before}
        <mark>{found.word}</mark>
        {found.after}
      </span>
      {found.count > 1 && <span className="muted small">{t("steht {count}-mal im Text", { count: found.count })}</span>}
    </p>
  );
}

/**
 * Ein gelesenes Wort, das nicht im Wörterbuch steht: mit Satz und der Möglichkeit, es selbst zu berichtigen.
 * `children` sind die weiteren Entscheidungen (Vorschläge, behalten); sie weichen, solange die Eingabe offen ist.
 */
export function ReadWord({ word, meaning, text, lang, unsure, lead, children, onCorrect }: {
  word: string;
  /** Übersetzung der wahrscheinlichsten Lesart oder ein Feld, um sie einzugeben. */
  meaning: ReactNode;
  text: string;
  lang: LangCode;
  unsure?: boolean;
  lead?: ReactNode;
  children?: ReactNode;
  onCorrect: (word: string, by: string) => Promise<void>;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const inputId = useId();
  const reading = draft === null ? null : cleanReading(draft);

  const submit = async () => {
    if (!reading || busy) return;
    setBusy(true);
    try {
      await onCorrect(word, reading);
      setDraft(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <li className="read-word">
      <div className="read-head">
        {lead}
        <Lemma lang={lang}>{word}</Lemma>
        <span className="read-meaning">{meaning}</span>
        {unsure && <span className="muted small">{t("unsicher gelesen")}</span>}
      </div>
      <Context text={text} word={word} lang={lang} />
      {draft === null ? (
        <div className="read-actions">
          {children}
          <button className="chip" onClick={() => setDraft(word)}>{t("Anders schreiben")}</button>
        </div>
      ) : (
        <form className="read-edit" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <label htmlFor={inputId} className="small">{t("Richtig ist")}</label>
          <input
            id={inputId}
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Escape") setDraft(null); }}
            lang={lang}
            dir={LANGUAGES[lang].dir}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            spellCheck={false}
          />
          <button type="submit" className="primary" disabled={!reading || busy}>{t("Ersetzen")}</button>
          <button type="button" disabled={busy} onClick={() => setDraft(null)}>{t("Abbrechen")}</button>
        </form>
      )}
    </li>
  );
}
