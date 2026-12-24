// Cloudflare Pages Function — Brevo tells us who left, bounced or complained.
//
//   POST /api/newsletter/webhook  (Authorization: Bearer <token>)
//
// The token is derived from the Brevo key (webhookToken below) and given to
// Brevo by the "Connect Brevo" button on /admin/newsletter, so there is no
// second secret to keep. Brevo itself stops emailing these people at once; this
// keeps our own record in step, so they stay off the list wherever it is used.

import { checkEmail, ensureTables, hmac, json, safeEqual, withKey, type Env, type PagesContext } from "./shared";

/** A mailbox that is full or down this many times is treated as gone. */
export const SOFT_BOUNCE_LIMIT = 4;

export const webhookToken = (env: Env) => hmac(env.BREVO_API_KEY ?? "", "kakrat-newsletter-webhook");

const LEFT: Record<string, string> = {
  unsubscribe: "unsubscribed",
  unsubscribed: "unsubscribed",
  spam: "complained",
  hard_bounce: "bounced",
  invalid_email: "bounced",
};

export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  if (!env.COMMENTS_DB) return json({ ok: false }, 503);
  const db = env.COMMENTS_DB;
  await ensureTables(db);
  const keyed = await withKey(env, db);
  if (!keyed.BREVO_API_KEY) return json({ ok: false }, 503);
  const header = request.headers.get("authorization") ?? "";
  if (!safeEqual(header.replace(/^Bearer\s+/i, ""), await webhookToken(keyed))) return json({ ok: false }, 401);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ ok: false }, 400);
  }
  for (const e of (Array.isArray(body) ? body : [body]).slice(0, 40) as Record<string, unknown>[]) {
    const event = String(e?.event ?? "");
    const checked = checkEmail(e?.email);
    const email = checked.ok ? checked.email : String(e?.email ?? "").trim().toLowerCase();
    if (!email) continue;
    // An old event arriving late must not remove someone who has confirmed again since.
    const seconds = Number(e.ts_event ?? e.ts ?? 0);
    const when = new Date(seconds > 0 ? seconds * 1000 : Date.now()).toISOString();
    if (LEFT[event]) {
      await db
        .prepare(
          `UPDATE newsletter_subscribers SET status = ?, token = NULL, left_at = ?
           WHERE email = ? AND status IN ('pending','confirmed','unsubscribed') AND (confirmed_at IS NULL OR confirmed_at <= ?)`,
        )
        .bind(LEFT[event], when, email, when)
        .run();
    } else if (event === "soft_bounce") {
      await db
        .prepare(
          `UPDATE newsletter_subscribers SET soft_bounces = soft_bounces + 1,
             left_at = CASE WHEN soft_bounces + 1 >= ${SOFT_BOUNCE_LIMIT} THEN ? ELSE left_at END,
             token = CASE WHEN soft_bounces + 1 >= ${SOFT_BOUNCE_LIMIT} THEN NULL ELSE token END,
             status = CASE WHEN soft_bounces + 1 >= ${SOFT_BOUNCE_LIMIT} THEN 'bounced' ELSE status END
           WHERE email = ? AND status = 'confirmed'`,
        )
        .bind(when, email)
        .run();
    }
  }
  return json({ ok: true });
}
