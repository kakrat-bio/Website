import type { Metadata } from "next";
import { getAllArticles } from "@/lib/content/articles";
import { getAuthorById } from "@/lib/content/authors";
import { TOPIC_META } from "@/lib/content/topics";
import { getManifestEntry } from "@/lib/images/manifest";
import { buildMetadata } from "@/lib/seo/metadata";
import { NewsletterAdmin, type ArticleOption } from "@/components/newsletter/NewsletterAdmin";

export const metadata: Metadata = {
  ...buildMetadata({
    title: "Newsletter",
    description: "Internal newsletter tool.",
    path: "/admin/newsletter",
  }),
  robots: { index: false, follow: false },
};

export default function NewsletterAdminPage() {
  const articles: ArticleOption[] = getAllArticles()
    .filter((a) => !a.draft)
    .slice(0, 20)
    .map((a) => ({
      slug: a.slug,
      title: a.title,
      description: a.description,
      topic: TOPIC_META[a.topic].label,
      author: getAuthorById(a.authors[0])?.name ?? "",
      minutes: a.readingTimeMinutes,
      image: (a.coverImage && getManifestEntry(a.coverImage)?.fallback) || "",
      imageAlt: a.coverImageAlt ?? "",
    }));
  return (
    <div className="mx-auto max-w-3xl px-6 py-14">
      <h1 className="font-display text-4xl text-ink">Newsletter</h1>
      <p className="mt-2 text-sm text-ink-muted">
        Write it, send yourself a test, then send it to confirmed readers. Same password as the other admin pages, asked
        for once a month in each browser.
      </p>
      <div className="mt-8">
        <NewsletterAdmin articles={articles} />
      </div>
    </div>
  );
}
