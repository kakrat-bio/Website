import { SITE_NAME, SITE_URL } from "@/lib/seo/constants";
import type { Article, Author } from "@/types/content";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];
const pad = (n: number) => String(n).padStart(2, "0");

/** Dates are read in UTC: frontmatter dates are plain days, stored as UTC midnight. */
export const dayMonthYear = (d: Date) => `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
const slashed = (d: Date) => `${d.getUTCFullYear()}/${pad(d.getUTCMonth() + 1)}/${pad(d.getUTCDate())}`;

const initials = (given: string) => given.split(/\s+/).map((n) => `${n[0]}.`).join(" ");
/** "Trivedi, F." when the name is split in the author file, else the byline as it stands. */
const shortName = (a: Author) => (a.familyName && a.givenName ? `${a.familyName}, ${initials(a.givenName)}` : a.name);
/** "Trivedi, Foram", for reference managers. */
const fullName = (a: Author) => (a.familyName && a.givenName ? `${a.familyName}, ${a.givenName}` : a.name);

function joinNames(names: string[]) {
  if (names.length < 2) return names[0] ?? SITE_NAME;
  return `${names.slice(0, -1).join(", ")}, & ${names[names.length - 1]}`;
}

export const articleUrl = (article: Article) => `${SITE_URL}/articles/${article.slug}`;
export const versionDate = (article: Article) =>
  [article.publishedAt, article.updatedAt, article.versionDate].reduce<Date>(
    (latest, d) => (d && d > latest ? d : latest),
    article.publishedAt,
  );

/** Pieces of the APA-style line, split so the page can put the title in italics. */
export function citationParts(article: Article, authors: Author[]) {
  const names = joinNames(authors.map(shortName));
  const d = article.publishedAt;
  const title = article.title.replace(/\.$/, "");
  const suffix = article.articleType === "story" ? " [Short story]" : "";
  return {
    lead: `${names}${names.endsWith(".") ? "" : "."} (${d.getUTCFullYear()}, ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}). `,
    title,
    tail: `${suffix}${!suffix && /[?!]$/.test(title) ? "" : "."} ${SITE_NAME}. `,
    url: articleUrl(article),
  };
}

export function citationText(article: Article, authors: Author[]) {
  const p = citationParts(article, authors);
  return p.lead + p.title + p.tail + p.url;
}

const bibEscape = (s: string) => s.replace(/\\/g, "\\textbackslash{}").replace(/([&%$#_{}])/g, "\\$1");

/** @misc, not @article: @article would call Kakrat a journal. */
export function toBibtex(article: Article, authors: Author[]) {
  const d = article.publishedAt;
  return [
    `@misc{kakrat-${article.slug},`,
    `  author = {${authors.map((a) => bibEscape(fullName(a))).join(" and ")}},`,
    `  title = {{${bibEscape(article.title.replace(/\.$/, ""))}}},`,
    `  year = {${d.getUTCFullYear()}},`,
    `  month = ${MONTHS[d.getUTCMonth()].slice(0, 3).toLowerCase()},`,
    `  howpublished = {${SITE_NAME}},`,
    `  url = {${articleUrl(article)}},`,
    `  note = {Version of ${dayMonthYear(versionDate(article))}}`,
    "}",
    "",
  ].join("\n");
}

/** RIS as a magazine article (MGZN), for Zotero, EndNote and Mendeley. */
export function toRis(article: Article, authors: Author[]) {
  return [
    "TY  - MGZN",
    ...authors.map((a) => `AU  - ${fullName(a)}`),
    `TI  - ${article.title.replace(/\.$/, "")}`,
    `T2  - ${SITE_NAME}`,
    `PY  - ${article.publishedAt.getUTCFullYear()}`,
    `DA  - ${slashed(article.publishedAt)}`,
    `UR  - ${articleUrl(article)}`,
    `N1  - Version of ${dayMonthYear(versionDate(article))}`,
    "LA  - en",
    "ER  - ",
    "",
  ].join("\r\n");
}

/** Hidden tags that reference managers read. No journal title on purpose: Kakrat isn't a journal. */
export function citationMeta(article: Article, authors: Author[]): Record<string, string | string[]> {
  return {
    citation_title: article.title,
    citation_author: authors.map(fullName),
    citation_publication_date: slashed(article.publishedAt),
    citation_public_url: articleUrl(article),
    citation_language: "en",
  };
}
