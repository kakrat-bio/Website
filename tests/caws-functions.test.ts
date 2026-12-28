import { createRequire } from "node:module";
import { afterEach, describe, expect, it, vi } from "vitest";

import { onRequestGet, onRequestPost, validateCaw } from "../functions/api/caws/index";
import { onRequestGet as adminGet, onRequestPost as adminPost } from "../functions/api/caws/admin";
import { sessionCookie } from "../functions/api/caws/session";
import { onRequestGet as photoGet } from "../functions/api/caws/photo";
import { onRequestGet as cardGet } from "../functions/api/caws/card";
import { metaFor, shareDescription } from "../functions/rookery/caw";
import { ROOKERY } from "../src/lib/contributors/rules";
// node:sqlite (Node 22+) has no types in @types/node 20, so load it untyped.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as any;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function fakeD1(db: any) {
  return {
    prepare(sql: string) {
      let params: unknown[] = [];
      const stmt = {
        bind(...values: unknown[]) {
          params = values;
          return stmt;
        },
        async all<T>() {
          return { results: db.prepare(sql).all(...(params as never[])) as T[] };
        },
        async first<T>() {
          return (db.prepare(sql).get(...(params as never[])) ?? null) as T | null;
        },
        async run() {
          const r = db.prepare(sql).run(...(params as never[]));
          return { meta: { last_row_id: Number(r.lastInsertRowid), changes: Number(r.changes) } };
        },
      };
      return stmt;
    },
  };
}

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
// A 1x1 JPEG.
const TINY_JPEG =
  "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=";

function validCaw(overrides: Record<string, unknown> = {}) {
  return {
    name: "Asha Rao",
    email: "asha@example.org",
    about: "BA Psychology, 2nd year, Pune",
    body: words(40),
    profileUrl: "https://www.linkedin.com/in/asha",
    photo: TINY_JPEG,
    declarations: ["own-words", "age18", "publish-consent", "unpaid"],
    ...overrides,
  };
}

