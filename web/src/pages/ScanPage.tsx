import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useLiveQuery } from "@tanstack/react-db";
import { LANGUAGES, lemmaKey, nextPartTitle, PATH_SEPARATOR, replaceWord, tokenize, type Cefr, type ExtractResult, type FormMatch, type LangCode, type LexemeSummary, type WordSuggestion } from "@vochat/shared";
import { extract } from "../api/client";
import { langName, t, tn, tx } from "../lib/i18n";
import { grammarText } from "../lib/display";
import { useSession } from "../session";
import { useActiveLang } from "../lib/lang";
import { addCardFromLexeme, addOwnWord, hasCardWord } from "../lib/cards";
import { newMediaCollection, resolveParent, useCollectionTree } from "../lib/collections";
import { recognize } from "../lib/ocr";
import type { CardRow } from "../local/collections";
import { Empty, GlossLangTag, Lemma } from "../components/ui";
import { NO_PARENT, ParentPicker, type ParentChoice } from "../components/ParentPicker";
import { LearnNow, type MissingItem } from "../components/WordList";
import { ReadWord } from "../components/ReadWord";
import { WordView } from "../components/WordView";
import { IconScan } from "../components/icons";

const STATUS_LABEL: Record<string, string> = {
  "loading tesseract core": t("Lade Texterkennung"),
  "initializing tesseract": t("Starte Texterkennung"),
  "loading language traineddata": t("Lade Sprachdaten"),
  "initializing api": t("Bereite vor"),
  orientation: t("Bestimme Leserichtung"),
  "recognizing text": t("Erkenne Text"),
};

interface Analysis {
  known: LexemeSummary[];
  fresh: LexemeSummary[];
  missing: string[];
  /** Eigene Wörter ohne Wörterbucheintrag, die schon gelernt werden (z. B. Namen von früheren Seiten). */
  knownOwn: string[];
  /** Unbekannt und schlecht lesbar: vermutlich Erkennungsfehler. */
  unsure: string[];
  forms: Record<number, FormMatch[]>;
  /** Vermutete Lesefehler: Wort aus dem Text → Vorschläge. Diese Wörter stehen nicht in `missing`/`unsure`. */
  guesses: { word: string; unsure: boolean; options: WordSuggestion[] }[];
  offline: boolean;
}

/** Zuletzt gewählte übergeordnete Sammlung je Sprache: Buchseiten kommen meist nacheinander. */
const parentKey = (lang: string) => `vochat.scanParent.${lang}`;

const byRank = (a: LexemeSummary, b: LexemeSummary) => (a.frequencyRank ?? 1e9) - (b.frequencyRank ?? 1e9);

/** Übersetzung eines Vorschlags; bei zwei Wörtern beide („und + Bericht“). Gibt es sie nur auf Englisch, steht das Kürzel davor. */
function Meaning({ option, native }: { option: WordSuggestion; native: LangCode }) {
  return option.words.map(({ lexeme }, i) => (
    <span key={lexeme.id}>
      {i > 0 && " + "}
      {lexeme.gloss && lexeme.glossLang && lexeme.glossLang !== native && <><GlossLangTag lang={lexeme.glossLang} />{" "}</>}
      {lexeme.gloss ?? t("ohne Übersetzung")}
    </span>
  ));
}

/** So steht das Wort im Text, mit grammatischer Bestimmung. */
function TextForms({ forms, lang, unsure }: { forms: FormMatch[] | undefined; lang: LangCode; unsure?: boolean }) {
  if (!forms?.length) return unsure ? <span className="muted small">{t("unsicher gelesen")}</span> : null;
  return (
    <span className="muted small">
      {t("im Text:")}{" "}
      {forms.map((f, i) => (
        <span key={`${f.form}-${f.label}`}>
          {i > 0 && " · "}
          <Lemma lang={lang}>{f.form}</Lemma>
          {f.label && ` (${grammarText(f.label)})`}
        </span>
      ))}
      {unsure && ` · ${t("unsicher gelesen")}`}
    </span>
  );
}

