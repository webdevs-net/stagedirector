import "server-only";
import type { Octokit } from "@octokit/rest";
import type { ActiveRun, RunKind } from "@/lib/mock";
import type { ProjectConfig } from "@/lib/types";
import { configuredRepos, getOctokit, splitRepo } from "./client";
import { mapProgress, type GhJob } from "./progress";
import { applyStepProgress } from "./stepProgress";
import { markWaitingBehind } from "../runBlock";
import { invalidate } from "./swr";
import { runEndedSinceLastLook } from "./runEnd";
import { localRuns } from "./runprogress";
import { contentSteps, ownLabelStep, projectContentSteps } from "../runSteps";
import { GatewayBusy } from "./gateway";
import { waitingForRunner } from "./runners";
import { readConfig, recentRuns, resolveRunStage, runFailureReason, runLog, type RunInfo } from "./repo";
import { refusalFromLog, refusalFromNote, type Refusal } from "@/lib/refusal";
import { failureFromLog, failureToShow, isGateJob, type RunFailure } from "@/lib/runFailure";

// Live run progress from GitHub Actions. The browser polls every second while
// something runs; answers are cached for a few seconds per repo so GitHub's
// rate limit is not hit (5000 calls/hour for an App installation).

// How long one answer from GitHub is reused. The browser asks every 5 s while a run
// goes; GitHub is asked at most every 15 s (2 calls: runs + jobs). With a local
// progress file (runprogress.ts) a going run costs no calls at all.
const RUN_TTL = Number(process.env.STAGEDIRECTOR_RUN_TTL_MS) || 15_000;
const CONFIG_TTL = 60_000;
const KEEP_FINISHED = 60_000;
/** A failed run stays listed longer, so the run window can still say why when nobody was looking. */
const KEEP_FAILED = 15 * 60_000;

const g = globalThis as unknown as {
  __sdGhRuns?: Map<string, { at: number; runs: ActiveRun[] }>;
  __sdGhConfig?: Map<string, { at: number; config: ProjectConfig | null }>;
  __sdPending?: Map<string, ActiveRun & { dispatchedAt: number }>;
};
const runCache = (g.__sdGhRuns ??= new Map());
const configCache = (g.__sdGhConfig ??= new Map());
/** Runs we dispatched that GitHub has not listed yet (dispatch returns no run id). */
const pending = (g.__sdPending ??= new Map());

export const runIdOf = (id: string): number | null => {
  const m = /^gh-(\d+)$/.exec(id);
  return m ? Number(m[1]) : null;
};

async function configOf(gh: Octokit, repo: string): Promise<ProjectConfig | null> {
  const hit = configCache.get(repo);
  if (hit && Date.now() - hit.at < CONFIG_TTL) return hit.config;
  const r = await readConfig(gh, repo).catch(() => null);
  const config = r && r.ok ? r.config : null;
  configCache.set(repo, { at: Date.now(), config });
  return config;
}

function kindOf(action: string | null, config: ProjectConfig, stageId: string): RunKind | null {
  if (action === "rollback") return "undo";
  if (action === "clear-cache") return "clear-cache";
  if (action === "copy-live") return "copy-live";
  if (action === "content-preview" || action === "content-apply" || action === "preflight") return action;
  if (action === "deploy" || action === null) return config.stages.at(-1)?.id === stageId ? "put-live" : "update";
  if (action === "pin" || action === "unpin") return action; // shown too, so the page refreshes when the pin has landed
  return null;
}

async function jobsOf(gh: Octokit, repo: string, runId: number): Promise<GhJob[]> {
  const { data } = await gh.rest.actions.listJobsForWorkflowRun({ ...splitRepo(repo), run_id: runId, filter: "latest" });
  return data.jobs.map((j) => ({
    name: j.name,
    status: j.status,
    conclusion: j.conclusion,
    startedAt: j.status === "queued" || j.status === "waiting" ? null : j.started_at ?? null,
    steps: (j.steps ?? []).map((s) => ({ name: s.name, status: s.status, conclusion: s.conclusion })),
  }));
}

