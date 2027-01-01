import { useContext, useEffect, useState, type ReactNode } from "react";
import { LANGUAGES, lemmaKey, type LangCode, type LexemeSummary } from "@vochat/shared";
import { dict } from "../lib/dict";
import { langName, t } from "../lib/i18n";
import { useSession } from "../session";
import { LearnLangHint } from "./LearnLangHint";
import { Modal } from "./Modal";
import { PeekContext } from "./TapWords";
import { Empty } from "./ui";
import { IconInsert, IconTodo } from "./icons";
import "./chat/chat.css";

const LIMIT = 25;

/**
 * Passendes Wort finden und gleich verwenden (beim Schreiben einfügen, auf die Merkliste setzen). Die Sprache gilt nur hier
 * und stellt die Lernsprache der App nicht um. Je Treffer nur ein Knopf (einfügen); Tippen auf das Wort zeigt Bedeutungen und
 * alles, was man sonst damit tun kann. Die Zeilen sind kompakt, damit auch über der Tastatur mehrere zu sehen sind.
 */
export function WordSearch({ title, langs, lang: first, initial = "", context, pick, onPick, onInsert, onNote, onClose }: {
  title: string;
  langs: LangCode[];
  lang: LangCode;
  initial?: string;
  /** Satz, für den das Wort gesucht wird. */
  context?: string;
  /** Anderer Zweck des Knopfs je Treffer als „Einfügen“ (z. B. Merken): Symbol, Kurzname und Name mit Wort. */
  pick?: { icon: ReactNode; title: string; label: (word: string) => string };
  onPick: (lexeme: LexemeSummary, lang: LangCode) => void;
  /** Zusätzlich im Wort-Dialog „In die Nachricht einfügen“ anbieten. */
  onInsert?: (lexeme: LexemeSummary, lang: LangCode) => void;
  /** Nichts gefunden: nur notieren, was gesagt werden sollte. */
  onNote?: (wanted: string, lang: LangCode) => void;
  onClose: () => void;
}) {
  const { user } = useSession();
  const peek = useContext(PeekContext);
  const [lang, setLang] = useState(first);
  const [input, setInput] = useState(initial);
  const [found, setFound] = useState<{ key: string; items: LexemeSummary[]; failed?: boolean } | null>(null);
  const q = input.trim();
  const key = `${lang}:${q}`;

  useEffect(() => {
    if (!q) return setFound(null);
    let live = true;
    const timer = setTimeout(() => {
      dict
        .browse({ lang, native: user.nativeLang, cefr: null, q, sort: "rank", glossed: true, offset: 0, limit: LIMIT })
        .then((r) => live && setFound({ key, items: r.items }))
        .catch(() => live && setFound({ key, items: [], failed: true }));
    }, 200);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [key, q, lang, user.nativeLang]);

  const done = found?.key === key;
  const items = q && found ? (found.key.startsWith(`${lang}:`) ? found.items : []) : [];
  const exact = items.some((i) => lemmaKey(i.lemma) === lemmaKey(q) || (i.gloss ?? "").split(/[,;·]/).some((g) => lemmaKey(g) === lemmaKey(q)));

  return (
    <Modal size="lg" label={title} className="quick-search word-search" onClose={onClose}>
      <div className="quick-search-bar">
        <input type="search" autoFocus value={input} onChange={(e) => setInput(e.target.value)} placeholder={t("Was möchtest du sagen?")} aria-label={t("Wort suchen")} enterKeyHint="search" autoCapitalize="none" autoComplete="off" dir="auto" />
        {langs.length > 1 && (
          <div className="chips lang-chips" role="group" aria-label={t("Sprache des gesuchten Worts")}>
            {langs.map((l) => <button key={l} type="button" className={`chip ${l === lang ? "on" : ""}`} aria-pressed={l === lang} onClick={() => setLang(l)}>{langName(l)}</button>)}
          </div>
        )}
      </div>
      <div className="ws-scroll">
        <LearnLangHint lang={lang} />
        {!q && <div className="muted small">{t("Tippe das Wort in deiner Sprache oder auf {lang} ein, auch nach Aussprache.", { lang: langName(lang) })}</div>}
        {items.length > 0 && (
          <ul className="ws-hits">
            {items.map((i) => (
              <li key={i.id} className="ws-row">
                <button type="button" className="ws-word" aria-haspopup="dialog" onClick={() => peek?.({ lang, word: i.lemma, parts: [{ text: i.lemma }], lexeme: i, context, onInsert: onInsert && (() => onInsert(i, lang)) })}>
                  <span>
                    <b lang={lang} dir={LANGUAGES[lang].dir}>{i.lemma}</b>
                    {i.romanization && <span className="muted small"> {i.romanization}</span>}
                  </span>
                  <span className="muted small" dir="auto">{i.gloss}</span>
                </button>
                <button type="button" className="primary ws-insert" aria-label={pick ? pick.label(i.lemma) : t("„{word}“ einfügen", { word: i.lemma })} title={pick?.title ?? t("Einfügen")} onClick={() => onPick(i, lang)}>
                  {pick?.icon ?? <IconInsert size={19} aria-hidden />}
                </button>
              </li>
            ))}
          </ul>
        )}
        {done && found.failed && <div className="warn-box small" role="alert">{t("Das Wörterbuch ist gerade nicht erreichbar.")}</div>}
        {done && !found.failed && items.length === 0 && <Empty>{t("Nichts gefunden.")}</Empty>}
        {done && !exact && onNote && (
          <button type="button" onClick={() => onNote(q, lang)}><IconTodo size={16} aria-hidden /> {t("„{word}“ für später notieren", { word: q })}</button>
        )}
      </div>
    </Modal>
  );
}
