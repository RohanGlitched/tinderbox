import { describe, expect, it } from "vitest";
import { createLimiter, softLimit, RATE_HEADERS } from "./ratelimit";

describe("soft rate limit", () => {
  it("allows the limit, then blocks with a retry time, then resets", () => {
    const hit = createLimiter({ limit: 3, windowMs: 60_000 });
    expect(hit("a", 0).ok).toBe(true);
    expect(hit("a", 1000).ok).toBe(true);
    const third = hit("a", 2000);
    expect(third.ok).toBe(true);
    expect(third.remaining).toBe(0);
    const fourth = hit("a", 3000);
    expect(fourth.ok).toBe(false);
    expect(fourth.retryAfterSec).toBe(57);
    expect(hit("b", 3000).ok).toBe(true); // another address is unaffected
    expect(hit("a", 60_000).ok).toBe(true); // new window
  });
  it("is bounded in memory", () => {
    const hit = createLimiter({ limit: 1, windowMs: 60_000, maxKeys: 10 });
    for (let i = 0; i < 100; i++) hit(`ip${i}`, 0);
    expect(hit("ip0", 1).ok).toBe(true); // cleared by the guard, not an error
  });
  it("softLimit answers 429 with Retry-After after 120 requests from one IP, and says it is advisory", async () => {
    const req = () => new Request("http://x/api/v1/tick", { headers: { "x-forwarded-for": "203.0.113.9, 10.0.0.1" } });
    let last = softLimit(req(), 5_000_000);
    for (let i = 0; i < 119; i++) last = softLimit(req(), 5_000_000);
    expect(last.blocked).toBeNull();
    const over = softLimit(req(), 5_000_000);
    expect(over.blocked?.status).toBe(429);
    expect(over.blocked?.headers.get("retry-after")).toBeTruthy();
    expect(over.blocked?.headers.get("ratelimit-policy")).toBe("60;w=60");
    expect(((await over.blocked!.json()) as { note: string }).note).toMatch(/per server instance/);
  });
  it("carries the advisory policy headers", () => {
    expect(RATE_HEADERS["ratelimit-policy"]).toBe("60;w=60");
    expect(RATE_HEADERS["x-ratelimit-note"]).toMatch(/Advisory limit 60 requests a minute.*120 requests a minute/);
  });
});
