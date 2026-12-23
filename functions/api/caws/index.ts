// Cloudflare Pages Function — The Rookery (/rookery).
//
//   GET  /api/caws        → approved caws, newest sent first (public)
//   GET  /api/caws?id=12  → one approved caw (for its share page, /rookery/caw?id=12)
//   POST /api/caws  → validate a caw and store it as "pending"
//
// A caw is a short (20 to 100 words) observation by a student or new writer,
// shown with their name, an optional photo and one profile link. Free and
// unpaid; every caw is read and approved at /admin/caws (./admin.ts) before it
// appears. Photos are served by ./photo.ts, only once approved.
//
// Self-contained on purpose, like ../pitches: no imports from src/. The word
// limits mirror ROOKERY in src/lib/contributors/rules.ts.
//
// Storage: the `caws` table in the D1 database bound as COMMENTS_DB, created on
// first use (schema mirrored in migrations/caws/0001_init.sql).

export type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
  run(): Promise<{ meta: { last_row_id?: number; changes?: number } }>;
};
export type D1Like = { prepare(sql: string): D1Statement };

type Env = {
  COMMENTS_DB?: D1Like;
  COMMENTS_WEBHOOK_TOKEN?: string;
  COMMENTS_WEBHOOK_URL?: string;
};
type PagesContext = { request: Request; env: Env; waitUntil?: (promise: Promise<unknown>) => void };

// Same Apps Script as ../pitches: its `type=comment` branch emails the alert to
// kakratkosh@gmail.com. Never send an `email` field (it would be read as a
// newsletter sign-up).
const DEFAULT_WEBHOOK_URL =
  "https://script.google.com/macros/s/AKfycbybscPtWujVIva3bs5W5eymVH9Zb9OHlD_GGi-4HnpIbELacgqiph5JSmvQZ00i4XVP/exec";

export const CAW_MIN_WORDS = 20;
export const CAW_MAX_WORDS = 100;
// A 400 px JPEG from the browser is about 30 to 60 KB; base64 adds a third.
export const PHOTO_MAX_CHARS = 140_000;
const RATE_WINDOW_MINUTES = 60;
const RATE_MAX = 3;
const PER_EMAIL_DAYS = 30;

export const CAWS_SCHEMA = `CREATE TABLE IF NOT EXISTS caws (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  about TEXT NOT NULL,
  body TEXT NOT NULL,
  profile_url TEXT,
  photo TEXT,
  card TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  ip_hash TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
  approved_at TEXT
)`;
export const CAWS_INDEX = `CREATE INDEX IF NOT EXISTS idx_caws_status_created ON caws(status, created_at)`;

const readyDbs = new WeakSet<object>();
export async function ensureCawsTable(db: D1Like): Promise<void> {
  if (readyDbs.has(db)) return;
  await db.prepare(CAWS_SCHEMA).run();
  await db.prepare(CAWS_INDEX).run();
  // `card` (the 1200x630 share picture, made in the editor's browser when a
  // caw is approved) came after the first release: add it to older tables.
  const { results: cols } = await db.prepare(`PRAGMA table_info(caws)`).all<{ name: string }>();
  if (!cols.some((c) => c.name === "card")) await db.prepare(`ALTER TABLE caws ADD COLUMN card TEXT`).run();
  readyDbs.add(db);
}

export function json(data: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...headers },
  });
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

export function clean(value: unknown, max = 2000): string {
  if (typeof value !== "string") return "";
  return value.replace(/\r\n/g, "\n").trim().slice(0, max);
}

export function wordCount(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHOTO_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;
const DECLARATIONS = ["own-words", "age18", "publish-consent", "unpaid"] as const;

/** One https link, or empty. Anything else is refused. */
export function cleanProfileUrl(value: unknown): string | null {
  const raw = clean(value, 300);
  if (!raw) return "";
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || !u.hostname.includes(".")) return null;
    return u.toString();
  } catch {
    return null;
  }
}

type Fail = { field: string; error: string };
export type NewCaw = { name: string; email: string; about: string; body: string; profileUrl: string; photo: string };

