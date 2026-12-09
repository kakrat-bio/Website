import type { Metadata } from "next";
import Link from "next/link";
import { ROOKERY } from "@/lib/contributors/rules";
import { CONTACT_EMAIL, SITE_URL } from "@/lib/seo/constants";
import { JsonLd } from "@/components/seo/JsonLd";
import { CawForm } from "@/components/rookery/CawForm";
import { RookeryWall } from "@/components/rookery/RookeryWall";
import { breadcrumbJsonLd } from "@/lib/seo/json-ld";
import { buildMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildMetadata({
  title: "The Rookery",
  description:
    "The Rookery is a wall of short caws by students and new writers: one sharp, funny or contrarian observation each, in their own voice.",
  path: "/rookery",
});

export default function RookeryPage() {
  return (
    <div className="mx-auto max-w-3xl px-6 py-14">
      <JsonLd
        data={breadcrumbJsonLd([
          { name: "Home", url: SITE_URL },
          { name: "The Rookery", url: `${SITE_URL}/rookery` },
        ])}
      />
      <h1 className="font-display text-4xl text-ink">The Rookery</h1>
      <p className="mt-3 font-display text-xl text-ink-muted">A rookery is where crows gather. These are their caws.</p>
      <p className="mt-6 text-lg text-ink">
        Short takes from students and new writers. One observation each, in {ROOKERY.words.max} words or fewer. Some
        will make you laugh, some will make you think, a few might do both.
      </p>

      <section aria-labelledby="caws-heading" className="mt-10">
        <h2 id="caws-heading" className="sr-only">Caws</h2>
        <RookeryWall />
      </section>

      <section
        id="caw"
        aria-labelledby="caw-heading"
        className="mt-14 scroll-mt-24 rounded-sm border border-line bg-surface px-6 py-7"
      >
        <h2 id="caw-heading" className="font-display text-2xl text-ink">Send us your caw</h2>
        <dl className="mt-4 divide-y divide-line rounded-sm border border-line text-sm">
          {[
            ["Who", ROOKERY.who],
            ["What", `${ROOKERY.words.min} to ${ROOKERY.words.max} words: one thing you've noticed that others walk past. Not a bio, not a list of skills.`],
            ["You get", "Your caw on this page with your name, a line about you, one link and, if you like, your photo."],
            ["Rules", `${ROOKERY.unpaid} One caw a month. ${ROOKERY.edits}`],
          ].map(([k, d]) => (
            <div key={k} className="flex gap-4 px-4 py-3">
              <dt className="w-20 shrink-0 font-medium text-ink">{k}</dt>
              <dd className="text-ink-muted">{d}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm text-ink-muted">
          An example: &ldquo;My college bans phones in class. The rule is enforced by a professor who takes calls in
          class.&rdquo; Now make yours better.
        </p>
        <div className="mt-6">
          <CawForm />
        </div>
        <p className="mt-6 text-xs text-ink-muted">
          Want your caw taken down? Email{" "}
          <a className="underline underline-offset-2" href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a> and we&apos;ll
          remove it, photo and all. Want to write a
          full, paid article? See <Link className="underline underline-offset-2" href="/write-for-us">Write for us</Link>{" "}
          and <Link className="underline underline-offset-2" href="/student-corner">Student Corner</Link>.
        </p>
      </section>
    </div>
  );
}
