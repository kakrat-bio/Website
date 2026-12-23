"use client";

import { useEffect, useState } from "react";

// One request per page for every article's count, shared by all hearts on it.
let countsPromise: Promise<Record<string, number>> | null = null;
function loadCounts(): Promise<Record<string, number>> {
  if (!countsPromise) {
    countsPromise = fetch("/api/likes")
      .then((res) => (res.ok ? res.json() : { counts: {} }))
      .then((data: { counts?: Record<string, number> }) => data.counts ?? {})
      .catch(() => ({}));
  }
  return countsPromise;
}

const STORAGE_KEY = "kakrat-liked";
function readLiked(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(value) ? value : [];
  } catch {
    return [];
  }
}
function rememberLiked(slug: string) {
  try {
    const liked = readLiked();
    if (!liked.includes(slug)) localStorage.setItem(STORAGE_KEY, JSON.stringify([...liked, slug]));
  } catch {
    /* storage unavailable: the heart still counts once on this page */
  }
}

function formatCount(n: number): string {
  if (n >= 10000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return String(n);
}

type LikeTarget =
  | { slug: string; cawId?: undefined }
  // A Rookery caw: its id, or "kakrat" for Kakrat's own pinned caw. Stored as "caw:<id>".
  | { cawId: number | "kakrat"; slug?: undefined };

export function LikeButton({ size = "default", ...target }: LikeTarget & { size?: "default" | "medium" | "large" }) {
  const isCaw = target.cawId !== undefined;
  const key = isCaw ? `caw:${target.cawId}` : target.slug!;
  const thing = isCaw ? "caw" : "article";
  const [count, setCount] = useState<number | null>(null);
  const [liked, setLiked] = useState(false);

  useEffect(() => {
    let alive = true;
    loadCounts().then((counts) => {
      if (!alive) return;
      setLiked(readLiked().includes(key));
      setCount(counts[key] ?? 0);
    });
    return () => {
      alive = false;
    };
  }, [key]);

  async function like(event: React.MouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    if (liked) return;
    setLiked(true);
    setCount((c) => (c ?? 0) + 1);
    rememberLiked(key);
    try {
      const res = await fetch("/api/likes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(isCaw ? { caw: target.cawId } : { slug: target.slug }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; count?: number };
      if (data.ok && typeof data.count === "number") setCount(data.count);
    } catch {
      /* keep the optimistic count */
    }
  }

  // "medium" matches the small Share button on a caw.
  const icon = size === "large" ? "h-6 w-6" : size === "medium" ? "h-5 w-5" : "h-4 w-4";
  const pad = size === "large" ? "px-2 py-1 text-base" : size === "medium" ? "px-2 py-1 text-sm" : "px-1 py-0.5 text-xs";

  return (
    <button
      type="button"
      onClick={like}
      aria-pressed={liked}
      aria-label={liked ? `You liked this ${thing}` : `Like this ${thing}`}
      title={liked ? "Liked" : "Like"}
      className={`relative z-10 inline-flex shrink-0 items-center gap-1 rounded-full font-sans tabular-nums transition-colors ${pad} ${liked ? "text-red-600" : "text-ink-muted hover:text-red-600"}`}
    >
      <svg
        viewBox="0 0 24 24"
        className={`${icon} transition-transform ${liked ? "scale-110" : ""}`}
        fill={liked ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" />
      </svg>
      <span className={count === null ? "invisible" : ""}>{formatCount(count ?? 0)}</span>
    </button>
  );
}
