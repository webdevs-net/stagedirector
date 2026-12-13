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
  pin: "A pin",
  unpin: "An unpin",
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
 * What a run that is going is, in a sentence: what it is, who started it, when, and the GitHub link
 * when known. A run that is only waiting for its runner says so (it is waiting, not stuck on us).
 */
export function describeBlockingRun(run: Pick<ActiveRun, "kind" | "startedAt" | "by" | "url" | "runId" | "waitingForRunner" | "id">, now = Date.now()): { text: string; url?: string; linkLabel?: string } {
  const what = KIND_LABEL[run.kind];
  const who = run.by && run.by !== "auto" ? ` by ${run.by}` : run.by === "auto" ? " automatically" : "";
  const waiting = run.waitingForRunner ? ` It is still waiting for the ${run.waitingForRunner} runner to pick it up.` : "";
  const starting = run.id.startsWith("pending-") ? " It was just sent and GitHub has not listed it yet." : "";
  return {
    text: `${what} is running${who}, started ${ago(Math.max(0, now - run.startedAt))}.${waiting}${starting}`,
    ...(run.url ? { url: run.url, linkLabel: run.runId ? `Run #${run.runId} on GitHub` : "Run on GitHub" } : {}),
  };
}

export type ContentButton = "preview" | "apply" | "put-live" | "confirm";

export interface ContentState {
  /** A press is being sent right now. */
  working: boolean;
  canApply: boolean;
  /** Why the viewer cannot apply: not a code owner, preview too old, preview already used… */
  applyNote: string | null;
  changes: number;
  hasPreview: boolean;
  /** Rows ticked on the preview. */
  selected?: number;
  /** Put live with content only: is the waiting code change approved by a code owner? Unset = not asked. */
  approved?: boolean;
}

/** The one action the content page offers: code still waiting goes live with the content; otherwise just the content. */
export type ContentMode = "put-live" | "apply";
export const contentMode = (codeWaiting: boolean): ContentMode => (codeWaiting ? "put-live" : "apply");

/** A short line saying what the one action will do. */
export function modeLine(mode: ContentMode, rows: number): string {
  const r = `${rows.toLocaleString("en-US")} ticked ${rows === 1 ? "row" : "rows"}`;
  return mode === "put-live"
    ? `Code changes are waiting on staging too. One run: the go-live check, the approved code, then ${r}.`
    : `Code is already live. This writes only ${r === "0 ticked rows" ? "the ticked rows" : `the ${r}`}, nothing else.`;
}

/**
 * Why a button on the Push content page is disabled, or null when it is not. A run that is going never
 * disables a button: the press waits in line behind it (see `runLine`). Never "nothing": a disabled button
 * always has a reason the person can read.
 */
export function contentBlock(button: ContentButton, s: ContentState): { text: string; url?: string; linkLabel?: string } | null {
  if (s.working) return { text: "Sending your request to GitHub…" };
  if (button === "preview" || button === "confirm") return null;
  if (!s.hasPreview) return { text: "Run a preview first. Apply writes exactly the preview you looked at." };
  if (!s.canApply) return { text: s.applyNote ?? "Only a code owner can do this." };
  if (s.selected === 0 && s.changes > 0) return { text: "No row is ticked. Tick the rows you want written to live." };
  if (button === "put-live" && s.approved === false) return { text: "The code change waiting on staging has not been approved yet. A code owner approves it first (Review and approve on the Overview), then this goes live with the content." };
  if (button === "put-live" && s.changes === 0) return { text: "This preview changes no content rows, so there is nothing to put live. Use Put live for the code." };
  return null;
}

/** The one-line description of what Preview does. */
export const PREVIEW_HELP = "Exports staging's content (the rows the site's scripts define) and does a dry run of the import on live. It changes nothing on live.";

type LineRun = Pick<ActiveRun, "id" | "repo" | "kind" | "startedAt" | "by" | "url" | "runId" | "waitingForRunner" | "state">;

/**
 * The line of runs on one project. GitHub runs one at a time per project (the workflow's concurrency group)
 * and holds ONE run waiting behind it: `active` is the run going, `waiting` the one queued behind it. `full`
 * means the waiting place is taken, so another press must not be sent (GitHub would silently replace the
 * waiting run with it).
 */
