/**
 * Put live ran the project's go-live check (tools.preflight) first and it failed, so the workflow stopped
 * before changing anything. The workflow reports it as a failure annotation titled "Go-live check failed"
 * whose message ends in "Failed: a, b" (.github/workflows/stagedirector.yml, deploy step).
 */
export interface GoLiveCheckFailure {
  /** Names of the checks that failed, e.g. ["parity", "staging"]. */
  failed: string[];
}

const MARK = /Go-live check failed for [^\s,]+, so nothing was put live\. Failed: (.*)$/;

/** Reads a run's failure note (see runFailureReason); null when it is some other failure. */
export function goLiveCheckOf(note: string | null | undefined): GoLiveCheckFailure | null {
  const m = note ? MARK.exec(note.trim()) : null;
  if (!m) return null;
  return { failed: m[1].split(",").map((f) => f.trim()).filter((f) => f && f !== "unknown") };
}
