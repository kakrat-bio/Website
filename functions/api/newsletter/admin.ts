// Cloudflare Pages Function — behind /admin/newsletter.
//
//   GET  /api/newsletter/admin  → counts, setup state, issues
//   POST /api/newsletter/admin  { action, … }   (see ACTIONS at the bottom)
//
// Same password as the other admin pages, asked for once per browser every 30
// days (see "admin sign-in" in ./shared.ts).
//
// How an issue is sent, and what stops it going wrong:
//   1. It must have been sent as a test in exactly its current form.
//   2. The page shows how many people it goes to; "send" repeats that number
//      and is refused if it has changed.
//   3. At most DAILY_MAX people a day. A longer list goes out in parts, one press
//      a day, longest-standing subscribers first.
//   4. newsletter_recipients has one row per person per issue, so nobody can get
//      the same issue twice, even if the button is pressed twice.
//   5. If the last part drew too many bounces or spam reports, the next waits.

import {
  BrevoError, DAILY_MAX, REPLY_TO, SENDER, SITE, UNSUBSCRIBE_TAG, adminSecret, brevo, checkEmail, clean, clearCookie,
  confirmationsLeftToday, ensureTables, getSetting, isAdmin, json, newsletterHtml, newsletterText, safeEqual, sendConfirmation,
  sessionCookie, setSetting, sha256, storeKey, syncSubscriber, validateIssue, withKey, type D1Like, type Env, type PagesContext,
} from "./shared";
import { webhookToken } from "./webhook";

const FOLDER = "Kakrat";
const LIST = "Kakrat newsletter: confirmed readers";
const ADD_CHUNK = 150; // addresses per "add to list" call
const LIST_TRIES = 10; // how often to look whether Brevo has filled a new list
const LIST_PAUSE_MS = 2000;
const NOW = `strftime('%Y-%m-%dT%H:%M:%fZ','now')`;

// A part whose request died half-way: treated like one Brevo didn't answer for.
const UNSETTLED = `(b.status = 'unknown' OR (b.status = 'preparing' AND b.created_at < strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 minutes')))`;

type Issue = { id: number; subject: string; preview: string; content: string; html: string; tested_html_hash: string | null };

const dailyMax = (env: Env) => {
  const n = Math.floor(Number(env.NEWSLETTER_DAILY_MAX));
  return n > 0 ? n : DAILY_MAX;
};

async function leftToday(env: Env, db: D1Like): Promise<number> {
  const row = await db
    .prepare(
      `SELECT COALESCE(SUM(recipients), 0) AS n FROM newsletter_batches
       WHERE status IN ('sent','unknown','preparing') AND created_at > strftime('%Y-%m-%dT%H:%M:%fZ','now','-1 day')`,
    )
    .first<{ n: number }>();
  return Math.max(0, dailyMax(env) - (row?.n ?? 0));
}

const waitingFor = `FROM newsletter_subscribers s WHERE s.status = 'confirmed'
  AND NOT EXISTS (SELECT 1 FROM newsletter_recipients r WHERE r.issue_id = ? AND r.subscriber_id = s.id)`;

async function countWaiting(db: D1Like, issueId: number): Promise<number> {
  return (await db.prepare(`SELECT COUNT(*) AS n ${waitingFor}`).bind(issueId).first<{ n: number }>())?.n ?? 0;
}

