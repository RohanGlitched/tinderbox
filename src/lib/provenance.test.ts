import { describe, expect, it } from "vitest";
import { PROVENANCE_FIELDS, PROVENANCE_SOURCES } from "./provenance";

describe("provenance map", () => {
  it("every row has a known origin and a named source", () => {
    for (const f of PROVENANCE_FIELDS) {
      expect(Object.keys(PROVENANCE_SOURCES)).toContain(f.origin);
      expect(f.source.length).toBeGreaterThan(5);
    }
  });
  it("names the Coingecko endpoints the pipeline calls", () => {
    const cg = PROVENANCE_FIELDS.filter((f) => f.origin === "coingecko").map((f) => f.source).join(" ");
    for (const e of ["/derivatives/underlyings", "/derivatives/exchanges", "/coins/{id}/tickers", "/onchain/networks", "/market_chart", "market_data=true"]) expect(cg).toContain(e);
  });
  it("covers every origin", () => {
    for (const o of Object.keys(PROVENANCE_SOURCES)) expect(PROVENANCE_FIELDS.some((f) => f.origin === o)).toBe(true);
  });
});
