/**
 * Photo handling for the Rookery form. Everything happens in the writer's
 * browser: the photo is decoded, centre-cropped to a square and re-encoded as
 * a small JPEG data URL. The original file never leaves their device.
 *
 * - JPEG, PNG, GIF (first frame) and WebP: decoded by the browser.
 * - HEIC/HEIF (iPhone and many Android cameras): decoded with libheif
 *   (WebAssembly), loaded only when such a file is picked.
 * - PDF: the first page is rendered with pdf.js, also loaded only when needed.
 *   Its worker is served from /vendor/pdf.worker.min.mjs, copied there at
 *   build time by scripts/copy-pdf-worker.mjs.
 *
 * Note: the site's CSP allows images only from 'self' and data:, so object
 * URLs (blob:) can't be shown in an <img>. Decoding goes through
 * createImageBitmap or a canvas instead.
 */

export const PHOTO_ACCEPT =
  "image/jpeg,image/png,image/gif,image/webp,image/heic,image/heif,application/pdf,.jpg,.jpeg,.png,.gif,.webp,.heic,.heif,.pdf";

const OUT = 400; // px, square
const MAX_CHARS = 130_000; // must stay under the server's PHOTO_MAX_CHARS

type Kind = "heic" | "pdf" | "image";

export async function sniff(file: File): Promise<Kind> {
  let head = "";
  try {
    head = new TextDecoder("latin1").decode(await file.slice(0, 12).arrayBuffer());
  } catch {
    /* fall back to type and name */
  }
  if (head.startsWith("%PDF") || file.type === "application/pdf" || /\.pdf$/i.test(file.name)) return "pdf";
  if (/^ftyp(heic|heix|hevc|hevx|heim|heis|mif1|msf1)/.test(head.slice(4)) || /hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name))
    return "heic";
  return "image";
}

/** Draws any source onto a white square canvas, centre-cropped, and returns a JPEG data URL. */
function toSquareJpeg(src: CanvasImageSource, w: number, h: number): string {
  const side = Math.min(w, h);
  if (!side) throw new Error("unreadable");
  const size = Math.min(OUT, side);
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("unreadable");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, size, size);
  for (const q of [0.82, 0.7, 0.55, 0.4]) {
    const data = canvas.toDataURL("image/jpeg", q);
    if (data.length <= MAX_CHARS) return data;
  }
  throw new Error("unreadable");
}

async function fromImage(file: Blob): Promise<string> {
  if (typeof createImageBitmap !== "function") throw new Error("unreadable");
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    return toSquareJpeg(bmp, bmp.width, bmp.height);
  } finally {
    bmp.close();
  }
}

async function fromHeic(file: File): Promise<string> {
  // Safari can decode HEIC itself; try that first.
  try {
    return await fromImage(file);
  } catch {
    /* use libheif */
  }
  const factory = (await import("libheif-js/libheif-wasm/libheif-bundle.mjs")).default as () => {
    HeifDecoder: new () => { decode(buf: ArrayBuffer): HeifImage[] };
  };
  type HeifImage = {
    get_width(): number;
    get_height(): number;
    display(img: ImageData, cb: (d: ImageData | null) => void): void;
    free?(): void;
  };
  const libheif = await factory();
  const images = new libheif.HeifDecoder().decode(await file.arrayBuffer());
  const image = images[0];
  if (!image) throw new Error("unreadable");
  const w = image.get_width();
  const h = image.get_height();
  const data = await new Promise<ImageData>((resolve, reject) =>
    image.display(new ImageData(w, h), (d) => (d ? resolve(d) : reject(new Error("unreadable")))),
  );
  images.forEach((i) => i.free?.());
  const full = document.createElement("canvas");
  full.width = w;
  full.height = h;
  const ctx = full.getContext("2d");
  if (!ctx) throw new Error("unreadable");
  ctx.putImageData(data, 0, 0);
  return toSquareJpeg(full, w, h);
}

async function fromPdf(file: File): Promise<string> {
  const pdfjs = await import("pdfjs-dist");
  pdfjs.GlobalWorkerOptions.workerSrc = "/vendor/pdf.worker.min.mjs";
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const scale = Math.min(3, (OUT * 2) / Math.min(base.width, base.height));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement("canvas");
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    await page.render({ canvas, viewport }).promise;
    return toSquareJpeg(canvas, canvas.width, canvas.height);
  } finally {
    await task.destroy();
  }
}

/** Turns a picked file into a small square JPEG data URL, or throws. */
export async function shrinkPhoto(file: File): Promise<string> {
  const kind = await sniff(file);
  if (kind === "pdf") return fromPdf(file);
  if (kind === "heic") return fromHeic(file);
  return fromImage(file);
}
