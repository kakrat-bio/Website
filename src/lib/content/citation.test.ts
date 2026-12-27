import { describe, expect, it } from "vitest";
import { citationText, toBibtex, toRis } from "./citation";
import type { Article, Author } from "@/types/content";

const article = {
  title: "What if?",
  slug: "what-if",
  publishedAt: new Date("2026-12-21"),
  updatedAt: new Date("2026-12-24"),
  articleType: "explainer",
} as Article;
const house = { id: "kakratian", name: "Kakratian" } as Author;
const guest = { id: "f-t", name: "Foram Trivedi", givenName: "Foram", familyName: "Trivedi" } as Author;

describe("citations", () => {
  it("writes the visible line", () => {
    expect(citationText(article, [house])).toBe(
      "Kakratian. (2026, December 21). What if? Kakrat. https://kakrat.com/articles/what-if",
    );
    expect(citationText({ ...article, title: "A Prayer." }, [guest])).toBe(
      "Trivedi, F. (2026, December 21). A Prayer. Kakrat. https://kakrat.com/articles/what-if",
    );
    expect(citationText({ ...article, articleType: "story" }, [house])).toContain("What if? [Short story]. Kakrat.");
  });
  it("exports BibTeX and RIS with the version date", () => {
    const bib = toBibtex({ ...article, title: "R&D" }, [guest]);
    expect(bib).toContain("author = {Trivedi, Foram}");
    expect(bib).toContain("R\\&D");
    expect(bib).toContain("Version of 24 December 2026");
    expect(toRis(article, [guest])).toMatch(/^TY {2}- MGZN\r\nAU {2}- Trivedi, Foram\r\n[\s\S]*ER {2}- \r\n$/);
  });
});
