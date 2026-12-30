import { LANGUAGES, type LangCode, type LessonBlock, type LocalText } from "@vochat/shared";
import { useSession } from "../../session";
import { SpeakButton } from "../SpeakButton";
import { explain, Rich, Target, translationFor } from "./parts";

/** Erklärteil einer Lektion: Absätze, Tabellen, Beispiele und Merksätze. */
export function LessonBlocks({ lang, blocks }: { lang: LangCode; blocks: LessonBlock[] }) {
  return (
    <>
      {blocks.map((block, i) => (
        <Block key={i} lang={lang} block={block} />
      ))}
    </>
  );
}

const Cell = ({ lang, value }: { lang: LangCode; value: string | LocalText }) =>
  typeof value === "string" ? (
    <Target lang={lang}>
      <Rich text={value} />
    </Target>
  ) : (
    <Rich text={explain(value)} />
  );

function Block({ lang, block }: { lang: LangCode; block: LessonBlock }) {
  const { user } = useSession();
  if (block.type === "text" || block.type === "tip") {
    const paragraphs = explain(block.text).split(/\n\s*\n/).map((p, i) => (
      <p key={i} dir="auto">
        <Rich text={p} />
      </p>
    ));
    return <div className={block.type === "tip" ? "gr-tip" : "gr-text"}>{paragraphs}</div>;
  }
  if (block.type === "table") {
    return (
      <figure className="gr-table">
        {block.caption && <figcaption>{explain(block.caption)}</figcaption>}
        <div className="gr-table-wrap">
          <table>
            <thead>
              <tr>
                {block.head.map((c, i) => (
                  <th key={i} scope="col"><Cell lang={lang} value={c} /></th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((c, i) =>
                    i === 0 ? (
                      <th key={i} scope="row"><Cell lang={lang} value={c} /></th>
                    ) : (
                      <td key={i}><Cell lang={lang} value={c} /></td>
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
    <ul className="gr-examples">
      {block.items.map((example, i) => {
        const translation = translationFor(example, lang, user.nativeLang);
        return (
          <li key={i}>
            <SpeakButton lang={lang} text={example.text.replace(/\*\*/g, "")} />
            <div className="stack-tight">
              <span className="gr-example" lang={lang} dir={LANGUAGES[lang].dir}>
                <Rich text={example.text} />
              </span>
              {example.reading && <span className="muted small">{example.reading}</span>}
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
  );
}
