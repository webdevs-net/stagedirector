import { describe, expect, it } from "vitest";
import { parseContentPreview, previewProblem } from "./contentPush";

describe("parseContentPreview", () => {
  it("reads the export, its sha and the rows", () => {
    const p = parseContentPreview([
      "noise",
      "STAGEDIRECTOR_CONTENT_EXPORT=/home/u/content-sync/export-staging.mariasplace.com-20261201.json",
      `STAGEDIRECTOR_CONTENT_SHA=${"a".repeat(64)}`,
      "STAGEDIRECTOR_CONTENT_ITEM=update\t73727\tpage\tCreative Activities",
      "STAGEDIRECTOR_CONTENT_ITEM=create\t9001\tpost\tNew post",
      "STAGEDIRECTOR_CONTENT_ITEM=only-here\t9629\tpage\t",
      "STAGEDIRECTOR_CONTENT_ITEM=bogus\t1\tpage\tignored",
    ]);
    expect(p.export).toBe("/home/u/content-sync/export-staging.mariasplace.com-20261201.json");
    expect(p.sha).toBe("a".repeat(64));
    expect(p.items).toHaveLength(3);
    expect(p.counts).toMatchObject({ update: 1, create: 1, "only-here": 1, "newer-here": 0 });
    expect(p.items[0]).toEqual({ kind: "update", id: "73727", type: "page", title: "Creative Activities" });
  });
  it("refuses an export path with shell characters", () => {
    expect(parseContentPreview(["STAGEDIRECTOR_CONTENT_EXPORT=/tmp/x;rm -rf ~"]).export).toBeNull();
  });
});

describe("previewProblem", () => {
  const p = { runId: 1, stageId: "live", passed: true, at: "2026-12-01T00:00:00Z", export: "/x.json", sha: "b".repeat(64), newest: true, applied: false };
  it("is fine for a fresh preview", () => {
    expect(previewProblem(p, "live", Date.parse("2026-12-01T10:00:00Z"))).toBeNull();
  });
  it("is too old after a day", () => {
    expect(previewProblem(p, "live", Date.parse("2026-12-02T01:00:00Z"))).toMatch(/day old/);
  });
});