export function toActiveRun(r: RunInfo, config: ProjectConfig, repo: string, jobs: GhJob[] | null, finishedAt: number | null, refusal: Refusal | null = null): ActiveRun | null {
  const stageId = resolveRunStage(config, r.stageId);
  const stage = config.stages.find((s) => s.id === stageId);
  if (!stage) return null;
  const kind = kindOf(r.action, config, stage.id);
  if (!kind) return null;
  const steps = kind === "clear-cache" ? ["Clearing cache", "Making sure the site still loads"] : kind === "copy-live" ? ["Backing up staging", "Copying new posts and users from live", "Checking nothing on staging was lost"] : kind === "preflight" ? ["Checking staging matches main", "Checking live and staging match", "Checking the backup"] : kind === "content-preview" || kind === "content-apply" ? contentSteps(kind, config) : kind === "pin" ? ["Checking who asked", "Pinning the stage"] : kind === "unpin" ? ["Checking who asked", "Unpinning the stage"] : undefined;
  const own = projectContentSteps(kind, config) !== null;
  const p = mapProgress(jobs ?? [], steps, own);
  const running = r.state === "running" || r.state === "queued";
  const jobStarts = (jobs ?? []).map((j) => (j.startedAt ? Date.parse(j.startedAt) : NaN)).filter((t) => Number.isFinite(t));
  const jobStartedAt = jobStarts.length ? Math.min(...jobStarts) : undefined;
  // GitHub holds it: queued (behind another run of the project, or for a runner) and no job has started.
  const notStarted = running && jobs !== null && jobStartedAt === undefined && (r.state === "queued" || jobs.length === 0);
  // A failed run that was refused before it changed anything is not a failure to undo (src/lib/refusal.ts).
  const refused = !running && r.state === "failed" && !!refusal;
  const state: ActiveRun["state"] = running ? "running" : r.state === "passed" ? "passed" : r.state === "stopped" ? "stopped" : refused ? "refused" : "failed";
  return {
    id: `gh-${r.id}`,
    repo,
    projectName: config.name,
    stageId: stage.id,
    stageName: stage.name,
    stageUrl: stage.url,
    kind,
    startedAt: Date.parse(r.startedAt),
    // Refused: it stopped while checking, so no later step is shown as done.
    step: running ? Math.min(p.step, p.steps.length - 1) : refused ? 0 : p.steps.length - 1,
    steps: p.steps,
    progress: running ? p.progress : refused ? 0 : 100,
    state,
    ...(refused ? { refusedReason: refusal!.reason } : {}),
    finishedAt: running ? null : finishedAt ?? Date.now(),
    ...(r.by ? { by: r.by } : {}),
    runId: r.id,
    url: r.url,
    ...(jobStartedAt !== undefined ? { jobStartedAt } : {}),
    ...(notStarted ? { notStarted: true } : {}),
    ...(running && waitingForRunner(r.state, Date.parse(r.startedAt), jobs) ? { waitingForRunner: stage.runner ?? "a self-hosted runner" } : {}),
  };
}

async function whyFailed(gh: Octokit, repo: string, r: RunInfo, config: ProjectConfig): Promise<ActiveRun["failure"]> {
  const f = await failureOfRun(gh, repo, r, config).catch(() => null);
  return f ? { reason: f.reason, job: f.job, step: f.step, nothingWritten: f.nothingWritten } : undefined;
}

// Content runs report their own step from a file on this machine (stepProgress.ts): read it on every look, cached or not.
async function runsFor(gh: Octokit, repo: string): Promise<ActiveRun[]> {
  return (await runsForRaw(gh, repo)).map(applyStepProgress);
}

