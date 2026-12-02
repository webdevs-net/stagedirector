import { describe, expect, it } from "vitest";
import { MemoryStore } from "./store";
import { parseRunTitle, runState } from "./repo";

const A = "a".repeat(40);

describe("MemoryStore", () => {
  it("keeps the latest approval until a push that landed uses it", async () => {
    const s = new MemoryStore();
    await s.append("o/r", { at: "1", actor: "alex", action: "approve", stageId: "live", commit: A }, { commit: A, stageId: "live", by: "alex", at: "1" });
    expect((await s.latestApproval("o/r", "live"))?.commit).toBe(A);
    // Pressing Release records "queued"; that alone (it may be refused) keeps the approval.
    await s.append("o/r", { at: "2", actor: "alex", action: "push", stageId: "live", commit: A, result: "queued" });
    expect((await s.latestApproval("o/r", "live"))?.commit).toBe(A);
    await s.append("o/r", { at: "3", actor: "alex", action: "push", stageId: "live", commit: A, result: "passed" });
    expect(await s.latestApproval("o/r", "live")).toBeNull();
  });
  it("a request is never an approval", async () => {
    const s = new MemoryStore();
    await s.append("o/r", { at: "1", actor: "claude:alex", action: "request", stageId: "live", commit: A });
    expect(await s.latestApproval("o/r", "live")).toBeNull();
  });
  it("tracks pins", async () => {
    const s = new MemoryStore();
    await s.append("o/r", { at: "1", actor: "d", action: "pin", stageId: "staging" });
    expect(await s.pinned("o/r", "staging")).toBe(true);
    await s.append("o/r", { at: "2", actor: "d", action: "unpin", stageId: "staging" });
    expect(await s.pinned("o/r", "staging")).toBe(false);
    expect((await s.list("o/r")).map((e) => e.action)).toEqual(["unpin", "pin"]);
  });
});

describe("runs", () => {
  it("parses run titles", () => {
    expect(parseRunTitle(`stagedirector deploy live ${A} by alex`)).toEqual({ action: "deploy", stageId: "live", commit: A, by: "alex" });
    expect(parseRunTitle("something else")).toBeNull();
  });
  it("maps run states", () => {
    expect(runState("queued", null)).toBe("queued");
    expect(runState("in_progress", null)).toBe("running");
    expect(runState("completed", "success")).toBe("passed");
    expect(runState("completed", "cancelled")).toBe("stopped");
    expect(runState("completed", "failure")).toBe("failed");
  });
});
