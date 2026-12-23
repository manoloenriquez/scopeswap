import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { proxy } from "@/proxy";
import { currentAccount } from "@/server/supabase/session";

const jar: { cookies: { name: string; value: string }[]; writes: string[] } = { cookies: [], writes: [] };
vi.mock("next/headers", () => ({
  headers: async () => new Headers(),
  cookies: async () => ({ getAll: () => jar.cookies, set: (name: string) => jar.writes.push(name) }),
}));

const NAME = "scopeswap-account";
const encode = (v: object) => Buffer.from(JSON.stringify(v)).toString("base64url");
const nowSeconds = () => Math.floor(Date.now() / 1000);
/** HS256, so the token is checked by asking the server. */
const token = (exp: number, claims = {}) => `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: "user-1", email: "a@example.com", role: "authenticated", exp, ...claims })}.c2ln`;
const cookie = (exp: number, claims = {}) =>
  `base64-${encode({ access_token: token(exp, claims), refresh_token: "old", expires_at: exp, expires_in: 3600, token_type: "bearer", user: { id: "user-1" } })}`;
const EXPIRED = () => nowSeconds() - 60;
const VALID = () => nowSeconds() + 3000;

const reply = (status: number, body: object) => async () => Response.json(body, { status });
const config = { url: "https://project.supabase.co", publishableKey: "sb_publishable_x", secretKey: "sb_secret_x" };
let calls: string[];
function auth(answer: (url: string) => Promise<Response>) {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    calls.push(String(input));
    return answer(String(input));
  });
}
async function visit(value: string) {
  const request = new NextRequest("http://127.0.0.1:4460/dashboard", { headers: { cookie: `${NAME}=${value}` } });
  const response = await proxy(request);
  return { set: response.cookies.getAll().map((c) => ({ name: c.name, kept: c.maxAge !== 0 })), forwarded: request.cookies.get(NAME)?.value, response };
}

beforeEach(() => {
  calls = [];
  jar.writes = [];
  vi.stubEnv("SUPABASE_URL", config.url);
  vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", config.publishableKey);
  vi.stubEnv("SUPABASE_SECRET_KEY", config.secretKey);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("a session that needs renewing", () => {
  const failures: [string, (url: string) => Promise<Response>][] = [
    ["is rate limited", reply(429, { error_code: "over_request_rate_limit", msg: "slow down" })],
    ["is answered with a server error", reply(500, { msg: "broken" })],
    ["meets a gateway page", async () => new Response("<html>", { status: 502 })],
    ["is rate limited by a gateway", async () => new Response("<html>", { status: 429 })],
    ["is refused with an empty reply", async () => new Response("", { status: 403 })],
    ["gets a web page instead of a session", async () => new Response("<html>", { status: 200 })],
    ["breaks off half way", async () => new Response(new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode('{"acc')), c.error(new Error("reset"))) }))],
    ["finds nothing at the address", async () => Promise.reject(new TypeError("fetch failed"))],
  ];
  it.each(failures)("survives when the renewal %s, without a long wait", async (_, answer) => {
    auth(answer);
    const value = cookie(EXPIRED());
    const started = Date.now();
    const { set, forwarded } = await visit(value);
    expect(set).toEqual([]);
    expect(forwarded).toBe(value);

    jar.cookies = [{ name: NAME, value }];
    await expect(currentAccount({ ...config })).rejects.toThrow(/could not be reached/);
    expect(jar.writes).toEqual([]);
    expect(calls).toHaveLength(2);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("is passed on to the page and the browser once renewed", async () => {
    auth(async (url) =>
      url.includes("/token") ? Response.json({ access_token: token(VALID()), refresh_token: "new", expires_in: 3600, token_type: "bearer", user: { id: "user-1" } }) : Response.json({ id: "user-1" }),
    );
    const before = cookie(EXPIRED());
    const { set, forwarded, response } = await visit(before);
    expect(set).toEqual([{ name: NAME, kept: true }]);
    expect(forwarded).not.toBe(before);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });

  it("is kept when it was renewed but could not be checked", async () => {
    auth(async (url) =>
      url.includes("/token") ? Response.json({ access_token: token(VALID()), refresh_token: "new", expires_in: 3600, token_type: "bearer", user: { id: "user-1" } }) : new Response("", { status: 503 }),
    );
    expect((await visit(cookie(EXPIRED()))).set).toEqual([{ name: NAME, kept: true }]);
  });

  it("ends when Supabase says it was revoked", async () => {
    auth(reply(400, { error_code: "refresh_token_not_found", msg: "Invalid Refresh Token" }));
    const value = cookie(EXPIRED());
    expect((await visit(value)).set).toEqual([{ name: NAME, kept: false }]);
    jar.cookies = [{ name: NAME, value }];
    expect(await currentAccount({ ...config })).toBeNull();
  });
});

describe("who is signed in", () => {
  it("is the verified user, and never an anonymous one", async () => {
    auth(reply(200, { id: "user-1" }));
    jar.cookies = [{ name: NAME, value: cookie(VALID()) }];
    expect(await currentAccount({ ...config })).toMatchObject({ id: "user-1", email: "a@example.com" });
    jar.cookies = [{ name: NAME, value: cookie(VALID(), { is_anonymous: true }) }];
    expect(await currentAccount({ ...config })).toBeNull();
    jar.cookies = [];
    expect(await currentAccount({ ...config })).toBeNull();
  });

  it("is nobody when Supabase rejects the token", async () => {
    auth(reply(403, { error_code: "bad_jwt", msg: "invalid signature" }));
    jar.cookies = [{ name: NAME, value: cookie(VALID()) }];
    expect(await currentAccount({ ...config })).toBeNull();
  });
});

describe("with SQLite", () => {
  it("leaves requests alone", async () => {
    for (const name of ["SUPABASE_URL", "SUPABASE_PUBLISHABLE_KEY", "SUPABASE_SECRET_KEY"]) vi.stubEnv(name, "");
    auth(reply(500, {}));
    expect((await visit(cookie(EXPIRED()))).set).toEqual([]);
    expect(calls).toEqual([]);
  });
});
