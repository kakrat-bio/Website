// Cloudflare Pages Function — a caw's share picture.
//
//   GET /api/caws/card?id=12            → the 1200x630 JPEG, only if caw 12 is approved
//   GET /api/caws/card?id=12&download=1 → the same, saved as a file ("Save image")
//
// Cards are drawn in the editor's browser when a caw is approved (see
// ./admin.ts and src/lib/rookery/card.ts) and stored in the `caws` table. A
// caw approved before cards existed, and not yet given one, falls back to the
// site's default picture so a shared link never shows a broken preview.

import { ensureCawsTable, type D1Like } from "./index";

type Env = { COMMENTS_DB?: D1Like };
type PagesContext = { request: Request; env: Env };

const PREFIX = "data:image/jpeg;base64,";

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const url = new URL(request.url);
  const id = Number(url.searchParams.get("id"));
  if (!env.COMMENTS_DB || !Number.isInteger(id) || id <= 0) return new Response("Not found", { status: 404 });
  await ensureCawsTable(env.COMMENTS_DB);
  const row = await env.COMMENTS_DB.prepare(`SELECT card FROM caws WHERE id = ? AND status = 'approved'`)
    .bind(id)
    .first<{ card: string | null }>();
  if (!row) return new Response("Not found", { status: 404 });
  if (!row.card || !row.card.startsWith(PREFIX)) {
    return new Response(null, { status: 302, headers: { location: "/og-default.png", "cache-control": "no-store" } });
  }

  const bin = atob(row.card.slice(PREFIX.length));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const headers: Record<string, string> = {
    "content-type": "image/jpeg",
    // Short, because an edit redraws the card under the same address.
    "cache-control": "public, max-age=600",
    "x-content-type-options": "nosniff",
  };
  if (url.searchParams.get("download") === "1") headers["content-disposition"] = `attachment; filename="kakrat-caw-${id}.jpg"`;
  return new Response(bytes, { headers });
}
