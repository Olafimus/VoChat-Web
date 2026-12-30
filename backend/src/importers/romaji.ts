import type { Db } from "../db/index.js";

/**
 * Umschrift und Furigana der japanischen Beispielsätze eintragen: Zeilen `[Satz, Romaji, mit Furigana?]`, erzeugt mit `scripts/build-romaji.mjs`. Der
 * Text mit Furigana trägt auch die Wortgrenzen fürs Antippen (siehe shared/furigana.ts).
 * Zugeordnet wird über den genauen Satztext; andere Angaben am Satz bleiben unberührt.
 */
export async function importRomaji(db: Db, lines: AsyncIterable<string>): Promise<number> {
  return db.tx(async (t) => {
    await t.exec("CREATE TEMP TABLE romaji_in (text TEXT PRIMARY KEY, romaji TEXT NOT NULL, furigana TEXT)");
    let batch: (string | null)[][] = [];
    const flush = async () => {
      if (batch.length) await t.run(`INSERT INTO romaji_in (text, romaji, furigana) VALUES ${batch.map(() => "(?, ?, ?)").join(", ")} ON CONFLICT DO NOTHING`, batch.flat());
      batch = [];
    };
    for await (const line of lines) {
      if (!line.trim()) continue;
      const [text, romaji, furigana] = JSON.parse(line) as string[];
      batch.push([text!, romaji!, furigana ?? null]);
      if (batch.length >= 500) await flush();
    }
    await flush();
    const { changes } = await t.run(
      `UPDATE examples SET romanization = (SELECT r.romaji FROM romaji_in r WHERE r.text = examples.text),
                            furigana = (SELECT r.furigana FROM romaji_in r WHERE r.text = examples.text)
       WHERE text IN (SELECT text FROM romaji_in) AND lexeme_id IN (SELECT id FROM lexemes WHERE lang = 'ja')`,
    );
    await t.exec("DROP TABLE romaji_in");
    return changes;
  });
}
