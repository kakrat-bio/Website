// Cloudflare Pages Function — heart ("like") counts for articles and Rookery caws.
//
//   GET  /api/likes                 → { ok, counts: { [key]: number } } for every article and caw
//   POST /api/likes  { slug }       → adds one heart to an article, returns { ok, count }
//   POST /api/likes  { caw }        → adds one heart to a caw (an approved caw's id, or
//                                     "kakrat" for Kakrat's own pinned caw)
//
// Keys: an article is stored under its slug, a caw under "caw:<id>" (or
// "caw:kakrat"). The colon can never appear in an article slug, so the two
// can't collide.
//
// Count shown = seed + clicks. `seed` is a one-off starting number set by the
// editor (roughly visits ÷ 6 at launch, 29 Nov 2026); `clicks` are real clicks.
// They are stored separately so the real clicks can always be told apart.
//
// Uses the existing D1 binding COMMENTS_DB (database "kakrat-comments");
// tables are created on first use (schema also in migrations/likes/0001_init.sql).
// Self-contained on purpose, like ../publish.ts: no imports from src/.
//
// Abuse limits (the browser also remembers a like, so the button only counts once
// per reader per article): per hashed IP, at most PER_ARTICLE_MAX hearts on one
// article and GLOBAL_MAX hearts overall in a rolling hour. Generous on purpose,
// because a whole campus or office can share one IP address.

export type D1Statement = {
  bind(...values: unknown[]): D1Statement;
  all<T>(): Promise<{ results: T[] }>;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
};
export type D1Like = {
  prepare(sql: string): D1Statement;
  batch?(statements: D1Statement[]): Promise<unknown>;
};

type Env = {
  COMMENTS_DB?: D1Like;
  ASSETS?: { fetch(request: Request | string): Promise<Response> };
};

type PagesContext = { request: Request; env: Env };

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const CAW_ID_RE = /^[1-9]\d{0,8}$/;
export const HOUSE_CAW_KEY = "caw:kakrat";
export const PER_ARTICLE_MAX = 20;
export const GLOBAL_MAX = 60;

export const LIKES_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS likes (
    slug TEXT PRIMARY KEY,
    seed INTEGER NOT NULL DEFAULT 0,
    clicks INTEGER NOT NULL DEFAULT 0
  )`,
  `CREATE TABLE IF NOT EXISTS like_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    slug TEXT NOT NULL,
    ip_hash TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_like_events_ip_created ON like_events(ip_hash, created_at)`,
];

let tablesReady = false;
export async function ensureLikesTables(db: D1Like): Promise<void> {
  if (tablesReady) return;
  for (const sql of LIKES_SCHEMA) await db.prepare(sql).run();
  tablesReady = true;
}
/** For tests. */
export function resetLikesTablesFlag() {
  tablesReady = false;
}

function json(data: unknown, status = 200, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", ...extraHeaders },
  });
}

async function sha256(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** True if the caw is approved (on the wall). Reads the Rookery's own `caws` table. */
async function cawIsLive(db: D1Like, id: string): Promise<boolean> {
  try {
    const row = await db.prepare(`SELECT 1 AS ok FROM caws WHERE id = ? AND status = 'approved'`).bind(Number(id)).first<{ ok: number }>();
    return !!row;
  } catch {
    return false; // no caws table yet, so no caw to like
  }
}

async function articleExists(env: Env, origin: string, slug: string): Promise<boolean> {
  if (!env.ASSETS) return true;
  try {
    const res = await env.ASSETS.fetch(new Request(`${origin}/articles/${slug}`, { method: "GET" }));
    return res.ok;
  } catch {
    return true;
  }
}

export async function onRequestGet({ env }: PagesContext): Promise<Response> {
  const db = env.COMMENTS_DB;
  if (!db) return json({ ok: false, error: "Likes are not configured yet." }, 503);
  await ensureLikesTables(db);
  const { results } = await db
    .prepare(`SELECT slug, seed + clicks AS count FROM likes`)
    .all<{ slug: string; count: number }>();
  const counts: Record<string, number> = {};
  for (const row of results) counts[row.slug] = Number(row.count) || 0;
  // Short edge/browser cache: counts can lag a few seconds, which is fine.
  return json({ ok: true, counts }, 200, { "cache-control": "public, max-age=15" });
}

export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  const db = env.COMMENTS_DB;
  if (!db) return json({ ok: false, error: "Likes are not configured yet." }, 503);

  let payload: { slug?: unknown; caw?: unknown };
  try {
    payload = await request.json();
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }

  let key: string;
  if (payload.caw !== undefined) {
    const caw = String(payload.caw).trim();
    if (caw === "kakrat") key = HOUSE_CAW_KEY;
    else if (CAW_ID_RE.test(caw) && (await cawIsLive(db, caw))) key = `caw:${Number(caw)}`;
    else return json({ ok: false, error: "Invalid caw." }, 400);
  } else {
    const slug = typeof payload.slug === "string" ? payload.slug.trim() : "";
    if (!slug || slug.length > 200 || !SLUG_RE.test(slug)) return json({ ok: false, error: "Invalid article." }, 400);
    const origin = new URL(request.url).origin;
    if (!(await articleExists(env, origin, slug))) return json({ ok: false, error: "Invalid article." }, 400);
    key = slug;
  }

  await ensureLikesTables(db);

  const ip = request.headers.get("cf-connecting-ip") ?? "unknown";
  const ipHash = await sha256(`kakrat-likes:${ip}`);
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const recent = await db
    .prepare(
      `SELECT COUNT(*) AS total, SUM(CASE WHEN slug = ? THEN 1 ELSE 0 END) AS here
       FROM like_events WHERE ip_hash = ? AND created_at > ?`,
    )
    .bind(key, ipHash, since)
    .first<{ total: number; here: number | null }>();
  const total = Number(recent?.total) || 0;
  const here = Number(recent?.here) || 0;

  if (total < GLOBAL_MAX && here < PER_ARTICLE_MAX) {
    await db
      .prepare(
        `INSERT INTO likes (slug, seed, clicks) VALUES (?, 0, 1)
         ON CONFLICT(slug) DO UPDATE SET clicks = clicks + 1`,
      )
      .bind(key)
      .run();
    await db.prepare(`INSERT INTO like_events (slug, ip_hash) VALUES (?, ?)`).bind(key, ipHash).run();
    // Keep the event log small: it only needs the last hour.
    await db.prepare(`DELETE FROM like_events WHERE created_at < ?`).bind(since).run();
  }

  const row = await db
    .prepare(`SELECT seed + clicks AS count FROM likes WHERE slug = ?`)
    .bind(key)
    .first<{ count: number }>();
  return json({ ok: true, count: Number(row?.count) || 0 }, 200, { "cache-control": "no-store" });
}
