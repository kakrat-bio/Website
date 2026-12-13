"use client";

import { useState, type FormEvent } from "react";
import { ROOKERY } from "@/lib/contributors/rules";

/**
 * The form on /rookery. Posts JSON to /api/caws (functions/api/caws), which
 * stores the caw as "pending" until it is approved at /admin/caws. The checks
 * here mirror the server's; the server's are the ones that count.
 *
 * Photo: optional. The browser shrinks it to a 400 px square JPEG before
 * sending (HEIC photos are refused with a clear message, since browsers can't decode them), so the original file never leaves the writer's device.
 */

const inputClass =
  "w-full rounded-sm border border-line bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none";

const DECLARATIONS: { value: string; label: string }[] = [
  { value: "own-words", label: "These are my own words, not copied and not written by AI." },
  { value: "age18", label: "I'm 18 or older." },
  {
    value: "publish-consent",
    label: "Kakrat may publish my caw with my name, the line about me, my link and my photo (if I add one), and may trim or lightly edit it.",
  },
  { value: "unpaid", label: ROOKERY.unpaid },
];

function words(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

/** Reads the first bytes of a file to spot HEIC/HEIF photos, which most browsers can't decode. */
async function isHeic(file: File): Promise<boolean> {
  if (/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name)) return true;
  try {
    const head = new TextDecoder("latin1").decode(await file.slice(4, 12).arrayBuffer());
    return /^ftyp(heic|heix|hevc|heim|heis|mif1|msf1)/.test(head);
  } catch {
    return false;
  }
}

/** Decodes a photo. createImageBitmap copes with large phone photos and EXIF rotation; <img> is the fallback. */
async function decode(file: File): Promise<{ src: CanvasImageSource; w: number; h: number; close?: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { src: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
    } catch {
      /* fall through to <img> */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("unreadable"));
      el.src = url;
    });
    if (typeof img.decode === "function") await img.decode().catch(() => undefined);
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, close: () => URL.revokeObjectURL(url) };
  } catch (e) {
    URL.revokeObjectURL(url);
    throw e;
  }
}

/** Centre-crop to a square and re-encode as a small JPEG data URL. */
async function shrinkPhoto(file: File): Promise<string> {
  if (await isHeic(file)) throw new Error("heic");
  const img = await decode(file);
  try {
    const side = Math.min(img.w, img.h);
    if (!side) throw new Error("unreadable");
    const size = Math.min(400, side);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("unreadable");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img.src, (img.w - side) / 2, (img.h - side) / 2, side, side, 0, 0, size, size);
    for (const q of [0.82, 0.7, 0.55, 0.4]) {
      const data = canvas.toDataURL("image/jpeg", q);
      if (data.length <= 130_000) return data;
    }
    throw new Error("unreadable");
  } finally {
    img.close?.();
  }
}

