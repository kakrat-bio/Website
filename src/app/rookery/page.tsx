import type { Metadata } from "next";
import Link from "next/link";
import { ROOKERY } from "@/lib/contributors/rules";
import { SITE_URL } from "@/lib/seo/constants";
import { JsonLd } from "@/components/seo/JsonLd";
import { RookeryWall } from "@/components/rookery/RookeryWall";
import { breadcrumbJsonLd } from "@/lib/seo/json-ld";
import { buildMetadata } from "@/lib/seo/metadata";

export const metadata: Metadata = buildMetadata({
  title: "The Rookery",
  description:
    "The Rookery is Kakrat's wall of short caws from readers: one sharp, funny or contrarian observation each, in the writer's own voice.",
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
        Short takes from our readers. One observation each, in {ROOKERY.words.max} words or fewer. Some will make you
        laugh, some will make you think, a few might do both.
      </p>

      {/* id="caw": older emails told people to scroll to "Send us your caw". */}
      <div id="caw" className="mt-8 flex flex-wrap items-center gap-4 scroll-mt-24">
        <Link
          href="/rookery/send"
          className="inline-flex items-center rounded-sm bg-ink px-5 py-3 text-base font-medium text-paper hover:opacity-90"
        >
          Send your caw
        </Link>
        <p className="text-sm text-ink-muted">Free, {ROOKERY.words.min} to {ROOKERY.words.max} words, one a month.</p>
      </div>

      <section aria-labelledby="caws-heading" className="mt-12">
        <h2 id="caws-heading" className="font-display text-2xl text-ink">Latest caws</h2>
        <div className="mt-5">
          <RookeryWall />
        </div>
      </section>
    </div>
  );
}
