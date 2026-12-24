import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { onRequestPost as signUp } from "../functions/api/newsletter/index";
import { onRequestPost as confirm } from "../functions/api/newsletter/confirm";
import { onRequestPost as webhook, webhookToken } from "../functions/api/newsletter/webhook";
import { onRequestGet as adminGet, onRequestPost as adminPost, readImport } from "../functions/api/newsletter/admin";
import { earlierArticles } from "../src/components/newsletter/NewsletterAdmin";
import { SCHEMA, checkEmail, newsletterHtml, newsletterText, validateIssue } from "../functions/api/newsletter/shared";
// node:sqlite (Node 22+) has no types in @types/node 20, so load it untyped.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as any;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fakeD1(db: any) {
  return {
    prepare(sql: string) {
      let params: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) { params = values; return stmt; },
        async all<T>() { return { results: db.prepare(sql).all(...(params as never[])) as T[] }; },
        async first<T>() { return (db.prepare(sql).get(...(params as never[])) ?? null) as T | null; },
        async run() {
          const r = db.prepare(sql).run(...(params as never[]));
          return { meta: { last_row_id: Number(r.lastInsertRowid), changes: Number(r.changes) } };
        },
      };
      return stmt;
    },
  };
}

type Call = { method: string; path: string; body: Record<string, never> & Record<string, unknown> };

/** A stand-in for Brevo: records every call and answers like the real API. No test here touches the network. */
function fakeBrevo() {
  const calls: Call[] = [];
  const known = new Set<string>();
  const overrides: Record<string, () => Response> = {};
  const lists = new Map<string, string[]>();
  let nextId = 100;
  const reply = (data: unknown, status = 200) => new Response(status === 204 ? null : JSON.stringify(data), { status });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const u = new URL(url);
    if (u.origin !== "https://api.brevo.com") throw new Error(`unexpected request to ${u.origin}`);
    const path = u.pathname.replace("/v3", "");
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(String(init.body)) : {};
    calls.push({ method, path, body });
    const key = `${method} ${path.replace(/\/\d+/g, "/N")}`;
    if (overrides[key]) return overrides[key]();
    if (key === "GET /account") return reply({ plan: [{ type: "free", credits: 300 }] });
    if (key === "GET /contacts/folders") return reply({ folders: [] });
    if (key === "GET /contacts/folders/N/lists") return reply({ lists: [] });
    if (key === "GET /webhooks") return reply({ code: "document_not_found", message: "none" }, 404);
    if (key === "POST /contacts") { known.add(body.email); return reply({ id: nextId++ }, 201); }
    if (key === "POST /contacts/import") { for (const c of body.jsonBody) known.add(c.email); return reply({ processId: 1 }, 202); }
    if (key === "POST /contacts/lists/N/contacts/add") {
      const success = body.emails.filter((e: string) => known.has(e));
      lists.set(path.split("/")[3], [...(lists.get(path.split("/")[3]) ?? []), ...success]);
      return reply({ contacts: { success, failure: body.emails.filter((e: string) => !known.has(e)) } }, 201);
    }
    if (key === "GET /contacts/lists/N/contacts") {
      const people = lists.get(path.split("/")[3]) ?? [];
      return reply({ contacts: people.map((email) => ({ email })), count: people.length });
    }
    if (key === "POST /emailCampaigns/N/sendNow") return reply(null, 204);
    if (key === "GET /emailCampaigns/N") return reply({ status: "sent", statistics: { globalStats: { delivered: 2, unsubscriptions: 1 } } });
    return reply({ id: nextId++, messageId: "x" }, 201);
  });
  return { calls, known, overrides, of: (method: string, path: RegExp) => calls.filter((c) => c.method === method && path.test(c.path)) };
}

const article = {
  slug: "the-unread-diary", title: "The Unread Diary", description: "A diary, unread.", topic: "Culture & Ideas",
  author: "Sneha", image: "/images/generated/2026/the-unread-diary/cover/fallback.jpg", imageAlt: "A diary",
};
const issue = { subject: "New on Kakrat: a diary", preview: "One new piece", intro: "Hello,\n\nOne new piece went up.", articles: [article] };