function setup() {
  const env = { COMMENTS_DB: fakeD1(new DatabaseSync(":memory:")), PUBLISH_SECRET: "s3cret" };
  const post = (body: unknown, ip = "1.2.3.4") =>
    onRequestPost({
      request: new Request("https://kakrat.com/api/caws", {
        method: "POST",
        headers: { "content-type": "application/json", "cf-connecting-ip": ip },
        body: JSON.stringify(body),
      }),
      env,
    });
  const admin = (method: "GET" | "POST", query = "", body?: unknown, secret = "s3cret") => {
    const request = new Request(`https://kakrat.com/api/caws/admin${query}`, {
      method,
      headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    return method === "GET" ? adminGet({ request, env }) : adminPost({ request, env });
  };
  const wall = async () =>
    ((await (await onRequestGet({ request: new Request("https://kakrat.com/api/caws"), env })).json()) as { caws: Record<string, unknown>[] }).caws;
  return { env, post, admin, wall };
}

describe("The Rookery (caws)", () => {
  it("keeps the server's word limits in step with the rule book", () => {
    expect(validateCaw(validCaw({ body: words(ROOKERY.words.min) })).ok).toBe(true);
    expect(validateCaw(validCaw({ body: words(ROOKERY.words.max) })).ok).toBe(true);
    expect(validateCaw(validCaw({ body: words(ROOKERY.words.min - 1) })).ok).toBe(false);
    expect(validateCaw(validCaw({ body: words(ROOKERY.words.max + 1) })).ok).toBe(false);
  });

  it("refuses non-https links, odd photos and missing consent", () => {
    expect(validateCaw(validCaw({ profileUrl: "javascript:alert(1)" })).ok).toBe(false);
    expect(validateCaw(validCaw({ profileUrl: "http://example.com" })).ok).toBe(false);
    expect(validateCaw(validCaw({ photo: "data:image/svg+xml;base64,PHN2Zz4=" })).ok).toBe(false);
    expect(validateCaw(validCaw({ declarations: ["own-words"] })).ok).toBe(false);
    expect(validateCaw(validCaw({ profileUrl: "", photo: "" })).ok).toBe(true);
  });

  it("shows nothing until approved, then shows it without the email", async () => {
    const { post, admin, wall } = setup();
    expect((await post(validCaw())).status).toBe(200);
    expect(await wall()).toEqual([]);

    const pending = (await (await admin("GET", "?status=pending")).json()) as { caws: { id: number }[] };
    expect(pending.caws).toHaveLength(1);
    const id = pending.caws[0].id;
    expect((await admin("POST", "", { id, action: "approve" })).status).toBe(200);

    const shown = await wall();
    expect(shown).toHaveLength(1);
    expect(shown[0].name).toBe("Asha Rao");
    expect(shown[0]).not.toHaveProperty("email");
    expect(shown[0]).not.toHaveProperty("photo");
    expect(shown[0].has_photo).toBe(1);
  });

  it("serves a photo only for an approved caw", async () => {
    const { env, post, admin } = setup();
    await post(validCaw());
    const photo = () => photoGet({ request: new Request("https://kakrat.com/api/caws/photo?id=1"), env });
    expect((await photo()).status).toBe(404);
    await admin("POST", "", { id: 1, action: "approve" });
    const res = await photo();
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
  });

  it("lets the editor edit a caw and drop its photo", async () => {
    const { post, admin, wall } = setup();
    await post(validCaw());
    await admin("POST", "", { id: 1, action: "edit", name: "Asha R.", about: "Student, Pune", body: "Trimmed caw.", profileUrl: "", removePhoto: true });
    await admin("POST", "", { id: 1, action: "approve" });
    const [c] = await wall();
    expect(c).toMatchObject({ name: "Asha R.", about: "Student, Pune", body: "Trimmed caw.", profile_url: null, has_photo: 0 });
  });

  it("allows one caw per email a month, and rejects bad passwords", async () => {
    const { post, admin } = setup();
    expect((await post(validCaw())).status).toBe(200);
    expect((await post(validCaw(), "5.6.7.8")).status).toBe(429);
    expect((await admin("GET", "?status=pending", undefined, "wrong")).status).toBe(401);
  });

  it("stores a share card only for valid JPEGs, serves it once approved, and clears it on edit", async () => {
    const { env, post, admin } = setup();
    await post(validCaw({ body: `Whoever finishes the milk never buys the milk. ${words(30)}` }));
    const card = (query: string) => cardGet({ request: new Request(`https://kakrat.com/api/caws/card${query}`), env });

    expect((await admin("POST", "", { id: 1, action: "card", card: "data:image/svg+xml;base64,PHN2Zz4=" })).status).toBe(400);
    expect((await admin("POST", "", { id: 1, action: "card", card: TINY_JPEG })).status).toBe(200);
    expect((await card("?id=1")).status).toBe(404); // still pending

    await admin("POST", "", { id: 1, action: "approve" });
    const res = await card("?id=1");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    expect((await card("?id=1&download=1")).headers.get("content-disposition")).toContain("kakrat-caw-1.jpg");

    const listed = (await (await admin("GET", "?status=approved")).json()) as { caws: { has_card: number }[] };
    expect(listed.caws[0].has_card).toBe(1);

    await admin("POST", "", { id: 1, action: "edit", name: "Asha R.", about: "Student, Pune", body: "Edited caw.", profileUrl: "" });
    const afterEdit = await card("?id=1");
    expect(afterEdit.status).toBe(302);
    expect(afterEdit.headers.get("location")).toBe("/og-default.png");
  });

  it("gives one approved caw by id, and share tags for its page", async () => {
    const { env, post, admin } = setup();
    await post(validCaw({ body: `Whoever finishes the milk never buys the milk. ${words(30)}` }));
    const one = (id: string) => onRequestGet({ request: new Request(`https://kakrat.com/api/caws?id=${id}`), env });
    expect((await one("1")).status).toBe(404);
    expect(await metaFor(env as never, "1")).toBeNull();

    await admin("POST", "", { id: 1, action: "approve" });
    await admin("POST", "", { id: 1, action: "card", card: TINY_JPEG });
    const body = (await (await one("1")).json()) as { caw: Record<string, unknown> };
    expect(body.caw.name).toBe("Asha Rao");
    expect(body.caw).not.toHaveProperty("email");
    expect(body.caw.has_card).toBe(1);

    const meta = await metaFor(env as never, "1");
    expect(meta?.title).toBe("Asha Rao on The Rookery");
    expect(meta?.description.startsWith("“Whoever finishes the milk")).toBe(true);
    expect(meta?.image).toBe("https://kakrat.com/api/caws/card?id=1");
    expect(meta?.url).toBe("https://kakrat.com/rookery/caw?id=1");
    expect((await metaFor(env as never, "kakrat"))?.image).toBe("https://kakrat.com/social/rookery/kakratian-caw.jpg");
    expect(await metaFor(env as never, "1; drop table")).toBeNull();
  });

  it("shortens long caws for the preview text at a word boundary", () => {
    const d = shareDescription(words(100));
    expect(d.length).toBeLessThanOrEqual(203);
    expect(d.endsWith("…”")).toBe(true);
    expect(shareDescription("Short and sweet.")).toBe("“Short and sweet.”");
  });
});

describe("Rookery wall order", () => {
  it("shows the newest sent caw first, whatever order they were approved in, with its sent date", async () => {
    const { post, admin, wall } = setup();
    await post(validCaw());
    await post(validCaw({ email: "b@example.org", name: "Second" }), "5.6.7.8");
    await admin("POST", "", { id: 2, action: "approve" });
    await admin("POST", "", { id: 1, action: "approve" });
    const caws = await wall();
    expect(caws.map((c) => c.id)).toEqual([2, 1]);
    expect(typeof caws[0].created_at).toBe("string");
  });
});

describe("Rookery: Google Sheet status history", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function capture(env: Record<string, unknown>) {
    const sent: URLSearchParams[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      expect(url.startsWith("https://script.google.com/")).toBe(true);
      sent.push(new URLSearchParams(String(init.body)));
      return new Response("ok");
    });
    env.COMMENTS_WEBHOOK_TOKEN = "tok";
    return sent;
  }

  it("copies a new caw to the Caws tab without an `email` field", async () => {
    const { env, post } = setup();
    const sent = capture(env);
    await post(validCaw());
    const row = sent.find((x) => x.get("type") === "caw")!;
    expect(row.get("id")).toBe("1");
    expect(row.get("writerEmail")).toBe("asha@example.org");
    expect(row.get("photo")).toBe("yes");
    expect(row.has("email")).toBe(false);
  });

  it("records approve, take down, edit and delete, with who did it", async () => {
    const { env, post, admin } = setup();
    await post(validCaw());
    const sent = capture(env);
    await admin("POST", "", { id: 1, action: "approve" });
    await admin("POST", "", { id: 1, action: "edit", name: "Asha R", about: "BA, Pune", body: words(30), profileUrl: "" });
    await admin("POST", "", { id: 1, action: "reject" });
    await admin("POST", "", { id: 1, action: "delete" });
    expect(sent.map((x) => [x.get("type"), x.get("kind"), x.get("ids"), x.get("status"), x.get("action"), x.get("by")])).toEqual([
      ["status", "caw", "1", "approved", "approved and published", "editor at kakrat.com/admin/caws"],
      ["status", "caw", "1", "approved", "edited", "editor at kakrat.com/admin/caws"],
      ["status", "caw", "1", "rejected", "taken down (unpublished)", "editor at kakrat.com/admin/caws"],
      ["status", "caw", "1", "deleted", "deleted", "editor at kakrat.com/admin/caws"],
    ]);
    expect(sent[1].get("name")).toBe("Asha R");
    expect(sent.every((x) => !x.has("email"))).toBe(true);
  });

  it("copies every caw to the sheet on request", async () => {
    const { env, post, admin } = setup();
    await post(validCaw());
    await post(validCaw({ email: "b@example.org" }), "5.6.7.8");
    await admin("POST", "", { id: 2, action: "approve" });
    const sent = capture(env);
    const res = await admin("POST", "", { action: "sheet" });
    expect(await res.json()).toEqual({ ok: true, count: 2 });
    expect(sent).toHaveLength(1);
    expect(sent[0].get("type")).toBe("cawsync");
    const rows = JSON.parse(sent[0].get("rows")!) as { id: number; status: string }[];
    expect(rows.map((r) => [r.id, r.status])).toEqual([
      [1, "pending"],
      [2, "approved"],
    ]);
  });
});

