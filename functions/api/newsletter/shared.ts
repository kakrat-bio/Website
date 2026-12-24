// Shared pieces of the Kakrat newsletter (not a route: it exports no handlers).
//
// How it fits together (docs/OPERATIONS.md, "Newsletter", has the full story):
//   - D1 (binding COMMENTS_DB) is the record of who asked, who confirmed and who left.
//   - Brevo delivers. Confirmation emails go through its transactional API;
//     newsletters go out as Brevo *campaigns*, which is what its rules require,
//     and which adds the one-click unsubscribe header and blocks anyone who left.
//   - Only the email address is ever sent to Brevo, and only once confirmed.
//
// The one secret is the Brevo key: pasted once into /admin/newsletter and kept
// encrypted in D1 (see "the Brevo key" below), or set in Cloudflare as
// BREVO_API_KEY, which wins. Without it sign-ups are stored and nothing is
// emailed. Self-contained on purpose, like ../publish.ts: no imports from src/.

export type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
  run(): Promise<{ meta: { last_row_id?: number; changes?: number } }>;
};
export type D1Like = { prepare(sql: string): D1Statement; batch?(statements: D1Statement[]): Promise<unknown> };

export type Env = {
  COMMENTS_DB?: D1Like;
  COMMENTS_ADMIN_SECRET?: string;
  PUBLISH_SECRET?: string;
  BREVO_API_KEY?: string;
  /** Newsletter emails allowed per 24 hours. Default 240 (see DAILY_MAX). */
  NEWSLETTER_DAILY_MAX?: string;
};
export type PagesContext = { request: Request; env: Env; waitUntil?: (promise: Promise<unknown>) => void };

export const SITE = "https://kakrat.com";
/**
 * Newsletters and confirmations go out from a branch of the domain, so spam
 * reports count against news.kakrat.com and not against mail@kakrat.com.
 * It can't receive mail: every message needs REPLY_TO, which reaches the editors.
 */
export const SENDER = { name: "Kakrat", email: "hello@news.kakrat.com" };
export const REPLY_TO = { name: "Kakrat", email: "mail@kakrat.com" };

// Brevo's free plan allows 300 emails a day for everything: newsletters,
// confirmations and the editors' own replies from mail@kakrat.com. These two
// caps leave room for the other uses. On a paid plan set NEWSLETTER_DAILY_MAX.
export const DAILY_MAX = 240;
export const CONFIRM_DAILY_MAX = 50;

// ---------------------------------------------------------------- storage

export const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS newsletter_subscribers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  first_name TEXT,
  page TEXT,
  source TEXT NOT NULL DEFAULT 'site',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','confirmed','unsubscribed','bounced','complained')),
  token TEXT,
  confirm_sends INTEGER NOT NULL DEFAULT 0,
  confirm_sent_at TEXT,
  soft_bounces INTEGER NOT NULL DEFAULT 0,
  ip_hash TEXT,
  requested_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  confirmed_at TEXT,
  left_at TEXT,
  synced_at TEXT
)`,
  `CREATE INDEX IF NOT EXISTS idx_newsletter_status ON newsletter_subscribers(status, confirmed_at)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_newsletter_token ON newsletter_subscribers(token)`,
  `CREATE TABLE IF NOT EXISTS newsletter_issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  subject TEXT NOT NULL,
  preview TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  html TEXT NOT NULL,
  tested_html_hash TEXT,
  sending_since TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`,
  `CREATE TABLE IF NOT EXISTS newsletter_batches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  issue_id INTEGER NOT NULL,
  campaign_id INTEGER,
  recipients INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'preparing' CHECK (status IN ('preparing','sent','unknown','failed')),
  error TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
)`,
  // The primary key is what stops anyone getting the same issue twice.
  `CREATE TABLE IF NOT EXISTS newsletter_recipients (
  issue_id INTEGER NOT NULL,
  subscriber_id INTEGER NOT NULL,
  batch_id INTEGER NOT NULL,
  PRIMARY KEY (issue_id, subscriber_id)
)`,
  `CREATE TABLE IF NOT EXISTS newsletter_settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
];

