import { describe, expect, it } from "vitest";
import { mainText, readingMinutes } from "../src/lib/content/reading-time";

const words = (n: number) => Array(n).fill("word").join(" ");

describe("reading time", () => {
  it("counts the story, not the boxes, captions, tables or references", () => {
    const mdx = `## A heading

One *short* [line](<https://example.com/a>).<sup><a href="#ref-1">1</a></sup>[^1]

![Alt text (long)](/images/a.png)

<p className="-mt-4 text-sm italic">Figure 1. A caption.</p>

<details className="[&>summary]:hidden">
<summary>Open me</summary>
<div className="px-4"><div>Nested</div> boxed</div>
</details>

| a | table |
|---|---|

<p className="text-xl">Big opening.</p>

<div className="not-prose mt-16"><ol><li>A reference.</li></ol></div>

[^1]: A footnote.

The end.`;
    expect(mainText(mdx)).toBe("A heading One short line. Big opening. The end.");
  });

  it("isn't lengthened by extras and is never zero", () => {
    expect(readingMinutes(words(400))).toBe(2);
    expect(readingMinutes(`${words(400)}\n\n<details>\n${words(5000)}\n</details>`)).toBe(2);
    expect(readingMinutes("")).toBe(1);
  });
});