async function runsForRaw(gh: Octokit, repo: string): Promise<ActiveRun[]> {
  const hit = runCache.get(repo);
  if (hit && Date.now() - hit.at < RUN_TTL) return hit.runs;
  const config = await configOf(gh, repo);
  if (!config) return [];
  // A runner on this machine writes progress to a local file: while a run is going,
  // follow it from there with no API calls. GitHub is asked again once it ends.
  const local = localRuns(repo);
  if (local?.some((r) => r.state === "running" && Date.now() - Date.parse(r.updatedAt ?? r.startedAt) < 30 * 60_000)) {
    const out: ActiveRun[] = [];
    for (const r of local) {
      const running = r.state === "running";
      const finishedAt = running ? null : Date.parse(r.updatedAt ?? r.startedAt);
      if (!running && Date.now() - (finishedAt ?? 0) > (r.state === "failed" ? KEEP_FAILED : KEEP_FINISHED)) continue;
      const a = toActiveRun(r, config, repo, null, finishedAt, r.state === "failed" ? await refusalOfRun(repo, r.id) : null);
      if (!a) continue;
      if (a.state === "failed") a.failure = await whyFailed(gh, repo, r, config);
      if (running) {
        a.step = projectContentSteps(a.kind, config) ? ownLabelStep(r.step, a.steps.length) : Math.min(r.step, a.steps.length - 1);
        a.progress = Math.round(((a.step + 0.5) / a.steps.length) * 100);
      }
      out.push(a);
    }
    remember(repo, out, local);
    return out;
  }
  let recent: RunInfo[];
  try {
    recent = await recentRuns(gh, repo, 5);
  } catch {
    // Held back by the gateway cap, or GitHub trouble: keep showing what we had.
    return hit?.runs ?? [];
  }
  const out: ActiveRun[] = [];
  for (const r of recent) {
    const running = r.state === "running" || r.state === "queued";
    const finishedAt = running ? null : Date.parse(r.updatedAt ?? r.startedAt);
    if (!running && Date.now() - (finishedAt ?? 0) > (r.state === "failed" ? KEEP_FAILED : KEEP_FINISHED)) continue;
    const jobs = running ? await jobsOf(gh, repo, r.id).catch(() => null) : null;
    const a = toActiveRun(r, config, repo, jobs, finishedAt, r.state === "failed" ? await refusalOfRun(repo, r.id) : null);
    if (a && a.state === "failed") a.failure = await whyFailed(gh, repo, r, config);
    if (a) out.push(a);
  }
  markWaitingBehind(out);
  remember(repo, out, recent);
  return out;
}

/**
 * Keep the runs, and when one has ended since the last look, drop the project's cached page reads (runEnd.ts).
 * `all`: every recent run GitHub listed, pins and other runs the run window leaves out included.
 */
function remember(repo: string, out: ActiveRun[], all?: RunInfo[]) {
  runCache.set(repo, { at: Date.now(), runs: out });
  const looked = all
    ? all.map((r) => ({ id: String(r.id), state: r.state, finishedAt: r.state === "running" || r.state === "queued" ? null : Date.parse(r.updatedAt ?? r.startedAt) }))
    : out;
  if (runEndedSinceLastLook(repo, looked)) invalidate(repo);
}

/** Runs going now (or finished in the last minute) across every configured repo. */
export async function activeRuns(): Promise<ActiveRun[]> {
  const gh = getOctokit();
  if (!gh) return [];
  const lists = await Promise.all(configuredRepos().map((repo) => runsFor(gh, repo).catch(() => [])));
  const real = lists.flat();
  // Drop a placeholder once GitHub lists a run for the same stage started after the dispatch.
  for (const [id, p] of pending) {
    const found = real.some((r) => r.repo === p.repo && r.stageId === p.stageId && r.startedAt >= p.dispatchedAt - 5_000);
    if (found || Date.now() - p.dispatchedAt > 90_000) pending.delete(id);
  }
  return markWaitingBehind([...real, ...pending.values()]);
}

/** Shows a "starting" run right away after a dispatch, until GitHub lists the real one. */
export async function notePending(repo: string, stageId: string, kind: RunKind, by?: string): Promise<ActiveRun | { error: string }> {
  const gh = getOctokit();
  const config = gh ? await configOf(gh, repo) : null;
  const stage = config?.stages.find((s) => s.id === stageId);
  if (!config || !stage) return { error: "No such project" };
  runCache.delete(repo);
  const now = Date.now();
  const run: ActiveRun & { dispatchedAt: number } = {
    id: `pending-${now}`,
    repo,
    projectName: config.name,
    stageId,
    stageName: stage.name,
    stageUrl: stage.url,
    kind,
    startedAt: now,
    step: 0,
    steps: mapProgress([]).steps,
    progress: 1,
    state: "running",
    finishedAt: null,
    notStarted: true,
    ...(by ? { by } : {}),
    dispatchedAt: now,
  };
  pending.set(run.id, run);
  return run;
}

export function forgetRuns(repo: string) {
  runCache.delete(repo);
}

/** The run with this id, if it is one we know about. */
export async function findRun(id: string): Promise<ActiveRun | null> {
  return (await activeRuns()).find((r) => r.id === id) ?? null;
}

