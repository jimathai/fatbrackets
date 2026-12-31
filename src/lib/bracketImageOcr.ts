import workerUrl from "tesseract.js/dist/worker.min.js?url";
import coreUrl from "tesseract.js-core/tesseract-core-lstm.wasm.js?url";
import { imageCandidates, mergeImageCandidates, needsEnhancedScan, suggestFirstRound, type ImageText, type ImageCandidate, type ScanRegion } from "./bracketImageLayout";

type ScanOptions = { enhanced?: boolean; region?: ScanRegion };
const whole: ScanRegion = { x: 0, y: 0, width: 1, height: 1 };

function scanCanvas(bitmap: ImageBitmap, region: ScanRegion, enhanced: boolean) {
  const canvas = document.createElement("canvas");
  const sw = Math.max(1, bitmap.width * region.width), sh = Math.max(1, bitmap.height * region.height);
  const scale = Math.min(enhanced ? 4 : 2, 4200 / Math.max(sw, sh), Math.sqrt((enhanced ? 9_000_000 : 12_000_000) / (sw * sh)));
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext("2d", { willReadFrequently: enhanced });
  if (!ctx) throw Error("Image processing is unavailable.");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bitmap, bitmap.width * region.x, bitmap.height * region.y, sw, sh, 0, 0, canvas.width, canvas.height);
  if (enhanced) {
    // Grayscale, percentile contrast stretch, and a light unsharp filter.
    // Keep the original pass too: preprocessing can help small printed text,
    // but sometimes harms colored or inverted lettering.
    const { width, height } = canvas;
    const image = ctx.getImageData(0, 0, width, height);
    const pixels = image.data, length = width * height;
    const luminance = new Uint8Array(length);
    const hist = new Uint32Array(256);
    for (let i = 0; i < length; i++) {
      const j = i * 4;
      const gray = Math.round(pixels[j] * .299 + pixels[j + 1] * .587 + pixels[j + 2] * .114);
      luminance[i] = gray;
      hist[gray]++;
    }
    const percentile = (fraction: number) => {
      let count = 0;
      for (let i = 0; i < hist.length; i++) { count += hist[i]; if (count >= fraction * length) return i; }
      return 255;
    };
    const lo = percentile(.015), hi = percentile(.985);
    const range = Math.max(35, hi - lo);
    // Estimate the local background, so a screenshot with both dark and
    // light cards is transformed to dark lettering on pale backgrounds.
    const stride = width + 1;
    const integral = new Uint32Array(stride * (height + 1));
    for (let y = 0; y < height; y++) {
      let sum = 0;
      for (let x = 0; x < width; x++) {
        sum += luminance[y * width + x];
        integral[(y + 1) * stride + x + 1] = integral[y * stride + x + 1] + sum;
      }
    }
    const radius = Math.max(12, Math.round(10 * scale));
    for (let i = 0; i < length; i++) {
      const x = i % width, y = Math.floor(i / width);
      const center = luminance[i];
      let value = center;
      if (x > 0 && x < width - 1 && y > 0 && y < height - 1) {
        const around = (luminance[i-1] + luminance[i+1] + luminance[i-width] + luminance[i+width]) / 4;
        value += .7 * (center - around);
      }
      value = Math.min(255, Math.max(0, (value - lo) * 255 / range));
      const left = Math.max(0, x - radius), right = Math.min(width, x + radius + 1);
      const top = Math.max(0, y - radius), bottom = Math.min(height, y + radius + 1);
      const background = (integral[bottom * stride + right] - integral[top * stride + right] - integral[bottom * stride + left] + integral[top * stride + left]) / ((right - left) * (bottom - top));
      if (background < 120) value = 255 - value;
      const j = i * 4;
      pixels[j] = pixels[j+1] = pixels[j+2] = value;
      pixels[j+3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  }
  return canvas;
}

export async function readBracketImage(file: Blob, signal: AbortSignal, onProgress: (status: string, progress: number) => void, options: ScanOptions = {}): Promise<ImageCandidate[]> {
  const bitmap = await createImageBitmap(file);
  const { createWorker, PSM, OEM } = await import("tesseract.js");
  onProgress("Loading text recognition", 0);
  let worker: Awaited<ReturnType<typeof createWorker>> | undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let rejectJob: (reason: unknown) => void = () => {};
  const cancelled = new Promise<never>((_, reject) => {
    rejectJob = reject;
    timeout = setTimeout(() => reject(Error("Image recognition timed out. Try scanning a smaller area.")), 180_000);
  });
  const onAbort = () => rejectJob(new DOMException("Cancelled", "AbortError"));
  signal.addEventListener("abort", onAbort, { once: true });
  if (signal.aborted) onAbort();
  let done = false;
  let status = "Preparing text recognition", progressStart = 0, progressSpan = .12;
  try {
    const start = createWorker("eng", OEM.LSTM_ONLY, {
      langPath: new URL(import.meta.env.BASE_URL + "ocr/", location.origin).href,
      workerPath: new URL(workerUrl, location.href).href,
      corePath: new URL(coreUrl, location.href).href,
      workerBlobURL: false,
      cacheMethod: "none",
      logger: info => onProgress(status, progressStart + Math.min(1, Math.max(0, info.progress)) * progressSpan),
      errorHandler: reason => rejectJob(Error(String(reason))),
    }).then(w => {
      if (done) void w.terminate();
      return w;
    });
    worker = await Promise.race([start, cancelled]);
    await Promise.race([worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: "300" }), cancelled]);
    const activeWorker = worker;
    let pass = 0;
    async function recognize(region: ScanRegion, enhanced: boolean, label: string, start: number, span: number) {
      if (signal.aborted) throw new DOMException("Cancelled", "AbortError");
      status = label; progressStart = start; progressSpan = span;
      onProgress(status, start);
      const canvas = scanCanvas(bitmap, region, enhanced);
      const currentPass = ++pass;
      try {
        const result = await Promise.race([activeWorker.recognize(canvas, {}, { blocks: true, text: true }), cancelled]);
        const lines: ImageText[] = [];
        for (const block of result.data.blocks ?? []) for (const paragraph of block.paragraphs) for (const line of paragraph.lines) {
          const groups: typeof line.words[] = [];
          let lastX = -1;
          const threshold = Math.max(18, (line.bbox.y1 - line.bbox.y0) * 2.4);
          for (const word of line.words) {
            if (!groups.length || word.bbox.x0 - lastX > threshold) groups.push([]);
            groups[groups.length - 1].push(word);
            lastX = word.bbox.x1;
          }
          for (const group of groups) {
            const bounds = { x0: Math.min(...group.map(w => w.bbox.x0)), y0: Math.min(...group.map(w => w.bbox.y0)), x1: Math.max(...group.map(w => w.bbox.x1)), y1: Math.max(...group.map(w => w.bbox.y1)) };
            lines.push({ id: `pass-${currentPass}-${lines.length}`, text: group.map(w => w.text).join(" "), confidence: group.reduce((n,w) => n+w.confidence,0)/group.length, ...bounds });
          }
        }
        return imageCandidates(lines, canvas.width, canvas.height).map(c => ({
          ...c, x0: region.x + c.x0 * region.width, x1: region.x + c.x1 * region.width,
          y0: region.y + c.y0 * region.height, y1: region.y + c.y1 * region.height
        }));
      } finally { canvas.width = 1; canvas.height = 1; }
    }
    const region = options.region ?? whole;
    const original = await recognize(region, false, options.region ? "Reading selected area" : "Reading bracket text", .12, .28);
    // Avoid running costly extra passes on clean, complete images. A manual
    // enhanced scan always runs them, even when the first pass is confident.
    if (!options.enhanced && !options.region && !needsEnhancedScan(original)) {
      onProgress("Text recognition complete", 1);
      return original;
    }
    let merged = mergeImageCandidates(original, await recognize(region, true, "Enhancing contrast and small text", .40, options.region ? .58 : .22));
    if (!options.region) {
      // Crop each opening-side strip at original resolution, then upscale
      // independently. This helps dense edge text that was too tiny on the
      // complete bracket. Retain positions relative to the supplied image.
      merged = mergeImageCandidates(merged, await recognize({ x: 0, y: 0, width: .38, height: 1 }, true, "Reading left bracket column", .62, .18));
      merged = mergeImageCandidates(merged, await recognize({ x: .62, y: 0, width: .38, height: 1 }, true, "Reading right bracket column", .80, .18));
      // Preserve a clean first-round field when enhanced passes unnecessarily
      // detect additional labels on decorations or later rounds.
      const oldField = suggestFirstRound(original);
      const newField = suggestFirstRound(merged);
      if (!needsEnhancedScan(original) && newField.length !== oldField.length) {
        merged = [...original];
      }
    }
    onProgress("Text recognition complete", 1);
    return merged;
  } finally {
    done = true;
    clearTimeout(timeout);
    signal.removeEventListener("abort", onAbort);
    if (worker) await worker.terminate();
    bitmap.close();
  }
}
