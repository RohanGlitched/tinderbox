import { describe, expect, it } from "vitest";
import { apiHeaders, cc } from "./http";

describe("apiHeaders", () => {
  it("carries CORS, the honest quota line and the source", () => {
    const h = apiHeaders({ "cache-control": cc(30, 120) });
    expect(h["access-control-allow-origin"]).toBe("*");
    expect(h["cache-control"]).toBe("public, s-maxage=30, stale-while-revalidate=120");
    expect(h["x-tinderbox-quota"]).toBe("edge-cached, no quota");
    expect(h["x-data-source"]).toMatch(/Coingecko/);
  });
  it("keeps a route's own content-type and cache-control", () => {
    expect(apiHeaders({ "content-type": "application/atom+xml" })["content-type"]).toBe("application/atom+xml");
    expect(cc(5)).toBe("public, s-maxage=5");
  });
});
