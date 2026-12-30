/**
 * The go-live rehearsal: the project's read-only go-live check (tools.preflight), started by itself once an
 * update has landed on the stage before the last one, so a problem shows up before anyone presses Put live.
 * Pure helpers; the server side is autoGoLiveCheck in github/data.ts.
 */
export interface CheckLine {
  name: string;
  status: "ok" | "warn" | "fail";
  detail: string;
}

/** The newest go-live check run on the last stage. */
export interface GoLiveCheckView {
  runId: number;
  url: string;
  /** When it started (ISO). */
  at: string;
  /** The commit it checked. */
  commit: string;
  state: "queued" | "running" | "passed" | "failed" | "stopped" | "undone";
  checks: CheckLine[];
}

/** Reads the `STAGEDIRECTOR_PREFLIGHT=<check>\t<ok|warn|fail>\t<detail>` lines of a run's log; a check named twice counts once (the last). */
export function parsePreflight(lines: string[]): CheckLine[] {
  const out = new Map<string, CheckLine>();
  for (const l of lines) {
    const m = /^STAGEDIRECTOR_PREFLIGHT=([^\t]+)\t(ok|warn|fail)(?:\t(.*))?$/.exec(l.trimEnd());
    if (m) out.set(m[1], { name: m[1], status: m[2] as CheckLine["status"], detail: m[3] ?? "" });
  }
  return [...out.values()];
}

export interface RehearsalFacts {
  /** The stage before the last one: what a Put live would send. */
  staging: { commit: string | null; deployedAt: string | null; behindBy: number } | null;
  live: { commit: string | null; pinned: boolean } | null;
  check: Pick<GoLiveCheckView, "at" | "commit" | "state" | "checks"> | null;
}

/**
 * off: nothing to rehearse (nothing waits, live is pinned, or staging still has updates to take).
 * due: no check of what is on staging now. unfinished: it ended without naming a failed check (or was stopped).
 */
export type RehearsalState = "off" | "due" | "running" | "ready" | "not-ready" | "unfinished";

/** Server edits and backups move on without a deploy, so a check counts for a day (as a content preview does). */
export const REHEARSAL_MAX_AGE_MS = 24 * 3600_000;

export function rehearsalState(f: RehearsalFacts, now = Date.now()): RehearsalState {
  const { staging, live, check } = f;
  if (!staging?.commit || !live || live.pinned || staging.commit === live.commit || staging.behindBy > 0) return "off";
  if (check && (check.state === "queued" || check.state === "running")) return "running";
  if (!check || check.commit !== staging.commit) return "due";
  const at = Date.parse(check.at);
  if (!Number.isFinite(at) || now - at > REHEARSAL_MAX_AGE_MS) return "due";
  if (staging.deployedAt && Date.parse(staging.deployedAt) > at) return "due";
  // A failed or stopped check newer than the last update is shown, never repeated by itself.
  if (check.state === "passed") return "ready";
  return check.state === "failed" && check.checks.some((c) => c.status === "fail") ? "not-ready" : "unfinished";
}
