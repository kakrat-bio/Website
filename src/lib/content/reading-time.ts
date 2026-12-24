import readingTime from "reading-time";

/**
 * Block elements that sit beside the story rather than in it. In our articles
 * a <div> is only ever a box, a figure frame, a table frame or an end note;
 * the story itself is plain Markdown paragraphs.
 */
const EXTRAS = new Set(["details", "aside", "figure", "table", "div", "section", "sup", "svg", "script", "style"]);

// Quoted attributes may contain ">" (Tailwind selectors do).
const TAG = /<(\/?)([a-zA-Z][\w.]*)((?:"[^"]*"|'[^']*'|\{[^{}]*\}|[^<>"'{])*)>/g;

/**
 * The words a reader actually reads from top to bottom: no boxes, tables,
 * pictures or captions, reference numbers, notes, link addresses or markup.
 */
export function mainText(mdx: string): string {
  const source = mdx
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, " ") // comments
    .replace(/^```[\s\S]*?^```/gm, " ")
    .replace(/!\[[^\]]*\]\((?:<[^>]*>|[^()]|\([^()]*\))*\)/g, " ") // pictures
    .replace(/\[([^\]]*)\]\((?:<[^>]*>|[^()]|\([^()]*\))*\)/g, "$1") // links: keep their words
    .replace(/^\[\^[^\]]+\]:.*$/gm, " ") // footnotes
    .replace(/\[\^[^\]]+\]/g, "")
    .replace(/^\s*\|.*$/gm, " "); // Markdown tables

  let out = "";
  let last = 0;
  const skipping: string[] = [];
  for (const m of source.matchAll(TAG)) {
    const [whole, slash, name, attrs] = m;
    if (!skipping.length) out += source.slice(last, m.index);
    last = m.index + whole.length;
    if (attrs.trimEnd().endsWith("/")) continue;
    // Captions are the small-print paragraphs under pictures.
    const extra = EXTRAS.has(name) || (name === "p" && /\btext-(sm|xs)\b/.test(attrs));
    if (!slash) {
      if (skipping.length ? name === skipping[0] : extra) skipping.push(name);
    } else if (skipping.length && name === skipping[0]) skipping.pop();
  }
  if (!skipping.length) out += source.slice(last);

  return out
    .replace(/^\s*(?:#{1,6}|>|[-*+]|\d+\.)\s+/gm, "")
    .replace(/^\s*(?:-{3,}|\*{3,})\s*$/gm, "")
    .replace(/[*_`]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Whole minutes, for the "N min read" labels. */
export function readingMinutes(mdx: string): number {
  return Math.max(1, Math.ceil(readingTime(mainText(mdx)).minutes));
}
