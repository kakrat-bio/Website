import { MDXRemote } from "next-mdx-remote/rsc";
import remarkGfm from "remark-gfm";
import rehypeSlug from "rehype-slug";
import rehypeExternalLinks from "rehype-external-links";
import { mdxComponents } from "@/components/article/mdx-components";

/** Renders an article's MDX body. Compiled server-side, at build time — no client JS required to read the content. */
export function ArticleContent({ source }: { source: string }) {
  return (
    <MDXRemote
      source={source}
      components={mdxComponents}
      options={{
        mdxOptions: {
          remarkPlugins: [remarkGfm],
          rehypePlugins: [
            // Headings keep their ids, so links to a section still work. No visible "#".
            rehypeSlug,
            [rehypeExternalLinks, { target: "_blank", rel: ["noopener", "noreferrer"] }],
          ],
        },
      }}
    />
  );
}
