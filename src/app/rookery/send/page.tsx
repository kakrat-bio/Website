import type { Metadata } from "next";
import Link from "next/link";
import { ROOKERY } from "@/lib/contributors/rules";
import { CONTACT_EMAIL, SITE_URL } from "@/lib/seo/constants";
import { JsonLd } from "@/components/seo/JsonLd";
import { CawForm } from "@/components/rookery/CawForm";
import { breadcrumbJsonLd } from "@/lib/seo/json-ld";
import { buildMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildMetadata({
  title: "Send your caw to The Rookery",
  description: `Send Kakrat a caw: one sharp, funny or contrarian observation in ${ROOKERY.words.min} to ${ROOKERY.words.max} words. Free, and open to anyone 18 or over.`,
  path: "/rookery/send",
});

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={`step-${n}`} className="mt-10">
      <h2 id={`step-${n}`} className="flex items-baseline gap-3 font-display text-2xl text-ink">
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-ink font-sans text-sm font-medium text-paper">
          {n}
        </span>
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export default function SendCawPage() {
  return (
    <div className="mx-auto max-w-2xl px-6 py-14">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", url: SITE_URL },
          { name: "The Rookery", url: `${SITE_URL}/rookery` },
          { name: "Send your caw", url: `${SITE_URL}/rookery/send` },
        ])}
      />
      <p className="text-sm">
        <Link href="/rookery" className="text-ink-muted underline underline-offset-2 hover:text-ink">
          ← Back to The Rookery
        </Link>
      </p>
      <h1 className="mt-4 font-display text-4xl text-ink">Send your caw</h1>
      <p className="mt-4 text-lg text-ink">
        Noticed something everyone else walks past? Say it in {ROOKERY.words.max} words or fewer, and it could go up on
        The Rookery with your name.
      </p>

      <Step n={1} title="Know the rules">
        <dl className="divide-y divide-line rounded-sm border border-line text-sm">
          {[
            ["Who", ROOKERY.who],
            ["What", `${ROOKERY.words.min} to ${ROOKERY.words.max} words: one thing you've noticed that others walk past. Not a bio, not a list of skills.`],
            ["You get", "Your caw on The Rookery with your name, a line about you, one link and, if you like, your photo."],
            ["Rules", `${ROOKERY.unpaid} One caw a month. ${ROOKERY.edits}`],
          ].map(([k, d]) => (
            <div key={k} className="flex gap-4 px-4 py-3">
              <dt className="w-20 shrink-0 font-medium text-ink">{k}</dt>
              <dd className="text-ink-muted">{d}</dd>
            </div>
          ))}
        </dl>
      </Step>

      <Step n={2} title="See what a caw looks like">
        <figure className="rounded-sm border border-dashed border-line px-5 py-4">
          <figcaption className="text-xs font-medium uppercase tracking-wide text-ink-muted">Example only, not part of the form</figcaption>
          <blockquote className="mt-2 text-ink">
            &ldquo;My college bans phones in class. The rule is enforced by a professor who takes calls in class.&rdquo;
          </blockquote>
          <p className="mt-2 text-sm text-ink-muted">Short, something you saw yourself, and a twist at the end. Now make yours better.</p>
        </figure>
      </Step>

      <Step n={3} title="Write and send it">
        <div className="rounded-sm border border-line bg-surface px-5 py-6">
          <CawForm />
        </div>
      </Step>

      <p className="mt-10 text-xs text-ink-muted">
        Want your caw taken down? Email{" "}
        <a className="underline underline-offset-2" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> and we&apos;ll
        remove it, photo and all. Want to write a full, paid article? See{" "}
        <Link className="underline underline-offset-2" href="/write-for-us">Write for us</Link> and{" "}
        <Link className="underline underline-offset-2" href="/student-corner">Student Corner</Link>.
      </p>
    </div>
  );
}
