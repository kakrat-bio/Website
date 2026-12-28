/**
 * Draws a caw's share card: the 1200x630 picture that WhatsApp, LinkedIn, X
 * and Facebook show when someone shares /rookery/caw?id=N. Only the caw is on
 * it: the quote, the writer's photo (or initials), name and line, and a small
 * Kakrat crow. Runs in the browser (a canvas); /admin/caws calls it when a caw
 * is approved or edited, and scripts/rookery/make-house-card.mjs uses it for
 * Kakrat's own caw.
 */

export const CARD_W = 1200;
export const CARD_H = 630;

export type CardInput = {
  name: string;
  about: string;
  body: string;
  /** A data URL or same-origin URL of the writer's photo, if any. */
  photo?: string | null;
  /** Font families; by default the site's own (next/font CSS variables). */
  fonts?: { display: string; sans: string };
  /** The crow mark; by default /logo.png. */
  logo?: string;
};

const PAPER = "#fbfaf8";
const INK = "#17181a";
const MUTED = "#55585e";
const LINE = "#e7e4de";
const ACCENT = "#a8402c";
const PAD = 72;

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function siteFonts(): { display: string; sans: string } {
  const css = getComputedStyle(document.documentElement);
  const body = getComputedStyle(document.body);
  const display = (css.getPropertyValue("--font-fraunces") || body.getPropertyValue("--font-fraunces")).trim();
  const sans = (css.getPropertyValue("--font-inter") || body.getPropertyValue("--font-inter")).trim();
  return { display: display || "Georgia, serif", sans: sans || "system-ui, sans-serif" };
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

/** Greedy word wrap. Very long single words are left to overflow sideways (rare). */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.replace(/\r/g, "").split("\n")) {
    let line = "";
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const test = line ? `${line} ${word}` : word;
      if (line && ctx.measureText(test).width > width) {
        lines.push(line);
        line = word;
      } else line = test;
    }
    lines.push(line);
  }
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return lines;
}

function fitLine(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let t = text;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > width) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

/** Returns the card as a JPEG data URL. */
export async function drawCawCard(input: CardInput): Promise<string> {
  const fonts = input.fonts ?? siteFonts();
  await Promise.all([
    document.fonts.load(`400 40px ${fonts.display}`),
    document.fonts.load(`italic 400 40px ${fonts.display}`),
    document.fonts.load(`600 30px ${fonts.sans}`),
    document.fonts.load(`400 24px ${fonts.sans}`),
  ]).catch(() => undefined);
  const [logo, photo] = await Promise.all([
    loadImage(input.logo ?? "/logo.png"),
    input.photo ? loadImage(input.photo) : Promise.resolve(null),
  ]);

  const canvas = document.createElement("canvas");
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext("2d")!;
  ctx.textBaseline = "alphabetic";

  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, CARD_W, CARD_H);
  ctx.fillStyle = ACCENT;
  ctx.fillRect(0, CARD_H - 10, CARD_W, 10);

  // Top line: crow + THE ROOKERY, kakrat.com on the right.
  if (logo) ctx.drawImage(logo, PAD, 44, 48, 48);
  ctx.fillStyle = MUTED;
  ctx.font = `600 20px ${fonts.sans}`;
  ctx.letterSpacing = "3px";
  ctx.fillText("THE ROOKERY", PAD + (logo ? 62 : 0), 76);
  ctx.letterSpacing = "0px";
  ctx.font = `400 22px ${fonts.sans}`;
  ctx.textAlign = "right";
  ctx.fillText("kakrat.com", CARD_W - PAD, 76);
  ctx.textAlign = "left";

  // The quote: the largest size (48 down to 20 px) whose lines fit the box.
  // The gap between paragraphs is half a line, so a caw in short paragraphs fits too.
  const boxTop = 128;
  const boxBottom = 452;
  const width = CARD_W - PAD * 2 - 56;
  let size = 48;
  let lines: string[] = [];
  let lh = 0;
  const gap = 0.5;
  const rows = (ls: string[]) => ls.reduce((n, l) => n + (l ? 1 : gap), 0);
  for (; size >= 20; size -= 2) {
    ctx.font = `400 ${size}px ${fonts.display}`;
    lh = Math.round(size * 1.32);
    lines = wrap(ctx, input.body, width);
    if (rows(lines) * lh <= boxBottom - boxTop) break;
  }
  if (size < 20) {
    size = 20;
    ctx.font = `400 ${size}px ${fonts.display}`;
    lh = Math.round(size * 1.32);
    const max = Math.floor((boxBottom - boxTop) / lh);
    lines = wrap(ctx, input.body, width);
    if (lines.length > max) {
      lines = lines.slice(0, max);
      lines[max - 1] = fitLine(ctx, `${lines[max - 1]} …`, width);
    }
  }
  const textH = rows(lines) * lh;
  const top = boxTop + Math.max(0, Math.round((boxBottom - boxTop - textH) / 2));

  ctx.fillStyle = ACCENT;
  ctx.font = `400 120px ${fonts.display}`;
  ctx.fillText("“", PAD - 6, top + 82);

  ctx.fillStyle = INK;
  ctx.font = `400 ${size}px ${fonts.display}`;
  lines.forEach((line, i) => ctx.fillText(line, PAD + 56, top + Math.round(size * 0.98 + rows(lines.slice(0, i)) * lh)));

  // The writer.
  const r = 42;
  const cx = PAD + r;
  const cy = 524;
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (photo) {
    const s = Math.min(photo.naturalWidth, photo.naturalHeight);
    ctx.drawImage(photo, (photo.naturalWidth - s) / 2, (photo.naturalHeight - s) / 2, s, s, cx - r, cy - r, r * 2, r * 2);
  } else {
    ctx.fillStyle = LINE;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.fillStyle = MUTED;
    ctx.font = `600 30px ${fonts.sans}`;
    ctx.textAlign = "center";
    ctx.fillText(initials(input.name), cx, cy + 11);
    ctx.textAlign = "left";
  }
  ctx.restore();

  const tx = cx + r + 24;
  const tw = CARD_W - PAD - tx;
  ctx.fillStyle = INK;
  ctx.font = `600 30px ${fonts.sans}`;
  ctx.fillText(fitLine(ctx, input.name, tw), tx, cy - 6);
  ctx.fillStyle = MUTED;
  ctx.font = `400 23px ${fonts.sans}`;
  ctx.fillText(fitLine(ctx, input.about, tw), tx, cy + 28);

  return canvas.toDataURL("image/jpeg", 0.88);
}
