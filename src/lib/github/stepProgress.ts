import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ActiveRun } from "@/lib/mock";

// A content command's own step report (engine/contract.md "tools.pushContent", step reports). The workflow sees only
// "the command is running", so without this the run window showed the second label for the whole command (Photosurgeon:
// "Backing up live's database" for 10+ minutes while it stamped image files). A command on a runner on this machine
// writes ~/.stagedirector/progress/<GitHub run id>.json:
//   {"step": 3, "label": "Writing photo details", "detail": "1,204 of 2,747", "at": "<ISO>"}
// `step` is 1-based into the project's previewSteps / applySteps. Display only; a missing, broken or stale file
// falls back to the workflow's phases.

/** A report older than this is ignored (the command died, or the file is left over). */
export const STEP_PROGRESS_FRESH_MS = 30 * 60_000;

/** STAGEDIRECTOR_STEP_PROGRESS_DIR, else ~/.stagedirector/progress; null when set to "off" (tests). */
export function stepProgressDir(): string | null {
  const v = process.env.STAGEDIRECTOR_STEP_PROGRESS_DIR;
  if (v === "off") return null;
  return v || join(homedir(), ".stagedirector", "progress");
}

export interface StepReport {
  /** 0-based index into the run's steps. */
  step: number;
  label: string | null;
  detail: string | null;
}

/** Pure: the report in `text` for a run with `count` steps, or null when it is not a usable, fresh report. */
export function parseStepProgress(text: string | null, count: number, now = Date.now()): StepReport | null {
  if (!text || count < 1) return null;
  let o: { step?: unknown; label?: unknown; detail?: unknown; at?: unknown };
  try {
    o = JSON.parse(text);
  } catch {
    return null;
  }
  if (!o || typeof o !== "object" || typeof o.step !== "number" || !Number.isInteger(o.step) || o.step < 1 || o.step > count) return null;
  if (typeof o.at === "string") {
    const at = Date.parse(o.at);
    if (!Number.isFinite(at) || now - at > STEP_PROGRESS_FRESH_MS) return null;
  }
  const clean = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.replace(/\s+/g, " ").trim().slice(0, max) : null);
  return { step: o.step - 1, label: clean(o.label, 120), detail: clean(o.detail, 120) };
}

/** Pure: the run with its report applied (steps before it ticked, it current, its detail shown). */
export function withStepReport(a: ActiveRun, rep: StepReport | null): ActiveRun {
  if (!rep || a.state !== "running") return a;
  return { ...a, step: rep.step, progress: Math.max(a.progress, Math.min(99, Math.round(((rep.step + 0.5) / a.steps.length) * 100))), ...(rep.detail ? { stepDetail: rep.detail } : {}) };
}

/** A running content preview or apply, followed from its command's own report when there is one. Never throws. */
export function applyStepProgress(a: ActiveRun): ActiveRun {
  if (a.state !== "running" || !a.runId || (a.kind !== "content-preview" && a.kind !== "content-apply")) return a;
  const dir = stepProgressDir();
  if (!dir) return a;
  let text: string | null = null;
  try {
    text = readFileSync(join(dir, `${a.runId}.json`), "utf8");
  } catch {
    return a;
  }
  return withStepReport(a, parseStepProgress(text, a.steps.length));
}
