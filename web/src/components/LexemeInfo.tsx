import { Recordings } from "./Recordings";
import { useEffect, useState } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { groupForms, LANGUAGES, RELATION_KINDS, RELATION_LABEL, type LangCode, type LexemeDetail, type RelationKind } from "@vochat/shared";
import { api } from "../api/client";
import { useSession } from "../session";
import type { CardRow } from "../local/collections";
import { addCardFromLexeme, hasCardWord } from "../lib/cards";
import { CefrBadge, GlossLangTag, Lemma } from "./ui";
import { IconPlus } from "./icons";

/** Vollansicht eines Eintrags: Bedeutungen (nach Sprache gruppiert), Beispielsätze, Kategorien. */
export function LexemeInfo({ lexemeId, lang }: { lexemeId: number; lang: LangCode }) {
  const { user } = useSession();
  const [detail, setDetail] = useState<LexemeDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Zu Grundwort oder Form wechseln, ohne die umgebende Ansicht zu verlassen; „zurück“ geht den Weg rückwärts.
  const [trail, setTrail] = useState<number[]>([]);
  const currentId = trail.length > 0 ? trail[trail.length - 1] : lexemeId;

  useEffect(() => setTrail([]), [lexemeId]);

  const open = (id: number) => {
    setDetail(null);
    setTrail((t) => [...t, id]);
  };
  const back = () => {
    setDetail(null);
    setTrail((t) => t.slice(0, -1));
  };

  useEffect(() => {
    let alive = true;
    api
      .lexeme(currentId, user.nativeLang)
      .then((d) => alive && setDetail(d))
      .catch(() => alive && setError("Details nicht verfügbar (offline?)"));
    return () => {
      alive = false;
    };
  }, [user.nativeLang, currentId]);

  // Eigene Bedeutung und nur zusätzlich Form eines anderen Worts.
  const formOwn = !!detail?.formOwn;
  const backLink = trail.length > 0 && (
    <button type="button" className="link small" onClick={back}>‹ zurück</button>
  );
  if (error) return <div className="muted small">{error}</div>;
  if (!detail) return <div className="muted small">{backLink} Lade Details …</div>;

  // Bedeutungen je Sprache; die Muttersprache steht zuerst (die API liefert sie in dieser Reihenfolge).
  const senseGroups = new Map<string, typeof detail.senses>();
  for (const s of detail.senses) senseGroups.set(s.glossLang, [...(senseGroups.get(s.glossLang) ?? []), s]);

  return (
    <div className="info">
      {backLink}
      {detail.formOf && (
        <div>
          <button type="button" className="link" onClick={() => open(detail.formOf!.lexemeId)}>
            {formOwn ? `Auch: ${detail.formOf.label ?? "Form"} von ` : "Form von "}<Lemma lang={lang}>{detail.formOf.lemma}</Lemma>
            {detail.formOf.romanization ? ` [${detail.formOf.romanization}]` : ""}
            {detail.formOf.gloss ? ` – ${detail.formOf.gloss}` : ""}
          </button>
          {!formOwn && detail.formOf.label && <div className="muted small">{detail.formOf.label}</div>}
        </div>
      )}
      {(detail.romanization || detail.ipa) && (
        <div className="muted small">
          Aussprache: {[detail.romanization, detail.ipa ? `IPA ${detail.ipa}` : null].filter(Boolean).join(" · ")}
        </div>
      )}
      <Recordings lexemeId={detail.id} lemma={detail.lemma} />
      {[...senseGroups].map(([glossLang, list]) => (
        <div key={glossLang}>
          {glossLang !== user.nativeLang && (
            <div className="small">
              <GlossLangTag lang={glossLang} /> <span className="muted">{LANGUAGES[glossLang as LangCode]?.name ?? glossLang}</span>
            </div>
          )}
          <ol className="senses">
            {list.slice(0, 12).map((s) => (
              <li key={`${s.glossLang}-${s.position}-${s.gloss}`}>{s.gloss}</li>
            ))}
          </ol>
        </div>
      ))}
      {detail.examples.length > 0 && (
        <ul className="examples">
          {detail.examples.slice(0, 6).map((e, i) => (
            <li key={i}>
              <Lemma lang={lang}>{e.text}</Lemma>
              {e.translation && <div className="muted small">{e.translation}</div>}
            </li>
          ))}
        </ul>
      )}
      {((detail.forms && detail.forms.length > 0) || (detail.formLexemes && detail.formLexemes.length > 0)) && (
        <Forms key={detail.id} forms={detail.forms ?? []} formLexemes={detail.formLexemes ?? []} rootLemma={detail.formOf?.lemma ?? null} currentId={detail.id} collapsed={formOwn} lang={lang} onOpen={open} />
      )}
      {detail.relations && detail.relations.length > 0 && <Relations relations={detail.relations} lang={lang} />}
      {detail.categories.length > 0 && (
        <div className="chips">
          {detail.categories.slice(0, 12).map((c) => (
            <span key={c.name} className="chip">{c.name}</span>
          ))}
        </div>
      )}
      <CefrBadge level={detail.cefr} lang={lang} />
    </div>
  );
}

