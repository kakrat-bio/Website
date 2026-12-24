"use client";

import { useState, type FormEvent } from "react";
import { NEWSLETTER_ENDPOINT } from "@/lib/seo/constants";
import { subscribe } from "@/lib/newsletter";

const inputClass =
  "w-full rounded-sm border border-line bg-paper px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-accent focus:outline-none";

/**
 * The sign-up form itself. Posts to our own /api/newsletter, which emails a
 * confirmation link (see functions/api/newsletter). Without JavaScript it is a
 * plain form post that lands on /newsletter/check-inbox.
 */
export function SignupForm() {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [problem, setProblem] = useState<{ error: string; suggestion?: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "busy") return;
    const data = new FormData(event.currentTarget);
    setState("busy");
    setProblem(null);
    const result = await subscribe({
      email: email.trim(),
      firstName: String(data.get("first_name") ?? "").trim(),
      page: window.location.pathname,
      website: String(data.get("website") ?? ""),
    });
    setState(result.ok ? "done" : "idle");
    if (!result.ok) setProblem(result);
  }

  if (state === "done") {
    return (
      <p role="status" className="mt-4 text-sm text-ink">
        <strong className="font-medium">One more step: check your inbox.</strong> We&apos;ve sent a link to {email.trim()}.
        Press it to confirm. If it isn&apos;t there in a few minutes, look in spam. Already subscribed? Then you&apos;re
        all set.
      </p>
    );
  }

  return (
    <form action={NEWSLETTER_ENDPOINT} method="post" onSubmit={submit} className="mt-4">
      <div className="flex flex-col gap-3 sm:flex-row">
        <label htmlFor="newsletter-name" className="sr-only">
          First name (optional)
        </label>
        <input
          id="newsletter-name"
          type="text"
          name="first_name"
          autoComplete="given-name"
          maxLength={80}
          placeholder="First name (optional)"
          className={`${inputClass} sm:w-44`}
        />
        <label htmlFor="newsletter-email" className="sr-only">
          Email address
        </label>
        <input
          id="newsletter-email"
          type="email"
          name="email"
          required
          autoComplete="email"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          aria-describedby={problem ? "newsletter-problem" : undefined}
          className={`${inputClass} sm:flex-1`}
        />
        <button
          type="submit"
          disabled={state === "busy"}
          className="rounded-sm bg-accent px-5 py-2 text-sm font-medium text-white transition-opacity hover:opacity-90 disabled:opacity-60"
        >
          {state === "busy" ? "Sending…" : "Subscribe"}
        </button>
      </div>
      {/* Honeypot: hidden from people, tempting to bots. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
        <label>
          Leave this empty
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {problem && (
        <p id="newsletter-problem" role="alert" className="mt-3 text-sm text-accent">
          {problem.error}{" "}
          {problem.suggestion && (
            <button
              type="button"
              className="underline underline-offset-2"
              onClick={() => {
                setEmail(problem.suggestion!);
                setProblem(null);
              }}
            >
              Use that
            </button>
          )}
        </p>
      )}
    </form>
  );
}
