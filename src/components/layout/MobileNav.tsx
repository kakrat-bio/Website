"use client";

import { useState } from "react";
import Link from "next/link";
import { ALL_TOPICS } from "@/lib/content/topics";
import { CONTACT_EMAIL, SOCIAL_LINKS } from "@/lib/seo/constants";

// Everything in the footer, so phone readers can reach it without scrolling.
const READ = [
  { href: "/articles", label: "All articles" },
  { href: "/search", label: "Search" },
  { href: "/about", label: "About Kakrat" },
];
const JOIN = [
  { href: "/rookery", label: "The Rookery" },
  { href: "/write-for-us", label: "Write for us" },
  { href: "/student-corner", label: "Student Corner" },
  { href: "/about#subscribe", label: "Subscribe" },
];

export function MobileNav() {
  const [open, setOpen] = useState(false);

  return (
    <div className="md:hidden">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="mobile-nav-panel"
        aria-label={open ? "Close menu" : "Open menu"}
        className="flex h-9 w-9 items-center justify-center text-ink"
      >
        {open ? (
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        ) : (
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden>
            <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
          </svg>
        )}
      </button>

      {open && (
        <div
          id="mobile-nav-panel"
          className="absolute inset-x-0 top-full z-20 max-h-[80vh] overflow-y-auto border-b border-line bg-paper px-6 py-6 shadow-sm"
        >
          <nav aria-label="Topics">
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-muted">Topics</p>
            <ul className="grid grid-cols-2 gap-x-4 gap-y-3">
              {ALL_TOPICS.map((topic) => (
                <li key={topic.slug}>
                  <Link
                    href={`/topics/${topic.slug}`}
                    className="block py-1 text-base text-ink"
                    onClick={() => setOpen(false)}
                  >
                    {topic.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="mt-6 grid grid-cols-2 gap-x-4 border-t border-line pt-5">
            <nav aria-label="Read">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Read</p>
              <ul className="mt-2 space-y-2">
                {READ.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="block py-0.5 text-base text-ink" onClick={() => setOpen(false)}>
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
            <nav aria-label="Take part">
              <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Take part</p>
              <ul className="mt-2 space-y-2">
                {JOIN.map((l) => (
                  <li key={l.href}>
                    <Link href={l.href} className="block py-0.5 text-base text-ink" onClick={() => setOpen(false)}>
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          </div>
          <div className="mt-6 border-t border-line pt-5">
            <p className="text-xs font-medium uppercase tracking-wide text-ink-muted">Follow Kakrat</p>
            <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
              {SOCIAL_LINKS.map((s) => (
                <li key={s.url}>
                  <a href={s.url} target="_blank" rel="me noopener" className="text-base text-ink">
                    {s.label}
                  </a>
                </li>
              ))}
              <li>
                <a href={`mailto:${CONTACT_EMAIL}`} className="text-base text-ink">
                  Contact
                </a>
              </li>
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
