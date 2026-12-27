import { z } from "zod";

/**
 * Topics are a fixed, curated taxonomy (not open-ended tags). Adding a topic
 * is an editorial decision — update this enum *and* src/lib/content/topics.ts.
 */
export const TOPICS = [
  "science-technology",
  "business-innovation",
  "culture-ideas",
] as const;

export const topicSchema = z.enum(TOPICS);
export type Topic = z.infer<typeof topicSchema>;

/** What kind of piece it is. Labels and citing notes: src/lib/content/article-types.ts. */
export const ARTICLE_TYPES = ["explainer", "essay", "memoir", "story"] as const;
export const articleTypeSchema = z.enum(ARTICLE_TYPES);
export type ArticleType = z.infer<typeof articleTypeSchema>;

/** Pieces dated from this day on must carry the writer's interests statement (fiction excepted). */
export const INTERESTS_REQUIRED_FROM = new Date("2026-12-28T00:00:00Z");

/**
 * Tags are freeform, unlike the curated `topic` taxonomy, so they're
 * normalized to a single lowercase-kebab form — otherwise "Machine
 * Learning" and "machine-learning" would silently create two separate
 * `/tags/*` pages splitting the same content. Whatever casing an author
 * types is discarded; there's currently no separate "display" casing
 * anywhere tags are rendered (the tag page heading shows the slug itself,
 * e.g. "#machine-learning" — the same pattern as a hashtag).
 */
const tagSchema = z
  .string()
  .trim()
  .min(1)
  .transform((value) =>
    value
      .toLowerCase()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9-]/g, ""),
  );

/**
 * A single cited source. Used for the optional "Sources & Notes" block on
 * an article. Kept deliberately lightweight (not a full academic citation
 * format) so it reads naturally in an editorial piece, not a paper.
 */
export const referenceSchema = z.object({
  title: z.string(),
  url: z.url(),
  publisher: z.string().optional(),
  note: z.string().optional(),
});
export type Reference = z.infer<typeof referenceSchema>;

export const authorSchema = z.object({
  /** Used directly as the /authors/<id> URL segment — kebab-case, like slug/tags, so it's always a safe, clean URL. */
  id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "author id must be kebab-case"),
  name: z.string(),
  /** Set both to cite the writer as "Family, G."; leave both out for a single name such as Kakratian. */
  givenName: z.string().optional(),
  familyName: z.string().optional(),
  title: z.string().optional(), // e.g. "Founder, Kakrat" / "Contributing Writer"
  bio: z.string(),
  /** Square headshot under public/, e.g. "/images/authors/<id>.jpg" (320×320). */
  avatar: z.string().regex(/^\/images\/authors\/[a-z0-9-]+\.(jpg|png|webp)$/).optional(),
  /** Canonical profile links for Person JSON-LD `sameAs`. */
  sameAs: z.array(z.url()).default([]),
  website: z.url().optional(),
});
export type Author = z.infer<typeof authorSchema>;

/**
 * Editorial credibility layer: every field here is optional except the
 * dates. A storytelling or philosophy essay can carry none of
 * references/editorialNote/sourceNote and simply won't render a sourcing
 * block. A reported science or biotechnology piece is expected to populate
 * `references`.
 */
export const articleFrontmatterSchema = z.object({
  title: z.string(),
  slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "slug must be kebab-case"),
  description: z.string().min(1, "description cannot be empty").max(200),
  publishedAt: z.coerce.date(),
  updatedAt: z.coerce.date().optional(),
  /**
   * Day the text last changed, for the version line in "Cite this". Use it for
   * small edits that don't merit an "Updated" date in the byline.
   */
  versionDate: z.coerce.date().optional(),
  /** One or more author ids, referencing content/authors/<id>.json */
  authors: z.array(z.string()).min(1),
  topic: topicSchema,
  articleType: articleTypeSchema,
  tags: z
    .array(tagSchema)
    .default([])
    .transform((tags) => Array.from(new Set(tags))),
  /**
   * Both optional, and paired: a real cover image needs real alt text, but
   * a piece can also have no cover image at all (rather than a stock/fake
   * photo picked just to fill the slot) — it falls back to the site's
   * branded OG card image at render time. See ResponsiveImage usage in
   * ArticleCard/article page and ARTICLE_FALLBACK_IMAGE.
   */
  coverImage: z.string().optional(),
  coverImageAlt: z.string().min(1, "coverImageAlt cannot be empty — write real alt text").optional(),
  draft: z.boolean().default(false),
  /** Set when this piece was originally published elsewhere. */
  canonicalUrl: z.url().optional(),
  /** Formal citations — primarily for science/biotechnology reporting. */
  references: z.array(referenceSchema).default([]),
  /** Freeform note on methodology, corrections, or provenance. */
  editorialNote: z.string().optional(),
  /** Short note on sourcing philosophy, distinct from a formal reference list. */
  sourceNote: z.string().optional(),
  /** Who opened the sources and checked them, and when. Only if somebody really did. */
  sourcesChecked: z.object({ by: z.string().min(1), date: z.coerce.date() }).optional(),
  /** The writer's own statement of interests, or "None declared." once they have been asked. */
  interests: z.string().min(1).optional(),
  /**
   * Factual corrections made after publication, shown in a visible
   * "Correction" box at the end of the article. Only appears when added here
   * on purpose: ordinary edits and typo fixes never show it.
   * Each entry should also bump `updatedAt` to at least its date — the
   * build enforces this, so a correction is never silently backdated.
   */
  corrections: z
    .array(
      z.object({
        date: z.coerce.date(),
        text: z.string().min(1, "correction text cannot be empty"),
      }),
    )
    .default([]),
}).superRefine((a, ctx) => {
  if (a.publishedAt >= INTERESTS_REQUIRED_FROM && a.articleType !== "story" && !a.interests) {
    ctx.addIssue({
      code: "custom",
      path: ["interests"],
      message: "new pieces need the writer's interests statement (\"None declared.\" if they have none)",
    });
  }
  for (const c of a.corrections) {
    if (!a.updatedAt || a.updatedAt.getTime() < c.date.getTime()) {
      ctx.addIssue({
        code: "custom",
        path: ["updatedAt"],
        message: "an article with a correction needs updatedAt on or after the correction's date",
      });
      return;
    }
  }
});
export type ArticleFrontmatter = z.infer<typeof articleFrontmatterSchema>;

export type Article = ArticleFrontmatter & {
  content: string; // raw MDX body
  readingTimeMinutes: number;
  /** Filesystem-relative path, used only for error messages / debugging. */
  filePath: string;
};