const readyDbs = new WeakSet<object>();
export async function ensureTables(db: D1Like): Promise<void> {
  if (readyDbs.has(db)) return;
  // One batch counts as one query; the free plan allows 50 per request.
  if (db.batch) await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
  else for (const sql of SCHEMA) await db.prepare(sql).run();
  readyDbs.add(db);
}

export async function getSetting(db: D1Like, key: string): Promise<string | null> {
  const row = await db.prepare(`SELECT value FROM newsletter_settings WHERE key = ?`).bind(key).first<{ value: string }>();
  return row?.value ?? null;
}
export async function setSetting(db: D1Like, key: string, value: string): Promise<void> {
  await db
    .prepare(`INSERT INTO newsletter_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`)
    .bind(key, value)
    .run();
}

// ---------------------------------------------------------------- small helpers

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

export function clean(value: unknown, max = 200): string {
  return typeof value === "string" ? value.replace(/\r\n/g, "\n").trim().slice(0, max) : "";
}

const hex = (buf: ArrayBuffer | Uint8Array) =>
  Array.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");

export async function sha256(value: string): Promise<string> {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
}

export async function hmac(secret: string, value: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value)));
}

export function newToken(): string {
  return hex(crypto.getRandomValues(new Uint8Array(24)));
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    // Brevo fills in {{ … }} and {% … %}; nothing an editor types should be read as one.
    .replace(/\{/g, "&#123;")
    .replace(/\}/g, "&#125;");
}

