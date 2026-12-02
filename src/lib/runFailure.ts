/**
 * A run Stage Director started that ended in failure (src/lib/github/runs.ts latestFailure), told in
 * plain words: what failed, why (GitHub's annotation, else the log's first error line, else the failing
 * step), the link, and whether anything could have been written to live.
 */
export interface RunFailure {
  runId: number;
  url: string;
  /** "preview", "apply", "put live"… what the person pressed. */
  what: string;
  at: string;
  /** The failing job, e.g. "Check rules". */
  job: string | null;
  step: string | null;
  reason: string | null;
  /** True when the failing job is the gate (Check rules), which runs before any deploy or write step. */
  nothingWritten: boolean;
}

const GH_ERROR = /^##\[error\]\s*(.+)$/;
const TOOL_ERROR = /^(?:gh|git|ssh|curl|wp|ERROR|Error|error)[:\s]\s*(.+)$/;
const EXIT = /^Process completed with exit code/;

/** Pure: the first line of a run's log that says what went wrong (GitHub's `##[error]`, else a tool's own error line). */
export function failureFromLog(lines: string[]): string | null {
  const clean = lines.map((l) => l.trim());
  for (const l of clean) {
    const m = GH_ERROR.exec(l);
    if (m && !EXIT.test(m[1])) return m[1].trim().slice(0, 400);
  }
  for (const l of clean) {
    if (TOOL_ERROR.test(l)) return l.slice(0, 400);
  }
  return null;
}

/** The gate job: it checks rules (and, for Apply, the preview run's annotations) before any step that writes. */
export const isGateJob = (job: string | null | undefined): boolean => !!job && /check rules/i.test(job);

/** One sentence the page shows under "Apply stopped": the reason, or the failing step, or a plain fallback. */
export function failureSentence(f: Pick<RunFailure, "reason" | "job" | "step">): string {
  if (f.reason) return f.reason;
  if (f.step) return `The step "${f.step}"${f.job ? ` in ${f.job}` : ""} failed. GitHub gave no message; the run's log has the detail.`;
  return "GitHub reports the run as failed but gave no reason. The run's log has the detail.";
}

/** Headline: "Apply stopped: the run failed". Never used for a run that is only queued or running. */
export function failureTitle(f: Pick<RunFailure, "what">): string {
  return `${f.what[0].toUpperCase()}${f.what.slice(1)} stopped: the run failed`;
}

/** History note helper: true when a failed run's note names the gate job, so nothing reached live. */
export function noteIsGateFailure(note: string | null | undefined): boolean {
  return !!note && /^check rules:/i.test(note.trim());
}

export const NOTHING_WRITTEN = "Nothing was written to live.";

/** The newest run, when it ended in failure. A queued or running newest run hides older failures: it is not a failure, and the older one is already answered by it. */
export function failureToShow<T extends { state: string }>(newestFirst: T[]): T | null {
  const newest = newestFirst[0];
  return newest && newest.state === "failed" ? newest : null;
}
