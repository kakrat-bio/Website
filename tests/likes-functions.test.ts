import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";

import {
  GLOBAL_MAX,
  PER_ARTICLE_MAX,
  onRequestGet,
  onRequestPost,
  resetLikesTablesFlag,
} from "../functions/api/likes/index";
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite") as any;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type DatabaseSync = any;

function fakeD1(db: DatabaseSync) {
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
          return db.prepare(sql).run(...(params as never[]));
        },
      };
      return stmt;
    },
  };
}

const assets = {
  fetch: async (req: Request | string) => {
    const url = new URL(typeof req === "string" ? req : req.url);
    return new Response("", { status: url.pathname.startsWith("/articles/real-") ? 200 : 404 });
  },
};

let db: DatabaseSync;
let env: Record<string, unknown>;

function post(slug: unknown, ip = "1.2.3.4") {
  return onRequestPost({
    request: new Request("https://kakrat.com/api/likes", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": ip },
      body: JSON.stringify({ slug }),
    }),
    env,
  } as never);
}

async function counts() {
  const res = await onRequestGet({ request: new Request("https://kakrat.com/api/likes"), env } as never);
  return ((await res.json()) as { counts: Record<string, number> }).counts;
}

beforeEach(() => {
  db = new DatabaseSync(":memory:");
  resetLikesTablesFlag();
  env = { COMMENTS_DB: fakeD1(db), ASSETS: assets };
});

describe("likes API", () => {
  it("counts a heart and adds it to the seed", async () => {
    expect(await counts()).toEqual({});
    db.exec(`INSERT INTO likes (slug, seed, clicks) VALUES ('real-one', 40, 0)`);
    const res = await post("real-one");
    expect(await res.json()).toEqual({ ok: true, count: 41 });
    expect(await counts()).toEqual({ "real-one": 41 });
  });

  it("starts a new article at one", async () => {
    const res = await post("real-two");
    expect(await res.json()).toEqual({ ok: true, count: 1 });
  });

  it("rejects unknown or malformed articles", async () => {
    expect((await post("not-an-article")).status).toBe(400);
    expect((await post("../etc")).status).toBe(400);
    expect((await post(42)).status).toBe(400);
  });

  it("caps hearts per IP per article and overall", async () => {
    for (let i = 0; i < PER_ARTICLE_MAX + 5; i++) await post("real-one");
    expect((await counts())["real-one"]).toBe(PER_ARTICLE_MAX);
    // A different IP still counts.
    await post("real-one", "5.6.7.8");
    expect((await counts())["real-one"]).toBe(PER_ARTICLE_MAX + 1);
    for (let i = 0; i < GLOBAL_MAX; i++) await post(`real-x${i % 5}`, "9.9.9.9");
    const total = Object.entries(await counts())
      .filter(([slug]) => slug.startsWith("real-x"))
      .reduce((sum, [, n]) => sum + n, 0);
    expect(total).toBe(GLOBAL_MAX);
  });

  it("hearts an approved caw under caw:<id>, and Kakrat's own caw", async () => {
    db.exec(`CREATE TABLE caws (id INTEGER PRIMARY KEY, status TEXT)`);
    db.exec(`INSERT INTO caws (id, status) VALUES (3, 'approved'), (4, 'pending')`);
    const likeCaw = (caw: unknown) =>
      onRequestPost({
        request: new Request("https://kakrat.com/api/likes", {
          method: "POST",
          headers: { "content-type": "application/json", "cf-connecting-ip": "1.2.3.4" },
          body: JSON.stringify({ caw }),
        }),
        env,
      } as never);
    expect(await (await likeCaw(3)).json()).toEqual({ ok: true, count: 1 });
    expect(await (await likeCaw("kakrat")).json()).toEqual({ ok: true, count: 1 });
    expect((await likeCaw(4)).status).toBe(400); // pending, not on the wall
    expect((await likeCaw(99)).status).toBe(400);
    expect((await likeCaw("3; DROP TABLE likes")).status).toBe(400);
    expect(await counts()).toEqual({ "caw:3": 1, "caw:kakrat": 1 });
  });

  it("refuses caw hearts before the Rookery has any caws", async () => {
    const res = await onRequestPost({
      request: new Request("https://kakrat.com/api/likes", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ caw: 1 }),
      }),
      env,
    } as never);
    expect(res.status).toBe(400);
  });

  it("reports not configured without the database", async () => {
    env = {};
    expect((await post("real-one")).status).toBe(503);
  });
});