export async function onRequestGet({ request, env }: PagesContext): Promise<Response> {
  if (!env.COMMENTS_DB || !adminSecret(env)) return json({ ok: false, error: "The newsletter isn't configured yet." }, 503);
  if (!(await isAdmin(request, env))) return json({ ok: false, error: "Please sign in." }, 401);
  const db = env.COMMENTS_DB;
  await ensureTables(db);

  const counts: Record<string, number> = { pending: 0, confirmed: 0, unsubscribed: 0, bounced: 0, complained: 0 };
  for (const r of (await db.prepare(`SELECT status, COUNT(*) AS n FROM newsletter_subscribers GROUP BY status`).all<{ status: string; n: number }>()).results)
    counts[r.status] = r.n;
  const unsent = await db
    .prepare(`SELECT COUNT(*) AS n FROM newsletter_subscribers WHERE status = 'pending' AND confirm_sends = 0`)
    .first<{ n: number }>();
  const { results } = await db
    .prepare(
      `SELECT i.id, i.subject, i.preview, i.content, i.html, i.tested_html_hash, i.created_at,
         (SELECT COUNT(*) FROM newsletter_recipients r WHERE r.issue_id = i.id) AS sent_to,
         (SELECT COUNT(*) FROM newsletter_batches b WHERE b.issue_id = i.id AND ${UNSETTLED}) AS unknown,
         (SELECT MAX(created_at) FROM newsletter_batches b WHERE b.issue_id = i.id AND b.status = 'sent') AS last_sent
       FROM newsletter_issues i ORDER BY i.id DESC LIMIT 12`,
    )
    .all<Issue & { created_at: string; sent_to: number; unknown: number; last_sent: string | null }>();
  const issues = [];
  for (const { html, tested_html_hash, content, ...i } of results) {
    issues.push({
      ...i,
      content: JSON.parse(content),
      html,
      tested: tested_html_hash === (await sha256(html)),
      waiting: await countWaiting(db, i.id),
    });
  }
  return json({
    ok: true,
    counts,
    unsentConfirmations: unsent?.n ?? 0,
    keySet: Boolean((await withKey(env, db)).BREVO_API_KEY),
    keyEditable: !env.BREVO_API_KEY,
    connected: Boolean(await getSetting(db, "brevo_list_id")),
    webhook: Boolean(await getSetting(db, "brevo_webhook")),
    dailyMax: dailyMax(env),
    leftToday: await leftToday(env, db),
    trouble: await lastPartTrouble(db),
    testTo: (await getSetting(db, "test_to")) ?? "",
    issues,
  });
}

// ---------------------------------------------------------------- actions

class Refused extends Error {}
type Payload = Record<string, unknown>;
type Action = (p: Payload, env: Env, db: D1Like, request: Request) => Promise<Record<string, unknown>>;

async function loadIssue(db: D1Like, id: unknown): Promise<Issue> {
  const issue = await db.prepare(`SELECT * FROM newsletter_issues WHERE id = ?`).bind(Number(id) || 0).first<Issue>();
  if (!issue) throw new Refused("That newsletter no longer exists.");
  return issue;
}

/** Keeps the Brevo key, once Brevo itself has accepted it. The reply never repeats it. */
const saveKey: Action = async (p, env, db) => {
  const key = typeof p.key === "string" ? p.key.trim() : "";
  if (key.startsWith("xsmtpsib-")) throw new Refused("That's an SMTP key. Brevo's “API keys & MCP” tab makes the right kind.");
  if (!/^xkeysib-[A-Za-z0-9-]{20,200}$/.test(key)) throw new Refused("That doesn't look like a Brevo API key. It starts with “xkeysib-”.");
  await brevo({ ...env, BREVO_API_KEY: key }, "GET", "/account");
  await storeKey(env, db, key);
  // Brevo's notices are signed with the key, so a new one needs connecting again.
  await db.prepare(`DELETE FROM newsletter_settings WHERE key = 'brevo_webhook'`).run();
  return { message: "The key works and is saved. It won't be shown again." };
};

