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

import { clashIds as _clashIds, contentIdsToSend as _send, defaultSelection as _def, type ContentItem as _Item } from "./contentPush";

describe("choosing rows", () => {
  const items: _Item[] = [
    { kind: "update", id: "1", type: "post", title: "A" },
    { kind: "create", id: "2", type: "post", title: "B" },
    { kind: "type-clash", id: "9", type: "page", title: "C" },
    { kind: "newer-here", id: "5", type: "post", title: "D" },
  ];
  it("ticks updates and creates by default, never a type clash", () => {
    expect(_def(items)).toEqual(["1", "2"]);
  });
  it("sends nothing when the ticks are the default, so older commands keep working", () => {
    expect(_send(["2", "1"], items)).toBe("");
  });
  it("sends the ids when they differ, a type clash included only when ticked", () => {
    expect(_send(["1"], items)).toBe("1");
    expect(_send(["1", "2", "9"], items)).toBe("1,2,9");
    expect(_clashIds(["1", "9"], items)).toEqual(["9"]);
  });
  it("refuses nothing ticked, a row not in the preview, and a row that cannot be ticked", () => {
    expect(() => _send([], items)).toThrow(/Tick at least one/);
    expect(() => _send(["1", "77"], items)).toThrow(/not in the preview/);
    expect(() => _send(["5"], items)).toThrow(/not in the preview/);
    expect(() => _send(["1;rm"], items)).toThrow(/not in the preview/);
  });
});
