import { useEffect, useState } from "react";
import type { LangCode } from "@vochat/shared";
import { generatedIpa } from "../lib/audio";
import { useDisplay } from "../lib/display";
import { kanaReading } from "../lib/kana";
import { useSession } from "../session";
import { CefrBadge, GlossLangTag, Lemma } from "./ui";
import { SpeakButton } from "./SpeakButton";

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
  const pron = kana ?? (d.pronunciation ? pronunciation : null);
  // Aussprache fehlt bei Persisch und Japanisch: sichtbar als Hinweis, damit klar ist, dass etwas fehlt.
  const missingPron = d.pronunciation && !pronunciation && (lang === "fa" || lang === "ja");
  const [ipa, setIpa] = useState<string | null>(null);
  useEffect(() => {
    if (!missingPron) return;
    let live = true;
    void generatedIpa(lang, lemma).then((v) => live && setIpa(v));
    return () => {
      live = false;
    };
  }, [missingPron, lang, lemma]);
  const cls = `word-view ${large || d.size === "large" ? "word-large" : ""} ${d.pronunciationInline ? "" : "word-stacked"}`;
  return (
    <span className={cls}>
      {onOpen ? (
        <button type="button" className="lemma-link" onClick={onOpen} title="Details zum Wort">
          <Lemma lang={lang}>{lemma}</Lemma>
        </button>
      ) : (
        <Lemma lang={lang}>{lemma}</Lemma>
      )}
      <SpeakButton lang={lang} text={lemma} lexemeId={lexemeId} />
      {(pron || missingPron) && (
        <span className="pron" lang="und" aria-label="Aussprache">
          {pron ? (
            `[${pron}]`
          ) : ipa ? (
            <span className="muted" title="Automatisch erzeugte Lautschrift (eSpeak NG) – noch nicht geprüft">/{ipa}/*</span>
          ) : (
            <span className="muted">[Aussprache fehlt]</span>
          )}
        </span>
      )}
      {d.pos && pos && <span className="muted small">{pos}</span>}
      {d.gender && gender && <span className="muted small">{gender}</span>}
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
