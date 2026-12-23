import { createHmac, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * Who may open the workspace.
 *  - No passphrase set: only a browser on this computer.
 *  - Passphrase set: anyone holding a valid signed session cookie.
 * Pure functions, so the rules can be tested without a server.
 */

export const SESSION_COOKIE = "scopeswap_session";
export const SESSION_DAYS = 30;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const LOOPBACK_IPS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

const isLoopbackHost = (host: string) => LOOPBACK_HOSTS.has(host.trim().toLowerCase().replace(/:\d+$/, ""));

/**
 * Every hop must be local. A tunnel or reverse proxy that rewrites Host to localhost still
 * announces the real visitor in the forwarded headers, so those are checked as well.
 */
export function isLocalRequest(headers: { get(name: string): string | null }): boolean {
  const host = headers.get("host");
  if (!host || !isLoopbackHost(host)) return false;
  const list = (name: string) => (headers.get(name) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!list("x-forwarded-host").every(isLoopbackHost)) return false;
  if (!list("x-forwarded-for").every((ip) => LOOPBACK_IPS.has(ip))) return false;
  return ["forwarded", "cf-connecting-ip", "x-real-ip"].every((name) => headers.get(name) === null);
}

const keys = new Map<string, Buffer>();
function keyFor(passphrase: string) {
  let key = keys.get(passphrase);
  if (!key) keys.set(passphrase, (key = scryptSync(passphrase, "scopeswap-session-v1", 32)));
  return key;
}
const sign = (passphrase: string, payload: string) => createHmac("sha256", keyFor(passphrase)).update(payload).digest("base64url");

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function issueSession(passphrase: string, now = Date.now()): string {
  const expires = String(now + SESSION_DAYS * 86_400_000);
  return `${expires}.${sign(passphrase, expires)}`;
}
export function isValidSession(passphrase: string, cookie: string | undefined, now = Date.now()): boolean {
  const [expires, signature] = (cookie ?? "").split(".");
  if (!expires || !signature || !/^\d+$/.test(expires)) return false;
  return same(signature, sign(passphrase, expires)) && Number(expires) > now;
}
export function matchesPassphrase(passphrase: string, attempt: string): boolean {
  return same(sign(passphrase, "check"), createHmac("sha256", scryptSync(attempt, "scopeswap-session-v1", 32)).update("check").digest("base64url"));
}
