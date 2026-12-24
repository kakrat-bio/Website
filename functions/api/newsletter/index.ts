// Cloudflare Pages Function — newsletter sign-up.
//
//   POST /api/newsletter  { email, first_name?, page?, website? }
//
// Stores the address as "pending" and emails a confirmation link. Nobody gets a
// newsletter until they press it (./confirm.ts). Used by the sign-up box
// (SignupForm) and, only when its optional box is ticked, the pitch form.
//
// The reply is the same whether or not the address is already known, so the
// form can't be used to find out who subscribes. Accepts JSON, and a plain form
// post for readers without JavaScript (answered with a redirect).

import {
  checkEmail, clean, confirmationsLeftToday, ensureTables, json, newToken, sendConfirmation, sha256, withKey,
  type PagesContext,
} from "./shared";

const RATE_WINDOW_MINUTES = 60;
const RATE_MAX = 10; // sign-ups per connection per hour (a hostel or office can share one)
const RESEND_MINUTES = 10; // between confirmation emails to one address
const MAX_CONFIRM_SENDS = 4; // per address, until it confirms

type Row = { id: number; email: string; first_name: string | null; status: string; token: string | null; confirm_sends: number; recent: number };

export async function onRequestPost({ request, env, waitUntil }: PagesContext): Promise<Response> {
  const isJson = (request.headers.get("content-type") ?? "").includes("application/json");
  const done = (data: Record<string, unknown>, status = 200) =>
    isJson
      ? json(data, status)
      : new Response(null, {
          status: 303,
          headers: { location: `/newsletter/check-inbox${status === 200 ? "" : "?problem=1"}`, "cache-control": "no-store" },
        });

  if (!env.COMMENTS_DB) return done({ ok: false, error: "Sign-up isn't available right now. Please try again later." }, 503);
  const db = env.COMMENTS_DB;

  let p: Record<string, unknown>;
  try {
    p = isJson ? ((await request.json()) as Record<string, unknown>) : Object.fromEntries((await request.formData()).entries());
  } catch {
    return done({ ok: false, error: "Invalid request." }, 400);
  }

  // Honeypot: real people never see or fill this field. Pretend success.
  if (clean(p?.website)) return done({ ok: true });

  const checked = checkEmail(p?.email);
  if (!checked.ok) return done({ ...checked }, 400);
  const email = checked.email;
  // Some people type their address in the name box too; don't greet them with it.
  const typedName = clean(p.first_name, 80).replace(/\s+/g, " ");
  const firstName = typedName && !/[@/<>]|https?:|www\./i.test(typedName) ? typedName : null;
  const page = clean(p.page, 200) || null;

  await ensureTables(db);

  const ip = request.headers.get("cf-connecting-ip") ?? "";
  const ipHash = ip ? await sha256(`kakrat-newsletter:${ip}`) : null;
  if (ipHash) {
    const recent = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM newsletter_subscribers
         WHERE ip_hash = ? AND requested_at > strftime('%Y-%m-%dT%H:%M:%fZ','now', ?)`,
      )
      .bind(ipHash, `-${RATE_WINDOW_MINUTES} minutes`)
      .first<{ n: number }>();
    if ((recent?.n ?? 0) >= RATE_MAX) return done({ ok: false, error: "Too many sign-ups from here in the last hour. Please try again later." }, 429);
  }

  await db
    .prepare(
      `INSERT INTO newsletter_subscribers (email, first_name, page, token, ip_hash) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(email) DO UPDATE SET
         first_name = COALESCE(newsletter_subscribers.first_name, excluded.first_name),
         token = COALESCE(newsletter_subscribers.token, excluded.token)
       WHERE newsletter_subscribers.status IN ('pending','unsubscribed')`,
    )
    .bind(email, firstName, page, newToken(), ipHash)
    .run();
  const row = await db
    .prepare(
      `SELECT id, email, first_name, status, token, confirm_sends,
              (confirm_sent_at IS NOT NULL AND confirm_sent_at > strftime('%Y-%m-%dT%H:%M:%fZ','now', ?)) AS recent
       FROM newsletter_subscribers WHERE email = ?`,
    )
    .bind(`-${RESEND_MINUTES} minutes`, email)
    .first<Row>();

  // Already confirmed, or an address that bounced or reported us: say the same, send nothing.
  if (!row || !row.token || !["pending", "unsubscribed"].includes(row.status)) return done({ ok: true });
  if (row.recent || row.confirm_sends >= MAX_CONFIRM_SENDS) return done({ ok: true });

  // No key yet, or today's share of emails is used up: the row waits, and
  // /admin/newsletter has a button that sends the waiting confirmations.
  const keyed = await withKey(env, db);
  if (!keyed.BREVO_API_KEY || (await confirmationsLeftToday(db)) === 0) return done({ ok: true });

  const send = sendConfirmation(keyed, db, { ...row, token: row.token });
  if (waitUntil) waitUntil(send);
  else await send;
  return done({ ok: true });
}