const EMAIL_RE = /^[^\s@<>"(),:;\\]+@([a-z0-9-]+\.)+[a-z]{2,}$/;

// Real slips from the sign-up sheet, plus the usual ones. Mail to these either
// bounces or lands in a spam trap, and both hurt the sender's reputation.
const DOMAIN_SLIPS: Record<string, string> = {
  "gmil.com": "gmail.com", "gnail.com": "gmail.com", "gmial.com": "gmail.com", "gmai.com": "gmail.com",
  "gamil.com": "gmail.com", "gmal.com": "gmail.com", "gmail.co": "gmail.com", "gmail.in": "gmail.com",
  "gmaill.com": "gmail.com", "gmail.cm": "gmail.com", "gmail.om": "gmail.com", "gemail.com": "gmail.com",
  "yaho.com": "yahoo.com", "yahooo.com": "yahoo.com", "yahoo.co": "yahoo.com", "hotmial.com": "hotmail.com",
  "hotmal.com": "hotmail.com", "outlok.com": "outlook.com", "outloo.com": "outlook.com", "rediffmal.com": "rediffmail.com",
};

export function checkEmail(raw: unknown): { ok: true; email: string } | { ok: false; error: string; suggestion?: string } {
  const email = clean(raw, 250).toLowerCase();
  if (email.length > 200 || !EMAIL_RE.test(email) || email.includes("..") || /^\.|\.@/.test(email))
    return { ok: false, error: "Please enter a valid email address." };
  const [local, domain] = email.split("@");
  // "name@123gmail.com": digits that belong before the @.
  const digits = /^(\d+)gmail\.com$/.exec(domain);
  const fixed = digits
    ? `${local}${digits[1]}@gmail.com`
    : DOMAIN_SLIPS[domain]
      ? `${local}@${DOMAIN_SLIPS[domain]}`
      : domain.endsWith(".con")
        ? `${local}@${domain.slice(0, -1)}m`
        : null;
  if (fixed) return { ok: false, error: `Did you mean ${fixed}?`, suggestion: fixed };
  return { ok: true, email };
}

// ---------------------------------------------------------------- admin sign-in

// Same password as the other admin pages. Here it is asked for once per browser
// every 30 days: a correct password sets a signed, HttpOnly cookie that only
// this API receives. Changing the password signs every browser out.
const COOKIE = "kakrat_newsletter_admin";
const SESSION_DAYS = 30;

export const adminSecret = (env: Env) => env.COMMENTS_ADMIN_SECRET || env.PUBLISH_SECRET || "";

export async function sessionCookie(env: Env, now = Date.now()): Promise<string> {
  const expires = now + SESSION_DAYS * 86_400_000;
  const sig = await hmac(adminSecret(env), `newsletter-admin:${expires}`);
  return `${COOKIE}=${expires}.${sig}; Path=/api/newsletter; Max-Age=${SESSION_DAYS * 86_400}; HttpOnly; Secure; SameSite=Strict`;
}
export const clearCookie = `${COOKIE}=; Path=/api/newsletter; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;

export async function isAdmin(request: Request, env: Env, now = Date.now()): Promise<boolean> {
  const secret = adminSecret(env);
  if (!secret) return false;
  const header = request.headers.get("authorization") ?? "";
  if (header.startsWith("Bearer ") && safeEqual(header.slice(7), secret)) return true;
  const cookie = (request.headers.get("cookie") ?? "")
    .split(/;\s*/)
    .find((c) => c.startsWith(`${COOKIE}=`))
    ?.slice(COOKIE.length + 1);
  const m = /^(\d+)\.([0-9a-f]{64})$/.exec(cookie ?? "");
  if (!m || Number(m[1]) < now) return false;
  return safeEqual(m[2], await hmac(secret, `newsletter-admin:${m[1]}`));
}

// ---------------------------------------------------------------- the Brevo key

// Stored with AES-GCM under a key made from the admin password, which lives only
// in Cloudflare. The database alone can't reveal it, and neither can a preview
// (those have no admin password). Changing the admin password makes the stored
// copy unreadable, so the key has to be pasted again. No route ever returns it.
const KEY_SETTING = "brevo_key";
const KEY_LABEL = new TextEncoder().encode("kakrat-newsletter:brevo-key:v1");

const unhex = (s: string) => Uint8Array.from(s.match(/../g) ?? [], (h) => parseInt(h, 16));

async function keyCipher(env: Env): Promise<CryptoKey> {
  const raw = unhex(await hmac(adminSecret(env), "kakrat-newsletter:brevo-key:v1"));
  return crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function storeKey(env: Env, db: D1Like, key: string): Promise<void> {
  if (!adminSecret(env)) throw new Error("No admin password is set.");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: KEY_LABEL }, await keyCipher(env), new TextEncoder().encode(key));
  await setSetting(db, KEY_SETTING, `${hex(iv)}.${hex(sealed)}`);
}

/** The same settings, with the stored Brevo key filled in when Cloudflare doesn't have one. */
export async function withKey(env: Env, db: D1Like): Promise<Env> {
  if (env.BREVO_API_KEY || !adminSecret(env)) return env;
  const m = /^([0-9a-f]{24})\.([0-9a-f]+)$/.exec((await getSetting(db, KEY_SETTING)) ?? "");
  if (!m) return env;
  try {
    const open = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unhex(m[1]), additionalData: KEY_LABEL }, await keyCipher(env), unhex(m[2]));
    return { ...env, BREVO_API_KEY: new TextDecoder().decode(open) };
  } catch {
    console.error(JSON.stringify({ message: "stored Brevo key can't be read; was the admin password changed?" }));
    return env;
  }
}

// ---------------------------------------------------------------- Brevo

export class BrevoError extends Error {
  constructor(
    message: string,
    /** HTTP status, or 0 when no answer came back (so it may or may not have worked). */
    readonly status: number,
  ) {
    super(message);
  }
}

export async function brevo<T = Record<string, unknown>>(env: Env, method: string, path: string, body?: unknown): Promise<T> {
  if (!env.BREVO_API_KEY) throw new BrevoError("The Brevo key isn't set yet.", 503);
  let res: Response;
  try {
    res = await fetch(`https://api.brevo.com/v3${path}`, {
      method,
      headers: { "api-key": env.BREVO_API_KEY, accept: "application/json", "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    throw new BrevoError(`No answer from Brevo (${String(error)}).`, 0);
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    /* an error page, not JSON */
  }
  if (!res.ok) throw new BrevoError(String(data.message ?? data.code ?? `Brevo answered ${res.status}.`), res.status);
  return data as T;
}

