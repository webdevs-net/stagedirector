import { describe, expect, it } from "vitest";
import { mapProgress } from "./github/progress";
import { toActiveRun } from "./github/runs";
import { CONTENT_APPLY_STEPS, CONTENT_PREVIEW_STEPS, contentSteps, ownLabelStep, projectContentSteps } from "./runSteps";
import type { ProjectConfig } from "./types";

const own = { tools: { pushContent: { preview: "p", apply: "a", previewSteps: ["Reading photos", "Comparing with live", "Checking the menu"], applySteps: ["Checking the export", "Backing up", "Copying files", "Writing", "Making sure the site still loads"] } } };
const plain = { tools: { pushContent: { preview: "p", apply: "a" } } };

describe("content run steps", () => {
  it("uses the project's own labels when it lists them", () => {
    expect(contentSteps("content-preview", own)).toEqual(own.tools.pushContent.previewSteps);
    expect(contentSteps("content-apply", own)).toEqual(own.tools.pushContent.applySteps);
  });

  it("falls back to general wording that says content, not pages and posts", () => {
    expect(contentSteps("content-preview", plain)).toEqual(CONTENT_PREVIEW_STEPS);
    expect(contentSteps("content-apply", null)).toEqual(CONTENT_APPLY_STEPS);
    expect([...CONTENT_PREVIEW_STEPS, ...CONTENT_APPLY_STEPS].join(" ")).not.toMatch(/pages and posts/);
    expect(projectContentSteps("content-preview", { tools: { pushContent: { preview: "p", apply: "a", previewSteps: [] } } })).toBeNull();
    expect(projectContentSteps("update", own)).toBeNull();
  });

  it("places own labels by the workflow phase it can see: first while checking, second while the command runs, last while finishing", () => {
    expect(ownLabelStep(0, 5)).toBe(0);
    expect(ownLabelStep(1, 5)).toBe(1);
    expect(ownLabelStep(2, 5)).toBe(1);
    expect(ownLabelStep(3, 5)).toBe(4);
    expect(ownLabelStep(2, 1)).toBe(0);
    expect(ownLabelStep(3, 2)).toBe(1);
  });

  it("maps a running main command to the second own label, not to a fixed index", () => {
    const jobs = [
      { name: "Check rules", status: "completed", conclusion: "success", steps: [{ name: "Apply rules", status: "completed", conclusion: "success" }] },
      { name: "content-apply live", status: "in_progress", conclusion: null, steps: [{ name: "Set up job", status: "completed", conclusion: "success" }, { name: "Run content-apply", status: "in_progress", conclusion: null }] },
    ];
    const steps = own.tools.pushContent.applySteps;
    expect(mapProgress(jobs, steps, true).step).toBe(1);
    expect(mapProgress(jobs, CONTENT_APPLY_STEPS).step).toBe(2);
  });

  it("a content run on GitHub shows the project's labels", () => {
    const config = { version: 1, name: "Photos", branch: "main", stages: [{ id: "staging", name: "Staging", pushers: "everyone", trigger: "manual" }, { id: "live", name: "Live", pushers: "code-owners", trigger: "manual" }], ...own } as unknown as ProjectConfig;
    const r = { id: 7, action: "content-preview", stageId: "live", commit: "abc", by: "rc", state: "running", url: "https://github.com/x/y/actions/runs/7", startedAt: new Date().toISOString() } as Parameters<typeof toActiveRun>[0];
    const a = toActiveRun(r, config, "x/y", [], null);
    expect(a?.steps).toEqual(own.tools.pushContent.previewSteps);
    const b = toActiveRun(r, { ...config, tools: plain.tools } as ProjectConfig, "x/y", [], null);
    expect(b?.steps).toEqual(CONTENT_PREVIEW_STEPS);
  });

  it("a run held by GitHub (no job started) is not started; the clock starts with its first job", () => {
    const config = { version: 1, name: "Photos", branch: "main", stages: [{ id: "staging", name: "Staging", pushers: "everyone", trigger: "auto" }], ...own } as unknown as ProjectConfig;
    const r = { id: 8, action: "deploy", stageId: "staging", commit: "abc", by: "auto", state: "queued", url: "u", startedAt: "2026-12-13T06:18:34Z" } as Parameters<typeof toActiveRun>[0];
    expect(toActiveRun(r, config, "x/y", [], null)?.notStarted).toBe(true);
    expect(toActiveRun(r, config, "x/y", [{ name: "Check rules", status: "queued", conclusion: null, startedAt: null }], null)?.notStarted).toBe(true);
    const going = toActiveRun({ ...r, state: "running" }, config, "x/y", [{ name: "Check rules", status: "in_progress", conclusion: null, startedAt: "2026-12-13T06:22:22Z", steps: [{ name: "Set up job", status: "in_progress", conclusion: null }] }], null);
    expect(going?.notStarted).toBeUndefined();
    expect(going?.jobStartedAt).toBe(Date.parse("2026-12-13T06:22:22Z"));
  });
});