function setup(extra: Record<string, string> = {}) {
  const sqlite = new DatabaseSync(":memory:");
  const env = { COMMENTS_DB: fakeD1(sqlite), PUBLISH_SECRET: "s3cret", BREVO_API_KEY: "key", ...extra };
  const req = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    new Request(`https://kakrat.com${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
  let ip = 0;
  const join = (email: string, fields: Record<string, unknown> = {}, from = `10.0.0.${ip++}`) =>
    signUp({ request: req("/api/newsletter", { email, ...fields }, { "cf-connecting-ip": from }), env });
  const row = (email: string) => sqlite.prepare("SELECT * FROM newsletter_subscribers WHERE email = ?").get(email);
  const press = async (email: string) => confirm({ request: req("/api/newsletter/confirm", { token: row(email).token }), env });
  const admin = async (action: string, body: Record<string, unknown> = {}, headers: Record<string, string> = { authorization: "Bearer s3cret" }) => {
    const res = await adminPost({ request: req("/api/newsletter/admin", { action, ...body }, headers), env });
    return { status: res.status, headers: res.headers, ...((await res.json()) as Record<string, never>) } as { status: number; headers: Headers } & Record<string, never>;
  };
  const overview = async () =>
    (await (await adminGet({ request: new Request("https://kakrat.com/api/newsletter/admin", { headers: { authorization: "Bearer s3cret" } }), env })).json()) as Record<string, never> & {
      counts: Record<string, number>; leftToday: number; issues: { id: number; waiting: number; sent_to: number; unknown: number; tested: boolean }[];
    };
  const hook = async (body: unknown, token?: string) =>
    webhook({ request: req("/api/newsletter/webhook", body, { authorization: `Bearer ${token ?? (await webhookToken(env))}` }), env });
  const confirmed = async (...emails: string[]) => { for (const e of emails) { await join(e); await press(e); } };
  const draft = async () => {
    const { id } = await admin("saveIssue", issue);
    await admin("test", { id, to: "editor@example.org" });
    return id as unknown as number;
  };
  return { sqlite, env, req, join, row, press, admin, overview, hook, confirmed, draft };
}

let brevo: ReturnType<typeof fakeBrevo>;
beforeEach(() => { brevo = fakeBrevo(); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("newsletter sign-up", () => {
  it("emails a link and adds nobody to Brevo until it is pressed", async () => {
    const { admin, join, row, press } = setup();
    await admin("connect");
    expect((await join("Asha@Example.org", { first_name: "Asha", page: "/about" })).status).toBe(200);
    expect(row("asha@example.org")).toMatchObject({ status: "pending", first_name: "Asha", page: "/about", confirm_sends: 1 });
    const mail = brevo.of("POST", /^\/smtp\/email$/);
    expect(mail).toHaveLength(1);
    expect(JSON.stringify(mail[0].body)).toContain(`/newsletter/confirm?token=${row("asha@example.org").token}`);
    expect(brevo.of("POST", /^\/contacts$/)).toHaveLength(0);

    expect((await press("asha@example.org")).status).toBe(200);
    expect(row("asha@example.org").status).toBe("confirmed");
    // Only the address goes to Brevo: no name, no page.
    const contact = brevo.of("POST", /^\/contacts$/)[0].body;
    expect(Object.keys(contact).sort()).toEqual(["email", "emailBlacklisted", "listIds", "updateEnabled"]);
    expect((await press("asha@example.org")).status).toBe(200); // pressing twice is fine
  });

  it("answers the same for a known address and doesn't email it again", async () => {
    const { join, confirmed } = setup();
    await confirmed("asha@example.org");
    const before = brevo.calls.length;
    const known = await join("asha@example.org");
    const fresh = await join("new@example.org");
    expect(await known.json()).toEqual(await fresh.json());
    expect(brevo.of("POST", /^\/smtp\/email$/).slice(1)).toHaveLength(1);
    expect(brevo.calls.length).toBe(before + 1);
  });

  it("can't be used to flood someone's inbox", async () => {
    const { join } = setup();
    for (let i = 0; i < 5; i++) await join("victim@example.org");
    expect(brevo.of("POST", /^\/smtp\/email$/)).toHaveLength(1);
    for (let i = 0; i < 10; i++) await join(`a${i}@example.org`, {}, "9.9.9.9");
    expect((await join("a11@example.org", {}, "9.9.9.9")).status).toBe(429);
  });

  it("catches mistyped addresses, bots and bad links", async () => {
    expect(checkEmail("asha@gmil.com")).toMatchObject({ ok: false, suggestion: "asha@gmail.com" });
    expect(checkEmail("asha@123gmail.com")).toMatchObject({ ok: false, suggestion: "asha123@gmail.com" });
    expect(checkEmail("a@b.con")).toMatchObject({ ok: false, suggestion: "a@b.com" });
    for (const bad of ["", "a@b", "a b@c.com", "a@b..com", "<a@b.com>", "a.@b.com", 5]) expect(checkEmail(bad).ok).toBe(false);
    expect(checkEmail("first.last+tag@mail.example.co.in").ok).toBe(true);
    const { join, row, env, req } = setup();
    expect((await join("bot@example.org", { website: "x" })).status).toBe(200);
    await join("real@example.org");
    expect(row("bot@example.org")).toBeUndefined();
    for (const token of ["", "zz", "0".repeat(48)])
      expect((await confirm({ request: req("/api/newsletter/confirm", { token }), env })).status).toBe(404);
  });

  it("works as a plain form without JavaScript", async () => {
    const { env, row } = setup();
    const res = await signUp({
      request: new Request("https://kakrat.com/api/newsletter", { method: "POST", body: new URLSearchParams({ email: "nojs@example.org" }) }),
      env,
    });
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/newsletter/check-inbox");
    expect(row("nojs@example.org").status).toBe("pending");
  });

  it("keeps sign-ups that arrive before the Brevo key, and emails them later", async () => {
    const { env, join, row, admin } = setup();
    delete (env as Partial<typeof env>).BREVO_API_KEY;
    expect((await join("early@example.org")).status).toBe(200);
    expect(row("early@example.org").confirm_sends).toBe(0);
    expect(brevo.calls).toHaveLength(0);
    env.BREVO_API_KEY = "key";
    expect((await admin("sendWaiting")).sent).toBe(1);
    expect(row("early@example.org").confirm_sends).toBe(1);
  });
});

describe("the key box", () => {
  const KEY = `xkeysib-${"ab12".repeat(16)}-AbCdEfGh12345678`;

  it("checks the key with Brevo, stores it encrypted and uses it everywhere", async () => {
    const { env, admin, overview, sqlite, join, press, row, req } = setup();
    delete (env as Partial<typeof env>).BREVO_API_KEY;
    await join("early@example.org");
    expect(await overview()).toMatchObject({ keySet: false, keyEditable: true });

    const saved = await admin("saveKey", { key: ` ${KEY}\n` });
    expect(saved.ok).toBe(true);
    const seen = await overview();
    expect(seen.keySet).toBe(true);
    // Neither the replies nor anything in the database gives it away.
    const stored = sqlite.prepare("SELECT value FROM newsletter_settings WHERE key = 'brevo_key'").get().value;
    for (const text of [JSON.stringify(saved), JSON.stringify(seen), stored]) expect(text).not.toContain("xkeysib");
    expect(stored).not.toContain(Buffer.from("xkeysib").toString("hex"));

    await admin("connect");
    expect((await admin("sendWaiting")).sent).toBe(1);
    await press("early@example.org");
    expect(row("early@example.org").synced_at).toBeTruthy();
    // Brevo's notices are checked against the stored key too.
    const notice = (token: string) =>
      webhook({ request: req("/api/newsletter/webhook", { event: "unsubscribe", email: "early@example.org" }, { authorization: `Bearer ${token}` }), env });
    expect((await notice("wrong")).status).toBe(401);
    expect((await notice(await webhookToken({ BREVO_API_KEY: KEY }))).status).toBe(200);
    expect(row("early@example.org").status).toBe("unsubscribed");
  });

  it("refuses the wrong kind of key, and one Brevo doesn't accept", async () => {
    const { env, admin, overview } = setup();
    delete (env as Partial<typeof env>).BREVO_API_KEY;
    expect((await admin("saveKey", { key: "xsmtpsib-abc" })).error).toMatch(/SMTP key/);
    for (const key of ["", "hello", `${KEY}é`, 5]) expect((await admin("saveKey", { key })).error).toMatch(/doesn't look like/);
    expect(brevo.calls).toHaveLength(0);
    brevo.overrides["GET /account"] = () => new Response(JSON.stringify({ message: "Key not found" }), { status: 401 });
    expect((await admin("saveKey", { key: KEY })).error).toMatch(/refused the key/);
    expect((await overview()).keySet).toBe(false);
  });

  it("can't be read without the admin password, and a new key needs connecting again", async () => {
    const { env, admin, overview, req } = setup();
    delete (env as Partial<typeof env>).BREVO_API_KEY;
    await admin("saveKey", { key: KEY });
    await admin("connect");
    expect((await overview()).webhook).toBe(true);
    await admin("saveKey", { key: KEY.replace("ab12", "cd34") });
    expect((await overview()).webhook).toBe(false);
    env.PUBLISH_SECRET = "another";
    const res = await adminGet({ request: req("/api/newsletter/admin", undefined, { authorization: "Bearer another" }), env });
    expect(await res.json()).toMatchObject({ ok: true, keySet: false });
  });
});

describe("leaving", () => {
  it("records who left, bounced or complained, and only believes Brevo", async () => {
    const { confirmed, hook, row } = setup();
    await confirmed("a@example.org", "b@example.org", "c@example.org", "d@example.org");
    expect((await hook({ event: "unsubscribe", email: "a@example.org" }, "wrong")).status).toBe(401);
    expect(row("a@example.org").status).toBe("confirmed");
    const ts_event = Math.floor(Date.now() / 1000) + 5;
    await hook([{ event: "unsubscribe", email: "a@example.org", ts_event }, { event: "spam", email: "b@example.org", ts_event }]);
    await hook({ event: "hard_bounce", email: "c@example.org", ts_event });
    for (let i = 0; i < 4; i++) await hook({ event: "soft_bounce", email: "d@example.org", ts_event });
    expect(["a", "b", "c", "d"].map((x) => row(`${x}@example.org`).status)).toEqual(["unsubscribed", "complained", "bounced", "bounced"]);
  });

  it("lets someone come back only by confirming again, and ignores late notices", async () => {
    const { confirmed, hook, row, join, press, env, req } = setup();
    await confirmed("a@example.org");
    const oldToken = row("a@example.org").token;
    await hook({ event: "unsubscribe", email: "a@example.org", ts_event: Math.floor(Date.now() / 1000) + 5 });
    // The old confirmation link is dead, so a stray press can't re-subscribe them.
    expect((await confirm({ request: req("/", { token: oldToken }), env })).status).toBe(404);
    // confirm_sent_at is recent, so move it back to let a new link go out.
    env.COMMENTS_DB.prepare("UPDATE newsletter_subscribers SET confirm_sent_at = '2026-01-01T00:00:00.000Z'").run();
    await join("a@example.org");
    expect(row("a@example.org").status).toBe("unsubscribed");
    await press("a@example.org");
    expect(row("a@example.org").status).toBe("confirmed");
    await hook({ event: "unsubscribe", email: "a@example.org", ts_event: 1_700_000_000 });
    expect(row("a@example.org").status).toBe("confirmed");
  });
});

describe("sending", () => {
  it("needs a connection, a test of this version and the right number", async () => {
    const { admin, confirmed, sqlite } = setup();
    const { id } = await admin("saveIssue", issue);
    expect((await admin("send", { id, expected: 0 })).error).toMatch(/test/);
    await admin("test", { id, to: "editor@example.org" });
    expect((await admin("send", { id, expected: 0 })).error).toMatch(/Connect Brevo/);
    await admin("connect");
    await confirmed("a@example.org", "b@example.org");
    expect((await admin("send", { id, expected: 9 })).error).toMatch(/changed to 2/);
    // Changing a word means testing again.
    await admin("saveIssue", { ...issue, id, intro: "Changed" });
    expect((await admin("send", { id, expected: 2 })).error).toMatch(/test/);
    expect(brevo.of("POST", /^\/emailCampaigns/)).toHaveLength(0);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM newsletter_recipients").get().n).toBe(0);
  });

  it("goes as a campaign to confirmed readers only, once each", async () => {
    const { admin, confirmed, join, hook, draft, overview } = setup();
    await admin("connect");
    await confirmed("a@example.org", "b@example.org", "gone@example.org");
    await join("pending@example.org");
    await hook({ event: "unsubscribe", email: "gone@example.org", ts_event: Math.floor(Date.now() / 1000) + 5 });
    const id = await draft();
    const sent = await admin("send", { id, expected: 2 });
    expect(sent).toMatchObject({ ok: true, sent: 2, waiting: 0 });
    expect(brevo.of("POST", /\/contacts\/add$/)[0].body.emails).toEqual(["a@example.org", "b@example.org"]);
    const campaign = brevo.of("POST", /^\/emailCampaigns$/)[0].body;
    expect(campaign).not.toHaveProperty("tag"); // refused on Brevo's free plan
    expect(campaign.htmlContent).toContain('href="{{ unsubscribe }}"');
    expect(campaign.sender).toEqual({ name: "Kakrat", email: "hello@news.kakrat.com" });
    expect(campaign.replyTo).toBe("mail@kakrat.com");
    // Confirmations and tests too: nothing here may use the main address as sender.
    for (const c of brevo.of("POST", /^\/smtp\/email$/)) {
      expect(c.body).toMatchObject({ sender: { email: "hello@news.kakrat.com" }, replyTo: { email: "mail@kakrat.com" } });
    }
    expect(brevo.of("POST", /sendNow$/)).toHaveLength(1);
    // Never through the transactional API, which Brevo forbids for newsletters.
    expect(brevo.of("POST", /^\/smtp\/email$/).filter((c) => /diary/.test(String(c.body.subject)) && !String(c.body.subject).startsWith("[Test]"))).toHaveLength(0);

    expect((await admin("send", { id, expected: 0 })).error).toMatch(/already had/);
    // Someone who confirms later can still get it, alone.
    await confirmed("late@example.org");
    expect((await admin("send", { id, expected: 1 })).sent).toBe(1);
    expect(brevo.of("POST", /\/contacts\/add$/)[1].body.emails).toEqual(["late@example.org"]);
    expect((await overview()).issues[0]).toMatchObject({ sent_to: 3, waiting: 0 });
    expect((await admin("saveIssue", { ...issue, id })).error).toMatch(/already gone out/);
  });

  it("splits a long list over days, oldest readers first", async () => {
    const { admin, confirmed, draft, overview, sqlite } = setup({ NEWSLETTER_DAILY_MAX: "2" });
    await admin("connect");
    await confirmed("a@example.org", "b@example.org", "c@example.org");
    const id = await draft();
    expect(await admin("send", { id, expected: 2 })).toMatchObject({ sent: 2, waiting: 1 });
    expect((await admin("send", { id, expected: 1 })).error).toMatch(/used up/);
    sqlite.exec("UPDATE newsletter_batches SET created_at = '2026-01-01T00:00:00.000Z'");
    expect((await overview()).leftToday).toBe(2);
    expect(await admin("send", { id, expected: 1 })).toMatchObject({ sent: 1, waiting: 0 });
    expect(brevo.of("POST", /\/contacts\/add$/).flatMap((c) => c.body.emails)).toEqual(["a@example.org", "b@example.org", "c@example.org"]);
  });

  it("puts people back when Brevo refuses, and never guesses when it doesn't answer", async () => {
    const { admin, confirmed, draft, overview } = setup();
    await admin("connect");
    await confirmed("a@example.org", "b@example.org");
    const id = await draft();
    const refuse = (status: number) => () => new Response(JSON.stringify({ message: "no" }), { status });
    brevo.overrides["POST /emailCampaigns/N/sendNow"] = refuse(402);
    expect((await admin("send", { id, expected: 2 })).error).toMatch(/Nothing was sent/);
    expect((await overview()).issues[0]).toMatchObject({ waiting: 2, sent_to: 0 });

    brevo.overrides["POST /emailCampaigns/N/sendNow"] = () => { throw new Error("socket hang up"); };
    expect((await admin("send", { id, expected: 2 })).error).toMatch(/may or may not/);
    expect((await overview()).issues[0]).toMatchObject({ waiting: 0, unknown: 1 });
    expect((await admin("send", { id, expected: 0 })).error).toMatch(/Check with Brevo/);
    // Brevo says it was never sent: back in the queue.
    brevo.overrides["GET /emailCampaigns/N"] = () => new Response(JSON.stringify({ status: "draft" }));
    expect((await admin("check", { id })).message).toMatch(/did not go out/);
    delete brevo.overrides["POST /emailCampaigns/N/sendNow"];
    delete brevo.overrides["GET /emailCampaigns/N"];
    expect((await admin("send", { id, expected: 2 })).sent).toBe(2);
    expect((await admin("check", { id })).stats).toMatchObject({ delivered: 2, unsubscriptions: 1 });
  });

  it("re-offers readers Brevo doesn't have yet instead of dropping them", async () => {
    const { admin, confirmed, draft, overview } = setup();
    await admin("connect");
    await confirmed("a@example.org", "b@example.org");
    brevo.known.delete("b@example.org");
    const id = await draft();
    expect(await admin("send", { id, expected: 2 })).toMatchObject({ sent: 1, waiting: 1 });
    expect((await overview()).issues[0].waiting).toBe(1);
    expect(await admin("send", { id, expected: 1 })).toMatchObject({ sent: 1, waiting: 0 });
  });

  // Pauses run at once here, so only their number counts.
  const noPauses = () => vi.spyOn(globalThis, "setTimeout").mockImplementation(((f: () => void) => { queueMicrotask(f); return 0; }) as never);
  const tooEarly = () => new Response(JSON.stringify({ message: "There are no contacts associated with the given recipients info" }), { status: 400 });

  it("waits until Brevo has filled the list, so nobody is left out", async () => {
    const { admin, confirmed, draft } = setup();
    await admin("connect");
    await confirmed("a@example.org", "b@example.org");
    const id = await draft();
    noPauses();
    const counts = [0, 1, 2];
    brevo.overrides["GET /contacts/lists/N/contacts"] = () => {
      expect(brevo.of("POST", /^\/emailCampaigns/)).toHaveLength(0);
      return new Response(JSON.stringify({ count: counts.shift() }));
    };
    let refusals = 2;
    brevo.overrides["POST /emailCampaigns"] = () => (refusals-- > 0 ? tooEarly() : new Response(JSON.stringify({ id: 7 }), { status: 201 }));
    expect(await admin("send", { id, expected: 2 })).toMatchObject({ ok: true, sent: 2, waiting: 0 });
    expect(counts).toEqual([]);
    expect(brevo.of("POST", /^\/emailCampaigns$/)).toHaveLength(3);
    expect(brevo.of("POST", /sendNow$/)).toHaveLength(1);
  });

  it("sends nothing and keeps everyone waiting when the list never fills", async () => {
    const { admin, confirmed, draft, overview } = setup();
    await admin("connect");
    await confirmed("a@example.org", "b@example.org");
    const id = await draft();
    noPauses();
    brevo.overrides["GET /contacts/lists/N/contacts"] = () => new Response(JSON.stringify({ count: 1 }));
    expect((await admin("send", { id, expected: 2 })).error).toMatch(/still filling/);
    expect(brevo.of("POST", /^\/emailCampaigns/)).toHaveLength(0);
    expect((await overview()).issues[0]).toMatchObject({ waiting: 2, sent_to: 0, unknown: 0 });

    delete brevo.overrides["GET /contacts/lists/N/contacts"];
    brevo.overrides["POST /emailCampaigns/N/sendNow"] = tooEarly;
    expect((await admin("send", { id, expected: 2 })).error).toMatch(/no contacts/);
    expect((await overview()).issues[0]).toMatchObject({ waiting: 2, sent_to: 0, unknown: 0 });
  });

  it("pauses after a part that drew spam reports", async () => {
    const { admin, confirmed, draft, hook } = setup();
    await admin("connect");
    await confirmed("a@example.org", "b@example.org", "c@example.org");
    await admin("send", { id: await draft(), expected: 3 });
    const ts_event = Math.floor(Date.now() / 1000) + 5;
    await hook([{ event: "spam", email: "a@example.org", ts_event }, { event: "spam", email: "b@example.org", ts_event }]);
    const next = await draft();
    expect((await admin("send", { id: next, expected: 1 })).error).toMatch(/reported/);
    expect((await admin("send", { id: next, expected: 1, despite: true })).sent).toBe(1);
  });
});

describe("the admin page's API", () => {
  it("asks for the password once, then trusts a signed cookie", async () => {
    const { admin, env } = setup();
    expect((await admin("connect", {}, {})).status).toBe(401);
    expect((await admin("login", { password: "nope" }, {})).status).toBe(401);
    const cookie = (await admin("login", { password: "s3cret" }, {})).headers.get("set-cookie")!;
    expect(cookie).toMatch(/HttpOnly; Secure; SameSite=Strict/);
    const pair = cookie.split(";")[0];
    expect((await admin("connect", {}, { cookie: pair })).status).toBe(200);
    expect((await admin("connect", {}, { cookie: pair.replace(/.$/, (c) => (c === "0" ? "1" : "0")) })).status).toBe(401);
    expect((await admin("connect", {}, { cookie: pair.replace(/=\d/, "=9") })).status).toBe(401);
    env.PUBLISH_SECRET = "changed";
    expect((await admin("connect", {}, { cookie: pair })).status).toBe(401);
  });

  it("registers the notices only from the live site", async () => {
    const { admin, env, overview } = setup();
    const res = await adminPost({
      request: new Request("https://abc.kakrat.pages.dev/api/newsletter/admin", {
        method: "POST", headers: { "content-type": "application/json", authorization: "Bearer s3cret" }, body: JSON.stringify({ action: "connect" }),
      }),
      env,
    });
    expect(res.status).toBe(200);
    expect(brevo.of("POST", /^\/webhooks$/)).toHaveLength(0);
    await admin("connect");
    const hooks = brevo.of("POST", /^\/webhooks$/).map((c) => c.body);
    expect(hooks.map((h) => h.type)).toEqual(["marketing", "transactional"]);
    expect(hooks[0].auth).toEqual({ type: "bearer", token: await webhookToken(env) });
    expect((await overview()).webhook).toBe(true);
  });

  it("takes Brevo's 400 for no webhooks as no notices yet, and passes on any other reason from Brevo", async () => {
    const { admin, overview } = setup();
    const refuse = (message: string) => () => new Response(JSON.stringify({ code: "invalid_parameter", message }), { status: 400 });
    brevo.overrides["GET /webhooks"] = refuse("Webhook record does not exist");
    brevo.overrides["POST /webhooks"] = refuse("Invalid URL");
    const res = await admin("connect");
    expect(res.status).toBe(424); // a 502 would reach the page as Cloudflare's own error, without the reason
    expect(res.error).toBe("Brevo: Invalid URL");
    delete brevo.overrides["POST /webhooks"];
    expect((await admin("connect")).status).toBe(200);
    expect((await overview()).webhook).toBe(true);
  });

  it("brings in a Buttondown export without reviving anyone who left", async () => {
    const { admin, confirmed, hook, join, row, sqlite } = setup();
    await admin("connect");
    await confirmed("left@example.org", "here@example.org");
    await join("waiting@example.org");
    await hook({ event: "unsubscribe", email: "left@example.org", ts_event: Math.floor(Date.now() / 1000) + 5 });
    const csv = 'Email Address,Type,First Name\r\nleft@example.org,regular,L\r\nhere@example.org,regular,H\r\nwaiting@example.org,regular,W\r\n"new@example.org",regular,"O""Neil, A"\r\nnever@example.org,unactivated,N\r\nx@gmil.com,regular,X\r\n';
    expect(await admin("importList", { csv })).toMatchObject({ fresh: 2, already: 1, left: 1, skipped: 2 });
    expect(row("new@example.org")).toBeUndefined(); // looking changes nothing
    expect(brevo.of("POST", /import$/)).toHaveLength(0);
    await admin("importList", { csv, commit: true });
    expect(row("new@example.org")).toMatchObject({ status: "confirmed", first_name: 'O"Neil, A', source: "buttondown" });
    expect(row("left@example.org").status).toBe("unsubscribed");
    expect(row("waiting@example.org").status).toBe("confirmed");
    expect(row("never@example.org")).toBeUndefined();
    expect(brevo.of("POST", /import$/)[0].body.jsonBody).toEqual([{ email: "waiting@example.org" }, { email: "new@example.org" }]);
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM newsletter_subscribers").get().n).toBe(4);
    expect(readImport("a@example.org\nb@example.org").people).toHaveLength(2);
    expect((await admin("exportList")).csv).toContain('"left@example.org","","unsubscribed"');
  });

  it("removes an address on request and blocks it at Brevo too", async () => {
    const { admin, confirmed, row } = setup();
    await confirmed("a@example.org");
    expect((await admin("remove", { email: "A@example.org" })).ok).toBe(true);
    expect(row("a@example.org").status).toBe("unsubscribed");
    expect(brevo.of("POST", /^\/contacts$/).at(-1)!.body).toMatchObject({ email: "a@example.org", emailBlacklisted: true });
    expect((await admin("remove", { email: "nobody@example.org" })).status).toBe(409);
  });
});

describe("the email itself", () => {
  it("escapes what editors type, including Brevo's own placeholders", () => {
    const v = validateIssue({ ...issue, intro: "Hi {{ contact.EMAIL }} <script>x</script>", articles: [{ ...article, title: "A <b>bold</b> & brave title" }] });
    if (!v.ok) throw new Error(v.error);
    const html = newsletterHtml(v.content);
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<b>bold");
    expect(html.match(/\{\{/g)).toHaveLength(1);
    expect(html).toContain('<a href="{{ unsubscribe }}"');
    expect(html).toContain("https://kakrat.com/articles/the-unread-diary?utm_source=kakrat&amp;utm_medium=email");
  });

  it("shows the crow and up to two past articles, above the unsubscribe line", () => {
    const old = (slug: string) => ({ slug, title: `Title ${slug}`, topic: "Culture & Ideas" });
    const v = validateIssue({ ...issue, past: [{ ...old("the-unread-diary") }, old("one"), old("one"), old("two"), old("three")] });
    if (!v.ok) throw new Error(v.error);
    expect(v.content.past.map((a) => a.slug)).toEqual(["one", "two"]); // not the featured one, not twice, not three
    const html = newsletterHtml(v.content);
    expect(html).toContain('src="https://kakrat.com/brand/kakrat-mark-132.png" alt=""');
    expect(existsSync("public/brand/kakrat-mark-132.png")).toBe(true);
    const at = ["The Unread Diary</a>", "Earlier on Kakrat", "/articles/one?", "/articles/two?", "{{ unsubscribe }}"].map((s) => html.indexOf(s));
    expect(at.every((n, i) => n > (at[i - 1] ?? 0))).toBe(true);

    const none = validateIssue(issue);
    expect(none.ok && newsletterHtml(none.content)).not.toContain("Earlier on Kakrat");
    expect(validateIssue({ ...issue, past: [{ ...old("x"), slug: "https://evil.example" }] }).ok).toBe(false);
  });

  it("reads like a letter: words in order, the crow as the only picture, and few links", () => {
    const past = ["one", "two"].map((slug) => ({ slug, title: `Title ${slug}`, topic: "" }));
    const v = validateIssue({ ...issue, intro: "First words.\n\nMore words.", closing: "Do write {{ back }}.", past });
    if (!v.ok) throw new Error(v.error);
    const html = newsletterHtml(v.content);
    const order = ["Hello,", "First words.", "More words.", "/articles/the-unread-diary?", "Do write", "The Kakratians", "Earlier on Kakrat", "Unsubscribe"];
    for (const text of [html, newsletterText(v.content).replace(/$/, "Unsubscribe")]) {
      const at = order.map((x) => text.indexOf(x));
      expect(at.every((n, i) => n > (at[i - 1] ?? -1))).toBe(true);
    }
    expect(html.match(/<img /g)).toHaveLength(1);
    expect(html.match(/<a /g)).toHaveLength(4); // the article, two past ones, unsubscribe
    expect(html).not.toContain("display:none");
    expect(html).not.toMatch(/min read/);
    expect(html.match(/\{\{/g)).toHaveLength(1);
    // Issues saved before there was a closing line still work.
    expect(newsletterHtml({ ...v.content, closing: undefined })).toContain("The Kakratians");
  });

  it("picks the two pieces before the featured one by itself", () => {
    const list = ["d", "c", "b", "a"].map((slug) => ({ ...article, slug }));
    expect(earlierArticles(list, ["d"])).toEqual(["c", "b"]);
    expect(earlierArticles(list, ["d", "c"])).toEqual(["b", "a"]);
    expect(earlierArticles(list, ["b"])).toEqual(["a"]);
    expect(earlierArticles(list, [])).toEqual([]);
  });

  it("refuses links and pictures from anywhere else", () => {
    expect(validateIssue({ ...issue, articles: [{ ...article, slug: "../evil" }] }).ok).toBe(false);
    const v = validateIssue({ ...issue, articles: [{ ...article, image: "https://evil.example/x.jpg" }] });
    expect(v.ok && v.content.articles[0].image).toBe("");
    expect(validateIssue({ ...issue, articles: [] }).ok).toBe(false);
    expect(validateIssue({ ...issue, subject: "" }).ok).toBe(false);
  });
});

it("keeps migrations/newsletter in step with the tables the code makes", () => {
  const sql = readFileSync("migrations/newsletter/0001_init.sql", "utf8");
  for (const statement of SCHEMA) expect(sql).toContain(statement);
});
