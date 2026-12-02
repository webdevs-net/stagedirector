import type { ActiveRun } from "./mock";

/** What a run is, in plain words ("Preview", "Apply", "Put live"…). */
export const KIND_LABEL: Record<ActiveRun["kind"], string> = {
  update: "An update",
  "put-live": "Put live",
  undo: "An undo",
  "clear-cache": "A cache clear",
  snapshot: "A backup",
  "copy-live": "Copy live to staging",
  "content-preview": "A content preview",
  "content-apply": "A content apply",
  preflight: "The go-live check",
};

function ago(ms: number): string {
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "less than a minute ago";
  if (m === 1) return "1 minute ago";
  if (m < 60) return `${m} minutes ago`;
  const h = Math.floor(m / 60);
  return h === 1 ? "1 hour ago" : `${h} hours ago`;
}

/**
 * Why a run that is going blocks the buttons, in a sentence: what it is, who started it, when,
 * and the GitHub link when known. A run that is only queued says so (it is waiting, not stuck on us).
 */
export function describeBlockingRun(run: Pick<ActiveRun, "kind" | "startedAt" | "by" | "url" | "runId" | "waitingForRunner" | "id">, now = Date.now()): { text: string; url?: string; linkLabel?: string } {
  const what = KIND_LABEL[run.kind];
  const who = run.by && run.by !== "auto" ? ` by ${run.by}` : run.by === "auto" ? " automatically" : "";
  const waiting = run.waitingForRunner ? ` It is still waiting for the ${run.waitingForRunner} runner to pick it up.` : "";
  const starting = run.id.startsWith("pending-") ? " It was just sent and GitHub has not listed it yet." : "";
  return {
    text: `${what} is running${who}, started ${ago(Math.max(0, now - run.startedAt))}. Buttons wake up when it ends.${waiting}${starting}`,
    ...(run.url ? { url: run.url, linkLabel: run.runId ? `Run #${run.runId} on GitHub` : "Run on GitHub" } : {}),
  };
}

export type ContentButton = "preview" | "apply" | "put-live" | "confirm";

export interface ContentState {
  /** The run that is going on this project, if any. */
  run?: Pick<ActiveRun, "kind" | "startedAt" | "by" | "url" | "runId" | "waitingForRunner" | "id"> | null;
  /** A press is being sent right now. */
  working: boolean;
  canApply: boolean;
  /** Why the viewer cannot apply: not a code owner, preview too old, preview already used… */
  applyNote: string | null;
  changes: number;
  hasPreview: boolean;
  /** Rows ticked on the preview. */
  selected?: number;
}

/**
 * Why a button on the Push content page is disabled, or null when it is not. `url` is the GitHub run to
 * link to. Never "nothing": a disabled button always has a reason the person can read.
 */
export function contentBlock(button: ContentButton, s: ContentState, now = Date.now()): { text: string; url?: string; linkLabel?: string } | null {
  if (s.run) return describeBlockingRun(s.run, now);
  if (s.working) return { text: "Sending your request to GitHub…" };
  if (button === "preview" || button === "confirm") return null;
  if (!s.hasPreview) return { text: "Run a preview first. Apply writes exactly the preview you looked at." };
  if (!s.canApply) return { text: s.applyNote ?? "Only a code owner can do this." };
  if (s.selected === 0 && s.changes > 0) return { text: "No row is ticked. Tick the pages and posts you want written to live." };
  if (button === "put-live" && s.changes === 0) return { text: "This preview changes no pages or posts, so there is no content to put live. Use Put live for the code." };
  return null;
}

/** The one-line description of what Preview does. */
export const PREVIEW_HELP = "Exports staging's pages and posts and does a dry run of the import on live. It changes nothing on live.";
