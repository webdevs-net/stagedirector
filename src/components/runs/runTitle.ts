import type { ActiveRun } from "@/lib/data";
import { goLiveCheckOf } from "@/lib/goLiveCheck";
import { refusedTitle } from "@/lib/refusal";

const VERB: Record<ActiveRun["kind"], string> = { update: "Updating", "put-live": "Putting live:", undo: "Undoing on", "clear-cache": "Clearing cache on", snapshot: "Backing up", "copy-live": "Copying live into", "content-preview": "Previewing content for", "content-apply": "Pushing content to", preflight: "Checking before going live:", pin: "Pinning", unpin: "Unpinning" };

/** Headline for a run; `short` for the minimised pill. */
export function runTitle(r: ActiveRun, short = false) {
  if (r.state === "passed") return r.kind === "clear-cache" ? "Cache cleared" : r.kind === "snapshot" ? "Backup saved" : r.kind === "copy-live" ? `Live copied into ${r.stageName}` : r.kind === "preflight" ? "Ready to go live" : r.kind === "content-preview" ? "Content preview ready" : r.kind === "content-apply" ? `Content pushed to ${r.stageName}` : r.kind === "pin" ? `${r.stageName} pinned` : r.kind === "unpin" ? `${r.stageName} unpinned` : `${r.stageName} updated`;
  if (r.state === "refused") return refusedTitle(r.kind, r.stageName, short);
  if (r.state === "failed") {
    if (r.kind === "preflight") return "Not ready to go live: see the checks";
    if (r.kind === "content-preview") return "Preview failed";
    if (goLiveCheckOf(r.failure?.reason)) return short ? "Not put live" : "Not put live: the go-live check failed";
    if (r.failure?.nothingWritten) return short ? "Stopped — nothing written" : "Stopped at the rules check — nothing was written";
    if (r.kind === "content-apply") return "Apply failed — read why below";
    return "Something went wrong — undone";
  }
  if (r.state === "stopped") return "Stopped — nothing changed";
  return `${VERB[r.kind]} ${r.stageName.toLowerCase()}…`;
}
