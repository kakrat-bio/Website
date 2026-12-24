// Cloudflare Pages Function — confirms a newsletter sign-up.
//
//   POST /api/newsletter/confirm  { token }
//
// The emailed link opens the page /newsletter/confirm, which calls this. The
// link itself changes nothing, so a mail scanner that merely fetches it can't
// subscribe anyone. Pressing it twice is fine.

import { clean, ensureTables, json, syncSubscriber, withKey, type PagesContext } from "./shared";

export async function onRequestPost({ request, env, waitUntil }: PagesContext): Promise<Response> {
  if (!env.COMMENTS_DB) return json({ ok: false, error: "This isn't available right now. Please try again later." }, 503);
  let token = "";
  try {
    token = clean(((await request.json()) as { token?: unknown }).token, 100);
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }
  const invalid = () => json({ ok: false, error: "This link has expired or was already replaced. Please sign up again." }, 404);
  if (!/^[0-9a-f]{48}$/.test(token)) return invalid();

  const db = env.COMMENTS_DB;
  await ensureTables(db);
  const row = await db
    .prepare(`SELECT id, email, status FROM newsletter_subscribers WHERE token = ?`)
    .bind(token)
    .first<{ id: number; email: string; status: string }>();
  if (!row) return invalid();
  if (row.status === "confirmed") return json({ ok: true });
  // Leaving clears the token, so an "unsubscribed" row with one has asked to come back.
  if (row.status !== "pending" && row.status !== "unsubscribed") return invalid();

  await db
    .prepare(
      `UPDATE newsletter_subscribers SET status = 'confirmed', left_at = NULL, soft_bounces = 0, synced_at = NULL,
         confirmed_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    )
    .bind(row.id)
    .run();
  const sync = syncSubscriber(await withKey(env, db), db, row.id, row.email);
  if (waitUntil) waitUntil(sync);
  else await sync;
  return json({ ok: true });
}
