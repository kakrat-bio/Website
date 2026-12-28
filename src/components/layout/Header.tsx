import Link from "next/link";
import { ALL_TOPICS } from "@/lib/content/topics";
import { ThemeToggle } from "./ThemeToggle";
import { MobileNav } from "./MobileNav";
import { SocialFollow } from "@/components/social/SocialFollow";

export function Header() {
  return (
    <header className="relative border-b border-line">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Link
          href="/"
          className="flex items-center gap-2.5 font-display text-2xl tracking-tight text-ink"
        >
          {/* Brand mark: a tiny fixed-size static asset, so a plain <img> (not
              ResponsiveImage). Decorative — the wordmark carries the name. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/brand/kakrat-mark-64.png"
            alt=""
            width={32}
            height={32}
            className="h-8 w-8 shrink-0"
          />
          Kakrat
        </Link>
        {/* Desktop: every topic, deliberately — not a truncated subset — then The Rookery. */}
        <nav aria-label="Main" className="hidden md:block">
          <ul className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1 text-sm">
            {ALL_TOPICS.map((topic) => (
              <li key={topic.slug}>
                <Link
                  href={`/topics/${topic.slug}`}
                  className="text-ink-muted transition-colors hover:text-ink"
                >
                  {topic.label}
                </Link>
              </li>
            ))}
            {/* Not a topic, but readers were missing it in the footer. */}
            <li className="hidden border-l border-line pl-5 min-[900px]:block">
              <Link href="/rookery" className="font-medium text-ink transition-colors hover:text-accent">
                The Rookery
              </Link>
            </li>
          </ul>
        </nav>
        <div className="flex items-center gap-3 md:gap-4">
          {/* Wide screens: social links sit inline with the controls. */}
          <div className="hidden min-[1100px]:block">
            <SocialFollow variant="compact" />
          </div>
          <Link
            href="/search"
            className="hidden text-sm text-ink-muted hover:text-ink md:inline"
            aria-label="Search"
          >
            Search
          </Link>
          <ThemeToggle />
          <MobileNav />
        </div>
      </div>
      {/* Narrower screens: social links get their own row under the logo, so
          they don't crowd the wordmark, theme toggle and menu. */}
      <div className="mx-auto flex max-w-6xl items-center justify-between px-6 pb-4 min-[1100px]:hidden">
        <SocialFollow variant="compact" />
        {/* Tablets: no room beside the topics, so it sits on this row. */}
        <Link href="/rookery" className="text-sm font-medium text-ink hover:text-accent max-md:hidden min-[900px]:hidden">
          The Rookery
        </Link>
      </div>
    </header>
  );
}
