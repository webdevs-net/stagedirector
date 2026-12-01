/**
 * A deploy the stage's own script refused because the stage holds work that is not in the commit
 * (files edited on its server, or a branch someone put there). The workflow reports it as a failure
 * annotation titled "Stage has work not in git" whose message ends in "Files: a,b,c"
 * (.github/workflows/stagedirector.yml, deploy step). Nothing on the stage changed.
 */
export interface UnsavedWork {
  files: string[];
}

const MARK = /has work that is not in [0-9a-f]{7,40}, so nothing was replaced\. Files: (.*)$/;

/** Reads a run's failure note (see runFailureReason); null when it is some other failure. */
export function unsavedWorkOf(note: string | null | undefined): UnsavedWork | null {
  const m = note ? MARK.exec(note.trim()) : null;
  if (!m) return null;
  return { files: m[1].split(",").map((f) => f.trim()).filter(Boolean) };
}

/** "header.php, functions.php and 2 more": short names, at most `max`. */
export function shortFileList(files: string[], max = 3): string {
  const names = files.map((f) => f.split("/").pop() ?? f);
  if (names.length <= max) return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0] ?? "";
  return `${names.slice(0, max).join(", ")} and ${names.length - max} more`;
}