/** Checks the key, then makes (or finds) the folder, the list and the webhooks. Safe to press again. */
const connect: Action = async (_p, env, db, request) => {
  const account = await brevo<{ plan?: { type?: string; credits?: number }[] }>(env, "GET", "/account");

  const { folders = [] } = await brevo<{ folders?: { id: number; name: string }[] }>(env, "GET", "/contacts/folders?limit=50&offset=0");
  const folderId = folders.find((f) => f.name === FOLDER)?.id ?? (await brevo<{ id: number }>(env, "POST", "/contacts/folders", { name: FOLDER })).id;
  await setSetting(db, "brevo_folder_id", String(folderId));

  const { lists = [] } = await brevo<{ lists?: { id: number; name: string }[] }>(env, "GET", `/contacts/folders/${folderId}/lists?limit=50&offset=0&sort=asc`);
  const listId = lists.find((l) => l.name === LIST)?.id ?? (await brevo<{ id: number }>(env, "POST", "/contacts/lists", { name: LIST, folderId })).id;
  await setSetting(db, "brevo_list_id", String(listId));

  // Only the live site may receive Brevo's notices; a preview address disappears.
  let webhook = false;
  if (new URL(request.url).origin === SITE) {
    const url = `${SITE}/api/newsletter/webhook`;
    const auth = { type: "bearer", token: await webhookToken(env) };
    const events: Record<string, string[]> = {
      marketing: ["unsubscribed", "spam", "hardBounce", "softBounce"],
      transactional: ["unsubscribed", "spam", "hardBounce", "invalid"],
    };
    for (const type of Object.keys(events)) {
      let existing: { id: number; url: string }[] = [];
      try {
        existing = (await brevo<{ webhooks?: { id: number; url: string }[] }>(env, "GET", `/webhooks?type=${type}`)).webhooks ?? [];
      } catch (error) {
        // No webhooks yet is an error to Brevo: a 404, or a 400 "Webhook record does not exist".
        if (!(error instanceof BrevoError) || !(error.status === 404 || (error.status === 400 && /not[\s_]?found|does not exist/i.test(error.message)))) throw error;
      }
      const body = { url, description: "Kakrat newsletter: who left", events: events[type], auth };
      const mine = existing.find((w) => w.url === url);
      if (mine) await brevo(env, "PUT", `/webhooks/${mine.id}`, body);
      else await brevo(env, "POST", "/webhooks", { ...body, type, channel: "email" });
    }
    await setSetting(db, "brevo_webhook", new Date().toISOString());
    webhook = true;
  }
  return { webhook, plan: account.plan?.[0]?.type ?? "", message: webhook ? "Brevo is connected." : "Brevo answers. Press this again on kakrat.com to finish connecting." };
};

const saveIssue: Action = async (p, _env, db) => {
  const v = validateIssue(p);
  if (!v.ok) throw new Refused(v.error);
  const html = newsletterHtml(v.content);
  if (p.id) {
    const issue = await loadIssue(db, p.id);
    const sent = await db.prepare(`SELECT 1 AS x FROM newsletter_batches WHERE issue_id = ? AND status <> 'failed' LIMIT 1`).bind(issue.id).first();
    if (sent) throw new Refused("This newsletter has already gone out, so it can't be changed.");
    await db
      .prepare(`UPDATE newsletter_issues SET subject = ?, preview = ?, content = ?, html = ? WHERE id = ?`)
      .bind(v.content.subject, v.content.preview, JSON.stringify(v.content), html, issue.id)
      .run();
    return { id: issue.id, html };
  }
  const r = await db
    .prepare(`INSERT INTO newsletter_issues (subject, preview, content, html) VALUES (?, ?, ?, ?)`)
    .bind(v.content.subject, v.content.preview, JSON.stringify(v.content), html)
    .run();
  return { id: Number(r.meta.last_row_id), html };
};

const deleteIssue: Action = async (p, _env, db) => {
  const issue = await loadIssue(db, p.id);
  const sent = await db.prepare(`SELECT 1 AS x FROM newsletter_batches WHERE issue_id = ? AND status <> 'failed' LIMIT 1`).bind(issue.id).first();
  if (sent) throw new Refused("This newsletter has already gone out, so it stays as the record.");
  await db.prepare(`DELETE FROM newsletter_issues WHERE id = ?`).bind(issue.id).run();
  return {};
};

