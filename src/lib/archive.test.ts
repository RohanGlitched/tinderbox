import { describe, expect, it } from "vitest";
import { isArchiveKey } from "./archive";

describe("archive key", () => {
  it("accepts plain and -sealed archive names", () => {
    expect(isArchiveKey("record/boards/2026-12-03-0935.json")).toBe(true);
    expect(isArchiveKey("record/boards/2026-12-03-1121-sealed.json")).toBe(true);
    expect(isArchiveKey("record/boards/2026-12-03-1246-sealed.json")).toBe(true);
  });
  it("rejects traversal and other shapes", () => {
    for (const k of ["record/boards/../commits.json", "record/boards/2026-12-03-1246-sealed-x.json", "record/boards/2026-12-03-1246.json/../../x", "record/boards/2026-12-03.json", "record/commits.json", "record/boards/2026-12-03-1246-sealed.json\n"])
      expect(isArchiveKey(k)).toBe(false);
  });
});
