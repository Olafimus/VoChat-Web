import type { LangCode } from "@vochat/shared";
import { bestColumn, flatten, linesAreVertical, linesRunSideways, skewAngle, straighten, type OcrWord } from "./ocrImage";

/**
 * Texterkennung im Browser mit Tesseract.js. Worker, WASM-Kern und Sprachdaten liegen unter
 * /tesseract (siehe scripts/copy-ocr-assets.mjs) – kein CDN, das Bild verlässt das Gerät nicht.
 *
 * Handyfotos von Buchseiten sind selten gerade, gleichmäßig hell oder richtig gedreht (die Drehungsangabe der Kamera
 * stimmt beim Fotografieren von oben oft nicht). Vor dem Erkennen deshalb: verkleinern, Schatten ausgleichen,
 * Leserichtung bestimmen. Danach: Text der Nachbarseite verwerfen.
 */
const TESS_LANG: Record<LangCode, string> = { de: "deu", en: "eng", es: "spa", fa: "fas", ja: "jpn" };
const MAX_SIDE = 2800;
const PROBE_SIDE = 1400;
/** Darunter gilt ein Wort als unsicher erkannt. */
export const UNSURE_BELOW = 60;
/** Darunter ist es meist nur Rauschen (Rand, Muster, Durchschein) und wird verworfen, siehe `readable`. */
const DROP_BELOW = 25;

export interface OcrResult {
  text: string;
  confidence: number;
  /** Unsicher erkannte Wörter, wie sie im Text stehen. */
  unsure: string[];
}

function draw(source: ImageBitmap | HTMLCanvasElement, maxSide: number, turn: number): HTMLCanvasElement {
  const scale = Math.min(1, maxSide / Math.max(source.width, source.height));
  const w = Math.round(source.width * scale);
  const h = Math.round(source.height * scale);
  const canvas = document.createElement("canvas");
  const side = Math.round(turn / 90) % 2 !== 0;
  canvas.width = side ? h : w;
  canvas.height = side ? w : h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turn * Math.PI) / 180);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, -w / 2, -h / 2, w, h);
  return canvas;
}

export async function recognize(file: Blob, lang: LangCode, onProgress: (status: string, progress: number) => void): Promise<OcrResult> {
  const { createWorker, PSM } = await import("tesseract.js");
  const base = `${import.meta.env.BASE_URL}tesseract`;
  let probing = true;
  const worker = await createWorker(TESS_LANG[lang], 1, {
    workerPath: `${base}/worker.min.js`,
    corePath: `${base}/core`,
    langPath: `${base}/lang`,
    gzip: true,
    logger: (m: { status: string; progress: number }) => !(probing && m.status === "recognizing text") && onProgress(m.status, m.progress),
  });
  try {
    await worker.setParameters({ tessedit_pageseg_mode: PSM.AUTO });
    const bitmap = await createImageBitmap(file);
    const image = draw(bitmap, MAX_SIDE, 0);
    bitmap.close();
    flatten(image);

    // Leserichtung: Liegen die Zeilen senkrecht, kommen nur 90° und 270° infrage, sonst 0° und 180°. Welche von beiden
    // stimmt, zeigt eine schnelle Probe – kopfstehender Text wird mit deutlich geringerer Sicherheit gelesen.
    onProgress("orientation", 0);
    const [upDown, sideways] = [[0, 180], [270, 90]];
    let turns = linesAreVertical(image) ? sideways : upDown;
    let turn = turns[0]!;
    let best = -1;
    let swapped = false;
    for (let i = 0; i < turns.length; i++) {
      const { data } = await worker.recognize(draw(image, PROBE_SIDE, turns[i]!), {}, { text: true, blocks: true });
      const words = wordsOf(data).filter((w) => w.confidence >= UNSURE_BELOW);
      // Tesseract liest auch quer liegende Zeilen; dann war die Messung falsch (Tischdecke, Finger im Bild). Japanisch
      // darf senkrecht stehen.
      if (!swapped && lang !== "ja" && linesRunSideways(words)) {
        swapped = true;
        turns = turns === sideways ? upDown : sideways;
        turn = turns[0]!;
        best = -1;
        i = -1;
        continue;
      }
      // Fläche der sicher gelesenen Wörter statt Mittelwert: robust gegen Bilder mit wenig Text.
      const score = words.reduce((n, w) => n + w.text.length, 0);
      if (score > best) [best, turn] = [score, turns[i]!];
      onProgress("orientation", (i + 1) / turns.length);
      if (i === 0 && data.confidence >= 80 && score > 80) break;
    }

    probing = false;
    const upright = draw(image, MAX_SIDE, turn);
    const skew = skewAngle(upright);
    const level = skew ? draw(image, MAX_SIDE, turn - skew) : upright;
    const { data } = await worker.recognize(straighten(level) ?? level, {}, { text: true, blocks: true });
    const words = readable(bestColumn(wordsOf(data)));
    const lines = new Map<number, OcrWord[]>();
    for (const w of words) (lines.get(w.line) ?? lines.set(w.line, []).get(w.line)!).push(w);
    const letters = words.reduce((n, w) => n + w.text.length, 0);
    return {
      text: [...lines.values()].map((l) => l.map((w) => w.text).join(" ")).join("\n"),
      confidence: letters ? words.reduce((n, w) => n + w.confidence * w.text.length, 0) / letters : 0,
      unsure: words.filter((w) => w.confidence < UNSURE_BELOW).map((w) => w.text),
    };
  } finally {
    await worker.terminate();
  }
}

/**
 * Rauschen verwerfen. Mitten in gut gelesenen Zeilen sind auch Wörter ganz ohne Sicherheit meist echt (Tesseract meldet
 * dort oft 0, z. B. an Knicken); sie bleiben und gelten als unsicher.
 */
function readable(words: OcrWord[]): OcrWord[] {
  const sure = new Map<number, number>();
  for (const w of words) if (w.confidence >= UNSURE_BELOW) sure.set(w.line, (sure.get(w.line) ?? 0) + 1);
  return words.filter((w) => w.confidence >= DROP_BELOW || ((sure.get(w.line) ?? 0) >= 4 && (w.text.match(/\p{L}/gu) ?? []).length >= 3));
}

type Bbox = { x0: number; y0: number; x1: number; y1: number };
type Data = { blocks: { paragraphs: { lines: { words: { text: string; confidence: number; bbox: Bbox }[]; bbox: Bbox }[] }[] }[] | null };

/** Das persische Modell mischt arabische Zeichen ein, die gleich aussehen (ي, ك); Richtungszeichen stören beim Bearbeiten. */
const tidy = (text: string) => text.replace(/[\u200e\u200f\u202a-\u202e]/g, "").replace(/[يى]/g, "ی").replace(/ك/g, "ک").trim();

function wordsOf(data: unknown): OcrWord[] {
  const out: OcrWord[] = [];
  let line = 0;
  for (const b of (data as Data).blocks ?? [])
    for (const p of b.paragraphs)
      for (const l of p.lines) {
        line++;
        for (const w of l.words) if (w.text.trim()) out.push({ text: tidy(w.text), confidence: w.confidence, line, lineBox: l.bbox, ...w.bbox });
      }
  return out;
}