/** Adds one confirmed reader to Brevo's list. Confirming again after leaving lifts the old block. */
export async function syncSubscriber(env: Env, db: D1Like, id: number, email: string): Promise<boolean> {
  const listId = Number(await getSetting(db, "brevo_list_id"));
  if (!listId || !env.BREVO_API_KEY) return false;
  try {
    await brevo(env, "POST", "/contacts", { email, listIds: [listId], updateEnabled: true, emailBlacklisted: false });
    await db.prepare(`UPDATE newsletter_subscribers SET synced_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`).bind(id).run();
    return true;
  } catch (error) {
    console.error(JSON.stringify({ message: "newsletter sync failed", id, error: String(error) }));
    return false;
  }
}

/** Sends (or re-sends) the confirmation email and records it. */
export async function sendConfirmation(env: Env, db: D1Like, s: { id: number; email: string; first_name: string | null; token: string }): Promise<boolean> {
  const link = `${SITE}/newsletter/confirm?token=${s.token}`;
  try {
    await brevo(env, "POST", "/smtp/email", {
      sender: SENDER,
      replyTo: REPLY_TO,
      to: [{ email: s.email }],
      subject: "Confirm your subscription to Kakrat",
      htmlContent: confirmationHtml(link, s.first_name ?? ""),
      textContent: confirmationText(link, s.first_name ?? ""),
      tags: ["newsletter-confirm"],
    });
  } catch (error) {
    console.error(JSON.stringify({ message: "newsletter confirmation failed", id: s.id, error: String(error) }));
    return false;
  }
  await db
    .prepare(
      `UPDATE newsletter_subscribers SET confirm_sends = confirm_sends + 1,
         confirm_sent_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
    )
    .bind(s.id)
    .run();
  return true;
}

export async function confirmationsLeftToday(db: D1Like): Promise<number> {
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM newsletter_subscribers WHERE confirm_sent_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')`)
    .first<{ n: number }>();
  return Math.max(0, CONFIRM_DAILY_MAX - (row?.n ?? 0));
}

// ---------------------------------------------------------------- the emails

const C = { paper: "#fbfaf8", ink: "#17181a", muted: "#55585e", line: "#e7e4de", accent: "#a8402c" };
const SERIF = "Georgia,'Times New Roman',serif";
const SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

// The crow sits in its own cream disc, so it reads on a dark background too, and
// its alt text is empty because the name is written beside it: with images
// blocked, the header is simply "Kakrat".
function shell(title: string, preview: string, body: string, footer: string): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:${C.paper};color:${C.ink};font-family:${SANS};">
<div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${C.paper};"><tr><td align="center" style="padding:28px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;">
<tr><td style="padding-bottom:20px;border-bottom:1px solid ${C.line};">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td width="44" style="padding-right:12px;"><a href="${SITE}"><img src="${SITE}/brand/kakrat-mark-132.png" alt="" width="44" height="44" style="display:block;width:44px;height:44px;border:0;"></a></td>
<td style="font-family:${SERIF};font-size:26px;"><a href="${SITE}" style="color:${C.ink};text-decoration:none;">Kakrat</a></td>
</tr></table></td></tr>
${body}
<tr><td style="padding-top:24px;border-top:1px solid ${C.line};font-size:13px;line-height:1.6;color:${C.muted};">${footer}</td></tr>
</table></td></tr></table></body></html>`;
}

export function confirmationHtml(link: string, firstName: string): string {
  return shell(
    "Confirm your subscription to Kakrat",
    "One click and you're on the list.",
    `<tr><td style="padding:28px 0;font-size:16px;line-height:1.6;">
