import { describe, expect, it } from "vitest";
import { rankCandidates } from "./example-wallet";

describe("rankCandidates", () => {
  it("prefers the largest non-whale, keeps one row per owner, puts whales last", () => {
    const r = rankCandidates([
      { owner: "a", sizeUsd: 400, side: "long" },
      { owner: "b", sizeUsd: 12_000, side: "short" },
      { owner: "b", sizeUsd: 3_000, side: "long" },
      { owner: "c", sizeUsd: 40_000, side: "long" },
      { owner: "d", sizeUsd: 900_000, side: "long" },
      { owner: "e", sizeUsd: 0, side: "long" },
    ]);
    expect(r.map((x) => x.owner)).toEqual(["c", "b", "a", "d"]);
  });
});
