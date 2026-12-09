// Cloudflare Pages Function — a Rookery writer's photo.
//
//   GET /api/caws/photo?id=12 → the JPEG, only if caw 12 is approved
//
// Photos are stored as small JPEG data URLs in the `caws` table (see ./index.ts).
// Served from our own origin, so the site's CSP (img-src 'self') still holds.

import { ensureCawsTable, type D1Like } from "./index";

type Env = { COMMENTS_DB?: D1Like };
type PagesContext = { request: Request; env: Env };

const PREFIX = "data:image/jpeg;base64,";

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const id = Number(new URL(request.url).searchParams.get("id"));
  if (!env.COMMENTS_DB || !Number.isInteger(id) || id <= 0) return new Response("Not found", { status: 404 });
  await ensureCawsTable(env.COMMENTS_DB);
  const row = await env.COMMENTS_DB.prepare(`SELECT photo FROM caws WHERE id = ? AND status = 'approved'`)
    .bind(id)
    .first<{ photo: string | null }>();
  if (!row?.photo || !row.photo.startsWith(PREFIX)) return new Response("Not found", { status: 404 });

  const bin = atob(row.photo.slice(PREFIX.length));
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, {
    headers: {
      "content-type": "image/jpeg",
      "cache-control": "public, max-age=300",
      "x-content-type-options": "nosniff",
    },
  });
}