export function validateCaw(p: Record<string, unknown>): { ok: true; caw: NewCaw } | { ok: false; fail: Fail } {
  const f = (field: string, error: string) => ({ ok: false as const, fail: { field, error } });

  const name = clean(p.name, 80).replace(/\s+/g, " ");
  if (name.length < 2) return f("name", "Please enter the name you'd like shown.");
  const email = clean(p.email, 200).toLowerCase();
  if (!EMAIL_RE.test(email)) return f("email", "Please enter a valid email address.");
  const about = clean(p.about, 120).replace(/\s+/g, " ");
  if (about.length < 2 || wordCount(about) > 15)
    return f("about", "Please say who you are in 15 words or fewer, e.g. \"BA Psychology, 2nd year, Pune\".");

  const body = clean(p.body, 1200);
  const n = wordCount(body);
  if (n < CAW_MIN_WORDS || n > CAW_MAX_WORDS)
    return f("body", `Please keep your caw to ${CAW_MIN_WORDS} to ${CAW_MAX_WORDS} words.`);

  const profileUrl = cleanProfileUrl(p.profileUrl);
  if (profileUrl === null) return f("profileUrl", "Please give one full link starting with https://, or leave it empty.");

  const photo = typeof p.photo === "string" ? p.photo : "";
  if (photo && (photo.length > PHOTO_MAX_CHARS || !PHOTO_RE.test(photo)))
    return f("photo", "That photo couldn't be used. Please try a different one, or leave it out.");

  const declarations = Array.isArray(p.declarations) ? p.declarations : [];
  if (!DECLARATIONS.every((d) => declarations.includes(d))) return f("declarations", "Please tick all the boxes to send.");

  return { ok: true, caw: { name, email, about, body, profileUrl, photo } };
}

/**
 * Sends a caw's details to the Apps Script's Caws tab ("Kakrat subscribers" sheet). `type: "caw"`
 * adds a new caw; `type: "status"` records a change (approve, take down, edit, delete) on its row,
 * with who did it, in the row's History cell and the Log tab. The writer's address travels as
 * `writerEmail`, never `email`, so an older script ignores it instead of filing a sign-up.
 * Never throws: the sheet is a copy, and a problem there must not stop moderation.
 */
export async function sendToSheet(
  env: { COMMENTS_WEBHOOK_TOKEN?: string; COMMENTS_WEBHOOK_URL?: string },
  fields: Record<string, string>,
): Promise<void> {
  if (!env.COMMENTS_WEBHOOK_TOKEN) return;
  try {
    const res = await fetch(env.COMMENTS_WEBHOOK_URL || DEFAULT_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...fields, token: env.COMMENTS_WEBHOOK_TOKEN }).toString(),
      redirect: "manual",
    });
    if (res.status >= 400) console.error(JSON.stringify({ message: "caw sheet sync failed", status: res.status }));
  } catch (error) {
    console.error(JSON.stringify({ message: "caw sheet sync error", error: String(error) }));
  }
}

/** A caw row's details for the sheet (see sendToSheet). */
export function cawSheetFields(c: {
  name: string;
  about: string;
  body: string;
  profile_url?: string | null;
  profileUrl?: string;
  photo?: string | null;
  email: string;
  created_at?: string;
}): Record<string, string> {
  return {
    name: c.name,
    about: c.about,
    body: c.body,
    link: c.profile_url ?? c.profileUrl ?? "",
    photo: c.photo ? "yes" : "no",
    writerEmail: c.email,
    created: c.created_at ?? "",
  };
}

async function notifyCaw(env: Env, c: NewCaw, id: number | undefined): Promise<void> {
  if (id) await sendToSheet(env, { type: "caw", id: String(id), ...cawSheetFields(c) });
  if (!env.COMMENTS_WEBHOOK_TOKEN) return;
  try {
    const res = await fetch(env.COMMENTS_WEBHOOK_URL || DEFAULT_WEBHOOK_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        type: "comment",
        token: env.COMMENTS_WEBHOOK_TOKEN,
        slug: `NEW CAW for The Rookery`,
        name: `${c.name} (${c.about})`.slice(0, 80),
        body: [
          c.body,
          "",
          `From: ${c.name} <${c.email}>, ${c.about}`,
          `Link: ${c.profileUrl || "(none)"}`,
          `Photo: ${c.photo ? "yes" : "no"}`,
          "",
          "(This is a CAW for The Rookery, not a comment.) Approve or reject it at kakrat.com/admin/caws",
        ]
          .join("\n")
          .slice(0, 3000),
        isReply: "false",
      }).toString(),
      redirect: "manual",
    });
    if (res.status >= 400) console.error(JSON.stringify({ message: "caw alert failed", status: res.status }));
  } catch (error) {
    console.error(JSON.stringify({ message: "caw alert error", error: String(error) }));
  }
}

