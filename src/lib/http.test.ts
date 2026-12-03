import { describe, expect, it } from "vitest";
import { apiHeaders, cc } from "./http";

describe("apiHeaders", () => {
  it("carries CORS, the honest quota line and the source", () => {
    const h = apiHeaders({ "cache-control": cc(30, 120) });
    expect(h["access-control-allow-origin"]).toBe("*");
    expect(h["cache-control"]).toBe("public, max-age=30, s-maxage=30, stale-while-revalidate=120");
    expect(h["cdn-cache-control"]).toBe("public, s-maxage=30, stale-while-revalidate=120");
    expect(h["ratelimit-policy"]).toBe("60;w=60");
    expect(h["x-ratelimit-note"]).toMatch(/edge-cached/);
    expect(h["x-tinderbox-quota"]).toBe("edge-cached, no quota");
    expect(h["x-data-source"]).toMatch(/Coingecko/);
  });
  it("keeps a route's own content-type and cache-control", () => {
    expect(apiHeaders({ "content-type": "application/atom+xml" })["content-type"]).toBe("application/atom+xml");
    expect(cc(5)).toBe("public, s-maxage=5");
    const short = apiHeaders({ "cache-control": cc(5) });
    expect(short["cache-control"]).toBe("public, max-age=5, s-maxage=5");
    expect(apiHeaders({ "cache-control": cc(3600, 86400) })["cache-control"]).toBe("public, max-age=30, s-maxage=3600, stale-while-revalidate=86400");
    expect(apiHeaders({ "cache-control": "no-store" })["cdn-cache-control"]).toBeUndefined();
  });
});
