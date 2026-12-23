import { describe, expect, it } from "vitest";
import { isLocalRequest, issueSession, isValidSession, matchesPassphrase } from "@/server/access";

const local = (h: Record<string, string>) => isLocalRequest(new Headers(h));

describe("workspace access", () => {
  it("allows only requests that stay on this computer", () => {
    expect(local({ host: "127.0.0.1:4300" })).toBe(true);
    expect(local({ host: "localhost:4300", "x-forwarded-for": "::ffff:127.0.0.1", "x-forwarded-host": "localhost:4300" })).toBe(true);
    expect(local({ host: "[::1]:4300" })).toBe(true);
    expect(local({})).toBe(false);
    expect(local({ host: "192.168.1.20:4300" })).toBe(false);
    expect(local({ host: "localhost.evil.example" })).toBe(false);
    expect(local({ host: "localhost:4300", "x-forwarded-for": "203.0.113.9" })).toBe(false);
    expect(local({ host: "localhost:4300", "x-forwarded-host": "demo.example.com" })).toBe(false);
    expect(local({ host: "localhost:4300", "cf-connecting-ip": "203.0.113.9" })).toBe(false);
  });

  it("accepts only sessions it signed that have not expired", () => {
    const cookie = issueSession("open sesame", 1000);
    expect(isValidSession("open sesame", cookie, 2000)).toBe(true);
    expect(isValidSession("other", cookie, 2000)).toBe(false);
    expect(isValidSession("open sesame", cookie, 1000 + 31 * 86_400_000)).toBe(false);
    expect(isValidSession("open sesame", cookie.replace(/^\d/, "9"), 2000)).toBe(false);
    for (const bad of [undefined, "", ".", "x.y", "123"]) expect(isValidSession("open sesame", bad)).toBe(false);
  });

  it("compares passphrases", () => {
    expect(matchesPassphrase("open sesame", "open sesame")).toBe(true);
    expect(matchesPassphrase("open sesame", "open")).toBe(false);
  });
});
