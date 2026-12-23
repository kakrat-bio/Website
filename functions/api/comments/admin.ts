// Cloudflare Pages Function — comment moderation API for /admin/comments.
//
//   GET  /api/comments/admin?status=pending|approved|rejected  → comments incl. email
//   POST /api/comments/admin  { id, action: "approve" | "reject" | "delete" | "edit", body? }
//                             (also updates the comment's Status in the Google Sheet;
//                             "edit" changes the text only, never the status, and the
//                             sheet's Text column keeps the reader's original wording)
//
// Authenticated with `Authorization: Bearer <secret>`, where the secret is
// COMMENTS_ADMIN_SECRET if set, otherwise the existing PUBLISH_SECRET.
// Self-contained on purpose, like ../publish.ts.

type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  all<T>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes?: number } }>;
};
type D1Like = { prepare(sql: string): D1Statement };

type Env = {
  COMMENTS_DB?: D1Like;
  COMMENTS_ADMIN_SECRET?: string;
  PUBLISH_SECRET?: string;
  COMMENTS_WEBHOOK_TOKEN?: string;
  COMMENTS_WEBHOOK_URL?: string;
};

type PagesContext = { request: Request; env: Env; waitUntil?: (promise: Promise<unknown>) => void };

// Same Apps Script as ./index.ts: keeps the Status column of the sheet's "Comments" tab current.
const DEFAULT_WEBHOOK_URL =
  "https://script.google.com/macros/s/AKfycbybscPtWujVIva3bs5W5eymVH9Zb9OHlD_GGi-4HnpIbELacgqiph5JSmvQZ00i4XVP/exec";

// The admin pages share one password, so the sheet records the page as who did it.
const SHEET_BY = "editor at kakrat.com/admin/comments";

// `action` and `by` go into the row's History cell and the sheet's Log tab (Apps Script statusUpdate_).
async function syncSheetStatus(env: Env, ids: number[], status: string, action: string, title: string): Promise<void> {
  if (!env.COMMENTS_WEBHOOK_TOKEN || ids.length === 0) return;
  try {
    const res = await fetch(env.COMMENTS_WEBHOOK_URL || DEFAULT_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        type: "status",
        token: env.COMMENTS_WEBHOOK_TOKEN,
        kind: "comment",
        ids: ids.join(","),
        status,
        action,
        by: SHEET_BY,
        title,
      }).toString(),
      redirect: "manual",
    });
    if (res.status >= 400) console.error(JSON.stringify({ message: "comment status sync failed", status: res.status }));
  } catch (error) {
    console.error(JSON.stringify({ message: "comment status sync error", error: String(error) }));
  }
}

async function replyIds(db: D1Like, id: number): Promise<number[]> {
  const { results } = await db.prepare(`SELECT id FROM comments WHERE parent_id = ?`).bind(id).all<{ id: number }>();
  return results.map((r) => Number(r.id));
}

const STATUSES = ["pending", "approved", "rejected"] as const;
type Status = (typeof STATUSES)[number];

const MAX_BODY = 3000; // same limit as the public form in ./index.ts

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

/** Constant-time-ish string comparison so the secret can't be guessed by timing. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function authorize(request: Request, env: Env): Response | null {
  const secret = env.COMMENTS_ADMIN_SECRET || env.PUBLISH_SECRET;
  if (!env.COMMENTS_DB || !secret) return json({ ok: false, error: "Comments are not configured yet." }, 503);
  const header = request.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!provided || !safeEqual(provided, secret)) return json({ ok: false, error: "Wrong password." }, 401);
  return null;
}

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const denied = authorize(request, env);
  if (denied) return denied;
  const status = (new URL(request.url).searchParams.get("status") ?? "pending") as Status;
  if (!STATUSES.includes(status)) return json({ ok: false, error: "Invalid status." }, 400);

  const { results } = await env.COMMENTS_DB!.prepare(
    `SELECT c.id, c.slug, c.parent_id, c.name, c.email, c.body, c.status, c.created_at,
            p.name AS parent_name
     FROM comments c LEFT JOIN comments p ON p.id = c.parent_id
     WHERE c.status = ?
     ORDER BY c.created_at ${status === "pending" ? "ASC" : "DESC"}
     LIMIT 200`,
  )
    .bind(status)
    .all();

  return json({ ok: true, comments: results });
}

export async function onRequestPost({ request, env, waitUntil }: PagesContext): Promise<Response> {
  const denied = authorize(request, env);
  if (denied) return denied;

  let payload: { id?: unknown; action?: unknown; body?: unknown };
  try {
    payload = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }
  const id = Number(payload.id);
  const action = payload.action;
  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: "Invalid comment." }, 400);

  const db = env.COMMENTS_DB!;
  const { results: found } = await db
    .prepare(`SELECT name, slug, status FROM comments WHERE id = ?`)
    .bind(id)
    .all<{ name: string; slug: string; status: string }>();
  const before = found[0];
  const title = before ? `${before.name} on ${before.slug}` : "";
  const sync = async (ids: number[], status: string, what: string) => {
    const done = syncSheetStatus(env, ids, status, what, title);
    if (waitUntil) waitUntil(done);
    else await done;
  };
  if (action === "approve" || action === "reject") {
    const replies = action === "reject" ? await replyIds(db, id) : [];
    await db
      .prepare(
        `UPDATE comments SET status = ?, moderated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
      )
      .bind(action === "approve" ? "approved" : "rejected", id)
      .run();
    if (action === "reject") {
      // Replies under a rejected comment would have nowhere to show.
      await db
        .prepare(
          `UPDATE comments SET status = 'rejected', moderated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
           WHERE parent_id = ?`,
        )
        .bind(id)
        .run();
    }
    const what =
      action === "approve"
        ? "approved and published"
        : before?.status === "approved"
          ? "taken down (unpublished)"
          : "rejected";
    await sync([id, ...replies], action === "approve" ? "approved" : "rejected", replies.length ? `${what}, with its replies` : what);
    return json({ ok: true });
  }
  if (action === "edit") {
    if (!before) return json({ ok: false, error: "That comment no longer exists." }, 404);
    const body = typeof payload.body === "string" ? payload.body.trim() : "";
    if (!body || body.length > MAX_BODY)
      return json({ ok: false, error: `The comment can't be empty or over ${MAX_BODY} characters.` }, 400);
    await db.prepare(`UPDATE comments SET body = ? WHERE id = ?`).bind(body, id).run();
    await sync([id], before.status, "wording edited");
    return json({ ok: true });
  }
  if (action === "delete") {
    const replies = await replyIds(db, id);
    await db.prepare(`DELETE FROM comments WHERE parent_id = ?`).bind(id).run();
    await db.prepare(`DELETE FROM comments WHERE id = ?`).bind(id).run();
    await sync([id, ...replies], "deleted", replies.length ? "deleted, with its replies" : "deleted");
    return json({ ok: true });
  }
  return json({ ok: false, error: "Invalid action." }, 400);
}