<p style="margin:0 0 16px;">Hello${firstName ? ` ${escapeHtml(firstName)}` : ""},</p>
<p style="margin:0 0 24px;">Someone, hopefully you, asked for the Kakrat newsletter at this address. Press the button to confirm, and we'll write when a new piece is published.</p>
<p style="margin:0 0 24px;"><a href="${escapeHtml(link)}" style="display:inline-block;background:${C.accent};color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:3px;font-weight:600;">Confirm subscription</a></p>
<p style="margin:0;font-size:13px;color:${C.muted};">If the button doesn't work, open this address: ${escapeHtml(link)}</p></td></tr>`,
    "If it wasn't you, ignore this email. You won't be added, and we won't keep writing.",
  );
}

export function confirmationText(link: string, firstName: string): string {
  return `Hello${firstName ? ` ${firstName}` : ""},

Someone, hopefully you, asked for the Kakrat newsletter at this address. Open this link to confirm, and we'll write when a new piece is published:

${link}

If it wasn't you, ignore this email. You won't be added, and we won't keep writing.

Kakrat
${SITE}
`;
}

export type IssueArticle = {
  slug: string; title: string; description: string; topic: string; author: string; minutes: number; image: string; imageAlt: string;
};
/** A small reminder at the bottom of an issue: just a title and a line under it. */
export type PastArticle = Pick<IssueArticle, "slug" | "title" | "topic" | "minutes">;
export type IssueContent = {
  subject: string; preview: string; intro: string; articles: IssueArticle[]; past: PastArticle[];
  /** An optional last paragraph, before the sign-off. Issues saved before Dec 24, 2026 have none. */
  closing?: string;
};

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const IMAGE_RE = /^\/images\/[A-Za-z0-9/_.-]+\.(jpg|jpeg|png)$/;

export function validateIssue(raw: Record<string, unknown>): { ok: true; content: IssueContent } | { ok: false; error: string } {
  const subject = clean(raw.subject, 200).replace(/\s+/g, " ").replace(/[{}]/g, "");
  if (subject.length < 5 || subject.length > 120) return { ok: false, error: "Please write a subject of 5 to 120 characters." };
  const preview = clean(raw.preview, 200).replace(/\s+/g, " ").replace(/[{}]/g, "");
  const intro = clean(raw.intro, 4000);
  if (!intro) return { ok: false, error: "Please write a line or two to open the email." };
  const closing = clean(raw.closing, 1000);
  const minutes = (v: unknown) => Math.max(0, Math.min(120, Math.round(Number(v) || 0)));
  const list = Array.isArray(raw.articles) ? raw.articles.slice(0, 8) : [];
  const articles: IssueArticle[] = [];
  for (const a of list as Record<string, unknown>[]) {
    const slug = clean(a?.slug, 200);
    const title = clean(a?.title, 300);
    if (!SLUG_RE.test(slug) || !title) return { ok: false, error: "One of the articles couldn't be read. Reload the page and pick again." };
    const image = clean(a.image, 300);
    articles.push({
      slug,
      title,
      description: clean(a.description, 600),
      topic: clean(a.topic, 60),
      author: clean(a.author, 100),
      minutes: minutes(a.minutes),
      image: IMAGE_RE.test(image) && !image.includes("..") ? image : "",
      imageAlt: clean(a.imageAlt, 300),
    });
  }
  if (articles.length === 0) return { ok: false, error: "Please pick at least one article." };
  const past: PastArticle[] = [];
  for (const a of (Array.isArray(raw.past) ? raw.past : []) as Record<string, unknown>[]) {
    const slug = clean(a?.slug, 200);
    const title = clean(a?.title, 300);
    if (!SLUG_RE.test(slug) || !title) return { ok: false, error: "One of the past articles couldn't be read. Reload the page and pick again." };
    if (past.length < 2 && ![...articles, ...past].some((x) => x.slug === slug)) past.push({ slug, title, topic: clean(a.topic, 60), minutes: minutes(a.minutes) });
  }
  return { ok: true, content: { subject, preview, intro, articles, past, closing } };
}

