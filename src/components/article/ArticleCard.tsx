import Link from "next/link";
import { LikeButton } from "./LikeButton";
import { ResponsiveImage } from "@/components/media/ResponsiveImage";
import type { Article } from "@/types/content";
import { TOPIC_META } from "@/lib/content/topics";
import { getAuthorById } from "@/lib/content/authors";
import { formatDate } from "@/lib/utils/format";
import { ARTICLE_FALLBACK_IMAGE, SITE_NAME } from "@/lib/seo/constants";

export function ArticleCard({
  article,
  size = "default",
  priority = false,
}: {
  article: Article;
  /**
   * "compact": a thumbnail-beside-headline row from md up (for the column next
   * to the homepage lead story); on phones it falls back to the default card.
   */
  size?: "default" | "large" | "compact";
  /** Set for the single above-the-fold hero card (e.g. homepage featured story) so its image isn't lazy-loaded. */
  priority?: boolean;
}) {
  const author = getAuthorById(article.authors[0]);
  const topic = TOPIC_META[article.topic];
  const compact = size === "compact";

  return (
    // The title link is stretched over the whole card (after:absolute inset-0),
    // so the card stays clickable while the heart can be its own button.
    <article className="group relative">
      <div className={compact ? "block md:flex md:items-start md:gap-5" : "block"}>
        <div
          className={`relative overflow-hidden rounded-sm bg-line ${
            size === "large"
              ? "aspect-[16/9]"
              : compact
                ? "aspect-[4/3] md:aspect-square md:w-24 md:shrink-0 lg:w-32"
                : "aspect-[4/3]"
          }`}
        >
          <ResponsiveImage
            src={article.coverImage || ARTICLE_FALLBACK_IMAGE}
            alt={article.coverImageAlt || SITE_NAME}
            fill
            priority={priority}
            className="transition-transform duration-300 group-hover:scale-[1.02]"
            sizes={size === "large" ? "(min-width: 768px) 800px, 100vw" : "(min-width: 768px) 360px, 100vw"}
          />
        </div>
        <div className={compact ? "mt-4 md:mt-0" : "mt-4"}>
          <p className="text-xs font-medium uppercase tracking-wide text-accent">
            {topic?.label}
          </p>
          <div className="mt-2 flex items-start justify-between gap-3">
            <h3
              className={`font-display text-ink group-hover:underline ${
                size === "large"
                  ? "text-3xl leading-tight md:text-4xl"
                  : compact
                    ? "text-xl leading-snug md:text-lg"
                    : "text-xl leading-snug"
              }`}
            >
              <Link href={`/articles/${article.slug}`} className="after:absolute after:inset-0">
                {article.title}
              </Link>
            </h3>
            <div className={size === "large" ? "mt-1 md:mt-2" : "mt-1"}>
              <LikeButton slug={article.slug} />
            </div>
          </div>
          <p
            className={`mt-2 line-clamp-2 text-sm text-ink-muted ${compact ? "md:hidden lg:line-clamp-2" : ""}`}
          >
            {article.description}
          </p>
          <p className="mt-3 text-xs text-ink-muted">
            {author?.name}
            {" · "}
            <time dateTime={article.publishedAt.toISOString()}>{formatDate(article.publishedAt)}</time>
            {" · "}
            {article.readingTimeMinutes} min read
          </p>
        </div>
      </div>
    </article>
  );
}