export function CawForm() {
  const [v, setV] = useState({ name: "", email: "", about: "", body: "", profileUrl: "", website: "" });
  const [photo, setPhoto] = useState("");
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const set = (key: keyof typeof v) => (e: { target: { value: string } }) => setV((s) => ({ ...s, [key]: e.target.value }));
  const n = words(v.body);

  async function onPhoto(file: File | undefined) {
    setPhotoError(null);
    if (!file) return setPhoto("");
    setPhotoBusy(true);
    try {
      setPhoto(await shrinkPhoto(file));
    } catch (e) {
      setPhoto("");
      setPhotoError(
        e instanceof Error && e.message === "heic"
          ? "This photo is in HEIC format, which browsers can't open. Please pick a JPEG or PNG, or take a screenshot of the photo and add that."
          : "We couldn't open that photo. Please try a different JPEG or PNG, or a screenshot of it.",
      );
    } finally {
      setPhotoBusy(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (v.name.trim().length < 2) next.name = "Please enter the name you'd like shown.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email.trim())) next.email = "Please enter a valid email address.";
    if (v.about.trim().length < 2 || words(v.about) > 15) next.about = "Please say who you are in 15 words or fewer.";
    if (n < ROOKERY.words.min || n > ROOKERY.words.max)
      next.body = `Please keep your caw to ${ROOKERY.words.min} to ${ROOKERY.words.max} words.`;
    if (v.profileUrl.trim() && !/^https:\/\/\S+\.\S+/.test(v.profileUrl.trim()))
      next.profileUrl = "Please give one full link starting with https://, or leave it empty.";
    if (!agreed) next.declarations = "Please tick the box to send.";
    setErrors(next);
    if (Object.keys(next).length) return;

    setSending(true);
    setFormError(null);
    try {
      const res = await fetch("/api/caws", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...v, photo, declarations: agreed ? DECLARATIONS.map((d) => d.value) : [] }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; field?: string };
      if (!res.ok || !data.ok) {
        if (data.field) setErrors({ [data.field]: data.error || "Please check this." });
        throw new Error(data.error || "Something went wrong. Please try again.");
      }
      setSent(true);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setSending(false);
    }
  }

  if (sent) {
    return (
      <div className="rounded-sm border border-line bg-paper px-4 py-4 text-sm text-ink" role="status">
        <p className="font-display text-lg">Caw received.</p>
        <p className="mt-1 text-ink-muted">
          We read every one. If yours is picked, it will appear on this page, usually within a week or two. We don&apos;t
          email about each caw.
        </p>
      </div>
    );
  }

  const err = (k: string) =>
    errors[k] ? (
      <p className="mt-1 text-xs text-accent" role="alert">
        {errors[k]}
      </p>
    ) : null;

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div className="grid gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="caw-name" className="block text-sm font-medium text-ink">Name to show *</label>
          <input id="caw-name" className={`mt-1.5 ${inputClass}`} value={v.name} onChange={set("name")} autoComplete="name" />
          {err("name")}
        </div>
        <div>
          <label htmlFor="caw-email" className="block text-sm font-medium text-ink">Email *</label>
          <p className="mt-0.5 text-xs text-ink-muted">Never shown.</p>
          <input id="caw-email" type="email" className={`mt-1 ${inputClass}`} value={v.email} onChange={set("email")} autoComplete="email" />
          {err("email")}
        </div>
      </div>

      <div>
        <label htmlFor="caw-about" className="block text-sm font-medium text-ink">Who you are, in one line *</label>
        <p className="mt-0.5 text-xs text-ink-muted">For example: BA Psychology, 2nd year, Pune. Or: Nurse and weekend birder, Kochi.</p>
        <input id="caw-about" className={`mt-1.5 ${inputClass}`} value={v.about} onChange={set("about")} maxLength={120} />
        {err("about")}
      </div>

      <div>
        <label htmlFor="caw-body" className="block text-sm font-medium text-ink">Your caw *</label>
        <p className="mt-0.5 text-xs text-ink-muted">
          One sharp, funny or contrarian observation, in your own voice. Not a bio, not a list of skills.
        </p>
        <textarea id="caw-body" rows={6} className={`mt-1.5 ${inputClass}`} value={v.body} onChange={set("body")} />
        <p className={`mt-1 text-right text-xs ${n === 0 || (n >= ROOKERY.words.min && n <= ROOKERY.words.max) ? "text-ink-muted" : "text-accent"}`}>
          {n} / {ROOKERY.words.min}–{ROOKERY.words.max} words
        </p>
        {err("body")}
      </div>

      <div>
        <label htmlFor="caw-profile" className="block text-sm font-medium text-ink">One link (optional)</label>
        <p className="mt-0.5 text-xs text-ink-muted">Your LinkedIn, Instagram, blog or portfolio. Starts with https://.</p>
        <input id="caw-profile" type="url" className={`mt-1.5 ${inputClass}`} value={v.profileUrl} onChange={set("profileUrl")} placeholder="https://" />
        {err("profileUrl")}
      </div>

      <div>
        <label htmlFor="caw-photo" className="block text-sm font-medium text-ink">Photo of you (optional)</label>
        <p className="mt-0.5 text-xs text-ink-muted">We crop it to a small square. Only your own photo, please.</p>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {photo && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} alt="Your photo, as it will appear" width={56} height={56} className="h-14 w-14 rounded-full object-cover" />
          )}
          <input
            id="caw-photo"
            type="file"
            accept="image/*"
            className="peer sr-only"
            onChange={(e) => {
              onPhoto(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
          <label
            htmlFor="caw-photo"
            className="inline-flex cursor-pointer items-center rounded-sm border border-ink px-4 py-2 text-sm font-medium text-ink hover:bg-ink hover:text-paper peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-accent"
          >
            {photoBusy ? "Reading photo…" : photo ? "Change photo" : "Choose a photo"}
          </label>
          {photo && (
            <button type="button" onClick={() => setPhoto("")} className="text-sm text-ink-muted underline underline-offset-2 hover:text-ink">
              Remove
            </button>
          )}
        </div>
        {photoError && <p className="mt-1 text-xs text-accent">{photoError}</p>}
        {err("photo")}
      </div>

      {/* Honeypot: hidden from people, tempting to bots. */}
      <div aria-hidden="true" className="hidden">
        <label htmlFor="caw-website">Website</label>
        <input id="caw-website" tabIndex={-1} autoComplete="off" value={v.website} onChange={set("website")} />
      </div>

      <div className="text-sm text-ink">
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-1 shrink-0 self-start" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
          <span>
            I confirm that:
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-ink-muted">
              {DECLARATIONS.map((d) => (
                <li key={d.value}>{d.label}</li>
              ))}
            </ul>
          </span>
        </label>
        {err("declarations")}
      </div>

      {formError && <p className="text-sm text-accent" role="alert">{formError}</p>}
      <button type="submit" disabled={sending || photoBusy} className="rounded-sm bg-ink px-5 py-2.5 text-sm font-medium text-paper disabled:opacity-50">
        {sending ? "Sending…" : "Send my caw"}
      </button>
    </form>
  );
}