/** The placeholder Brevo swaps for each reader's own unsubscribe link when a campaign is sent. */
export const UNSUBSCRIBE_TAG = "{{ unsubscribe }}";

const issueUrl = (slug: string) => `${SITE}/articles/${slug}?utm_source=kakrat&utm_medium=email&utm_campaign=newsletter`;
const paragraphs = (text = "") => text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
const readTime = (minutes: number) => (minutes ? `${minutes} min read` : "");
const GREETING = "Hello,";
const SIGN_OFF = "The Kakratians";
const WHY = "You're getting this because you subscribed at kakrat.com.";

/**
 * An issue reads like a letter, not a catalogue: words first, each article as a
 * text link, and the small crow as the only picture. The owner asked for this in
 * Dec 2026, to keep it out of Gmail's Promotions tab. Keep pictures, buttons and
 * extra links out of it (docs/OPERATIONS.md, "How it looks").
 */
export function newsletterHtml(c: IssueContent): string {
  const p = (inner: string) => `<p style="margin:0 0 16px;">${inner}</p>`;
  const words = (text?: string) => paragraphs(text).map((x) => p(escapeHtml(x).replace(/\n/g, "<br>")));
  const link = (slug: string, title: string) => `<a href="${escapeHtml(issueUrl(slug))}" style="color:${C.accent};">${escapeHtml(title)}</a>`;
  const articles = c.articles.map((a) => {
    const by = [a.author, readTime(a.minutes)].filter(Boolean).map(escapeHtml).join(", ");
    return p(`${link(a.slug, a.title)}${by ? ` (${by})` : ""}${a.description ? `<br>${escapeHtml(a.description)}` : ""}`);
  });
  const past = c.past.length ? [p(`Earlier on Kakrat:<br>${c.past.map((a) => link(a.slug, a.title)).join("<br>")}`)] : [];
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(c.subject)}</title></head>
<body style="margin:0;padding:0;font-family:${SANS};">
<div style="max-width:600px;margin:0 auto;padding:20px 16px;font-size:16px;line-height:1.6;">
<p style="margin:0 0 20px;font-family:${SERIF};font-size:20px;"><img src="${SITE}/brand/kakrat-mark-132.png" alt="" width="32" height="32" style="width:32px;height:32px;border:0;vertical-align:middle;"> Kakrat</p>
${[p(GREETING), ...words(c.intro), ...articles, ...words(c.closing), p(SIGN_OFF), ...past].join("\n")}
<p style="margin:28px 0 0;font-size:13px;color:${C.muted};">${WHY} <a href="${UNSUBSCRIBE_TAG}" style="color:${C.muted};">Unsubscribe</a>.</p>
</div></body></html>`;
}

/** The same letter as plain text. Brevo writes this part itself for a campaign; a test needs it handed over. */
export function newsletterText(c: IssueContent): string {
  const articles = c.articles.map((a) => {
    const by = [a.author, readTime(a.minutes)].filter(Boolean).join(", ");
    return [`${a.title}${by ? ` (${by})` : ""}`, a.description, issueUrl(a.slug)].filter(Boolean).join("\n");
  });
  const past = c.past.length ? [["Earlier on Kakrat:", ...c.past.map((a) => `${a.title}\n${issueUrl(a.slug)}`)].join("\n")] : [];
  return [GREETING, ...paragraphs(c.intro), ...articles, ...paragraphs(c.closing), SIGN_OFF, ...past, WHY].join("\n\n") + "\n";
}
