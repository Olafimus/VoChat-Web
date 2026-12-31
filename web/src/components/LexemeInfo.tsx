import { Recordings } from "./Recordings";
import { useEffect, useState } from "react";
import { useLiveQuery } from "@tanstack/react-db";
import { formReading, groupForms, RELATION_KINDS, RELATION_LABEL, withFurigana, wordRomaji, type LangCode, type LexemeDetail, type RelationKind } from "@vochat/shared";
import { api } from "../api/client";
import { dict } from "../lib/dict";
import { useSession } from "../session";
import { langName, t, translateMessage, tx } from "../lib/i18n";
import { grammarText } from "../lib/display";
import type { CardRow } from "../local/collections";
import { addCardFromLexeme, hasCardWord } from "../lib/cards";
import { TapWord } from "./TapWords";
import { CefrBadge, GlossLangTag, Lemma, Romaji, Sentence, Translation } from "./ui";
import { IconPlus } from "./icons";

export type LoadedLexeme = LexemeDetail & { offline?: boolean };

/** Eintrag laden (vom Gerät oder vom Server); `null`, solange er lädt oder ohne `lexemeId`. */
export function useLexemeDetail(lexemeId: number | null, lang: LangCode): { detail: LoadedLexeme | null; error: string | null } {
  const { user } = useSession();
  const [state, setState] = useState<{ id: number; detail: LoadedLexeme | null; error: string | null } | null>(null);
  useEffect(() => {
    if (lexemeId === null) return;
    let alive = true;
    dict
      .lexeme(lang, lexemeId, user.nativeLang)
      .then((detail) => alive && setState({ id: lexemeId, detail, error: null }))
      .catch(() => alive && setState({ id: lexemeId, detail: null, error: t("Details nicht verfügbar (offline?)") }));
    return () => {
      alive = false;
    };
  }, [lang, user.nativeLang, lexemeId]);
  return state && state.id === lexemeId ? state : { detail: null, error: null };
}

/** Bedeutungen je Sprache; die Muttersprache steht zuerst (die API liefert sie in dieser Reihenfolge). */
export function groupSenses(detail: LexemeDetail): [string, LexemeDetail["senses"]][] {
  const groups = new Map<string, LexemeDetail["senses"]>();
  for (const s of detail.senses) groups.set(s.glossLang, [...(groups.get(s.glossLang) ?? []), s]);
  return [...groups];
}

/** „Form von …“ bzw. „Auch: Plural von …“ mit Sprung zum Grundwort. */
export function FormOf({ detail, lang, onOpen }: { detail: LexemeDetail; lang: LangCode; onOpen: (id: number) => void }) {
  if (!detail.formOf) return null;
  const { formOf, formOwn } = detail;
  return (
    <div>
      <button type="button" className="link" onClick={() => onOpen(formOf.lexemeId)}>
        {formOwn
          ? tx("Auch: {form} von {word}", { form: formOf.label ? grammarText(formOf.label) : t("Form"), word: <Lemma lang={lang} romaji={false} furigana={withFurigana(formOf.lemma, formOf.romanization)}>{formOf.lemma}</Lemma> })
          : tx("Form von {word}", { word: <Lemma lang={lang} romaji={false} furigana={withFurigana(formOf.lemma, formOf.romanization)}>{formOf.lemma}</Lemma> })}
        {formOf.romanization ? ` [${formOf.romanization}]` : ""}{" "}
        {lang === "ja" && <Romaji text={wordRomaji(formOf.lemma, formOf.romanization)} />}
        {formOf.gloss ? ` – ${formOf.gloss}` : ""}
      </button>
      {!formOwn && formOf.label && <div className="muted small">{grammarText(formOf.label)}</div>}
    </div>
  );
}

export const hasDictForms = (d: LexemeDetail) => !!d.forms?.length || !!d.formLexemes?.length;

