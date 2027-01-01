#!/usr/bin/env node
/**
 * Prüft die Oberflächentexte:
 *   node scripts/check-i18n.mjs                 fehlende/überflüssige Übersetzungen (en, fa) und nicht übersetzte deutsche Texte
 *   node scripts/check-i18n.mjs <datei …>       nur diese Quelldateien (fehlende Übersetzungen und deutsche Texte ohne t())
 * Texte kommen aus t("…"), tn(n, "…", "…"), tx("…", …) und msg("…"). Ausnahme für eine Zeile: Kommentar `i18n-ok`.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("..", import.meta.url));
const walk = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : /\.tsx?$/.test(e.name) ? [join(dir, e.name)] : []));
const only = process.argv.slice(2).map((f) => resolve(f));
const SHOWN_BACKEND = ["notifications.ts", "mail/service.ts"].map((f) => join(root, "backend/src", f));
/** Deutsche Wortformen als Sprachdaten, keine Oberflächentexte. */
const LANGUAGE_DATA = /[\\/]formGloss([\\/]|\.ts$)/;
const sources = only.length ? only : [...walk(join(root, "web/src")), ...walk(join(root, "packages/shared/src")).filter((f) => !LANGUAGE_DATA.test(f)), ...SHOWN_BACKEND];

const GERMAN = /[äöüßÄÖÜ„]|\b(der|die|das|und|oder|nicht|kein|keine|ist|sind|wird|werden|mit|für|von|zu|zum|zur|auf|aus|noch|neu|neue|neuer|Wort|Wörter|Lernen|Zurück|Weiter|Abbrechen|Speichern|Fehler|Suche|suchen|laden|richtig|falsch|heute|alle|alles|mehr|weniger|ohne|bitte|Sprache|Bedeutung|Bild|Datei|Seite|Name|Konto|Schließen|Entfernen|Bearbeiten|Senden|Antwort|Hinzufügen)\b/;
const used = new Map();
const plain = [];

for (const file of sources) {
  const text = readFileSync(file, "utf8");
  const lines = text.split("\n");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const at = (node) => `${relative(root, file).replace(/\\/g, "/")}:${sf.getLineAndCharacterOfPosition(node.getStart()).line + 1}`;
  const literal = (n) => (n && ts.isStringLiteralLike(n) ? n.text : null);
  const add = (key, node, plural) => key !== null && !used.has(key) && used.set(key, { at: at(node), plural });
  const strings = (n, plural) => {
    // t(a ? "x" : "y") und t(x ?? "y")
    if (!n) return;
    if (ts.isConditionalExpression(n)) return void (strings(n.whenTrue, plural), strings(n.whenFalse, plural));
    if (ts.isBinaryExpression(n)) return void (strings(n.left, plural), strings(n.right, plural));
    if (ts.isParenthesizedExpression(n)) return strings(n.expression, plural);
    add(literal(n), n, plural);
  };
  const visit = (node, inside) => {
    let covered = inside;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const name = node.expression.text;
      if (["t", "tx", "msg"].includes(name)) strings(node.arguments[0], false), (covered = true);
      if (name === "tn") add(literal(node.arguments[2]), node, true), (covered = true);
      if (covered && !inside) {
        const skip = name === "tn" ? 3 : 1;
        node.arguments.forEach((a, i) => visit(a, i < skip));
        return;
      }
    }
    if (ts.isImportDeclaration(node) || (ts.isCallExpression(node) && /^console\./.test(node.expression.getText()))) return;
    const value = ts.isJsxText(node) ? node.text : ts.isStringLiteralLike(node) ? node.text : ts.isTemplateExpression(node) ? node.head.text + node.templateSpans.map((s) => s.literal.text).join(" ") : null;
    if (value !== null && !covered && GERMAN.test(value) && !/^[\s\W\d]*$/.test(value)) {
      const line = sf.getLineAndCharacterOfPosition(node.getStart()).line;
      if (!lines[line].includes("i18n-ok") && !(lines[line - 1] ?? "").includes("i18n-ok")) plain.push(`${at(node)} ${value.trim().replace(/\s+/g, " ").slice(0, 90)}`);
    }
    ts.forEachChild(node, (c) => visit(c, covered && !ts.isJsxElement(node)));
  };
  visit(sf, false);
}

let bad = 0;
for (const lang of ["en", "fa"]) {
  const dir = join(root, "web/src/i18n", lang);
  const dict = new Map();
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json"))) {
    for (const [k, v] of Object.entries(JSON.parse(readFileSync(join(dir, f), "utf8")))) {
      const old = dict.get(k);
      if (old && JSON.stringify(old.v) !== JSON.stringify(v)) console.log(`Hinweis ${lang}: „${k}“ verschieden in ${old.f} und ${f}`);
      dict.set(k, { v, f });
    }
  }
  const missing = [...used].filter(([k]) => !dict.has(k));
  bad += missing.length;
  if (missing.length) console.log(`\n${lang}: ${missing.length} fehlen\n` + missing.slice(0, 80).map(([k, u]) => `  ${u.at} ${k}`).join("\n"));
  for (const [k, { v, f }] of dict) {
    const holes = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((h) => h !== "n").sort().join();
    const texts = typeof v === "string" ? [v] : [v.one, v.other];
    if (texts.some((x) => typeof x !== "string" || !x)) (bad++, console.log(`  ${lang}/${f}: „${k}“ leer`));
    else if (texts.some((x) => holes(x) !== holes(k)) && used.has(k)) (bad++, console.log(`  ${lang}/${f}: Platzhalter verschieden: „${k}“ → „${texts.join(" / ")}“`));
  }
  if (!only.length) {
    const unused = [...dict.keys()].filter((k) => !used.has(k));
    if (unused.length) console.log(`${lang}: ${unused.length} ohne Fundstelle (dynamisch oder veraltet)${process.env.UNUSED ? "\n  " + unused.join("\n  ") : ""}`);
  }
}
if (plain.length) console.log(`\n${plain.length} deutsche Texte ohne t()/msg():\n` + plain.slice(0, 120).map((p) => `  ${p}`).join("\n"));
console.log(bad || plain.length ? `\n${bad} fehlende/fehlerhafte Übersetzungen, ${plain.length} nicht markierte Texte.` : `Alle ${used.size} Texte übersetzt.`);
process.exitCode = bad || plain.length ? 1 : 0;
