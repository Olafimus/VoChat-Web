import { useEffect, useState } from "react";
import { withFurigana, wordRomaji, type LangCode } from "@vochat/shared";
import { generatedIpa } from "../lib/audio";
import { useDisplay } from "../lib/display";
import { kanaReading } from "../lib/kana";
import { useSession } from "../session";
import { CefrBadge, GlossLangTag, Lemma, Romaji } from "./ui";
import { SpeakButton } from "./SpeakButton";
import { t } from "../lib/i18n";
import "./article.css";

const ARTICLE: Record<string, string> = { m: "der", f: "die", n: "das" }; // i18n-ok: Lernsprache

/**
 * Einheitliche Darstellung eines Wortes: Lemma, Aussprache, Bedeutung, Niveau, Wortart, Genus.
 * Was davon erscheint, bestimmen die Anzeige-Einstellungen im Profil.
 */
export function WordView({
  lemma,
  lang,
  pronunciation,
  gloss,
  glossLang,
  cefr,
  pos,
  gender,
  large,
  lexemeId,
  onOpen,
}: {
  lemma: string;
  lang: LangCode;
  pronunciation?: string | null;
  gloss?: string | null;
  /** Sprache von `gloss`; weicht sie von der Muttersprache ab, steht ein Sprachkürzel davor. */
  glossLang?: string | null;
  cefr?: string | null;
  pos?: string | null;
  gender?: string | null;
  large?: boolean;
  lexemeId?: number | null;
  /** Macht das Wort anklickbar (z. B. um die Details zu öffnen). */
  onOpen?: () => void;
}) {
  const d = useDisplay();
  const { user } = useSession();
  // Japanisch: die Kana-Lesung gehört zum Wort (Kanji allein sind nicht lesbar) – immer zeigen.
  const kana = kanaReading({ lang, lemma, pronunciation });
  const ruby = kana ? withFurigana(lemma, kana) : null;
  const romaji = lang === "ja" && d.romaji ? wordRomaji(lemma, kana ?? pronunciation) : null;
  // Reine Kana-Wörter: Die Umschrift sagt schon alles. Steht die Lesung über den Kanji, nicht noch einmal daneben.
  const pron = kana && ruby !== lemma && d.furigana ? null : kana ?? (d.pronunciation && !romaji ? pronunciation : null);
  // Aussprache fehlt bei Persisch und Japanisch: sichtbar als Hinweis, damit klar ist, dass etwas fehlt.
  const missingPron = d.pronunciation && !pronunciation && !romaji && (lang === "fa" || lang === "ja");
  const [ipa, setIpa] = useState<string | null>(null);
  useEffect(() => {
    if (!missingPron) return;
    let live = true;
    void generatedIpa(lang, lemma).then((v) => live && setIpa(v));
    return () => {
      live = false;
    };
  }, [missingPron, lang, lemma]);
  // Deutsche Nomen mit Artikel, außer er steht schon im Wort selbst.
  const article = lang === "de" && gender && (!pos || pos === "noun") && !/^(der|die|das)\s/i.test(lemma) ? ARTICLE[gender] : undefined;
  const word = onOpen ? (
    <button type="button" className="lemma-link" onClick={onOpen} title={t("Details zum Wort")}>
      <Lemma lang={lang} romaji={false} furigana={ruby}>{lemma}</Lemma>
    </button>
  ) : (
    <Lemma lang={lang} romaji={false} furigana={ruby}>{lemma}</Lemma>
  );
  const cls = `word-view ${large || d.size === "large" ? "word-large" : ""} ${d.pronunciationInline ? "" : "word-stacked"}`;
  return (
    <span className={cls}>
      {article ? (
        <span className="word-head">
          <span className={`article art-${gender}`} lang="de" dir="ltr">{article}</span> {word}
        </span>
      ) : (
        word
      )}
      <SpeakButton lang={lang} text={lemma} lexemeId={lexemeId} />
      {(pron || missingPron) && (
        // i18n-ok
        <span className="pron" lang="und" aria-label={t("Aussprache")}>
          {pron ? (
            `[${pron}]`
          ) : ipa ? (
            <span className="muted" title={t("Automatisch erzeugte Lautschrift (eSpeak NG) – noch nicht geprüft")}>/{ipa}/*</span>
          ) : (
            <span className="muted">{t("[Aussprache fehlt]")}</span>
          )}
        </span>
      )}
      <Romaji text={romaji} />
      {d.pos && pos && <span className="muted small">{pos}</span>}
      {d.gender && gender && !article && <span className="muted small">{gender}</span>}
      {d.cefr && <CefrBadge level={cefr} lang={lang} />}
      {d.gloss && gloss && (
        <span className="gloss">
          {glossLang && glossLang !== user.nativeLang && <><GlossLangTag lang={glossLang} />{" "}</>}
          {gloss}
        </span>
      )}
    </span>
  );
}
