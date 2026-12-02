import { describe, expect, it } from "vitest";
import { contentBlock, describeBlockingRun, type ContentState } from "./runBlock";

const NOW = Date.parse("2026-12-02T18:00:00Z");
const run = { id: "gh-46959799374", kind: "content-apply" as const, startedAt: NOW - 3 * 60_000, by: "ryan", url: "https://github.com/netdevs-net/mariasplace/actions/runs/46959799374", runId: 46959799374 };
const free: ContentState = { run: null, working: false, canApply: true, applyNote: null, changes: 4, hasPreview: true };

describe("blocked button gives its reason", () => {
  it("names the run that is going: what, who, when, link", () => {
    const b = contentBlock("preview", { ...free, run }, NOW)!;
    expect(b.text).toMatch(/content apply is running by ryan, started 3 minutes ago/i);
    expect(b.url).toBe(run.url);
    expect(b.linkLabel).toBe("Run #46959799374 on GitHub");
    expect(contentBlock("apply", { ...free, run }, NOW)).toEqual(b);
  });
  it("says a run waiting for its runner is waiting, and a just-sent one is not yet on GitHub", () => {
    expect(describeBlockingRun({ ...run, waitingForRunner: "ovh1" }, NOW).text).toMatch(/waiting for the ovh1 runner/);
    expect(describeBlockingRun({ ...run, id: "pending-1", url: undefined, runId: undefined }, NOW).text).toMatch(/GitHub has not listed it yet/);
  });
  it("says why a person cannot apply", () => {
    expect(contentBlock("apply", { ...free, canApply: false, applyNote: "Only a code owner can apply." })!.text).toBe("Only a code owner can apply.");
    expect(contentBlock("apply", { ...free, canApply: false, applyNote: "That preview is over a day old. Run a new one." })!.text).toMatch(/over a day old/);
    expect(contentBlock("apply", { ...free, hasPreview: false, canApply: false })!.text).toMatch(/Run a preview first/);
  });
  it("says when no row is ticked", () => {
    expect(contentBlock("apply", { ...free, selected: 0 })!.text).toMatch(/No row is ticked/);
    expect(contentBlock("apply", { ...free, selected: 3 })).toBeNull();
  });
  it("explains an empty preview, and a sending press", () => {
    expect(contentBlock("put-live", { ...free, changes: 0 })!.text).toMatch(/changes no pages or posts/);
    expect(contentBlock("apply", { ...free, working: true })!.text).toMatch(/Sending/);
  });
  it("gives no reason when the button is free", () => {
    for (const b of ["preview", "apply", "put-live", "confirm"] as const) expect(contentBlock(b, free)).toBeNull();
  });
});