/** Vollansicht eines Eintrags: Bedeutungen (nach Sprache gruppiert), Beispielsätze, Kategorien. */
export function LexemeInfo({ lexemeId, lang }: { lexemeId: number; lang: LangCode }) {
  const { user } = useSession();
  // Zu Grundwort oder Form wechseln, ohne die umgebende Ansicht zu verlassen; „zurück“ geht den Weg rückwärts.
  const [trail, setTrail] = useState<number[]>([]);
  const currentId = trail.length > 0 ? trail[trail.length - 1] : lexemeId;

  useEffect(() => setTrail([]), [lexemeId]);

  const open = (id: number) => setTrail((prev) => [...prev, id]);
  const back = () => setTrail((prev) => prev.slice(0, -1));
  const { detail, error } = useLexemeDetail(currentId, lang);

  // Eigene Bedeutung und nur zusätzlich Form eines anderen Worts.
  const formOwn = !!detail?.formOwn;
  const backLink = trail.length > 0 && (
    <button type="button" className="link small" onClick={back}>{t("‹ zurück")}</button>
  );
  if (error) return <div className="muted small">{error}</div>;
  if (!detail) return <div className="muted small">{backLink} {t("Lade Details …")}</div>;

  return (
    <div className="info">
      {backLink}
      <FormOf detail={detail} lang={lang} onOpen={open} />
      {(detail.romanization || detail.ipa) && (
        <div className="muted small">
          {t("Aussprache: {value}", { value: [detail.romanization, detail.ipa ? `IPA ${detail.ipa}` : null].filter(Boolean).join(" · ") })}{" "}
          {lang === "ja" && <Romaji text={wordRomaji(detail.lemma, detail.romanization)} />}
        </div>
      )}
      <Recordings lexemeId={detail.id} lemma={detail.lemma} />
      {groupSenses(detail).map(([glossLang, list]) => (
        <div key={glossLang}>
          {glossLang !== user.nativeLang && (
            <div className="small">
              <GlossLangTag lang={glossLang} /> <span className="muted">{langName(glossLang)}</span>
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
              <Sentence lang={lang} text={e.text} furigana={e.furigana} romaji={e.romanization} />
              {e.translation && <div className="muted small"><Translation text={e.translation} lang={e.translationLang} /></div>}
            </li>
          ))}
        </ul>
      )}
      <DictForms detail={detail} collapsed={formOwn} lang={lang} onOpen={open} />
      {detail.relations && detail.relations.length > 0 && <Relations relations={detail.relations} lang={lang} />}
      {detail.categories.length > 0 && (
        <div className="chips">
          {detail.categories.slice(0, 12).map((c) => (
            <span key={c.name} className="chip">{c.name}</span>
          ))}
        </div>
      )}
      <CefrBadge level={detail.cefr} lang={lang} />
      {detail.offline && <div className="muted small">{t("Offline aus den Daten auf diesem Gerät – ohne Beispielsätze.")}</div>}
    </div>
  );
}

export function DictForms({ detail, collapsed, lang, onOpen }: { detail: LexemeDetail; collapsed: boolean; lang: LangCode; onOpen: (id: number) => void }) {
  if (!hasDictForms(detail)) return null;
  return <Forms key={detail.id} forms={detail.forms ?? []} formLexemes={detail.formLexemes ?? []} base={detail.formOf ? { lemma: detail.formOf.lemma, reading: detail.formOf.romanization } : { lemma: detail.lemma, reading: detail.romanization }} rootLemma={detail.formOf?.lemma ?? null} currentId={detail.id} collapsed={collapsed} lang={lang} onOpen={onOpen} />;
}

/**
 * Konjugation, Deklination, Steigerung – gruppiert, standardmäßig eingeklappt. Hat das Wort eigene Formen-Einträge
 * (کنم, کردم …), stehen sie als Liste obenan und der Abschnitt ist offen.
 */
