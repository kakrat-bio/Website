import type { ArticleType } from "@/types/content";

/**
 * What kind of piece this is, shown beside the topic. It tells a reader what
 * the piece can be cited for: an explainer for its facts, an essay for its
 * argument. `citeNote` is the line shown in the "Cite this" box.
 */
export const ARTICLE_TYPE_META: Record<ArticleType, { label: string; citeNote?: string }> = {
  explainer: { label: "Explainer" },
  essay: {
    label: "Essay",
    citeNote: "Cite this for its argument. For facts, cite the original sources.",
  },
  memoir: { label: "Memoir" },
  story: { label: "Story", citeNote: "This is a work of fiction." },
};
