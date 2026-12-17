// Cloudflare Pages Function — the share page of one caw: /rookery/caw?id=12
//
// The page itself is static (src/app/rookery/caw/page.tsx loads the caw in the
// browser). Link previews on WhatsApp, LinkedIn, X and Facebook don't run
// JavaScript, though, so this function takes that static page and rewrites its
// title and Open Graph / Twitter tags for the caw being shared: the preview
// then shows only the writer's card (quote, photo, name), not a generic
// Kakrat picture. `id=kakrat` is Kakrat's own pinned caw.
//
// Self-contained apart from ../api/caws (no imports from src/). If anything
// fails, the plain static page is served.

import { getApprovedCaw, type D1Like } from "../api/caws/index";

// The Workers runtime provides HTMLRewriter; this repo has no Workers types, so
// declare the little of it used here.
type RewriterElement = {
  setAttribute(name: string, value: string): void;
  setInnerContent(content: string): void;
  append(content: string, options?: { html: boolean }): void;
};
type ElementHandler = { element(el: RewriterElement): void };
declare class HTMLRewriter {
  on(selector: string, handler: ElementHandler): HTMLRewriter;
  transform(response: Response): Response;
}

type Env = { COMMENTS_DB?: D1Like; ASSETS: { fetch(input: Request | string): Promise<Response> } };
type PagesContext = { request: Request; env: Env };

const SITE = "https://kakrat.com";

// Mirrors HOUSE_CAW in src/lib/rookery/house.ts.
export const HOUSE_SHARE = {
  name: "Kakratian",
  body: "Every Indian office pantry runs on one unwritten law: whoever finishes the milk never buys the milk.",
  image: "/social/rookery/kakratian-caw.jpg",
};

type Meta = { title: string; description: string; url: string; image: string };

export function shareDescription(body: string, max = 200): string {
  const flat = body.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return `“${flat}”`;
  const cut = flat.slice(0, max);
  return `“${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).replace(/[,;:.!?]$/, "")}…”`;
}

export async function metaFor(env: Env, idParam: string | null): Promise<Meta | null> {
  if (idParam === "kakrat") {
    return {
      title: `${HOUSE_SHARE.name} on The Rookery`,
      description: shareDescription(HOUSE_SHARE.body),
      url: `${SITE}/rookery/caw?id=kakrat`,
      image: `${SITE}${HOUSE_SHARE.image}`,
    };
  }
  if (!env.COMMENTS_DB || !idParam || !/^\d{1,9}$/.test(idParam)) return null;
  const caw = await getApprovedCaw(env.COMMENTS_DB, Number(idParam));
  if (!caw) return null;
  return {
    title: `${caw.name} on The Rookery`,
    description: shareDescription(caw.body),
    url: `${SITE}/rookery/caw?id=${caw.id}`,
    image: caw.has_card ? `${SITE}/api/caws/card?id=${caw.id}` : `${SITE}/og-default.png`,
  };
}

class SetAttr {
  constructor(
    private attr: string,
    private value: string,
  ) {}
  element(el: RewriterElement) {
    el.setAttribute(this.attr, this.value);
  }
}

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const page = await env.ASSETS.fetch(new URL("/rookery/caw", request.url).toString());
  let meta: Meta | null = null;
  try {
    meta = await metaFor(env, new URL(request.url).searchParams.get("id"));
  } catch (error) {
    console.error(JSON.stringify({ message: "caw share meta failed", error: String(error) }));
  }
  if (!meta || !page.ok) return page;

  const title = `${meta.title} — Kakrat`;
  const rewriter = new HTMLRewriter()
    .on("title", { element: (el) => void el.setInnerContent(title) })
    .on('meta[name="description"]', new SetAttr("content", meta.description))
    .on('link[rel="canonical"]', new SetAttr("href", meta.url))
    .on('meta[property="og:title"]', new SetAttr("content", meta.title))
    .on('meta[property="og:description"]', new SetAttr("content", meta.description))
    .on('meta[property="og:url"]', new SetAttr("content", meta.url))
    .on('meta[property="og:image"]', new SetAttr("content", meta.image))
    .on('meta[name="twitter:title"]', new SetAttr("content", meta.title))
    .on('meta[name="twitter:description"]', new SetAttr("content", meta.description))
    .on('meta[name="twitter:image"]', new SetAttr("content", meta.image))
    .on("head", {
      element: (el) =>
        void el.append(
          '<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:type" content="image/jpeg">',
          { html: true },
        ),
    });
  const res = rewriter.transform(page);
  const headers = new Headers(res.headers);
  headers.set("cache-control", "public, max-age=60");
  return new Response(res.body, { status: res.status, headers });
}
