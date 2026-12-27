import { describe, expect, it } from "vitest";
import { articleFrontmatterSchema } from "./content";

const baseFrontmatter = {
  title: "Test Article",
  slug: "test-article",
  description: "A test article.",
  publishedAt: "2026-01-01",
  authors: ["kakratian"],
  topic: "culture-ideas" as const,
  articleType: "essay" as const,
  coverImage: "/images/covers/science.svg",
  coverImageAlt: "A test cover image",
};

describe("articleFrontmatterSchema", () => {
  it("normalizes tag casing/spacing so duplicates collapse", () => {
    const parsed = articleFrontmatterSchema.parse({
      ...baseFrontmatter,
      tags: ["Machine Learning", "machine-learning", "  Startups "],
    });
    expect(parsed.tags).toEqual(["machine-learning", "startups"]);
  });

  it("needs an article type, and an interests statement on new non-fiction", () => {
    const ok = (extra: object) => articleFrontmatterSchema.safeParse({ ...baseFrontmatter, ...extra }).success;
    expect(ok({ articleType: undefined })).toBe(false);
    expect(ok({ publishedAt: "2027-01-05" })).toBe(false);
    expect(ok({ publishedAt: "2027-01-05", interests: "None declared." })).toBe(true);
    expect(ok({ publishedAt: "2027-01-05", articleType: "story" })).toBe(true);
  });

  it("rejects an empty coverImageAlt", () => {
    const result = articleFrontmatterSchema.safeParse({
      ...baseFrontmatter,
      coverImageAlt: "",
    });
    expect(result.success).toBe(false);
  });

  it("rejects an empty description", () => {
    const result = articleFrontmatterSchema.safeParse({
      ...baseFrontmatter,
      description: "",
    });
    expect(result.success).toBe(false);
  });

  it("accepts a well-formed article with the credibility layer populated", () => {
    const result = articleFrontmatterSchema.safeParse({
      ...baseFrontmatter,
      references: [{ title: "A paper", url: "https://example.com/paper" }],
      sourceNote: "Sourced from published research.",
    });
    expect(result.success).toBe(true);
  });

  it("accepts an article with no cover image at all, rather than requiring a placeholder", () => {
    const { coverImage, coverImageAlt, ...withoutCover } = baseFrontmatter;
    void coverImage;
    void coverImageAlt;
    const result = articleFrontmatterSchema.safeParse(withoutCover);
    expect(result.success).toBe(true);
  });

  it("accepts a correction when updatedAt is on or after it", () => {
    const result = articleFrontmatterSchema.safeParse({
      ...baseFrontmatter,
      updatedAt: "2026-02-01",
      corrections: [{ date: "2026-02-01", text: "An earlier version misstated the year." }],
    });
    expect(result.success).toBe(true);
  });

  it("rejects a correction without a matching updatedAt", () => {
    const missing = articleFrontmatterSchema.safeParse({
      ...baseFrontmatter,
      corrections: [{ date: "2026-02-01", text: "Fixed a date." }],
    });
    const stale = articleFrontmatterSchema.safeParse({
      ...baseFrontmatter,
      updatedAt: "2026-01-15",
      corrections: [{ date: "2026-02-01", text: "Fixed a date." }],
    });
    expect(missing.success).toBe(false);
    expect(stale.success).toBe(false);
  });
});