const test: Action = async (p, env, db) => {
  const issue = await loadIssue(db, p.id);
  const to = checkEmail(p.to);
  if (!to.ok) throw new Refused(to.error);
  await brevo(env, "POST", "/smtp/email", {
    sender: SENDER,
    replyTo: REPLY_TO,
    to: [{ email: to.email }],
    subject: `[Test] ${issue.subject}`,
    // Brevo fills in the real unsubscribe link only when it goes to the list.
    htmlContent: issue.html.replace(UNSUBSCRIBE_TAG, SITE),
    textContent: newsletterText(JSON.parse(issue.content)),
    tags: ["newsletter-test"],
  });
  await setSetting(db, "test_to", to.email);
  await db.prepare(`UPDATE newsletter_issues SET tested_html_hash = ? WHERE id = ?`).bind(await sha256(issue.html), issue.id).run();
  return { message: `Test sent to ${to.email}. Check how it looks, and whether it landed in the inbox.` };
};

/** Undoes a part that certainly didn't go out, so those people are picked up next time. */
async function release(db: D1Like, batchId: number, error: string) {
  await db.prepare(`DELETE FROM newsletter_recipients WHERE batch_id = ?`).bind(batchId).run();
  await db.prepare(`UPDATE newsletter_batches SET status = 'failed', recipients = 0, error = ? WHERE id = ?`).bind(error.slice(0, 300), batchId).run();
}

/** Bounces and spam reports among the people who got the latest part of any issue. */
async function lastPartTrouble(db: D1Like): Promise<string | null> {
  const last = await db
    .prepare(`SELECT id, recipients FROM newsletter_batches WHERE status = 'sent' ORDER BY id DESC LIMIT 1`)
    .first<{ id: number; recipients: number }>();
  if (!last || last.recipients === 0) return null;
  const r = await db
    .prepare(
      `SELECT SUM(s.status = 'bounced') AS bounced, SUM(s.status = 'complained') AS complained
       FROM newsletter_recipients r JOIN newsletter_subscribers s ON s.id = r.subscriber_id WHERE r.batch_id = ?`,
    )
    .bind(last.id)
    .first<{ bounced: number | null; complained: number | null }>();
  const bounced = r?.bounced ?? 0;
  const complained = r?.complained ?? 0;
  if (complained >= 2 && complained / last.recipients >= 0.003) return `${complained} people reported the last sending as spam.`;
  if (bounced >= 5 && bounced / last.recipients >= 0.05) return `${bounced} addresses in the last sending didn't work.`;
  return null;
}

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Brevo says yes to "add these people" before the list really holds them. A
 * campaign made too early is refused, or could reach only those already in, so
 * wait until everyone is there.
 */
async function waitForList(env: Env, listId: number, expected: number) {
  for (let i = 0; i < LIST_TRIES; i++) {
    if (i) await pause(LIST_PAUSE_MS);
    const r = await brevo<{ count?: number; contacts?: unknown[] }>(env, "GET", `/contacts/lists/${listId}/contacts?limit=500`);
    if (Math.max(Number(r.count ?? 0), r.contacts?.length ?? 0) >= expected) return;
  }
  throw new BrevoError("Brevo is still filling the list for this sending. Try again in a few minutes.", 400);
}

/** Repeats a campaign call that Brevo refuses because it hasn't noticed the new list's people yet. A refusal sends nothing. */
async function onceListIsSeen<T>(call: () => Promise<T>): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await call();
    } catch (error) {
      if (i >= 5 || !(error instanceof BrevoError) || error.status !== 400 || !/no contacts associated/i.test(error.message)) throw error;
      await pause(LIST_PAUSE_MS * i);
    }
  }
}