/**
 * Foto → Vokabeln: Buchseite, Schild oder Speisekarte fotografieren, Text erkennen (auf dem Gerät),
 * Wörter mit dem Wörterbuch (inkl. gebeugter Formen) und der eigenen Sammlung abgleichen und die
 * unbekannten mit einem Tipp lernen. Weder Foto noch Text werden gespeichert – nur die Wortliste.
 */
export function ScanPage() {
  const { collections, user } = useSession();
  const [lang] = useActiveLang(); // Fokussprache
  const cards = (useLiveQuery(() => collections.cards).data ?? []) as CardRow[];
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ status: string; value: number } | null>(null);
  const [text, setText] = useState("");
  const [confidence, setConfidence] = useState<number | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [msg, setMsg] = useState<string | null>(null);
  /** Zuletzt in die Lernliste übernommene Wörter. */
  const [taken, setTaken] = useState<MissingItem[]>([]);
  const tree = useCollectionTree();
  const [pickedParent, setPickedParent] = useState<ParentChoice | null>(null);
  const remembered = localStorage.getItem(parentKey(lang));
  const candidate = pickedParent ?? (remembered ? { id: remembered, newTitle: null } : NO_PARENT);
  // Gelöschte oder anderssprachige Sammlungen nicht mehr anbieten.
  const parent = candidate.id && tree.get(candidate.id)?.lang !== lang ? NO_PARENT : candidate;
  const [typedTitle, setTypedTitle] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ id: string; label: string; items: MissingItem[] } | null>(null);
  // Solange nichts getippt ist: die nächste Seite vorschlagen („Seite 12“ → „Seite 13“).
  const title = typedTitle ?? (parent.id && !saved ? nextPartTitle(tree.children(parent.id).map((c) => c.title)) : "");
  const startOver = () => {
    setText("");
    setAnalysis(null);
    setConfidence(null);
    setTypedTitle(null);
    setSaved(null);
    setTaken([]);
    unsureKeys.current.clear();
    keptKeys.current.clear();
  };
  // Wortschlüssel, die die Texterkennung nur unsicher gelesen hat (über mehrere Fotos gesammelt).
  const unsureKeys = useRef(new Set<string>());
  // Ausdrücklich behaltene oder selbst eingegebene Wörter: keine Vorschläge mehr, auch nicht beim erneuten Auswerten.
  const keptKeys = useRef(new Set<string>());

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    // Schon als Sammlung gespeichert: Das nächste Foto ist eine neue Seite, sonst wird der Text fortgesetzt.
    const previous = saved ? "" : text.trim();
    if (saved) startOver();
    setMsg(null);
    setAnalysis(null);
    if (preview) URL.revokeObjectURL(preview);
    setPreview(URL.createObjectURL(file));
    setProgress({ status: t("Lade Texterkennung"), value: 0 });
    try {
      const r = await recognize(file, lang, (status, value) => setProgress({ status: STATUS_LABEL[status] ?? status, value }));
      for (const w of r.unsure) for (const token of tokenize(w)) unsureKeys.current.add(lemmaKey(token));
      const all = [previous, r.text.trim()].filter(Boolean).join("\n\n");
      setText(all);
      setConfidence(Math.round(r.confidence));
      if (r.text.trim()) await analyze(all);
      else setMsg(t("Auf dem Bild wurde kein Text erkannt. Näher herangehen und für gleichmäßiges Licht sorgen."));
    } catch (e) {
      setMsg(t("Texterkennung fehlgeschlagen: {error}", { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setProgress(null);
    }
  };

  // Selbst eingegebene Übersetzungen (Wortschlüssel → Text); bleiben für die nächsten Seiten stehen.
  const [typedGloss, setTypedGloss] = useState<Record<string, string>>({});
  /** Übersetzungen eigener Wörter aus früheren Sammlungen: Namen kommen auf jeder Seite wieder vor. */
  const savedGloss = useMemo(() => {
    const out = new Map<string, string>();
    for (const c of tree.roots.flatMap((r) => tree.branch(r.id)))
      for (const i of c.items) if (i.lang === lang && !i.lexemeId && i.gloss) out.set(lemmaKey(i.lemma), i.gloss);
    for (const c of cards) if (c.lang === lang && !c.deleted && !c.lexemeId && c.gloss) out.set(lemmaKey(c.lemma), c.gloss);
    return out;
  }, [tree, cards, lang]);
  const glossOf = (w: string) => typedGloss[lemmaKey(w)] ?? savedGloss.get(lemmaKey(w)) ?? "";
  /** Wer eine Übersetzung eintippt, will das Wort haben: gleich mit auswählen. */
  const typeGloss = (w: string, value: string) => {
    setTypedGloss((prev) => ({ ...prev, [lemmaKey(w)]: value }));
    if (value.trim()) setSelected((prev) => new Set(prev).add(`w:${w}`));
  };

  const isUnsure = (w: string) => unsureKeys.current.has(lemmaKey(w));
  const readable = (m: LexemeSummary, forms: Record<number, FormMatch[]>) => (forms[m.id]?.length ? forms[m.id]!.some((f) => !isUnsure(f.form)) : !isUnsure(m.lemma));

  const analyze = async (text: string) => {
    const tokens = tokenize(text, 2000);
    let result: ExtractResult;
    let offline = false;
    try {
      result = await extract(lang, text, user.nativeLang, true);
    } catch {
      // Offline: nur mit der eigenen Sammlung abgleichen.
      offline = true;
      result = { matches: [], unknown: tokens };
    }
    const known: LexemeSummary[] = [];
    const fresh: LexemeSummary[] = [];
    for (const m of result.matches) (hasCardWord(cards, lang, m.lemma, m.id) ? known : fresh).push(m);
    fresh.sort(byRank);
    const own = result.unknown.filter((w) => !hasCardWord(cards, lang, w));
    const knownOwn = result.unknown.filter((w) => hasCardWord(cards, lang, w));
    const ownKnown = knownOwn.length;
    const options = (w: string) => (keptKeys.current.has(lemmaKey(w)) ? [] : (result.suggestions?.[w] ?? []));
    const open = own.filter((w) => options(w).length === 0);
    const missing = open.filter((w) => !isUnsure(w));
    const forms = result.forms ?? {};
    const guesses = own.filter((w) => options(w).length > 0).map((w) => ({ word: w, unsure: isUnsure(w), options: options(w) }));
    setAnalysis({ known, fresh, missing, knownOwn, unsure: open.filter(isUnsure), forms, guesses, offline });
    // Schlecht lesbare Treffer nicht vorauswählen: Sie können aus einem Lesefehler entstanden sein.
    setSelected(new Set(fresh.filter((m) => readable(m, forms)).map((m) => `l:${m.id}`)));
    setMsg(
      offline
        ? t("Offline: {known} Wörter kennst du schon, {fresh} sind neu. Mit Verbindung werden auch gebeugte Formen erkannt.", { known: ownKnown, fresh: missing.length })
        : null,
    );
  };

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  /** Berichtigung: im Text ersetzen und die richtigen Wörter einordnen. Alle anderen Entscheidungen bleiben stehen. */
  const applyReading = (word: string, by: string, words: { lexeme: LexemeSummary; forms: FormMatch[] }[], unlisted: string[] = []) => {
    const isKnown = (m: LexemeSummary) => hasCardWord(cards, lang, m.lemma, m.id);
    const own = unlisted.filter((w) => !hasCardWord(cards, lang, w));
    setText((prev) => replaceWord(prev, word, by));
    setAnalysis((a) => {
      if (!a) return a;
      const listed = new Set([...a.known, ...a.fresh].map((m) => m.id));
      const added = words.map((w) => w.lexeme).filter((m) => !listed.has(m.id));
      const forms = { ...a.forms };
      for (const { lexeme, forms: found } of words) {
        for (const form of found) {
          if (form.label === null && lemmaKey(form.form) === lemmaKey(lexeme.lemma)) continue;
          const list = forms[lexeme.id] ?? [];
          if (!list.some((f) => lemmaKey(f.form) === lemmaKey(form.form))) forms[lexeme.id] = [...list, form];
        }
      }
      const others = (list: string[]) => list.filter((w) => w !== word);
      const missing = others(a.missing);
      const missingKeys = new Set(missing.map(lemmaKey));
      return {
        ...a,
        forms,
        known: [...a.known, ...added.filter(isKnown)],
        fresh: [...a.fresh, ...added.filter((m) => !isKnown(m))].sort(byRank),
        missing: [...missing, ...own.filter((w) => !missingKeys.has(lemmaKey(w)))],
        unsure: others(a.unsure),
        guesses: a.guesses.filter((g) => g.word !== word),
      };
    });
    setSelected((prev) => {
      const next = new Set([...prev, ...words.filter((w) => !isKnown(w.lexeme)).map((w) => `l:${w.lexeme.id}`), ...own.map((w) => `w:${w}`)]);
      if (!own.includes(word)) next.delete(`w:${word}`);
      return next;
    });
  };

  const acceptGuess = (word: string, option: WordSuggestion) =>
    applyReading(word, option.text, option.words.map(({ lexeme, form }) => ({ lexeme, forms: [form] })));

  /** Selbst eingegebene Lesart: nachschlagen wie den erkannten Text; ohne Eintrag wird sie ein eigenes Wort. */
  const correctWord = async (word: string, by: string) => {
    for (const w of tokenize(by)) {
      keptKeys.current.add(lemmaKey(w));
      unsureKeys.current.delete(lemmaKey(w));
    }
    let found: ExtractResult;
    try {
      found = await extract(lang, by, user.nativeLang);
    } catch {
      found = { matches: [], unknown: tokenize(by) };
    }
    // Schon eingetippte Übersetzung an die neue Schreibung mitnehmen.
    const typed = typedGloss[lemmaKey(word)];
    if (typed && found.unknown.length === 1) setTypedGloss((prev) => ({ ...prev, [lemmaKey(found.unknown[0]!)]: typed }));
    applyReading(word, by, found.matches.map((lexeme) => ({ lexeme, forms: found.forms?.[lexeme.id] ?? [] })), found.unknown);
  };

  /** Kein Lesefehler (Name, seltenes Wort): zu den Wörtern ohne Eintrag. */
  const keepWord = (word: string) => {
    keptKeys.current.add(lemmaKey(word));
    unsureKeys.current.delete(lemmaKey(word));
    setAnalysis((a) => a && { ...a, missing: [...a.missing, word], guesses: a.guesses.filter((g) => g.word !== word) });
  };

  const itemOf = (m: LexemeSummary) => ({ lemma: m.lemma, lang, lexemeId: m.id, gloss: m.gloss, glossLang: m.glossLang, pronunciation: m.romanization, cefr: (m.cefr as Cefr | null) ?? null });

  const learnSelected = () => {
    if (!analysis) return;
    const words: MissingItem[] = [];
    for (const m of analysis.fresh) {
      if (!selected.has(`l:${m.id}`)) continue;
      if (!hasCardWord(cards, lang, m.lemma, m.id)) addCardFromLexeme(collections, m, lang, "scan", user.nativeLang);
      words.push(itemOf(m));
    }
    for (const w of [...analysis.missing, ...analysis.unsure]) {
      if (!selected.has(`w:${w}`)) continue;
      if (!hasCardWord(cards, lang, w)) addOwnWord(collections, { lang, lemma: w, gloss: glossOf(w), origin: "scan", native: user.nativeLang });
      words.push({ lemma: w, lang, lexemeId: null, gloss: glossOf(w).trim() || null, glossLang: user.nativeLang, pronunciation: null, cefr: null });
    }
    setMsg(null);
    setTaken(words);
    // Übernommene Wörter gehören jetzt zur Sammlung und stehen nicht mehr als neu da.
    const left = (w: string) => !selected.has(`w:${w}`);
    setAnalysis({
      ...analysis,
      known: [...analysis.known, ...analysis.fresh.filter((m) => selected.has(`l:${m.id}`))],
      fresh: analysis.fresh.filter((m) => !selected.has(`l:${m.id}`)),
      knownOwn: [...analysis.knownOwn, ...[...analysis.missing, ...analysis.unsure].filter((w) => !left(w))],
      missing: analysis.missing.filter(left),
      unsure: analysis.unsure.filter(left),
    });
    setSelected(new Set());
  };

  const saveCollection = () => {
    if (!analysis || !title.trim() || parent.newTitle?.trim() === "") return;
    const items: Parameters<typeof newMediaCollection>[0]["items"] = [
      ...analysis.known,
      ...analysis.fresh,
    ].map(itemOf);
    const seen = new Set(items.map((i) => lemmaKey(i.lemma)));
    // Schlecht lesbare Wörter nur, wenn sie bestätigt sind (angehakt oder übersetzt).
    const confirmed = analysis.unsure.filter((w) => selected.has(`w:${w}`) || typedGloss[lemmaKey(w)]?.trim());
    for (const w of [...analysis.missing, ...analysis.knownOwn, ...confirmed]) {
      if (seen.has(lemmaKey(w))) continue;
      seen.add(lemmaKey(w));
      const gloss = glossOf(w).trim() || null;
      items.push({ lemma: w, lang, lexemeId: null, gloss, glossLang: gloss ? user.nativeLang : null, pronunciation: null, cefr: null });
    }
    const parentId = resolveParent(collections, tree, parent, { lang, mediaType: "book", ownerName: user.name, glossLang: user.nativeLang });
    const above = parent.newTitle?.trim() || (parentId ? tree.label(parentId) : "");
    const row = newMediaCollection({
      parentId,
      kind: "media",
      mediaType: "book",
      title: title.trim(),
      description: "Aus einem Foto erstellt (nur Wortliste).", // i18n-ok: landet in der Datenbank
      lang,
      level: null,
      visibility: "private",
      ownerName: user.name,
      glossLang: user.nativeLang,
      items,
    });
    void collections.collections.insert(row);
    setSaved({ id: row.id, label: [above, row.title].filter(Boolean).join(PATH_SEPARATOR), items });
    setPickedParent({ id: parentId, newTitle: null });
    if (parentId) localStorage.setItem(parentKey(lang), parentId);
    else localStorage.removeItem(parentKey(lang));
    setTypedTitle("");
  };

  /** Wort ohne Eintrag: als eigenes Wort auswählen oder berichtigen. */
  const unlistedWord = (w: string) => (
    <ReadWord
      key={w}
      word={w}
      text={text}
      lang={lang}
      onCorrect={correctWord}
      meaning={<input value={glossOf(w)} maxLength={200} onChange={(e) => typeGloss(w, e.target.value)} placeholder={t("Übersetzung oder Name")} aria-label={t("Übersetzung für {word}", { word: w })} />}
      lead={<input type="checkbox" checked={selected.has(`w:${w}`)} onChange={() => toggle(`w:${w}`)} aria-label={t("{word} auswählen", { word: w })} />}
    />
  );

  const knownCount = analysis ? analysis.known.length + analysis.knownOwn.length : 0;
  const total = analysis ? knownCount + analysis.fresh.length + analysis.missing.length : 0;
  const knownPct = total ? Math.round((knownCount / total) * 100) : 0;

  return (
    <div className="stack">
      <section className="card stack">
        <h2 className="icon-title"><IconScan size={22} aria-hidden /> {t("Foto → Vokabeln")}</h2>
        <p className="muted small">
          {t("Fotografiere eine Buchseite, ein Schild oder eine Speisekarte. Die Texterkennung läuft auf deinem Gerät; Foto und Text werden nicht gespeichert.")}
        </p>
        <div className="muted small">{tx("Sprache des Textes: {lang}", { lang: <b>{langName(lang)}</b> })}</div>
        <div className="row">
          <label className="button primary file-button" tabIndex={0}>
            {t("Foto aufnehmen")}
            <input type="file" accept="image/*" capture="environment" onChange={(e) => void onFile(e.target.files?.[0])} hidden />
          </label>
          <label className="button file-button" tabIndex={0}>
            {t("Bild wählen")}
            <input type="file" accept="image/*" onChange={(e) => void onFile(e.target.files?.[0])} hidden />
          </label>
        </div>
        {progress && (
          <div className="stack" aria-live="polite">
            <div className="pack-bar"><span style={{ width: `${Math.round(progress.value * 100)}%` }} /></div>
            <span className="muted small">{progress.status} … {t("{n} %", { n: Math.round(progress.value * 100) })}</span>
          </div>
        )}
        {preview && <img src={preview} alt={t("Aufgenommenes Foto")} className="scan-preview" />}
      </section>

      <section className="card stack">
        <label>
          {t("Erkannter Text")} {confidence !== null && <span className="muted small">{t("(Sicherheit {n} %)", { n: confidence })}</span>}
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={6}
            lang={lang}
            dir={text ? LANGUAGES[lang].dir : undefined}
            placeholder={t("Text erscheint hier – du kannst ihn korrigieren oder auch direkt Text einfügen.")}
          />
        </label>
        <div className="row">
          <button className="primary" disabled={!text.trim()} onClick={() => void analyze(text)}>{t("Wörter auswerten")}</button>
          <button disabled={!text} onClick={startOver}>{t("Leeren")}</button>
        </div>
      </section>

      {msg && <div className="muted small" role="status">{msg}</div>}

      {analysis && (
        <>
          <section className="card stack">
            <h2>{t("Ergebnis")}</h2>
            <div className="pack-bar" aria-label={t("{n} % bekannt", { n: knownPct })}><span style={{ width: `${knownPct}%` }} /></div>
            <div className="muted small">
              {t("{n} kennst du", { n: knownCount })} · {t("{n} neu im Wörterbuch", { n: analysis.fresh.length })} · {t("{n} ohne Eintrag", { n: analysis.missing.length })} ·{" "}
              {analysis.guesses.length > 0 && `${t("{n} vielleicht verlesen", { n: analysis.guesses.length })} · `}
              {t("{n} % bekannt", { n: knownPct })}
            </div>
            <div className="row">
              <button className="primary" disabled={selected.size === 0} onClick={learnSelected}>
                {t("+ Zur Lernliste ({n})", { n: selected.size })}
              </button>
              <button onClick={() => setSelected(new Set(analysis.fresh.map((m) => `l:${m.id}`)))}>{t("Alle neuen")}</button>
              <button onClick={() => setSelected(new Set())}>{t("Keine")}</button>
            </div>
            {taken.length > 0 && (
              <div className="success-box" role="status">
                <span>{tn(taken.length, "{n} Wort zur Lernliste hinzugefügt. Willst du die Seite behalten, speichere sie vorher unten als Sammlung.", "{n} Wörter zur Lernliste hinzugefügt. Willst du die Seite behalten, speichere sie vorher unten als Sammlung.")}</span>
                <LearnNow items={taken} lang={lang} title={t("Wörter vom Foto")} origin="scan" className="small-btn primary" />
              </div>
            )}
          </section>

          {analysis.guesses.length > 0 && (
            <section className="card stack">
              <h3>{t("Gemeint war vielleicht … ({n})", { n: analysis.guesses.length })}</h3>
              <p className="muted small">{t("Diese Wörter stehen nicht im Wörterbuch, aber ähnlich geschriebene. Ersetze das gelesene Wort, wenn es falsch erkannt wurde, oder behalte es.")}</p>
              <ul className="list">
                {analysis.guesses.map((g) => (
                  <ReadWord key={g.word} word={g.word} meaning={<>{t("vermutlich:")} <Meaning option={g.options[0]!} native={user.nativeLang} /></>} text={text} lang={lang} unsure={g.unsure} onCorrect={correctWord}>
                    <span className="read-label muted small">{t("Ersetzen durch")}</span>
                    {g.options.map((o) => (
                      <button key={o.text} className="chip" onClick={() => acceptGuess(g.word, o)}>
                        <Lemma lang={lang}>{o.text}</Lemma>
                        <span className="chip-gloss"><Meaning option={o} native={user.nativeLang} /></span>
                      </button>
                    ))}
                    <button className="chip keep" onClick={() => keepWord(g.word)}>{tx("{word} behalten", { word: <Lemma lang={lang}>{g.word}</Lemma> })} <span className="chip-gloss">{t("ohne Übersetzung")}</span></button>
                  </ReadWord>
                ))}
              </ul>
            </section>
          )}

          <section className="card stack">
            <h3>{t("Neu für dich ({n})", { n: analysis.fresh.length })}</h3>
            {analysis.fresh.length === 0 && <Empty>{t("Keine neuen Wörterbuch-Wörter.")}</Empty>}
            <ul className="list">
              {analysis.fresh.map((m) => (
                <li key={m.id} className="row">
                  <input type="checkbox" checked={selected.has(`l:${m.id}`)} onChange={() => toggle(`l:${m.id}`)} aria-label={t("{word} auswählen", { word: m.lemma })} />
                  <WordView lexemeId={m.id} lemma={m.lemma} lang={lang} pronunciation={m.romanization} gloss={m.gloss} glossLang={m.glossLang} cefr={m.cefr} gender={m.gender} />
                  <TextForms forms={analysis.forms[m.id]} lang={lang} unsure={!readable(m, analysis.forms)} />
                </li>
              ))}
            </ul>
          </section>

          {analysis.missing.length > 0 && (
            <section className="card stack">
              <h3>{t("Nicht im Wörterbuch ({n})", { n: analysis.missing.length })}</h3>
              <p className="muted small">{t("Eigennamen oder seltene Wörter. Trage die Übersetzung oder bei Namen die deutsche Schreibung ein. Als eigene Wörter hinzufügen – sie verknüpfen sich automatisch, sobald es einen Eintrag gibt.")}</p>
              <ul className="list">{analysis.missing.map(unlistedWord)}</ul>
            </section>
          )}

          {analysis.unsure.length > 0 && (
            <details className="card">
              <summary>{t("Unsicher erkannt ({n})", { n: analysis.unsure.length })}</summary>
              <p className="muted small">{t("Hier war das Bild schwer lesbar. Berichtige das Wort – oder hake es an, wenn es stimmt. Die Übersetzung kannst du dazuschreiben.")}</p>
              <ul className="list">{analysis.unsure.map(unlistedWord)}</ul>
            </details>
          )}

          {knownCount > 0 && (
            <details className="card">
              <summary>{t("Kennst du schon ({n})", { n: knownCount })}</summary>
              <ul className="list">
                {analysis.knownOwn.map((w) => (
                  <li key={`w:${w}`} className="read-head"><Lemma lang={lang}>{w}</Lemma> <span>{glossOf(w)}</span></li>
                ))}
                {analysis.known.map((m) => (
                  <li key={m.id}>
                    <WordView lexemeId={m.id} lemma={m.lemma} lang={lang} pronunciation={m.romanization} gloss={m.gloss} glossLang={m.glossLang} cefr={m.cefr} gender={m.gender} />
                    <TextForms forms={analysis.forms[m.id]} lang={lang} />
                  </li>
                ))}
              </ul>
            </details>
          )}

          <section className="card stack">
            <h3>{t("Als Sammlung speichern")}</h3>
            <p className="muted small">{t("Einzelne Seiten kannst du unter einem Buch zusammenführen. Das Buch zeigt dann alle Wörter und an jedem Wort, auf welcher Seite es steht.")}</p>
            <ParentPicker tree={tree} lang={lang} value={parent} onChange={setPickedParent} />
            <label>
              {t("Titel")}
              <input value={title} maxLength={160} onChange={(e) => setTypedTitle(e.target.value)} placeholder={t("z. B. Seite 12")} />
            </label>
            <div className="row">
              <button className="primary" disabled={!title.trim() || parent.newTitle?.trim() === ""} onClick={saveCollection}>{t("Speichern")}</button>
            </div>
            {saved && (
              <div className="success-box" role="status">
                <span>
                  {t("„{title}“ mit {n} Wörtern gespeichert.", { title: saved.label, n: saved.items.length })} <Link to={`/collections?open=${encodeURIComponent(saved.id)}`}>{t("Ansehen")}</Link>
                  <br />{t("Das nächste Foto beginnt eine neue Seite.")}
                </span>
                <LearnNow items={saved.items} lang={lang} title={saved.label} back={`/collections?open=${encodeURIComponent(saved.id)}`} className="small-btn primary" />
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
