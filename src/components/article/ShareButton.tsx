"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Share button beside the heart on an article, and on every caw in The
 * Rookery. Opens a small menu so the
 * reader picks where to share: WhatsApp, X, LinkedIn, Facebook, Telegram,
 * email, copy link, and (on phones) "More…" for the system share sheet.
 * Every option is a plain link or a browser API: no third-party scripts, so
 * the CSP is unchanged. `image` adds "Save image" (a caw's share card, for
 * Instagram, which shows no link previews).
 */
export function ShareButton({
  url,
  title,
  label = "Share this article",
  image,
  small = false,
}: {
  url: string;
  title: string;
  label?: string;
  image?: string;
  small?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      if (wrap.current && !wrap.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  const targets = [
    { label: "WhatsApp", href: `https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}` },
    { label: "X", href: `https://x.com/intent/post?text=${t}&url=${u}&via=kakratian` },
    { label: "LinkedIn", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { label: "Facebook", href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    { label: "Telegram", href: `https://t.me/share/url?url=${u}&text=${t}` },
    { label: "Email", href: `mailto:?subject=${t}&body=${encodeURIComponent(`${title}\n\n${url}`)}` },
  ];

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      window.prompt("Copy this link:", url);
    }
    setCopied(true);
    setTimeout(() => {
      setCopied(false);
      setOpen(false);
    }, 1200);
  }

  async function more() {
    try {
      await navigator.share({ title, url });
    } catch {
      /* cancelled */
    }
    setOpen(false);
  }

  const item = "block w-full px-4 py-2 text-left text-sm text-ink hover:bg-line/60";

  return (
    <div ref={wrap} className="relative">
      <button
        type="button"
        onClick={() => {
          setCanNativeShare(typeof navigator.share === "function");
          setOpen((v) => !v);
        }}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={label}
        title="Share"
        className={`inline-flex items-center gap-1 rounded-full px-2 py-1 font-sans text-ink-muted transition-colors hover:text-ink ${small ? "text-sm" : "text-base"}`}
      >
        <svg viewBox="0 0 24 24" className={small ? "h-5 w-5" : "h-6 w-6"} fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" />
          <path d="M16 6l-4-4-4 4" />
          <path d="M12 2v13" />
        </svg>
        <span className={small ? "text-sm" : "sr-only md:not-sr-only md:text-sm"}>Share</span>
      </button>
      {open && (
        <div role="menu" className="absolute right-0 top-full z-30 mt-2 w-60 overflow-hidden rounded-sm border border-line bg-paper py-1 shadow-lg">
          {targets.map((x) => (
            <a
              key={x.label}
              role="menuitem"
              href={x.href}
              target={x.label === "Email" ? undefined : "_blank"}
              rel="noopener noreferrer"
              className={item}
              onClick={() => setOpen(false)}
            >
              {x.label}
            </a>
          ))}
          <button type="button" role="menuitem" onClick={copy} className={item}>
            {copied ? "Link copied" : "Copy link"}
          </button>
          {image && (
            <a role="menuitem" href={image} download className={item} onClick={() => setOpen(false)}>
              Save image (for Instagram)
            </a>
          )}
          {canNativeShare && (
            <button type="button" role="menuitem" onClick={more} className={`${item} border-t border-line`}>
              More…
            </button>
          )}
        </div>
      )}
    </div>
  );
}