const send: Action = async (p, env, db) => {
  const issue = await loadIssue(db, p.id);
  if (issue.tested_html_hash !== (await sha256(issue.html))) throw new Refused("Send yourself a test of this version first.");
  const listed = await getSetting(db, "brevo_list_id");
  const folderId = Number(await getSetting(db, "brevo_folder_id"));
  if (!listed || !(await getSetting(db, "brevo_webhook"))) throw new Refused("Press “Connect Brevo” first, so people who leave are recorded.");
  const unknown = await db.prepare(`SELECT 1 AS x FROM newsletter_batches b WHERE b.issue_id = ? AND ${UNSETTLED}`).bind(issue.id).first();
  if (unknown) throw new Refused("The last part may or may not have gone out. Press “Check with Brevo” first.");
  const trouble = await lastPartTrouble(db);
  if (trouble && p.despite !== true) throw new Refused(`${trouble} Sending is paused to protect kakrat.com's standing.`);

  const allowed = await leftToday(env, db);
  if (allowed === 0) throw new Refused(`Today's ${dailyMax(env)} newsletter emails are used up. Send the rest tomorrow.`);
  const waiting = await countWaiting(db, issue.id);
  const count = Math.min(allowed, waiting);
  if (count === 0) throw new Refused("Everyone confirmed has already had this one.");
  if (Number(p.expected) !== count) throw new Refused(`The number of readers has changed to ${count}. Check it and press send again.`);

  // One sending at a time, even if the button is pressed twice.
  const lock = await db
    .prepare(
      `UPDATE newsletter_issues SET sending_since = ${NOW} WHERE id = ?
       AND (sending_since IS NULL OR sending_since < strftime('%Y-%m-%dT%H:%M:%fZ','now','-5 minutes'))`,
    )
    .bind(issue.id)
    .run();
  if (!lock.meta.changes) throw new Refused("This newsletter is being sent right now.");

  let batchId = 0;
  try {
    const batch = await db.prepare(`INSERT INTO newsletter_batches (issue_id, recipients) VALUES (?, ?)`).bind(issue.id, count).run();
    batchId = Number(batch.meta.last_row_id);
    await db
      .prepare(
        `INSERT INTO newsletter_recipients (issue_id, subscriber_id, batch_id)
         SELECT ?, s.id, ? ${waitingFor} ORDER BY s.confirmed_at, s.id LIMIT ?`,
      )
      .bind(issue.id, batchId, issue.id, count)
      .run();
    const people = (
      await db
        .prepare(
          `SELECT s.id, s.email, s.synced_at FROM newsletter_recipients r JOIN newsletter_subscribers s ON s.id = r.subscriber_id
           WHERE r.batch_id = ? AND s.status = 'confirmed'`,
        )
        .bind(batchId)
        .all<{ id: number; email: string; synced_at: string | null }>()
    ).results;

    // Anyone Brevo doesn't know yet (its API was down when they confirmed, say).
    for (const s of people.filter((x) => !x.synced_at).slice(0, 8)) await syncSubscriber(env, db, s.id, s.email);

    const { id: partList } = await brevo<{ id: number }>(env, "POST", "/contacts/lists", { name: `Issue ${issue.id}, part ${batchId}`, folderId });
    const added = new Set<string>();
    const problems: string[] = [];
    for (let i = 0; i < people.length; i += ADD_CHUNK) {
      const emails = people.slice(i, i + ADD_CHUNK).map((s) => s.email);
      try {
        const r = await brevo<{ contacts?: { success?: unknown } }>(env, "POST", `/contacts/lists/${partList}/contacts/add`, { emails });
        for (const e of Array.isArray(r.contacts?.success) ? r.contacts.success : []) added.add(String(e).toLowerCase());
      } catch (error) {
        if (!(error instanceof BrevoError) || error.status !== 400) throw error;
        problems.push(error.message);
      }
    }
    if (added.size === 0) throw new BrevoError(problems[0] ?? "Brevo couldn't find any of these readers yet. Try again in a minute.", 400);
    // Those Brevo doesn't have go back in the queue and are offered to it again.
    const missing = people.filter((s) => !added.has(s.email)).map((s) => s.id);
    if (missing.length) {
      const ids = JSON.stringify(missing);
      await db.prepare(`DELETE FROM newsletter_recipients WHERE batch_id = ? AND subscriber_id IN (SELECT value FROM json_each(?))`).bind(batchId, ids).run();
      await db.prepare(`UPDATE newsletter_subscribers SET synced_at = NULL WHERE id IN (SELECT value FROM json_each(?))`).bind(ids).run();
    }

    await waitForList(env, partList, added.size);
    const { id: campaignId } = await onceListIsSeen(() => brevo<{ id: number }>(env, "POST", "/emailCampaigns", {
      name: `Kakrat issue ${issue.id}, part ${batchId}`,
      subject: issue.subject,
      previewText: issue.preview || undefined,
      sender: SENDER,
      replyTo: REPLY_TO.email,
      htmlContent: issue.html,
      recipients: { listIds: [partList] },
      // No "tag": Brevo's free plan refuses a campaign that has one.
    }));
    await db.prepare(`UPDATE newsletter_batches SET campaign_id = ?, recipients = ? WHERE id = ?`).bind(campaignId, added.size, batchId).run();

    try {
      await onceListIsSeen(() => brevo(env, "POST", `/emailCampaigns/${campaignId}/sendNow`));
    } catch (error) {
      // No clear answer: it may have gone out. Never guess, and never send again blindly.
      if (error instanceof BrevoError && (error.status === 0 || error.status >= 500)) {
        await db.prepare(`UPDATE newsletter_batches SET status = 'unknown', error = ? WHERE id = ?`).bind(error.message.slice(0, 300), batchId).run();
        throw new Refused("Brevo didn't answer clearly, so this may or may not have gone out. Press “Check with Brevo” in a few minutes.");
      }
      throw error;
    }
    await db.prepare(`UPDATE newsletter_batches SET status = 'sent' WHERE id = ?`).bind(batchId).run();
    const rest = await countWaiting(db, issue.id);
    return {
      sent: added.size,
      waiting: rest,
      message: `On its way to ${added.size} readers.${rest ? ` ${rest} still to go: press send again tomorrow.` : ""}`,
    };
  } catch (error) {
    if (batchId && !(error instanceof Refused)) await release(db, batchId, String(error));
    throw error;
  } finally {
    await db.prepare(`UPDATE newsletter_issues SET sending_since = NULL WHERE id = ?`).bind(issue.id).run();
  }
};

