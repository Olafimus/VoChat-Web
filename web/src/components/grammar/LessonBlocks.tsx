import { LANGUAGES, type LangCode, type LessonBlock, type LocalText } from "@vochat/shared";
import { useSession } from "../../session";
import { useDisplay } from "../../lib/display";
import { explainIn } from "../../lib/grammar";
import { SpeakButton } from "../SpeakButton";
import { TapHint } from "../TapWords";
import { explain, LessonRomaji, Rich, Target, translationFor } from "./parts";

/** Erklärteil einer Lektion: Absätze, Tabellen, Beispiele und Merksätze. */
export function LessonBlocks({ lang, blocks, explainLang }: { lang: LangCode; blocks: LessonBlock[]; /** Erklärsprache, sonst die der Oberfläche. */ explainLang?: LangCode }) {
  const say: Say = explainLang ? (text) => explainIn(text, explainLang) : explain;
  return (
    <>
      {blocks.map((block, i) => (
        <Block key={i} lang={lang} block={block} say={say} explainLang={explainLang} />
      ))}
    </>
  );
}

type Say = (text: LocalText) => string;

const Cell = ({ lang, value, say }: { lang: LangCode; value: string | LocalText; say: Say }) =>
  typeof value === "string" ? (
    <>
      <Target lang={lang}>
        <Rich text={value} lang={lang} tap />
      </Target>
      <LessonRomaji lang={lang} text={value} />
    </>
  ) : (
    <Rich text={say(value)} lang={lang} />
  );

function Block({ lang, block, say, explainLang }: { lang: LangCode; block: LessonBlock; say: Say; explainLang?: LangCode }) {
  const { user } = useSession();
  // Die Lesung steht dann schon über den Kanji.
  const { furigana } = useDisplay();
  if (block.type === "text" || block.type === "tip") {
    const paragraphs = say(block.text).split(/\n\s*\n/).map((p, i) => (
      <p key={i} dir="auto">
        <Rich text={p} lang={lang} />
      </p>
    ));
    return <div className={block.type === "tip" ? "gr-tip" : "gr-text"}>{paragraphs}</div>;
  }
  if (block.type === "table") {
    return (
      <figure className="gr-table">
        {block.caption && <figcaption>{say(block.caption)}</figcaption>}
        <div className="gr-table-wrap">
          <table>
            <thead>
              <tr>
                {block.head.map((c, i) => (
                  <th key={i} scope="col"><Cell lang={lang} value={c} say={say} /></th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((c, i) =>
                    i === 0 ? (
                      <th key={i} scope="row"><Cell lang={lang} value={c} say={say} /></th>
                    ) : (
                      <td key={i}><Cell lang={lang} value={c} say={say} /></td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </figure>
    );
  }
  return (
    <>
    <ul className="gr-examples">
      {block.items.map((example, i) => {
        const translation = translationFor(example, lang, explainLang ?? user.nativeLang);
        return (
          <li key={i}>
            <SpeakButton lang={lang} text={example.text.replace(/\*\*/g, "")} />
            <div className="stack-tight">
              <span className="gr-example" lang={lang} dir={LANGUAGES[lang].dir}>
                <Rich text={example.text} lang={lang} tap />
              </span>
              {example.reading && !(lang === "ja" && furigana) && <span className="muted small">{example.reading}</span>}
              <LessonRomaji lang={lang} text={example.text} />
              {translation && (
                <span className="muted small" lang={translation.lang} dir="auto">
                  {translation.text}
                </span>
              )}
            </div>
          </li>
        );
      })}
    </ul>
    <TapHint />
    </>
  );
}
