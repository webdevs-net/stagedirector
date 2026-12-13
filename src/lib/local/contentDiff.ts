// tools.contentDiff (engine/contract.md): "what differs now" for the Push content page, without a GitHub run.
// Local mode only (a dashboard opened at localhost, with the project's checkout in stagedirector.local.json).
// `fetch` copies the stages' small fingerprint files to this machine in the background: started when a
// project page is opened, at most one at a time per project, again on focus when the copy is over a minute
// old. `compare` reads those local copies (milliseconds) and is re-run only after a fetch.
// Read-only: neither command may change a stage.
import "server-only";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import type { ProjectConfig } from "@/lib/types";
import { localPaths, onLocalhost } from "./git";
import { commandArgv, parseContentDiff, type ContentDiff } from "./contentDiffParse";

export type { ContentDiff } from "./contentDiffParse";

/** A fetch older than this is refreshed when the page asks (open, focus). */
export const CONTENT_DIFF_FRESH_MS = 60_000;
const FETCH_TIMEOUT_MS = 90_000;
const COMPARE_TIMEOUT_MS = 10_000;

interface Entry {
  fetching: Promise<void> | null;
  fetchStartedAt: number | null;
  fetchedAt: number | null;
  /** How long the last good fetch took. */
  fetchMs: number | null;
  error: string | null;
  diff: ContentDiff | null;
  compareMs: number | null;
  /** fetchedAt the diff was computed from (null = the copies on disk before any fetch); undefined = not compared yet. */
  diffOf?: number | null;
}

export interface ContentDiffView {
  /** False: this dashboard cannot run the commands (not localhost, no checkout, no tools.contentDiff). */
  available: boolean;
  fetching: boolean;
  fetchedAt: string | null;
  fetchMs: number | null;
  error: string | null;
  diff: ContentDiff | null;
  compareMs: number | null;
}

// Survives Next's dev reloads, so a reload does not start a second fetch.
const g = globalThis as unknown as { __sdContentDiff?: Map<string, Entry> };
const entries = (g.__sdContentDiff ??= new Map<string, Entry>());

function entry(repo: string): Entry {
  const k = repo.toLowerCase();
  let e = entries.get(k);
  if (!e) entries.set(k, (e = { fetching: null, fetchStartedAt: null, fetchedAt: null, fetchMs: null, error: null, diff: null, compareMs: null }));
  return e;
}

function run(dir: string, argv: string[], timeout: number): Promise<string> {
  return new Promise((resolve, reject) =>
    execFile(argv[0], argv.slice(1), { cwd: dir, timeout, maxBuffer: 8 << 20, env: { ...process.env, STAGEDIRECTOR_LOCAL: "1" } }, (err, stdout, stderr) => {
      if (err) {
        const last = String(stderr || err.message).trim().split(/\r?\n/).filter(Boolean).pop() ?? "failed";
        reject(new Error(last.replace(/^ERROR:\s*/, "").slice(0, 300)));
      } else resolve(String(stdout));
    }),
  );
}

/** The project's checkout, when this dashboard may run its contentDiff commands; else null. */
function checkout(repo: string, config: ProjectConfig): string | null {
  if (!config.tools?.contentDiff) return null;
  const key = Object.keys(localPaths()).find((k) => k.toLowerCase() === repo.toLowerCase());
  const dir = key ? localPaths()[key] : null;
  return dir && existsSync(dir) ? dir : null;
}

function startFetch(repo: string, dir: string, cmd: string): void {
  const e = entry(repo);
  if (e.fetching) return;
  const argv = commandArgv(cmd);
  if (!argv) {
    e.error = "tools.contentDiff.fetch must start with a script inside the project";
    return;
  }
  const t0 = Date.now();
  e.fetchStartedAt = t0;
  e.fetching = run(dir, argv, FETCH_TIMEOUT_MS)
    .then(() => {
      e.fetchedAt = Date.now();
      e.fetchMs = e.fetchedAt - t0;
      e.error = null;
    })
    .catch((err: Error) => {
      e.error = `Could not fetch: ${err.message}`;
    })
    .finally(() => {
      e.fetching = null;
    });
}

/**
 * Start a background fetch when the last one is older than `maxAgeMs` (or failed, or never ran) and none is
 * running. Returns at once; never throws. Call it when a project page opens and when the page gets focus.
 */
export async function warmContentDiff(repo: string, config: ProjectConfig, maxAgeMs = CONTENT_DIFF_FRESH_MS): Promise<void> {
  try {
    if (!config.tools?.contentDiff || !(await onLocalhost())) return;
    const dir = checkout(repo, config);
    if (!dir) return;
    const e = entry(repo);
    if (e.fetching) return;
    const age = e.fetchedAt ? Date.now() - e.fetchedAt : Infinity;
    // After a failure, wait as long as for a stale copy before trying again (no loop on a down server).
    const sinceTry = e.fetchStartedAt ? Date.now() - e.fetchStartedAt : Infinity;
    if (age > maxAgeMs && sinceTry > Math.min(maxAgeMs, CONTENT_DIFF_FRESH_MS)) startFetch(repo, dir, config.tools.contentDiff.fetch);
  } catch {
    /* display only */
  }
}

/** What the page shows now: the last compare of the local copies (re-run after each fetch). Never throws. */
export async function readContentDiff(repo: string, config: ProjectConfig): Promise<ContentDiffView> {
  const none: ContentDiffView = { available: false, fetching: false, fetchedAt: null, fetchMs: null, error: null, diff: null, compareMs: null };
  try {
    if (!config.tools?.contentDiff || !(await onLocalhost())) return none;
    const dir = checkout(repo, config);
    if (!dir) return none;
    const e = entry(repo);
    // Compare once per fetch. Before the first fetch of this dashboard, compare whatever copies are already on disk.
    if (e.diffOf === undefined || e.diffOf !== e.fetchedAt) {
      const argv = commandArgv(config.tools.contentDiff.compare);
      if (argv) {
        const t0 = Date.now();
        try {
          const diff = parseContentDiff(await run(dir, argv, COMPARE_TIMEOUT_MS));
          e.compareMs = Date.now() - t0;
          if (diff) {
            e.diff = diff;
            if (e.error?.startsWith("Compare")) e.error = null;
          } else e.error = "Compare printed something other than the expected JSON";
        } catch (err) {
          if (e.fetchedAt !== null || !e.fetching) e.error ??= `Compare failed: ${(err as Error).message}`;
        }
      } else e.error = "tools.contentDiff.compare must start with a script inside the project";
      e.diffOf = e.fetchedAt;
    }
    return {
      available: true,
      fetching: !!e.fetching,
      fetchedAt: e.fetchedAt ? new Date(e.fetchedAt).toISOString() : null,
      fetchMs: e.fetchMs,
      error: e.error,
      diff: e.diff,
      compareMs: e.compareMs,
    };
  } catch {
    return none;
  }
}
