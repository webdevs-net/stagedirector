import { describe, expect, it } from "vitest";
import { failureFromLog, failureSentence, failureTitle, failureToShow, isGateJob, noteIsGateFailure } from "./runFailure";
import { verbOf } from "./runResult";
import { readFileSync } from "node:fs";
import type { ActivityEvent } from "./types";

describe("failed run shows its reason", () => {
  it("takes the first real ##[error] line, not the exit-code one", () => {
    const log = ["Run gh api checks", "gh: Resource not accessible by integration (HTTP 403)", "##[error]Process completed with exit code 1."];
    expect(failureFromLog(log)).toBe("gh: Resource not accessible by integration (HTTP 403)");
    expect(failureFromLog(["##[error]Process completed with exit code 1.", "##[error]Preview run 5 is not the newest"])).toBe("Preview run 5 is not the newest");
  });
  it("falls back to the failing step, then to a plain sentence", () => {
    expect(failureSentence({ reason: null, job: "Check rules", step: "Check the preview" })).toMatch(/step "Check the preview" in Check rules failed/);
    expect(failureSentence({ reason: "boom", job: null, step: null })).toBe("boom");
    expect(failureSentence({ reason: null, job: null, step: null })).toMatch(/no reason/);
    expect(failureTitle({ what: "apply" })).toBe("Apply stopped: the run failed");
  });
  it("knows the gate job, so the page can say nothing was written", () => {
    expect(isGateJob("Check rules")).toBe(true);
    expect(isGateJob("deploy live")).toBe(false);
    expect(noteIsGateFailure("Check rules: gh: Resource not accessible by integration (HTTP 403)")).toBe(true);
    expect(noteIsGateFailure("deploy live: the step \"Run deploy\" failed.")).toBe(false);
  });
  it("History says a content run failed", () => {
    const e = (action: ActivityEvent["action"]) => ({ action, result: "failed" as const });
    expect(verbOf(e("content-apply"))).toBe("apply failed");
    expect(verbOf(e("content-preview"))).toBe("preview failed");
  });
});

describe("queued is not failed", () => {
  it("shows no failure for a queued or running newest run, even with an older failure behind it", () => {
    expect(failureToShow([{ state: "queued" }, { state: "failed" }])).toBeNull();
    expect(failureToShow([{ state: "running" }, { state: "failed" }])).toBeNull();
    expect(failureToShow([{ state: "passed" }, { state: "failed" }])).toBeNull();
    expect(failureToShow([{ state: "stopped" }])).toBeNull();
  });
  it("shows the newest finished run when it failed", () => {
    const f = { state: "failed", id: 1 };
    expect(failureToShow([f, { state: "passed" }])).toBe(f);
  });
});

describe("a queued run whose preview went stale while waiting refuses loudly", () => {
  const gate = readFileSync(new URL("../../.github/workflows/stagedirector.yml", import.meta.url), "utf8");
  it("the gate re-checks the preview when the run really starts, with a plain reason", () => {
    expect(gate).toMatch(/fail "Preview run \$PREVIEW_RUN is no longer the newest, or was already applied\. Run a preview again\."/);
    expect(gate).toMatch(/fail "Preview run \$PREVIEW_RUN was made at /);
    expect(gate).toMatch(/fail "Row \$id is not in preview run/);
  });
  it("shows that reason in red, with 'nothing was written', not as a silent stop", () => {
    const log = ["Check rules", "##[error]Preview run 46979001 is no longer the newest, or was already applied. Run a preview again.", "##[error]Process completed with exit code 1."];
    const reason = failureFromLog(log);
    expect(reason).toMatch(/no longer the newest/);
    expect(isGateJob("Check rules")).toBe(true);
    expect(failureSentence({ reason, job: "Check rules", step: null })).toMatch(/Run a preview again/);
  });
});