/** The newest run on a stage (for the Updating screen's log). */
export async function latestRunFor(repo: string, stageId: string): Promise<RunInfo | null> {
  const gh = getOctokit();
  if (!gh) return null;
  const recent = await recentRuns(gh, repo, 10).catch((e) => {
    if (e instanceof GatewayBusy) throw e; // let the caller keep its last answer
    return [];
  });
  return recent.find((r) => r.stageId === stageId && r.action !== "pin" && r.action !== "unpin") ?? null;
}

/**
 * Whether a failed run was refused before it changed anything, asked once per run (finished runs
 * never change). First the workflow's "Deploy refused" annotation; for a workflow copied before
 * that annotation existed, the run's log. A log that could not be read is not remembered, so it is asked again.
 */
const refusalMemo = new Map<number, Refusal | null>();
export async function refusalOfRun(repo: string, runId: number): Promise<Refusal | null> {
  if (refusalMemo.has(runId)) return refusalMemo.get(runId)!;
  const gh = getOctokit();
  const why = gh ? await runFailureReason(gh, repo, runId).catch(() => null) : null;
  const fromNote = refusalFromNote(why);
  if (fromNote) {
    refusalMemo.set(runId, fromNote);
    return fromNote;
  }
  const lines = await runLogLines(repo, runId, 400).catch(() => null);
  if (!lines?.length) return null;
  const r = refusalFromLog(lines);
  refusalMemo.set(runId, r);
  return r;
}

/** Last `max` lines of a run's log, without GitHub's timestamps. */
export async function runLogLines(repo: string, runId: number, max = 300): Promise<string[]> {
  const gh = getOctokit();
  if (!gh) return [];
  const text = await runLog(gh, repo, runId).catch((e) => {
    if (e instanceof GatewayBusy) throw e;
    return "";
  });
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, ""))
    .filter((l) => l && !l.startsWith("##[debug]"));
  return lines.slice(-max);
}

const WHAT: Record<RunKind, string> = {
  update: "update", "put-live": "put live", undo: "undo", "clear-cache": "cache clear", snapshot: "backup",
  "copy-live": "copy live", "content-preview": "preview", "content-apply": "apply", preflight: "go-live check", pin: "pin", unpin: "unpin",
};

const failureMemo = new Map<number, RunFailure>();

/**
 * The newest finished run on this project, when it failed: why (the failing job's annotation, else the first
 * error line of its log, else the failing step), the link, and whether the gate stopped it before any write.
 * Null when the newest run passed, was stopped, or is still queued or running (never a failure). Each
 * finished run is read once. Throws only when GitHub is held back, so the caller keeps its last answer.
 */
export async function latestFailure(repo: string): Promise<RunFailure | null> {
  const gh = getOctokit();
  if (!gh) return null;
  const config = await configOf(gh, repo);
  if (!config) return null;
  const recent = (await recentRuns(gh, repo, 10)).filter((r) => r.action !== "pin" && r.action !== "unpin");
  const r = failureToShow(recent);
  if (!r) return null;
  return failureOfRun(gh, repo, r, config);
}

/** Why one finished, failed run failed (read once per run). Null when it is not a run the dashboard shows. */
export async function failureOfRun(gh: Octokit, repo: string, r: RunInfo, config: ProjectConfig): Promise<RunFailure | null> {
  const known = failureMemo.get(r.id);
  if (known) return known;
  const stageId = resolveRunStage(config, r.stageId) ?? "";
  const kind = kindOf(r.action, config, stageId);
  if (!kind) return null;
  const { data } = await gh.rest.actions.listJobsForWorkflowRun({ ...splitRepo(repo), run_id: r.id, per_page: 20 });
  const job = data.jobs.find((j) => j.conclusion === "failure");
  const step = job?.steps?.find((s) => s.conclusion === "failure")?.name ?? null;
  let reason: string | null = null;
  if (job) {
    const notes = await gh.rest.checks.listAnnotations({ ...splitRepo(repo), check_run_id: job.id, per_page: 20 }).then((x) => x.data).catch(() => []);
    reason = notes.find((a) => a.annotation_level === "failure" && a.message && !/^Process completed with exit code/.test(a.message))?.message?.split("\n")[0].slice(0, 400) ?? null;
  }
  if (!reason) reason = failureFromLog(await runLogLines(repo, r.id, 400));
  const f: RunFailure = { runId: r.id, url: r.url, what: WHAT[kind], at: r.updatedAt ?? r.startedAt, job: job?.name ?? null, step, reason, nothingWritten: isGateJob(job?.name) };
  failureMemo.set(r.id, f);
  return f;
}
