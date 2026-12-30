import { unsavedWorkOf } from "./unsavedWork";
import { goLiveCheckOf } from "./goLiveCheck";

/**
 * A run that Stage Director (or the project's deploy command) refused before it changed anything
 * on the stage. GitHub reports it as a plain failure, so without this the screens said
 * "Something went wrong — undone" for a deploy that never copied a file.
 *
 * Read from the run's log (src/lib/github/repo.ts runLog, lines without timestamps):
 *  - the deploy command exited 2: the workflow prints "Deploy command refused (exit 2). Nothing on
 *    <stage> changed." (engine/contract.md: 2 = refused before touching the host). The command's own
 *    reason is its last "ERROR: …" line above that.
 *  - the stage has work not in git: "<stage> has work that is not in <sha> …" (src/lib/unsavedWork.ts).
 *  - the "Check rules" job refused (pinned stage, no approval, not allowed): its "##[error]…" line.
 */
export interface Refusal {
  /** The reason in the run's own words, e.g. "LIVE has server edits that are not in git …"; null when the log gives none. */
  reason: string | null;
}

// Only the printed line: GitHub also prints the step's own script in the log (`    say "Deploy command refused …"`),
// and matching that would call every failed deploy "refused, nothing changed".
const DEPLOY_REFUSED = /^Deploy command refused \(exit 2\)/;
const ERROR_LINE = /^(?:##\[error\])?\s*ERROR:\s*(.+)$/;
// The workflow's own sentence, not its "##[error]… Files: …" annotation line (that one lists every file).
const UNSAVED = /^(\S.* has work that is not in [0-9a-f]{7,40} \(.*?\))/;
const GH_ERROR = /^##\[error\]\s*(.+)$/;
const JOB = /^=== (.+) ===$/;

// The workflow's "Deploy refused" annotation (.github/workflows/stagedirector.yml, deploy step), as
// runFailureReason/failureText return it: "<job>: Refused before changing anything on <stage>[: <reason>]".
const ANNOTATION = /Refused before changing anything on [^\s:]+(?::\s*(.+?))?\s*$/;

/** Pure: the refusal in a run's failure note (its "Deploy refused" annotation), or null. Cheaper than the log. */
export function refusalFromNote(note: string | null | undefined): Refusal | null {
  const m = note ? ANNOTATION.exec(note.trim()) : null;
  return m ? { reason: m[1]?.trim() || null } : null;
}

/** Pure: the refusal a run's log shows, or null when the run was not refused (or the log does not say). */
export function refusalFromLog(lines: string[]): Refusal | null {
  const i = lines.findIndex((l) => DEPLOY_REFUSED.test(l));
  if (i >= 0) {
    for (let j = i - 1; j >= 0; j--) {
      const m = ERROR_LINE.exec(lines[j].trim());
      if (m) return { reason: m[1].trim() };
    }
    return { reason: null };
  }
  for (const l of lines) {
    const m = UNSAVED.exec(l.trim());
    if (m) return { reason: `${m[1]}.` };
  }
  let job = "";
  for (const l of lines) {
    const head = JOB.exec(l.trim());
    if (head) {
      job = head[1];
      continue;
    }
    const m = /check rules/i.test(job) ? GH_ERROR.exec(l.trim()) : null;
    if (m && !/^Process completed with exit code/.test(m[1])) return { reason: m[1].trim() };
  }
  return null;
}

/**
 * True when a failure note has its own banner with a button ("Overwrite anyway", "Put live anyway"). That banner
 * reads the note, so it must stay as it is and never be replaced by the plain refusalNote.
 */
export function noteHasOwnBanner(note: string | null | undefined): boolean {
  return !!unsavedWorkOf(note) || !!goLiveCheckOf(note);
}

const PREFIX = "Refused before changing anything";

/** The history note for a refused run: "Refused before changing anything: <reason>". */
export function refusalNote(r: Refusal): string {
  return r.reason ? `${PREFIX}: ${r.reason}` : `${PREFIX}.`;
}

/** True when a history note says the run was refused (this module's note, or work not in git). */
export function isRefusedNote(note: string | null | undefined): boolean {
  return !!note && (note.startsWith(PREFIX) || noteHasOwnBanner(note));
}

/** Headline for a refused run: "Not put live: Stage Director stopped before changing anything". */
export function refusedTitle(kind: string, stageName: string, short = false): string {
  const what = kind === "put-live" ? "Not put live" : kind === "undo" ? "Not undone" : `${stageName} not updated`;
  return short ? `${what} — nothing changed` : `${what}: Stage Director stopped before changing anything`;
}
