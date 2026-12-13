// Pages read from a 20 s cache (swr.ts). A run that ends changes what a project page shows (the stage's
// commit, a pin, the content preview), so when a new run of a project has finished since the last look,
// drop that project's cached reads: the next page read waits for GitHub instead of showing the state
// from before the run.

/** The newest finished run of a list, as "id:state"; "" when none has finished. Pure. */
export function newestFinished(runs: { id: string; state: string; finishedAt: number | null }[]): string {
  const done = runs.filter((r) => r.state !== "running" && r.state !== "queued" && r.finishedAt !== null);
  if (!done.length) return "";
  const n = done.reduce((a, b) => ((b.finishedAt ?? 0) > (a.finishedAt ?? 0) ? b : a));
  return `${n.id}:${n.state}`;
}

const g = globalThis as unknown as { __sdRunEnds?: Map<string, string> };
const seen = (g.__sdRunEnds ??= new Map<string, string>());

/**
 * True when a run of `repo` finished since the last call (never on the first look). A list whose finished runs
 * have all aged out ("") does not count: nothing new ended.
 */
export function runEndedSinceLastLook(repo: string, runs: { id: string; state: string; finishedAt: number | null }[]): boolean {
  const now = newestFinished(runs);
  const before = seen.get(repo);
  // Remember "none finished yet" too, so the first run that ends counts; a list that has only aged out keeps the last.
  if (now || before === undefined) seen.set(repo, now);
  return before !== undefined && now !== "" && now !== before;
}
