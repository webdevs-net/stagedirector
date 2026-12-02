import type { ActivityEvent, StageStatus } from "@/lib/types";
import { isRefusedNote } from "./refusal";

const VERB: Record<ActivityEvent["action"], string> = {
  push: "updated", approve: "approved", pin: "pinned", unpin: "unpinned", undo: "put back", stop: "paused", request: "asked for review", decline: "request declined", "clear-cache": "cache cleared", snapshot: "backed up", "copy-live": "copied live into", "content-preview": "content previewed", "content-apply": "content pushed", preflight: "go-live checked", check: "checked",
};

/** "updated", or what really happened when the run did not pass ("update failed", "updating"…). */
export function verbOf(e: Pick<ActivityEvent, "action" | "result"> & { note?: string }): string {
  if (e.action === "push" || e.action === "undo") {
    const what = e.action === "push" ? "update" : "undo";
    if (e.result === "failed" && isRefusedNote(e.note)) return `${what} refused`;
    if (e.result === "failed") return `${what} failed`;
    if (e.result === "stopped") return `${what} stopped`;
    if (e.result === "queued" || e.result === "running") return e.action === "push" ? "updating" : "undoing";
  }
  if (e.action === "content-preview" || e.action === "content-apply") {
    const what = e.action === "content-preview" ? "preview" : "apply";
    if (e.result === "failed") return `${what} failed`;
    if (e.result === "stopped") return `${what} stopped`;
    if (e.result === "queued" || e.result === "running") return `${what} running`;
  }
  return VERB[e.action];
}

/** Dot colour for a history row: red when something broke, amber when it stopped or was refused (nothing changed). */
export function resultDot(e: Pick<ActivityEvent, "result" | "note">): string {
  if (e.result === "failed" && isRefusedNote(e.note)) return "bg-amber-dot";
  if (e.result === "failed" || e.result === "undone") return "bg-red-dot";
  return e.result === "stopped" ? "bg-amber-dot" : "bg-teal-dot";
}

/**
 * The newest update or undo of each stage, when it failed and nothing has succeeded on that stage
 * since: what the overview warns about. `events` are newest first (as getActivity returns them).
 */
export function unresolvedFailures(events: ActivityEvent[], stages: Pick<StageStatus, "stageId" | "deployedAt">[]): ActivityEvent[] {
  const out: ActivityEvent[] = [];
  for (const s of stages) {
    const newest = events.find((e) => e.stageId === s.stageId && (e.action === "push" || e.action === "undo"));
    if (!newest || newest.result !== "failed") continue;
    if (s.deployedAt && Date.parse(s.deployedAt) >= Date.parse(newest.at)) continue;
    out.push(newest);
  }
  return out;
}
