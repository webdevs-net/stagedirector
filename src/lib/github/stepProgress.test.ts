import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { applyStepProgress, parseStepProgress, withStepReport } from "./stepProgress";
import type { ActiveRun } from "@/lib/mock";

const now = Date.parse("2026-12-13T07:00:00Z");
const run = (over: Partial<ActiveRun> = {}): ActiveRun => ({
  id: "gh-9", repo: "webdevs-net/photosurgeon-wp", projectName: "Photosurgeon", stageId: "live", stageName: "Live site", kind: "content-apply",
  startedAt: now - 600_000, step: 1, steps: ["Checking", "Backing up live's database", "Copying files", "Writing details", "Menu", "Stamping image files", "Site loads"],
  progress: 30, state: "running", finishedAt: null, runId: 9, ...over,
});

describe("parseStepProgress", () => {
  it("reads a 1-based step with label and detail", () => {
    expect(parseStepProgress(JSON.stringify({ step: 6, label: "Stamping image files", detail: "4,210 of 14,615", at: "2026-12-13T06:59:30Z" }), 7, now)).toEqual({ step: 5, label: "Stamping image files", detail: "4,210 of 14,615" });
  });
  it("refuses out-of-range, broken and stale reports", () => {
    expect(parseStepProgress(JSON.stringify({ step: 0 }), 7, now)).toBeNull();
    expect(parseStepProgress(JSON.stringify({ step: 8 }), 7, now)).toBeNull();
    expect(parseStepProgress(JSON.stringify({ step: 2.5 }), 7, now)).toBeNull();
    expect(parseStepProgress("{nope", 7, now)).toBeNull();
    expect(parseStepProgress(JSON.stringify({ step: 2, at: "2026-12-13T06:00:00Z" }), 7, now)).toBeNull();
  });
});

describe("withStepReport", () => {
  it("makes the reported step current, with its detail", () => {
    const a = withStepReport(run(), { step: 5, label: null, detail: "4,210 of 14,615" });
    expect(a.step).toBe(5);
    expect(a.stepDetail).toBe("4,210 of 14,615");
    expect(a.progress).toBe(79);
  });
  it("leaves a finished run alone", () => {
    expect(withStepReport(run({ state: "passed", step: 6 }), { step: 2, label: null, detail: null }).step).toBe(6);
  });
});

describe("applyStepProgress (file)", () => {
  const prev = process.env.STAGEDIRECTOR_STEP_PROGRESS_DIR;
  afterEach(() => { process.env.STAGEDIRECTOR_STEP_PROGRESS_DIR = prev; });
  it("reads <dir>/<run id>.json, and falls back without it", () => {
    const dir = mkdtempSync(join(tmpdir(), "sd-step-"));
    process.env.STAGEDIRECTOR_STEP_PROGRESS_DIR = dir;
    expect(applyStepProgress(run()).step).toBe(1); // no file: today's behaviour
    writeFileSync(join(dir, "9.json"), JSON.stringify({ step: 6, label: "Stamping", detail: "12 of 14,615", at: new Date().toISOString() }));
    const a = applyStepProgress(run());
    expect(a.step).toBe(5);
    expect(a.stepDetail).toBe("12 of 14,615");
    expect(applyStepProgress(run({ kind: "update" })).step).toBe(1); // only content runs
  });
});