/** Asks Brevo what became of each part: settles "unknown" ones and returns the figures. */
const check: Action = async (p, env, db) => {
  const issue = await loadIssue(db, p.id);
  const { results } = await db
    .prepare(`SELECT b.id, b.campaign_id, b.status FROM newsletter_batches b WHERE b.issue_id = ? AND (b.status = 'sent' OR ${UNSETTLED}) ORDER BY b.id DESC LIMIT 10`)
    .bind(issue.id)
    .all<{ id: number; campaign_id: number | null; status: string }>();
  const total = { delivered: 0, hardBounces: 0, softBounces: 0, complaints: 0, unsubscriptions: 0 };
  let settled = "";
  for (const b of results) {
    if (!b.campaign_id) {
      await release(db, b.id, "Stopped before Brevo was asked to send");
      settled = "The last part did not go out. You can send it again.";
      continue;
    }
    const c = await brevo<{ status?: string; statistics?: { globalStats?: Record<string, number>; campaignStats?: Record<string, number>[] } }>(
      env, "GET", `/emailCampaigns/${b.campaign_id}?statistics=globalStats&excludeHtmlContent=true`,
    );
    if (b.status !== "sent") {
      if (["draft", "suspended"].includes(String(c.status))) {
        await release(db, b.id, "Brevo never sent it");
        settled = "The last part did not go out. You can send it again.";
        continue;
      }
      await db.prepare(`UPDATE newsletter_batches SET status = 'sent', error = NULL WHERE id = ?`).bind(b.id).run();
      settled = "The last part did go out.";
    }
    const g = c.statistics?.globalStats ?? c.statistics?.campaignStats?.[0] ?? {};
    for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += Number(g[k] ?? 0);
  }
  return { stats: total, message: settled };
};

// ---- bringing in the list that confirmed at Buttondown

