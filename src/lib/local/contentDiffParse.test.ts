import { describe, expect, it } from "vitest";
import { cleanTitle, commandArgv, idsByType, parseContentDiff, rowsByType } from "./contentDiffParse";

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
    expect(d.titles).toEqual({});
  });
  it("reads titles for listed rows only, as one clean line", () => {
    const d = parseContentDiff(JSON.stringify({
      rows: { "12993": "gallery", "13057": "attachment" },
      titles: { "12993": "Newest Gallery", "13057": "Women's Quarter\n(WomensQuarter.jpg)", "999": "Not a row", constructor: "x", "12206": 5 },
    }))!;
    expect(d.titles).toEqual({ "12993": "Newest Gallery", "13057": "Women's Quarter (WomensQuarter.jpg)" });
    expect(parseContentDiff(JSON.stringify({ rows: { "1": "page" }, titles: ["x"] }))!.titles).toEqual({});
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

describe("cleanTitle", () => {
  it("keeps one line of at most 200 characters", () => {
    expect(cleanTitle("  a\tb\u0000c  ")).toBe("a b c");
    expect(cleanTitle("x".repeat(300))).toHaveLength(200);
  });
});

describe("rowsByType", () => {
  const rows = { "12206": "gallery", "12993": "gallery", "13057": "attachment", "13100": "attachment" };
  it("names rows from compare's titles, then the preview's, else leaves the id", () => {
    const g = rowsByType({ rows, titles: { "12993": "Newest Gallery", "12206": "Architecture D", "13057": "Women's Quarter (WomensQuarter.jpg)" } }, { "13100": "From the preview", "12993": "Older name" });
    expect(g).toEqual([
      { type: "attachment", rows: [{ id: "13100", title: "From the preview" }, { id: "13057", title: "Women's Quarter (WomensQuarter.jpg)" }] },
      { type: "gallery", rows: [{ id: "12206", title: "Architecture D" }, { id: "12993", title: "Newest Gallery" }] },
    ]);
  });
  it("puts untitled rows last, in id order", () => {
    expect(rowsByType({ rows: { "9": "page", "10": "page", "3": "page" }, titles: { "10": "Home" } }, { toString: "x" } as Record<string, string>)[0].rows).toEqual([
      { id: "10", title: "Home" }, { id: "3", title: null }, { id: "9", title: null },
    ]);
  });
});
