import { describe, expect, it } from "vitest";
import { commandArgv, idsByType, parseContentDiff } from "./contentDiffParse";

describe("commandArgv", () => {
  it("splits a project script command", () => {
    expect(commandArgv("scripts/content-diff.sh compare --json")).toEqual(["scripts/content-diff.sh", "compare", "--json"]);
    expect(commandArgv("  diff.sh  fetch ")).toEqual(["./diff.sh", "fetch"]);
  });
  it("refuses anything outside the checkout", () => {
    expect(commandArgv("/bin/rm -rf x")).toBeNull();
    expect(commandArgv("../other/x.sh")).toBeNull();
    expect(commandArgv("scripts/../../x.sh")).toBeNull();
    expect(commandArgv("~/x.sh")).toBeNull();
    expect(commandArgv("$(evil)")).toBeNull();
    expect(commandArgv("   ")).toBeNull();
  });
});

describe("parseContentDiff", () => {
  const out = JSON.stringify({ rows: { "12": "attachment", "7": "attachment", "300": "gallery" }, counts: { photos: 2, galleries: 1, "image-files": 40, total: 4 }, files_need: 40, staging_updated: "2026-12-12T21:04:00Z", live_updated: null });
  it("reads the compare JSON (last line)", () => {
    const d = parseContentDiff(`noise\n${out}\n`)!;
    expect(d.rows).toEqual({ "12": "attachment", "7": "attachment", "300": "gallery" });
    expect(d.counts.total).toBe(4);
    expect(d.filesNeed).toBe(40);
    expect(d.stagingUpdated).toBe("2026-12-12T21:04:00Z");
    expect(d.liveUpdated).toBeNull();
  });
  it("drops bad ids and refuses other output", () => {
    expect(parseContentDiff(JSON.stringify({ rows: { "a b": "x", ok: "post" } }))!.rows).toEqual({ ok: "post" });
    expect(parseContentDiff("photos=1 total=1")).toBeNull();
    expect(parseContentDiff(JSON.stringify({ rows: [] }))).toBeNull();
    expect(parseContentDiff(JSON.stringify({ rows: {}, files_need: -3 }))!.filesNeed).toBe(0);
  });
});

describe("idsByType", () => {
  it("groups ids, numbers in order, biggest group first", () => {
    expect(idsByType({ "12": "attachment", "7": "attachment", "300": "gallery", "0": "attachment" })).toEqual([
      { type: "attachment", ids: ["0", "7", "12"] },
      { type: "gallery", ids: ["300"] },
    ]);
  });
});