/** A small CSV reader: commas or semicolons, quotes, any line ending. */
export function parseCsv(text: string): string[][] {
  const sep = (text.split("\n", 1)[0].match(/;/g)?.length ?? 0) > (text.split("\n", 1)[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { row.push(cell); cell = ""; }
    else if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; }
    else if (ch !== "\r") cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

/** Buttondown's words for someone who confirmed and is still there. Anything else is left out. */
const GOOD_TYPES = new Set(["regular", "premium", "gifted", "trialed", "active", "subscribed", "confirmed"]);

export function readImport(text: string): { people: { email: string; name: string }[]; skipped: number } {
  const rows = parseCsv(text.replace(/^\uFEFF/, ""));
  const head = (rows[0] ?? []).map((h) => h.toLowerCase().replace(/[\s-]+/g, "_"));
  let emailCol = head.findIndex((h) => ["email", "email_address"].includes(h));
  const typeCol = head.findIndex((h) => ["type", "subscriber_type", "status"].includes(h));
  const nameCol = head.findIndex((h) => ["first_name", "name"].includes(h));
  const body = emailCol >= 0 ? rows.slice(1) : rows;
  if (emailCol < 0) emailCol = 0;
  const people = new Map<string, string>();
  let skipped = 0;
  for (const r of body) {
    const e = checkEmail(r[emailCol]);
    if (!e.ok || (typeCol >= 0 && !GOOD_TYPES.has((r[typeCol] ?? "").toLowerCase()))) skipped++;
    else people.set(e.email, nameCol >= 0 ? clean(r[nameCol], 80) : "");
  }
  return { people: [...people].map(([email, name]) => ({ email, name })), skipped };
}

const importList: Action = async (p, env, db) => {
  const { people, skipped } = readImport(clean(p.csv, 500_000));
  if (people.length === 0) throw new Refused("No confirmed addresses found in that.");
  const data = JSON.stringify(people);
  const left = (
    await db
      .prepare(`SELECT COUNT(*) AS n FROM newsletter_subscribers WHERE status IN ('unsubscribed','bounced','complained') AND email IN (SELECT json_extract(value,'$.email') FROM json_each(?))`)
      .bind(data)
      .first<{ n: number }>()
  )?.n ?? 0;
  const already = (
    await db
      .prepare(`SELECT COUNT(*) AS n FROM newsletter_subscribers WHERE status = 'confirmed' AND email IN (SELECT json_extract(value,'$.email') FROM json_each(?))`)
      .bind(data)
      .first<{ n: number }>()
  )?.n ?? 0;
  const summary = { fresh: people.length - left - already, already, left, skipped };
  if (p.commit !== true) return summary;

  const listId = Number(await getSetting(db, "brevo_list_id"));
  if (!listId) throw new Refused("Press “Connect Brevo” first.");
  // People who left, bounced or complained since are never brought back this way.
  await db
    .prepare(
      `INSERT INTO newsletter_subscribers (email, first_name, page, source, status, confirmed_at)
       SELECT json_extract(value,'$.email'), NULLIF(json_extract(value,'$.name'),''), 'Buttondown', 'buttondown', 'confirmed', ${NOW}
       FROM json_each(?) WHERE true
       ON CONFLICT(email) DO UPDATE SET status = 'confirmed', source = 'buttondown', confirmed_at = excluded.confirmed_at
       WHERE newsletter_subscribers.status = 'pending'`,
    )
    .bind(data)
    .run();
  const { results } = await db
    .prepare(`SELECT id, email FROM newsletter_subscribers WHERE status = 'confirmed' AND synced_at IS NULL`)
    .all<{ id: number; email: string }>();
  if (results.length) {
    await brevo(env, "POST", "/contacts/import", {
      jsonBody: results.map((r) => ({ email: r.email })),
      listIds: [listId],
      updateExistingContacts: true,
      disableNotification: true,
    });
    await db
      .prepare(`UPDATE newsletter_subscribers SET synced_at = ${NOW} WHERE id IN (SELECT value FROM json_each(?))`)
      .bind(JSON.stringify(results.map((r) => r.id)))
      .run();
  }
  return { ...summary, message: `${summary.fresh} readers brought in.` };
};

const remove: Action = async (p, env, db) => {
  const email = clean(p.email, 250).toLowerCase();
  const r = await db
    .prepare(`UPDATE newsletter_subscribers SET status = 'unsubscribed', token = NULL, left_at = ${NOW} WHERE email = ? AND status IN ('pending','confirmed','unsubscribed')`)
    .bind(email)
    .run();
  if (!r.meta.changes) throw new Refused("That address isn't on the list.");
  if (env.BREVO_API_KEY) await brevo(env, "POST", "/contacts", { email, updateEnabled: true, emailBlacklisted: true });
  return { message: `${email} won't get any more newsletters.` };
};

const sendWaiting: Action = async (_p, env, db) => {
  const n = Math.min(20, await confirmationsLeftToday(db));
  if (n === 0) throw new Refused("Today's share of confirmation emails is used up. Try again tomorrow.");
  const { results } = await db
    .prepare(`SELECT id, email, first_name, token FROM newsletter_subscribers WHERE status = 'pending' AND confirm_sends = 0 AND token IS NOT NULL ORDER BY id LIMIT ?`)
    .bind(n)
    .all<{ id: number; email: string; first_name: string | null; token: string }>();
  let sent = 0;
  for (const s of results) if (await sendConfirmation(env, db, s)) sent++;
  return { sent, message: `${sent} confirmation email${sent === 1 ? "" : "s"} sent.` };
};

/** The whole list as CSV, so Kakrat is never tied to one service again. */
const exportList: Action = async (_p, _env, db) => {
  const { results } = await db
    .prepare(`SELECT email, first_name, status, source, page, requested_at, confirmed_at, left_at FROM newsletter_subscribers ORDER BY id`)
    .all<Record<string, string | null>>();
  const cols = ["email", "first_name", "status", "source", "page", "requested_at", "confirmed_at", "left_at"];
  // A leading ' stops a spreadsheet reading a cell as a formula.
  const cell = (v: string | null) => `"${(/^[=+\-@]/.test(v ?? "") ? `'${v}` : (v ?? "")).replace(/"/g, '""')}"`;
  return { csv: [cols.join(","), ...results.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n") };
};

const ACTIONS: Record<string, Action> = { saveKey, connect, saveIssue, deleteIssue, test, send, check, importList, remove, sendWaiting, exportList };

export async function onRequestPost({ request, env }: PagesContext): Promise<Response> {
  if (!env.COMMENTS_DB || !adminSecret(env)) return json({ ok: false, error: "The newsletter isn't configured yet." }, 503);
  // A cross-site form can't send JSON, which (with SameSite=Strict) keeps the cookie safe to rely on.
  if (!(request.headers.get("content-type") ?? "").includes("application/json")) return json({ ok: false, error: "Invalid request." }, 415);
  let p: Payload;
  try {
    p = (await request.json()) as Payload;
  } catch {
    return json({ ok: false, error: "Invalid request." }, 400);
  }
  if (p.action === "login") {
    if (typeof p.password !== "string" || !safeEqual(p.password, adminSecret(env))) return json({ ok: false, error: "Wrong password." }, 401);
    return json({ ok: true }, 200, { "set-cookie": await sessionCookie(env) });
  }
  if (p.action === "logout") return json({ ok: true }, 200, { "set-cookie": clearCookie });
  if (!(await isAdmin(request, env))) return json({ ok: false, error: "Please sign in." }, 401);

  const action = Object.hasOwn(ACTIONS, String(p.action)) ? ACTIONS[String(p.action)] : null;
  if (!action) return json({ ok: false, error: "Invalid action." }, 400);
  const db = env.COMMENTS_DB;
  await ensureTables(db);
  try {
    return json({ ok: true, ...(await action(p, await withKey(env, db), db, request)) });
  } catch (error) {
    if (error instanceof Refused) return json({ ok: false, error: error.message }, 409);
    if (error instanceof BrevoError) {
      const why =
        error.status === 401 || /ip address/i.test(error.message)
          ? "Brevo refused the key. Check that the key is still active there, and that Brevo isn't blocking unknown IP addresses for API keys (Settings, Security, Authorized IPs)."
          : error.status === 402
            ? "Brevo says today's emails are used up. Nothing was sent; try again tomorrow."
            : `Brevo: ${error.message}`;
      // Not a 502: Cloudflare swaps the body of a 502 or 504 for its own error page, and the reason would be lost.
      return json({ ok: false, error: why }, 424);
    }
    throw error;
  }
}