export type PublicCaw = {
  id: number;
  name: string;
  about: string;
  body: string;
  profile_url: string | null;
  has_photo: number;
  has_card: number;
  approved_at: string;
  created_at: string;
};

const PUBLIC_COLUMNS = `id, name, about, body, profile_url, (photo IS NOT NULL AND photo <> '') AS has_photo,
  (card IS NOT NULL AND card <> '') AS has_card, approved_at, created_at`;

/** One approved caw, or null. Shared with ../../rookery/caw.ts (the share page). */
export async function getApprovedCaw(db: D1Like, id: number): Promise<PublicCaw | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  await ensureCawsTable(db);
  return db.prepare(`SELECT ${PUBLIC_COLUMNS} FROM caws WHERE id = ? AND status = 'approved'`).bind(id).first<PublicCaw>();
}

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  if (!env.COMMENTS_DB) return json({ ok: false, error: "The Rookery isn't available right now." }, 503);
  const idParam = new URL(request.url).searchParams.get("id");
  if (idParam !== null) {
    const caw = await getApprovedCaw(env.COMMENTS_DB, Number(idParam));
    if (!caw) return json({ ok: false, error: "That caw isn't on the wall." }, 404);
    return json({ ok: true, caw }, 200, { "cache-control": "public, max-age=60" });
  }
  await ensureCawsTable(env.COMMENTS_DB);
  const { results } = await env.COMMENTS_DB.prepare(
    `SELECT ${PUBLIC_COLUMNS} FROM caws WHERE status = 'approved'
     ORDER BY created_at DESC, id DESC LIMIT 200`,
  ).all<PublicCaw>();
  return json({ ok: true, caws: results }, 200, { "cache-control": "public, max-age=60" });
}

export async function onRequestPost({ request, env, waitUntil }: PagesContext): Promise<Response> {
  if (!env.COMMENTS_DB) return json({ ok: false, error: "The Rookery isn't taking caws right now." }, 503);
  const db = env.COMMENTS_DB;

  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }

  // Honeypot: real people never see or fill this field. Pretend success.
  if (clean(payload.website)) return json({ ok: true });

  const result = validateCaw(payload);
  if (!result.ok) return json({ ok: false, field: result.fail.field, error: result.fail.error }, 400);
  const c = result.caw;

  await ensureCawsTable(db);

  const recentByEmail = await db
    .prepare(
      `SELECT COUNT(*) AS n FROM caws
       WHERE email = ? AND status <> 'rejected' AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`,
    )
    .bind(c.email, `-${PER_EMAIL_DAYS} days`)
    .first<{ n: number }>();
  if ((recentByEmail?.n ?? 0) >= 1)
    return json({ ok: false, field: "email", error: "You've already sent a caw this month. Please send your next one after a month." }, 429);

  const ip = request.headers.get("cf-connecting-ip") ?? "";
  const ipHash = ip ? await sha256(`kakrat-caws:${ip}`) : null;
  if (ipHash) {
    const recent = await db
      .prepare(`SELECT COUNT(*) AS n FROM caws WHERE ip_hash = ? AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ', 'now', ?)`)
      .bind(ipHash, `-${RATE_WINDOW_MINUTES} minutes`)
      .first<{ n: number }>();
    if ((recent?.n ?? 0) >= RATE_MAX)
      return json({ ok: false, error: "Several caws have come from here in the last hour. Please try again later." }, 429);
  }

  const inserted = await db
    .prepare(`INSERT INTO caws (name, email, about, body, profile_url, photo, ip_hash) VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .bind(c.name, c.email, c.about, c.body, c.profileUrl || null, c.photo || null, ipHash)
    .run();

  const alert = notifyCaw(env, c, inserted.meta.last_row_id);
  if (waitUntil) waitUntil(alert);
  else await alert;

  return json({ ok: true });
}
