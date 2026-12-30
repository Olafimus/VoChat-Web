/** Bildaufbereitung und Seitenlayout für die Texterkennung (ohne Tesseract, damit einzeln prüfbar). */

export interface OcrWord {
  text: string;
  confidence: number;
  line: number;
  lineBox: { x0: number; y0: number; x1: number; y1: number };
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/**
 * Schatten und Lichtverlauf ausgleichen: Jeder Bildpunkt wird durch die mittlere Helligkeit seiner Umgebung geteilt
 * (Summenbild, daher unabhängig von der Fenstergröße gleich schnell), danach wird der Kontrast gestreckt.
 * Durchscheinender Text der Rückseite verschwindet dabei weitgehend.
 */
export function flatten(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
  const { width: w, height: h } = canvas;
  const image = ctx.getImageData(0, 0, w, h);
  const px = image.data;
  const gray = new Float32Array(w * h);
  for (let i = 0; i < gray.length; i++) gray[i] = 0.3 * px[4 * i]! + 0.59 * px[4 * i + 1]! + 0.11 * px[4 * i + 2]!;
  const stride = w + 1;
  const sum = new Float64Array(stride * (h + 1));
  for (let y = 0; y < h; y++) {
    let row = 0;
    for (let x = 0; x < w; x++) {
      row += gray[y * w + x]!;
      sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1]! + row;
    }
  }
  const r = Math.max(8, Math.round(Math.max(w, h) / 50));
  const LOW = 0.55;
  const HIGH = 0.92;
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(h, y + r + 1);
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(w, x + r + 1);
      const mean = (sum[y1 * stride + x1]! - sum[y0 * stride + x1]! - sum[y1 * stride + x0]! + sum[y0 * stride + x0]!) / ((x1 - x0) * (y1 - y0));
      const v = Math.max(0, Math.min(1, (gray[y * w + x]! / Math.max(mean, 1) - LOW) / (HIGH - LOW))) * 255;
      const i = 4 * (y * w + x);
      px[i] = px[i + 1] = px[i + 2] = v;
      px[i + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
}

/**
 * Laufen die Textzeilen senkrecht? Quer zu den Zeilen wechseln sich Schrift und Zeilenabstand ab, die Summen schwanken
 * dort stark. Verglichen wird in Kacheln, damit schiefe oder gewölbte Seiten und Ränder nicht stören.
 */
export function linesAreVertical(canvas: HTMLCanvasElement): boolean {
  const scale = Math.min(1, 1000 / Math.max(canvas.width, canvas.height));
  const w = Math.round(canvas.width * scale);
  const h = Math.round(canvas.height * scale);
  const small = document.createElement("canvas");
  small.width = w;
  small.height = h;
  const ctx = small.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const TILE = 125;
  let votes = 0;
  const roughness = (sums: Float64Array) => {
    let d = 0;
    for (let i = 1; i < sums.length; i++) d += (sums[i]! - sums[i - 1]!) ** 2;
    return d;
  };
  for (let ty = 0; ty + TILE <= h; ty += TILE) {
    for (let tx = 0; tx + TILE <= w; tx += TILE) {
      const rows = new Float64Array(TILE);
      const cols = new Float64Array(TILE);
      let ink = 0;
      for (let y = 0; y < TILE; y++)
        for (let x = 0; x < TILE; x++) {
          const v = 255 - px[4 * ((ty + y) * w + tx + x)]!;
          rows[y]! += v;
          cols[x]! += v;
          ink += v;
        }
      const share = ink / (TILE * TILE * 255);
      if (share < 0.03 || share > 0.5) continue; // leer oder kein Text
      votes += roughness(cols) > roughness(rows) ? 1 : -1;
    }
  }
  return votes > 0;
}

/** Stehen die erkannten Zeilen hochkant? Gezählt werden nur Zeilen aus mehreren Wörtern. */
export function linesRunSideways(words: OcrWord[]): boolean {
  const lines = new Map<number, { box: OcrWord["lineBox"]; n: number }>();
  for (const w of words) {
    const line = lines.get(w.line);
    if (line) line.n++;
    else lines.set(w.line, { box: w.lineBox, n: 1 });
  }
  let votes = 0;
  for (const { box, n } of lines.values()) if (n >= 3) votes += box.y1 - box.y0 > box.x1 - box.x0 ? n : -n;
  return votes > 0;
}

/**
 * Nur die Hauptspalte behalten: Auf Fotos von Büchern ragt oft ein Streifen der Nachbarseite ins Bild. Zeilen, deren
 * Mitte außerhalb des Bereichs der meisten sicheren Wörter liegt, gehören nicht dazu. Mehrspaltige Seiten bleiben ganz,
 * weil dort beide Spalten viel Text tragen.
 */
export function bestColumn(words: OcrWord[]): OcrWord[] {
  const sure = words.filter((w) => w.confidence >= 60);
  if (sure.length < 25) return words;
  const right = Math.max(...words.map((w) => w.x1));
  const BINS = 100;
  const ink = new Float64Array(BINS);
  for (const w of sure) {
    const a = Math.floor((w.x0 / right) * (BINS - 1));
    const b = Math.floor((w.x1 / right) * (BINS - 1));
    for (let i = a; i <= b; i++) ink[i]! += 1;
  }
  const typical = [...ink].sort((a, b) => b - a)[Math.floor(BINS / 4)]!;
  const spans: { a: number; b: number; n: number }[] = [];
  for (let i = 0; i < BINS; i++) {
    if (ink[i]! < typical * 0.25) continue;
    const last = spans[spans.length - 1];
    if (last && i - last.b <= 2) (last.b = i), (last.n += ink[i]!);
    else spans.push({ a: i, b: i, n: ink[i]! });
  }
  const most = Math.max(...spans.map((s) => s.n));
  const keep = spans.filter((s) => s.n >= most * 0.4);
  return words.filter((w) => {
    const c = ((w.x0 + w.x1) / 2 / right) * (BINS - 1);
    return keep.some((s) => c >= s.a - 1.5 && c <= s.b + 1.5);
  });
}

/**
 * Schräglage der (waagerechten) Zeilen in Grad, −6 … 6: der Winkel, bei dem sich Schrift und Zeilenabstand in den
 * Zeilensummen am schärfsten trennen. Zurückzudrehen ist um den negativen Wert.
 */
export function skewAngle(canvas: HTMLCanvasElement): number {
  const scale = Math.min(1, 900 / Math.max(canvas.width, canvas.height));
  const w = Math.round(canvas.width * scale);
  const h = Math.round(canvas.height * scale);
  const small = document.createElement("canvas");
  small.width = w;
  small.height = h;
  const ctx = small.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(canvas, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  // Nur die Mitte: Ränder, Finger und Unterlage verfälschen sonst das Ergebnis.
  const points: [number, number][] = [];
  for (let y = Math.round(h * 0.12); y < h * 0.88; y++)
    for (let x = Math.round(w * 0.15); x < w * 0.85; x++) if (px[4 * (y * w + x)]! < 110) points.push([x - w / 2, y]);
  if (points.length < 500) return 0;
  const score = (deg: number) => {
    const slope = Math.tan((deg * Math.PI) / 180);
    const rows = new Float64Array(h + 200);
    for (const [x, y] of points) rows[Math.round(y - x * slope) + 100]! += 1;
    let s = 0;
    for (let i = 1; i < rows.length; i++) s += (rows[i]! - rows[i - 1]!) ** 2;
    return s;
  };
  let best = 0;
  let top = score(0);
  for (let d = -6; d <= 6; d += 0.5) {
    const s = score(d);
    if (s > top * 1.02) [top, best] = [s, d];
  }
  return best;
}

/** Neigung der Zeilen je Seitenhälfte als Gerade über die Höhe: tan(Winkel) = a + b · y (y von −0,5 oben bis 0,5 unten). */
interface Slope {
  a: number;
  b: number;
}

/** Neigungen in Streifen messen und eine Gerade hindurchlegen; Streifen ohne klares Ergebnis zählen nicht. */
function measureSlope(points: [number, number][], h: number, center: number): Slope | null {
  const BANDS = 8;
  const found: { y: number; t: number; w: number }[] = [];
  for (let b = 0; b < BANDS; b++) {
    const mid = h * (0.12 + (0.76 * (b + 0.5)) / BANDS);
    const half = h * 0.09;
    const band = points.filter(([, y]) => Math.abs(y - mid) < half);
    if (band.length < 400) continue;
    const score = (t: number) => {
      const rows = new Float64Array(h + 400);
      for (const [x, y] of band) rows[Math.round(y - (x - center) * t) + 200]! += 1;
      let s = 0;
      for (let i = 1; i < rows.length; i++) s += (rows[i]! - rows[i - 1]!) ** 2;
      return s;
    };
    let best = 0;
    let top = 0;
    let sum = 0;
    let n = 0;
    for (let t = -0.12; t <= 0.1201; t += 0.005) {
      const s = score(t);
      sum += s;
      n++;
      if (s > top) [top, best] = [s, t];
    }
    const sharp = top / (sum / n);
    if (sharp > 1.3 && Math.abs(best) < 0.115) found.push({ y: mid / h - 0.5, t: best, w: band.length * (sharp - 1) });
  }
  if (found.length < 5) return null;
  const fit = (list: typeof found): Slope => {
    const w = list.reduce((n, p) => n + p.w, 0);
    const my = list.reduce((n, p) => n + p.w * p.y, 0) / w;
    const mt = list.reduce((n, p) => n + p.w * p.t, 0) / w;
    const b = list.reduce((n, p) => n + p.w * (p.y - my) * (p.t - mt), 0) / Math.max(1e-6, list.reduce((n, p) => n + p.w * (p.y - my) ** 2, 0));
    return { a: mt - b * my, b };
  };
  // Ausreißer (Bild, Überschrift, Finger) einmal aussortieren.
  const first = fit(found);
  const errors = found.map((p) => Math.abs(first.a + first.b * p.y - p.t));
  const limit = Math.max(0.01, [...errors].sort((x, y) => x - y)[Math.floor(errors.length / 2)]! * 2.5);
  const kept = found.filter((_, i) => errors[i]! <= limit);
  return kept.length >= 5 ? fit(kept) : null;
}

/**
 * Zeilen gerade ziehen: Auf Fotos aufgeschlagener Bücher laufen sie fächerförmig auseinander und knicken zum Falz hin ab,
 * eine Drehung allein hilft dann nur in der Mitte. Beide Seitenhälften werden getrennt gemessen und senkrecht verschoben.
 * null, wenn die Seite schon gerade ist oder sich nichts verlässlich messen lässt.
 */
export function straighten(canvas: HTMLCanvasElement): HTMLCanvasElement | null {
  const scale = Math.min(1, 1200 / Math.max(canvas.width, canvas.height));
  const w = Math.round(canvas.width * scale);
  const h = Math.round(canvas.height * scale);
  const small = document.createElement("canvas");
  small.width = w;
  small.height = h;
  const sctx = small.getContext("2d", { willReadFrequently: true })!;
  sctx.drawImage(canvas, 0, 0, w, h);
  const spx = sctx.getImageData(0, 0, w, h).data;
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  const cx = w / 2;
  for (let y = Math.round(h * 0.02); y < h * 0.98; y++)
    for (let x = Math.round(w * 0.12); x < w * 0.88; x++) if (spx[4 * (y * w + x)]! < 110) (x < cx ? left : right).push([x, y]);
  const l = measureSlope(left, h, cx);
  const r = measureSlope(right, h, cx);
  if (!l || !r) return null;
  if ([l, r].every((s) => Math.abs(s.a) + Math.abs(s.b) / 2 < 0.006)) return null;

  const W = canvas.width;
  const H = canvas.height;
  const src = canvas.getContext("2d", { willReadFrequently: true })!.getImageData(0, 0, W, H).data;
  const out = document.createElement("canvas");
  out.width = W;
  out.height = H;
  const octx = out.getContext("2d", { willReadFrequently: true })!;
  const image = octx.createImageData(W, H);
  const dst = image.data;
  for (let y = 0; y < H; y++) {
    const v = y / H - 0.5;
    const tl = l.a + l.b * v;
    const tr = r.a + r.b * v;
    for (let x = 0; x < W; x++) {
      const dx = x - W / 2;
      const sy = y + dx * (dx < 0 ? tl : tr);
      const i = 4 * (y * W + x);
      const y0 = Math.floor(sy);
      let value = 255;
      if (y0 >= 0 && y0 + 1 < H) {
        const f = sy - y0;
        const p = 4 * (y0 * W + x);
        value = src[p]! * (1 - f) + src[p + 4 * W]! * f;
      }
      dst[i] = dst[i + 1] = dst[i + 2] = value;
      dst[i + 3] = 255;
    }
  }
  octx.putImageData(image, 0, 0);
  return out;
}
