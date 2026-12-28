// Cloudflare Pages Function — moderation for The Rookery, used by /admin/caws.
//
//   GET  /api/caws/admin?status=pending|approved|rejected → caws (with photos)
//   POST /api/caws/admin { id, action: "approve" | "reject" | "reset" | "delete" | "edit" | "card", ... }
//   POST /api/caws/admin { action: "login", password } or { action: "logout" }
//   POST /api/caws/admin { action: "sheet" } → copies every caw to the Google Sheet
//
// "card" stores the caw's share picture (a 1200x630 JPEG data URL drawn by
// /admin/caws in the editor's browser, src/lib/rookery/card.ts). An edit clears
// the card, and the admin page draws a new one straight after.
//
// "sheet" copies every caw (all statuses) to the Caws tab of the "Kakrat subscribers" Google
// Sheet, adding missing rows and correcting any Status that doesn't match the site. Every other
// action (approve, take down, reject, back to pending, edit, delete) also updates that caw's row
// and adds a line to its History and to the sheet's Log tab (sendToSheet in ./index.ts).
//
// "edit" saves changes to name, about, body and profileUrl (and can drop the
// photo with removePhoto: true) before or after approval. Approving never
// emails anyone. Same password as /admin/comments (COMMENTS_ADMIN_SECRET if
// set, otherwise PUBLISH_SECRET), asked for once per browser every 30 days
// (./session.ts); `Authorization: Bearer <password>` also works.

import { cawSheetFields, clean, cleanProfileUrl, ensureCawsTable, json, sendToSheet, wordCount, type D1Like } from "./index";
import { safeEqual } from "../newsletter/shared";
import { cawsPassword, clearCookie, isCawsAdmin, sessionCookie } from "./session";

type Env = {
  COMMENTS_DB?: D1Like;
  COMMENTS_ADMIN_SECRET?: string;
  PUBLISH_SECRET?: string;
  COMMENTS_WEBHOOK_TOKEN?: string;
  COMMENTS_WEBHOOK_URL?: string;
};
type PagesContext = { request: Request; env: Env; waitUntil?: (promise: Promise<unknown>) => void };

/** Who changed it, as the sheet records it. The admin pages share one password, so it's the page. */
export const SHEET_BY = "editor at kakrat.com/admin/caws";

type CawRow = {
  id: number;
  name: string;
  email: string;
  about: string;
  body: string;
  profile_url: string | null;
  photo: string | null;
  status: string;
  created_at: string;
};

// A 1200x630 JPEG at quality 0.88 is about 80 to 150 KB; base64 adds a third.
export const CARD_MAX_CHARS = 600_000;
const CARD_RE = /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/;

const STATUSES = ["pending", "approved", "rejected"] as const;
type Status = (typeof STATUSES)[number];

async function authorize(request: Request, env: Env): Promise<Response | null> {
  if (!env.COMMENTS_DB || !cawsPassword(env)) return json({ ok: false, error: "The Rookery is not configured yet." }, 503);
  if (!(await isCawsAdmin(request, env))) return json({ ok: false, error: "Please sign in." }, 401);
  return null;
}

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  const denied = await authorize(request, env);
  if (denied) return denied;
  const status = (new URL(request.url).searchParams.get("status") ?? "pending") as Status;
  if (!STATUSES.includes(status)) return json({ ok: false, error: "Invalid status." }, 400);
  const db = env.COMMENTS_DB!;
  await ensureCawsTable(db);
  const { results } = await db
    .prepare(
      `SELECT id, name, email, about, body, profile_url, photo, status, created_at, approved_at,
         (card IS NOT NULL AND card <> '') AS has_card
       FROM caws WHERE status = ?
       ORDER BY created_at ${status === "pending" ? "ASC" : "DESC"} LIMIT 300`,
    )
    .bind(status)
    .all<Record<string, unknown>>();
  return json({ ok: true, caws: results });
}

