import { expect, it } from "vitest";
import { importRomaji } from "../src/importers/romaji.js";
import { addLexeme, testDb } from "./helpers.js";

async function* lines(...rows: string[][]) {
  for (const r of rows) yield JSON.stringify(r);
}

it("trägt die Umschrift nur bei japanischen Sätzen mit genau diesem Text ein und lässt sich wiederholen", async () => {
  const db = await testDb();
  const ja = await addLexeme(db, { lang: "ja", lemma: "猫" });
  const en = await addLexeme(db, { lang: "en", lemma: "cat" });
  for (const [id, text] of [[ja, "猫がいる。"], [ja, "猫だ。"], [en, "猫がいる。"]] as const) await db.run("INSERT INTO examples (lexeme_id, text, source) VALUES (?, ?, 'test')", [id, text]);
  const read = async () => (await db.all<{ romanization: string | null }>("SELECT romanization FROM examples ORDER BY id")).map((r) => r.romanization);
  expect(await importRomaji(db, lines(["猫がいる。", "Neko ga iru.", "猫[ねこ]がいる。"]))).toBe(1);
  expect(await read()).toEqual(["Neko ga iru.", null, null]);
  expect((await db.get<{ furigana: string }>("SELECT furigana FROM examples ORDER BY id"))!.furigana).toBe("猫[ねこ]がいる。");
  await importRomaji(db, lines(["猫がいる。", "Neko ga imasu."]));
  expect(await read()).toEqual(["Neko ga imasu.", null, null]);
});