/**
 * Konjugation, Deklination, Steigerung – gruppiert, standardmäßig eingeklappt. Hat das Wort eigene Formen-Einträge
 * (کنم, کردم …), stehen sie als Liste obenan und der Abschnitt ist offen.
 */
function Forms({
  forms,
  formLexemes,
  rootLemma,
  currentId,
  collapsed,
  lang,
  onOpen,
}: {
  forms: NonNullable<LexemeDetail["forms"]>;
  formLexemes: NonNullable<LexemeDetail["formLexemes"]>;
  /** Gesetzt, wenn der aktuelle Eintrag selbst eine Form ist: dann zeigt der Abschnitt die Formen des Roots. */
  rootLemma: string | null;
  currentId: number;
  /** Wort mit eigener Bedeutung: Familie des Roots nur auf Wunsch aufklappen. */
  collapsed: boolean;
  lang: LangCode;
  onOpen: (id: number) => void;
}) {
  const groups = groupForms(forms, lang);
  const seen = new Set<string>();
  const entries = formLexemes.filter((f) => !seen.has(f.form) && !!seen.add(f.form));
  return (
    <details className="forms" open={entries.length > 0 && !collapsed}>
      <summary>
        Formen{rootLemma && <> von <Lemma lang={lang}>{rootLemma}</Lemma></>} <span className="muted small">({entries.length > 0 ? entries.length : forms.length})</span>
      </summary>
      {entries.length > 0 && (
        <ul className="form-lexemes">
          {entries.map((f) => (
            <li key={f.lexemeId}>
              {f.lexemeId === currentId ? (
                <strong aria-current="true">
                  <Lemma lang={lang}>{f.form}</Lemma>
                  {f.romanization ? ` [${f.romanization}]` : ""}
                </strong>
              ) : (
                <button type="button" className="link" onClick={() => onOpen(f.lexemeId)}>
                  <Lemma lang={lang}>{f.form}</Lemma>
                  {f.romanization ? ` [${f.romanization}]` : ""}
                </button>
              )}
              {f.label && <span className="muted small"> – {f.label}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="form-groups">
        {groups.map((g) => (
          <section key={g.title} className="form-group">
            <h4>{g.title}</h4>
            <table>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.label || r.forms.join()}>
                    {r.label && <th scope="row">{r.label}</th>}
                    <td colSpan={r.label ? 1 : 2}>
                      <FormList forms={r.forms} lang={lang} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </details>
  );
}

/** Höchstens drei Formen je Zeile; der Rest (z. B. Imperativ mit angehängten Pronomen) zum Aufklappen. */
function FormList({ forms, lang }: { forms: string[]; lang: LangCode }) {
  const [all, setAll] = useState(false);
  const shown = all ? forms : forms.slice(0, 3);
  return (
    <>
      <Lemma lang={lang}>{shown.join(", ")}</Lemma>
      {forms.length > 3 && (
        <button type="button" className="link small more-forms" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? " weniger" : ` +${forms.length - 3} weitere`}
        </button>
      )}
    </>
  );
}

/** Synonyme, Gegenteile, verwandte Wörter … – mit „+ Lernen“, wenn das Ziel im Wörterbuch steht. */
function Relations({ relations, lang }: { relations: NonNullable<LexemeDetail["relations"]>; lang: LangCode }) {
  const { collections, user } = useSession();
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const [busy, setBusy] = useState<number | null>(null);
  const learn = async (id: number) => {
    setBusy(id);
    try {
      addCardFromLexeme(collections, await api.lexeme(id, user.nativeLang), lang, "relation", user.nativeLang);
    } finally {
      setBusy(null);
    }
  };
  const byKind = RELATION_KINDS.map((k) => [k, relations.filter((r) => r.kind === k)] as const).filter(([, list]) => list.length > 0);
  return (
    <div className="relations stack">
      {byKind.map(([kind, list]) => (
        <div key={kind} className="row relation-row">
          <span className="muted small relation-kind">{RELATION_LABEL[kind as RelationKind]}</span>
          {list.map((r) => {
            const have = hasCardWord(cards, lang, r.lemma, r.lexemeId);
            return (
              <span key={r.lemma} className={`chip relation ${have ? "have" : ""}`}>
                <Lemma lang={lang}>{r.lemma}</Lemma>
                {r.lexemeId && !have && (
                  <button type="button" className="chip-x" aria-label={`${r.lemma} lernen`} title="Lernen" disabled={busy === r.lexemeId} onClick={() => learn(r.lexemeId!)}>
                    <IconPlus size={13} />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