describe("the 30-day sign-in", () => {
  const url = "https://kakrat.com/api/caws/admin";
  const send = (env: unknown, body: unknown, headers: Record<string, string> = {}) =>
    adminPost({ request: new Request(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }), env } as never);
  const open = (env: unknown, cookie: string) => adminGet({ request: new Request(url, { headers: { cookie } }), env } as never);

  it("remembers a browser after the right password, for this page's API only", async () => {
    const { env } = setup();
    expect((await send(env, { action: "login", password: "wrong" })).headers.get("set-cookie")).toBeNull();
    const res = await send(env, { action: "login", password: "s3cret" });
    const set = res.headers.get("set-cookie")!;
    expect(set).toMatch(/Path=\/api\/caws\/admin; HttpOnly; Secure; SameSite=Strict/);
    expect(set).toContain("Max-Age=2592000");
    expect(set).not.toContain("s3cret");
    const cookie = set.split(";")[0];
    expect((await open(env, cookie)).status).toBe(200);
    expect((await send(env, { id: 1, action: "approve" }, { cookie })).status).not.toBe(401);
    expect((await send(env, { id: 1, action: "approve" }, { cookie, "content-type": "text/plain" })).status).toBe(415);
  });

  it("refuses a missing, altered or expired cookie, and one from before a password change", async () => {
    const { env } = setup();
    const cookie = (await sessionCookie(env)).split(";")[0];
    expect((await open(env, "")).status).toBe(401);
    expect((await open(env, cookie.replace(/=\d+/, "=9999999999999"))).status).toBe(401);
    const old = (await sessionCookie(env, Date.now() - 31 * 86_400_000)).split(";")[0];
    expect((await open(env, old)).status).toBe(401);
    expect((await open({ ...env, PUBLISH_SECRET: "changed" }, cookie)).status).toBe(401);
    expect((await send(env, { action: "logout" })).headers.get("set-cookie")).toContain("Max-Age=0");
  });
});