export async function onRequestPost({ request, env, waitUntil }: PagesContext): Promise<Response> {
  // A cross-site form can't send JSON, which (with SameSite=Strict) keeps the cookie safe to rely on.
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return json({ ok: false, error: "Invalid request." }, 415);
  let payload: Record<string, unknown>;
  try {
    payload = (await request.json()) as Record<string, unknown>;
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }
  if (payload?.action === "login") {
    const secret = cawsPassword(env);
    if (!env.COMMENTS_DB || !secret) return json({ ok: false, error: "The Rookery is not configured yet." }, 503);
    if (typeof payload.password !== "string" || !safeEqual(payload.password, secret)) return json({ ok: false, error: "Wrong password." }, 401);
    return json({ ok: true }, 200, { "set-cookie": await sessionCookie(env) });
  }
  if (payload?.action === "logout") return json({ ok: true }, 200, { "set-cookie": clearCookie });
  const denied = await authorize(request, env);
  if (denied) return denied;
  const id = Number(payload.id);
  const action = String(payload.action ?? "");
  const db = env.COMMENTS_DB!;
  await ensureCawsTable(db);

  if (action === "sheet") {
    const { results } = await db
      .prepare(`SELECT id, name, email, about, body, profile_url, photo, status, created_at FROM caws ORDER BY id`)
      .all<CawRow>();
    const rows = results.map((c) => ({ id: c.id, status: c.status, ...cawSheetFields(c) }));
    await sendToSheet(env, { type: "cawsync", rows: JSON.stringify(rows), by: SHEET_BY });
    return json({ ok: true, count: rows.length });
  }

  if (!Number.isInteger(id) || id <= 0) return json({ ok: false, error: "Invalid caw." }, 400);

  const before = await db
    .prepare(`SELECT id, name, email, about, body, profile_url, photo, status, created_at FROM caws WHERE id = ?`)
    .bind(id)
    .first<CawRow>();
  // Records the change on the caw's row in the sheet (after the reply, where the platform allows).
  const record = async (status: string, what: string) => {
    const after = action === "delete" ? null : await db
      .prepare(`SELECT id, name, email, about, body, profile_url, photo, status, created_at FROM caws WHERE id = ?`)
      .bind(id)
      .first<CawRow>();
    const c = after ?? before;
    if (!c) return;
    const done = sendToSheet(env, {
      type: "status",
      kind: "caw",
      ids: String(id),
      status,
      action: what,
      by: SHEET_BY,
      ...cawSheetFields(c),
    });
    if (waitUntil) waitUntil(done);
    else await done;
  };

  if (action === "approve") {
    await db
      .prepare(`UPDATE caws SET status = 'approved', approved_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`)
      .bind(id)
      .run();
    await record("approved", "approved and published");
    return json({ ok: true });
  }
  if (action === "reject" || action === "reset") {
    await db
      .prepare(`UPDATE caws SET status = ?, approved_at = NULL WHERE id = ?`)
      .bind(action === "reject" ? "rejected" : "pending", id)
      .run();
    const what =
      action === "reset" ? "moved back to pending" : before?.status === "approved" ? "taken down (unpublished)" : "rejected";
    await record(action === "reject" ? "rejected" : "pending", what);
    return json({ ok: true });
  }
  if (action === "delete") {
    await db.prepare(`DELETE FROM caws WHERE id = ?`).bind(id).run();
    await record("deleted", before?.status === "approved" ? "deleted (was published)" : "deleted");
    return json({ ok: true });
  }
  if (action === "edit") {
    const name = clean(payload.name, 80).replace(/\s+/g, " ");
    const about = clean(payload.about, 120).replace(/\s+/g, " ");
    const body = clean(payload.body, 1200);
    const profileUrl = cleanProfileUrl(payload.profileUrl);
    if (name.length < 2 || about.length < 2 || wordCount(body) < 1)
      return json({ ok: false, error: "Name, who they are and the caw can't be empty." }, 400);
    if (profileUrl === null) return json({ ok: false, error: "The link must start with https://." }, 400);
    await db
      .prepare(
        `UPDATE caws SET name = ?, about = ?, body = ?, profile_url = ?, card = NULL${payload.removePhoto === true ? ", photo = NULL" : ""} WHERE id = ?`,
      )
      .bind(name, about, body, profileUrl || null, id)
      .run();
    await record(before?.status ?? "pending", payload.removePhoto === true ? "edited (photo removed)" : "edited");
    return json({ ok: true });
  }
  if (action === "card") {
    const card = typeof payload.card === "string" ? payload.card : "";
    if (card.length > CARD_MAX_CHARS || !CARD_RE.test(card)) return json({ ok: false, error: "That share card couldn't be saved." }, 400);
    await db.prepare(`UPDATE caws SET card = ? WHERE id = ?`).bind(card, id).run();
    return json({ ok: true });
  }
  return json({ ok: false, error: "Invalid action." }, 400);
}