export function runLine<T extends LineRun>(runs: T[], repo: string): { active: T | null; waiting: T | null; full: boolean } {
  const going = runs.filter((r) => r.repo === repo && r.state === "running").sort((a, b) => a.startedAt - b.startedAt);
  return { active: going[0] ?? null, waiting: going[1] ?? null, full: going.length >= 2 };
}

/** An error to show (and refuse with) when the waiting place is taken; null when a press can go in the line. */
export function whyCannotQueue(runs: LineRun[], repo: string, now = Date.now()): { text: string; url?: string; linkLabel?: string } | null {
  const { active, waiting, full } = runLine(runs, repo);
  if (!full || !waiting || !active) return null;
  const w = describeBlockingRun({ ...waiting, id: waiting.id }, now);
  return {
    text: `${KIND_LABEL[waiting.kind]} is already waiting behind ${KIND_LABEL[active.kind].toLowerCase()}, and GitHub holds only one waiting run, so another would replace it. Cancel the waiting one, or wait for ${KIND_LABEL[active.kind].toLowerCase()} to end.`,
    ...(w.url ? { url: w.url, linkLabel: w.linkLabel } : {}),
  };
}

/** Headline of a run that waits in line, for the run window and the page. */
export function queuedTitle(waiting: Pick<ActiveRun, "kind">, active: Pick<ActiveRun, "kind">): string {
  return `Queued: ${KIND_LABEL[waiting.kind].toLowerCase()} waits for ${KIND_LABEL[active.kind].toLowerCase()}`;
}

/** "the content apply", "the update": a run named as the one another waits behind. */
export function theRun(kind: ActiveRun["kind"]): string {
  const l = KIND_LABEL[kind];
  // "Put live" has no article: "put live", not "the put live".
  return /^(an?|the) /i.test(l) ? l.replace(/^(an?|the) /i, "the ").replace(/^the (.)/, (_, c: string) => `the ${c.toLowerCase()}`) : l.toLowerCase();
}

/**
 * Pure: a project runs one run at a time (one concurrency group), so a run with no job started while another of the
 * same project is going waits behind that one. Mark it, naming the run it waits for. Mutates and returns `runs`.
 */
export function markWaitingBehind<T extends Pick<ActiveRun, "repo" | "state" | "kind" | "startedAt" | "notStarted" | "waitingBehind" | "waitingForRunner">>(runs: T[]): T[] {
  for (const r of runs) {
    if (r.state !== "running" || !r.notStarted) continue;
    const ahead = runs.filter((o) => o !== r && o.repo === r.repo && o.state === "running" && !o.notStarted && o.startedAt <= r.startedAt).sort((a, b) => a.startedAt - b.startedAt)[0];
    if (!ahead) continue;
    r.waitingBehind = theRun(ahead.kind);
    delete r.waitingForRunner; // it waits for that run, not for a runner
  }
  return runs;
}

/** The time a run shows: waiting time while it waits, else the time since its first job started. */
export function runClock(r: Pick<ActiveRun, "startedAt" | "finishedAt" | "jobStartedAt" | "notStarted">, now: number): string {
  const from = r.notStarted ? r.startedAt : r.jobStartedAt ?? r.startedAt;
  const s = Math.max(0, Math.round(((r.finishedAt ?? now) - from) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The line a run that has not started shows instead of a step. */
export function notStartedText(r: Pick<ActiveRun, "waitingBehind" | "waitingForRunner" | "id">): string {
  if (r.waitingBehind) return `Waiting for ${r.waitingBehind} to finish`;
  if (r.id.startsWith("pending-")) return "Sent to GitHub, waiting for it to start";
  if (r.waitingForRunner) return `Waiting for the ${r.waitingForRunner} runner`;
  return "Waiting for a runner to pick it up";
}

/** A run's name without its article, for "Up next: content preview". */
export function nextLabel(kind: ActiveRun["kind"]): string {
  return KIND_LABEL[kind].replace(/^(an?|the) /i, "").replace(/^./, (c) => c.toLowerCase());
}

/** Said while a run is going and nothing waits yet: pressing is fine. */
export const QUEUE_HELP = "Pressing a button now puts your run in line. It starts by itself when this one ends.";