function Forms({
  forms,
  formLexemes,
  base,
  rootLemma,
  currentId,
  collapsed,
  lang,
  onOpen,
}: {
  forms: NonNullable<LexemeDetail["forms"]>;
  formLexemes: NonNullable<LexemeDetail["formLexemes"]>;
  /** Grundwort der Formen, für deren Lesung. */
  base: { lemma: string; reading: string | null };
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
        {rootLemma ? tx("Formen von {word}", { word: <Lemma lang={lang}>{rootLemma}</Lemma> }) : t("Formen")} <span className="muted small">({entries.length > 0 ? entries.length : forms.length})</span>
      </summary>
      {entries.length > 0 && (
        <ul className="form-lexemes">
          {entries.map((f) => (
            <li key={f.lexemeId}>
              {f.lexemeId === currentId ? (
                <strong aria-current="true">
                  <Lemma lang={lang} romaji={wordRomaji(f.form, f.romanization)} furigana={withFurigana(f.form, f.romanization)}>{f.form}</Lemma>
                  {f.romanization ? ` [${f.romanization}]` : ""}
                </strong>
              ) : (
                <button type="button" className="link" onClick={() => onOpen(f.lexemeId)}>
                  <Lemma lang={lang} romaji={wordRomaji(f.form, f.romanization)} furigana={withFurigana(f.form, f.romanization)}>{f.form}</Lemma>
                  {f.romanization ? ` [${f.romanization}]` : ""}
                </button>
              )}
              {f.label && <span className="muted small"><span className="form-dash"> – </span>{grammarText(f.label)}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="form-groups">
        {groups.map((g) => (
          <section key={g.title} className="form-group">
            <h4>{grammarText(g.title)}</h4>
            <table>
              <tbody>
                {g.rows.map((r) => (
                  <tr key={r.label || r.forms.join()}>
                    {r.label && <th scope="row">{grammarText(r.label)}</th>}
                    <td colSpan={r.label ? 1 : 2}>
                      <FormList forms={r.forms} lang={lang} base={base} />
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
function FormList({ forms, lang, base }: { forms: string[]; lang: LangCode; base: { lemma: string; reading: string | null } }) {
  const [all, setAll] = useState(false);
  const shown = all ? forms : forms.slice(0, 3);
  return (
    <>
      <Lemma lang={lang} romaji={lang === "ja" && shown.map((f) => wordRomaji(f, formReading(f, base.lemma, base.reading))).filter(Boolean).join(", ")} furigana={shown.map((f) => withFurigana(f, formReading(f, base.lemma, base.reading))).join(", ")}>{shown.join(", ")}</Lemma>
      {forms.length > 3 && (
        <button type="button" className="link small more-forms" aria-expanded={all} onClick={() => setAll(!all)}>
          {" "}
          {all ? t("weniger") : t("+{n} weitere", { n: forms.length - 3 })}
        </button>
      )}
    </>
  );
}

/** Synonyme, Gegenteile, verwandte Wörter … – mit „+ Lernen“, wenn das Ziel im Wörterbuch steht. */
export function Relations({ relations, lang }: { relations: NonNullable<LexemeDetail["relations"]>; lang: LangCode }) {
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
          <span className="muted small relation-kind">{translateMessage(RELATION_LABEL[kind as RelationKind])}</span>
          {list.map((r) => {
            const have = hasCardWord(cards, lang, r.lemma, r.lexemeId);
            return (
              <span key={r.lemma} className={`chip relation ${have ? "have" : ""}`}>
                <TapWord lang={lang} word={r.lemma} parts={[{ text: r.lemma }]}><Lemma lang={lang}>{r.lemma}</Lemma></TapWord>
                {r.lexemeId && !have && (
                  <button type="button" className="chip-x" aria-label={t("{word} lernen", { word: r.lemma })} title={t("Lernen")} disabled={busy === r.lexemeId} onClick={() => learn(r.lexemeId!)}>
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
