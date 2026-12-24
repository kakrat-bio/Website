"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/**
 * Confirms the token in the emailed link. The page does it by itself, so the
 * reader presses only once; the link alone (say, fetched by a mail scanner)
 * confirms nothing.
 */
export function ConfirmSubscription() {
  const [state, setState] = useState<"busy" | "done" | "failed">("busy");
  const [error, setError] = useState("");
  const asked = useRef(false);

  async function confirm() {
    setState("busy");
    try {
      const token = new URLSearchParams(window.location.search).get("token") ?? "";
      const res = await fetch("/api/newsletter/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) throw new Error(data.error || "That didn't go through. Please try again.");
      setState("done");
    } catch (err) {
      setError(err instanceof Error && err.message !== "Failed to fetch" ? err.message : "That didn't go through. Please try again.");
      setState("failed");
    }
  }

  useEffect(() => {
    if (asked.current) return;
    asked.current = true;
    void confirm();
  }, []);

  if (state === "done")
    return (
      <div role="status">
        <h1 className="font-display text-4xl text-ink">You&apos;re on the list</h1>
        <p className="mt-4 text-ink">
          We&apos;ll write when a new piece is published. Every email has an unsubscribe link, and it works.
        </p>
        <p className="mt-6">
          <Link href="/articles" className="text-accent underline underline-offset-2">
            Read something while you&apos;re here
          </Link>
        </p>
      </div>
    );
  if (state === "failed")
    return (
      <div role="alert">
        <h1 className="font-display text-4xl text-ink">That link didn&apos;t work</h1>
        <p className="mt-4 text-ink">{error}</p>
        <p className="mt-6 flex gap-5">
          <button type="button" onClick={() => void confirm()} className="text-accent underline underline-offset-2">
            Try again
          </button>
          <Link href="/about#subscribe" className="text-accent underline underline-offset-2">
            Sign up again
          </Link>
        </p>
      </div>
    );
  return (
    <div>
      <h1 className="font-display text-4xl text-ink">Confirming…</h1>
      <noscript>
        <p className="mt-4 text-ink">
          This page needs JavaScript to confirm. Or write to mail@kakrat.com from the address you signed up with, and
          we&apos;ll add you.
        </p>
      </noscript>
    </div>
  );
}
