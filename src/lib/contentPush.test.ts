import { describe, expect, it } from "vitest";
import { knownTitles, parseContentPreview, previewProblem } from "./contentPush";

describe("parseContentPreview", () => {
  it("reads the export, its sha and the rows", () => {
    const p = parseContentPreview([
      "noise",
      "STAGEDIRECTOR_CONTENT_EXPORT=/home/u/content-sync/export-staging.example-site.com-20261201.json",
      `STAGEDIRECTOR_CONTENT_SHA=${"a".repeat(64)}`,
      "STAGEDIRECTOR_CONTENT_ITEM=update\t73727\tpage\tCreative Activities",
      "STAGEDIRECTOR_CONTENT_ITEM=create\t9001\tpost\tNew post",
      "STAGEDIRECTOR_CONTENT_ITEM=only-here\t9629\tpage\t",
      "STAGEDIRECTOR_CONTENT_ITEM=bogus\t1\tpage\tignored",
    ]);
    expect(p.export).toBe("/home/u/content-sync/export-staging.example-site.com-20261201.json");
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
    { kind: "unpublish", id: "9", type: "page", title: "C" },
    { kind: "newer-here", id: "5", type: "post", title: "D" },
  ];
  it("ticks updates and creates by default, never a row that unpublishes", () => {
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

import { changeCount, parseApplyResult, previewState, writtenRows, type PreviewFacts } from "./contentPush";

describe("row kinds", () => {
  it("a would-unpublish row is a normal, tickable row", () => {
    const p = parseContentPreview(["STAGEDIRECTOR_CONTENT_ITEM=unpublish\t11\tpage\tOld page"]);
    expect(p.items.map((i) => i.kind)).toEqual(["unpublish"]);
    expect(changeCount(p.items)).toBe(1);
  });
  it("the old name type-clash (same id, other kind of content on live) is never tickable", () => {
    const p = parseContentPreview(["STAGEDIRECTOR_CONTENT_ITEM=type-clash\t73732\tpage\tThanksgiving Activities (here a flamingo_contact)"]);
    expect(p.items[0].kind).toBe("mismatch");
    expect(p.items[0].reason).toMatch(/different kind of content/);
    expect(changeCount(p.items)).toBe(0);
    expect(() => _send(["73732"], p.items)).toThrow(/not in the preview/);
  });
  it("only a genuine type mismatch cannot be applied, and carries its reason", () => {
    const p = parseContentPreview(["STAGEDIRECTOR_CONTENT_ITEM=mismatch\t5\tflamingo_contact\tForm entry\tThe id on live is a form entry, not a page."]);
    expect(p.items[0]).toEqual({ kind: "mismatch", id: "5", type: "flamingo_contact", title: "Form entry", reason: "The id on live is a form entry, not a page." });
    expect(changeCount(p.items)).toBe(0);
    expect(() => _send(["5"], p.items)).toThrow(/not in the preview/);
  });
  it("an empty export says since when, instead of failing", () => {
    const p = parseContentPreview(["STAGEDIRECTOR_CONTENT_EMPTY=2026-12-02T20:07:00Z"]);
    expect(p.empty).toBe("2026-12-02T20:07:00Z");
    expect(p.export).toBeNull();
    expect(parseContentPreview(["STAGEDIRECTOR_CONTENT_EMPTY="]).empty).toBe("the last push");
    // The workflow's own script is echoed into the log; it must not become the "since" text.
    const echoed = `EMPTY="$( { grep -oE '^STAGEDIRECTOR_CONTENT_EMPTY=.*$' "$LOG" || true; } | tail -1 | cut -d= -f2- | tr -d '\\r' | cut -c1-80)"`;
    expect(parseContentPreview([echoed]).empty).toBeNull();
    expect(parseContentPreview([echoed, "2026-12-10T18:00:00Z STAGEDIRECTOR_CONTENT_EMPTY=2026-12-02T20:07:00Z"]).empty).toBe("2026-12-02T20:07:00Z");
    expect(parseContentPreview(["  # STAGEDIRECTOR_CONTENT_EMPTY=<since> and no export. That is a good preview"]).empty).toBeNull();
    // Any text is allowed: kept the way the workflow keeps it (other characters dropped, 80 at most), never dropped whole.
    expect(parseContentPreview(["STAGEDIRECTOR_CONTENT_EMPTY=the push of Dec 2, 2026"]).empty).toBe("the push of Dec 2 2026");
    expect(parseContentPreview([`STAGEDIRECTOR_CONTENT_EMPTY=${"x".repeat(100)}`]).empty).toBe("x".repeat(80));
  });
});

describe("previewState", () => {
  const now = Date.parse("2026-12-02T20:30:00Z");
  const base: PreviewFacts = { running: false, liveCommit: "L1", stagingDeployedAt: "2026-12-02T19:00:00Z", preview: { passed: true, failed: false, at: "2026-12-02T20:00:00Z", commit: "L1", empty: null, applied: false } };
  it("is ready for a fresh preview, empty when it found nothing", () => {
    expect(previewState(base, now)).toBe("ready");
    expect(previewState({ ...base, preview: { ...base.preview!, empty: "2026-12-02T19:50:00Z" } }, now)).toBe("empty");
  });
  it("is none without a preview, running while one runs", () => {
    expect(previewState({ ...base, preview: null }, now)).toBe("none");
    expect(previewState({ ...base, running: true }, now)).toBe("running");
  });
  it("is stale when staging was deployed after it, live moved on, a day passed, or it was used", () => {
    expect(previewState({ ...base, stagingDeployedAt: "2026-12-02T20:10:00Z" }, now)).toBe("stale");
    expect(previewState({ ...base, liveCommit: "L2" }, now)).toBe("stale");
    expect(previewState(base, now + 25 * 3600_000)).toBe("stale");
    expect(previewState({ ...base, preview: { ...base.preview!, applied: true } }, now)).toBe("stale");
  });
  it("does not retry a preview that failed after the last deploy, but does when a deploy came after it", () => {
    const failed = { ...base, preview: { ...base.preview!, passed: false, failed: true } };
    expect(previewState(failed, now)).toBe("failed");
    expect(previewState({ ...failed, stagingDeployedAt: "2026-12-02T20:20:00Z" }, now)).toBe("stale");
  });
});

describe("what an apply wrote", () => {
  it("reads backup, counts and the ticked ids from the run log", () => {
    const r = parseApplyResult(["STAGEDIRECTOR_BACKUP=/home/u/backups/b1.json", "STAGEDIRECTOR_CONTENT_COUNTS=update=2 create=1", "Content applied to Live: preview run 9, ticked rows: 1,3"]);
    expect(r).toEqual({ backup: "/home/u/backups/b1.json", counts: "update=2 create=1", ticked: ["1", "3"] });
  });
  it("lists the ticked rows, or every update and create when there was no selection", () => {
    const items: _Item[] = [{ kind: "update", id: "1", type: "post", title: "A" }, { kind: "create", id: "2", type: "post", title: "B" }, { kind: "unpublish", id: "3", type: "page", title: "C" }];
    expect(writtenRows(items, ["1", "3"]).map((i) => i.id)).toEqual(["1", "3"]);
    expect(writtenRows(items, null).map((i) => i.id)).toEqual(["1", "2"]);
  });
});

import { readFileSync } from "node:fs";
describe("workflow knows the new contract", () => {
  const wf = readFileSync(new URL("../../.github/workflows/stagedirector.yml", import.meta.url), "utf8");
  it("handles an empty preview, unpublish rows, and tells the command about a partial apply", () => {
    expect(wf).toMatch(/STAGEDIRECTOR_CONTENT_EMPTY/);
    expect(wf).toMatch(/nothing to apply/);
    expect(wf).toMatch(/\(update\|create\|unpublish\|type-clash\)/);
    expect(wf).toMatch(/STAGEDIRECTOR_CONTENT_PARTIAL/);
  });
});

import { changeTypes, groupByType, typeCount, typeHeading } from "./contentPush";

describe("any row type (Photosurgeon: photos, galleries, menus, image files)", () => {
  const lines = [
    "STAGEDIRECTOR_CONTENT_ITEM=update\t7071\tattachment\tSan José City Hall (caption, AI tags, 14 tags)",
    "STAGEDIRECTOR_CONTENT_ITEM=update\t7\tgallery\tMusicians A (gallery layout)",
    "STAGEDIRECTOR_CONTENT_ITEM=update\t2\tmenu\tMain menu: Studio, Pricing and Image Use & Licensing under About",
    "STAGEDIRECTOR_CONTENT_ITEM=update\t0\timage-files\tCopyright and licensing links written into 14616 image files",
    "STAGEDIRECTOR_CONTENT_ITEM=update\t7072\tattachment\tSecond photo",
    "STAGEDIRECTOR_CONTENT_ITEM=missing-upload\t7303\tattachment\tgeorge-w-bush038 (renamed on staging)",
  ];
  const p = parseContentPreview(lines);
  it("reads every type, and id 0 as the string \"0\"", () => {
    expect(p.items).toHaveLength(6);
    expect(p.items[3]).toEqual({ kind: "update", id: "0", type: "image-files", title: "Copyright and licensing links written into 14616 image files" });
    expect(p.counts).toMatchObject({ update: 5, "missing-upload": 1 });
  });
  it("ticks, sends and checks id 0 like any other id", () => {
    expect(_def(p.items)).toContain("0");
    expect(_send(["0"], p.items)).toBe("0");
    expect(_send(["7071", "0"], p.items)).toBe("7071,0");
    expect(_send(["7071", "7", "2", "0", "7072"], p.items)).toBe("");
    expect(() => _send(["7303"], p.items)).toThrow(/not in the preview/);
    expect(writtenRows(p.items, ["0"]).map((i) => i.id)).toEqual(["0"]);
    expect(parseApplyResult(["ticked rows: 0,7071"]).ticked).toEqual(["0", "7071"]);
  });
  it("groups rows by type, largest group first, keeping the preview's order inside each", () => {
    const g = groupByType(p.items.filter((i) => i.kind === "update"));
    expect(g.map((x) => [x.type, x.rows.map((r) => r.id)])).toEqual([["attachment", ["7071", "7072"]], ["gallery", ["7"]], ["menu", ["2"]], ["image-files", ["0"]]]);
  });
  it("counts what may be applied by type (a missing upload is not counted)", () => {
    expect(changeCount(p.items)).toBe(5);
    expect(changeTypes(p.items)).toEqual([{ type: "attachment", n: 2 }, { type: "gallery", n: 1 }, { type: "menu", n: 1 }, { type: "image-files", n: 1 }]);
  });
  it("names types in plain words, and an unknown type as written", () => {
    expect(typeCount("attachment", 2747)).toBe("2,747 photos");
    expect(typeCount("attachment", 1)).toBe("1 photo");
    expect(typeCount("gallery", 43)).toBe("43 galleries");
    expect(typeCount("gallery", 1)).toBe("1 gallery");
    expect(typeCount("page", 2)).toBe("2 pages");
    expect(typeCount("post", 1)).toBe("1 post");
    expect(typeCount("image-files", 1)).toBe("1 image-files");
    expect(typeCount("", 3)).toBe("3 rows");
    expect(typeHeading("attachment")).toBe("Photos");
    expect(typeHeading("gallery")).toBe("Galleries");
    expect(typeHeading("image-files")).toBe("image-files");
  });
});

describe("knownTitles", () => {
  it("maps ids to the preview's titles, first one wins, untitled rows left out", () => {
    expect(knownTitles([
      { kind: "update", id: "12993", type: "gallery", title: "Newest Gallery" },
      { kind: "only-here", id: "12993", type: "gallery", title: "Other" },
      { kind: "create", id: "13057", type: "attachment", title: "" },
    ])).toEqual({ "12993": "Newest Gallery" });
  });
});
