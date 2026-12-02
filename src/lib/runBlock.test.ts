import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { contentMode, modeLine, contentBlock, describeBlockingRun, queuedTitle, runLine, whyCannotQueue, type ContentState } from "./runBlock";

const NOW = Date.parse("2026-12-02T18:00:00Z");
const run = { id: "gh-46959799374", kind: "content-apply" as const, startedAt: NOW - 3 * 60_000, by: "alex", url: "https://github.com/example-org/example-site/actions/runs/46959799374", runId: 46959799374 };
const free: ContentState = { working: false, canApply: true, applyNote: null, changes: 4, hasPreview: true };

describe("blocked button gives its reason", () => {
  it("names the run that is going: what, who, when, link", () => {
    const b = describeBlockingRun(run, NOW);
    expect(b.text).toMatch(/content apply is running by alex, started 3 minutes ago/i);
    expect(b.url).toBe(run.url);
    expect(b.linkLabel).toBe("Run #46959799374 on GitHub");
  });
  it("says a run waiting for its runner is waiting, and a just-sent one is not yet on GitHub", () => {
    expect(describeBlockingRun({ ...run, waitingForRunner: "host1" }, NOW).text).toMatch(/waiting for the host1 runner/);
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

const mk = (id: string, kind: "update" | "content-preview" | "content-apply", ago: number, state: "running" | "passed" = "running", repo = "example-org/example-site") => ({ id, repo, kind, startedAt: NOW - ago, state, by: "auto", url: `https://github.com/${repo}/actions/runs/${id.replace("gh-", "")}`, runId: Number(id.replace("gh-", "")) || undefined });

describe("pressing while busy queues", () => {
  it("never turns a button off because a run is going", () => {
    // contentBlock no longer takes the run: a busy project blocks nothing, only a press in flight does
    for (const b of ["preview", "apply", "put-live", "confirm"] as const) expect(contentBlock(b, free)).toBeNull();
    expect(contentBlock("apply", { ...free, working: true })!.text).toMatch(/Sending/);
  });
  it("lets a press go in line behind the active run", () => {
    const auto = mk("gh-46979409493", "update", 4 * 60_000);
    const line = runLine([auto], "example-org/example-site");
    expect(line.active?.id).toBe("gh-46979409493");
    expect(line.waiting).toBeNull();
    expect(whyCannotQueue([auto], "example-org/example-site", NOW)).toBeNull();
  });
  it("shows the queued run as waiting for the active one, by name", () => {
    const auto = mk("gh-46979409493", "update", 4 * 60_000);
    const mine = mk("gh-46979500000", "content-preview", 5_000);
    const line = runLine([mine, auto], "example-org/example-site");
    expect(line.active?.id).toBe(auto.id);
    expect(line.waiting?.id).toBe(mine.id);
    expect(queuedTitle(line.waiting!, line.active!)).toBe("Queued: a content preview waits for an update");
  });
  it("refuses a second queued press out loud: GitHub would replace the waiting run", () => {
    const auto = mk("gh-46979409493", "update", 4 * 60_000);
    const mine = mk("gh-46979500000", "content-preview", 5_000);
    const w = whyCannotQueue([auto, mine], "example-org/example-site", NOW)!;
    expect(w.text).toMatch(/already waiting behind an update/);
    expect(w.text).toMatch(/would replace it/);
    expect(w.url).toBe(mine.url);
  });
  it("starts the queued run after the active one ends: it becomes the active run and the place frees", () => {
    const auto = mk("gh-46979409493", "update", 4 * 60_000);
    const mine = mk("gh-46979500000", "content-apply", 5_000);
    expect(runLine([auto, mine], "example-org/example-site").full).toBe(true);
    const after = runLine([{ ...auto, state: "passed" as const }, mine], "example-org/example-site");
    expect(after.active?.id).toBe(mine.id);
    expect(after.waiting).toBeNull();
    expect(after.full).toBe(false);
    expect(whyCannotQueue([{ ...auto, state: "passed" as const }, mine], "example-org/example-site", NOW)).toBeNull();
  });
  it("keeps other projects out of the line", () => {
    const other = mk("gh-1", "update", 60_000, "running", "example-org/other");
    expect(runLine([other], "example-org/example-site")).toEqual({ active: null, waiting: null, full: false });
  });
});

describe("ticks stay enabled while busy", () => {
  const src = readFileSync(new URL("../components/ContentPushButtons.tsx", import.meta.url), "utf8");
  it("tick boxes and Tick all / Untick all have no disabled state at all", () => {
    expect(src).not.toMatch(/type="checkbox"[^>]*disabled/);
    expect(src).not.toMatch(/disabled=\{[^}]*\}\s+onClick=\{\(\) => setKind/);
    expect(src).not.toMatch(/tickable/);
  });
  it("the three run buttons are not turned off by a running run", () => {
    expect(src).not.toMatch(/runFor|\brun\b\s*&&/);
  });
});

describe("one primary action on the content page", () => {
  it("code waiting on staging: Put live with this content; code already live: Apply only", () => {
    expect(contentMode(true)).toBe("put-live");
    expect(contentMode(false)).toBe("apply");
  });
  it("says what the action will do", () => {
    expect(modeLine("apply", 3)).toBe("Code is already live. This writes only the 3 ticked rows, nothing else.");
    expect(modeLine("put-live", 1)).toMatch(/go-live check, the approved code, then 1 ticked row/);
  });
  it("Put live with content says why it is off when the code is not approved yet", () => {
    expect(contentBlock("put-live", { ...free, approved: false })!.text).toMatch(/not been approved/);
    expect(contentBlock("put-live", { ...free, approved: true })).toBeNull();
  });
  it("never renders both buttons side by side", () => {
    const src = readFileSync(new URL("../components/ContentPushButtons.tsx", import.meta.url), "utf8");
    expect(src).not.toMatch(/3\. Put live/);
    expect(src).toMatch(/mode === "apply" \? \(/);
  });
});
