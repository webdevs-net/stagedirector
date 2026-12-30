// The one data source the screens use. With GitHub credentials set
// (see .env.example) it reads real projects through src/lib/github; without
// them it serves the built-in demo data from ./mock so the app still runs.
import "server-only";
import { whyCannotQueue } from "./runBlock";
import { revalidateAll, swr } from "./github/swr";
import { asCaller } from "./github/gateway";
import { gateway, githubIdentity, rateLimit, rateLimited } from "./github/client";
import { pool } from "./github/pool";

/**
 * Every page read is answered from the cache at once, full loads included; refreshes run in the background.
 */
async function waitForFresh(): Promise<number> {
  // Pages always render from the cache at once; a stale key starts its refresh in the background, and the
  // browser re-renders a moment later (LiveRefresh) to show it. Waiting here made every reload of a project
  // page ~1.4 s slower (project, then approval, each up to 2 s).
  return 0;
}
import * as mock from "./mock";
import * as gh from "./github";
import * as runs from "./github/runs";
import * as runnersMod from "./github/runners";
import type { ActivityEvent, CheckResult, ProjectSummary } from "./types";
import { checksFor, runChecks, summarizeResults } from "./checks";
import { applyFilter, type ActivityFilter, type ActivityRow } from "./activity";
import { mayAnswer } from "./auth/permissions";
import { latestReleaseRepo, releaseLink } from "./releaseLink";

export type { Viewer, ProjectExtras, ProjectView, RunKind, ActiveRun } from "./mock";
export { RUN_STEPS, repoToSlug } from "./shared";

const live = () => gh.dataSource() === "github";
const slugToRepo = (slug: string) => decodeURIComponent(slug).replace("~", "/");

const NO_EXTRAS: mock.ProjectExtras = {
  starred: false,
  approval: null,
  failedCheck: false,
  safetyNetUndid: null,
  quietHours: null,
  stagingReady: false,
  files: [],
  outOfSyncNote: null,
  requests: [],
};

async function withRequests(v: mock.ProjectView, login: string | null): Promise<mock.ProjectView> {
  const requests = await swr(`requests:${v.repo}`, 10_000, () => gh.openRequests(v.repo)).catch(() => []);
  if (!requests.length) return v;
  // "Waiting on you" when the viewer is someone who may OK at least one of them.
  const role = login ? await swr(`role:${v.repo}:${login}`, 60_000, () => gh.getRoleFor(v.repo, login)).catch(() => "viewer" as const) : "viewer";
  const mine = requests.some((r) => mayAnswer(v.config, r.stageId, login ?? "", role).ok);
  return { ...v, needsMe: v.needsMe || (!!login && mine), extras: { ...v.extras, requests } };
}

function toView(p: ProjectSummary): mock.ProjectView {
  const staging = p.stages.find((s) => s.stageId === "staging");
  return {
    ...p,
    extras: {
      ...NO_EXTRAS,
      stagingReady: Boolean(staging?.commit) && p.waiting.length > 0,
      outOfSyncNote: p.stages.some((s) => s.outOfSync.length) ? "A file on the server was changed outside git" : null,
    },
  };
}

export async function getViewer(): Promise<mock.Viewer> {
  if (!live()) return mock.getViewer();
  const login = (await gh.currentLogin()) ?? "guest";
  return { login, name: login, role: "viewer" };
}

/** The viewer with their role for one project (roles come from that repo's CODEOWNERS). */
export async function getViewerFor(repo: string): Promise<mock.Viewer> {
  if (!live()) return mock.getViewer();
  const login = await gh.currentLogin();
  // Display only (buttons shown); every action checks the role again, fresh.
  const role = await swr(`role:${repo}:${login}`, 60_000, () => gh.getRoleFor(repo, login));
  return { login: login ?? "guest", name: login ?? "Guest", role };
}

export async function listProjects(): Promise<mock.ProjectView[]> {
  if (!live()) return mock.listProjects();
  const login = await gh.currentLogin();
  return Promise.all((await gh.getProjects(login, await waitForFresh())).map((p) => withRequests(toView(p), login)));
}

export async function getProject(repoSlug: string): Promise<mock.ProjectView | null> {
  if (!live()) return mock.getProject(repoSlug);
  const login = await gh.currentLogin();
  const wait = await waitForFresh();
  const p = await gh.getProject(slugToRepo(repoSlug), login, wait);
  if (!p) return null;
  const v = await withRequests(toView(p), login);
  const a = await gh.currentApproval(p.repo, { cached: true, waitMs: wait }).catch(() => null); // display only; actions re-check fresh
  return a ? { ...v, extras: { ...v.extras, approval: { by: a.by, at: new Date(a.at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) } } } : v;
}

export async function getActivity(repoSlug: string): Promise<ActivityEvent[]> {
  if (!live()) return mock.getActivity(repoSlug);
  return gh.getActivity(slugToRepo(repoSlug));
}

/** When GitHub's hourly limit is nearly used up: the time it resets (epoch ms), else null. */
export function githubLimitedUntil(): number | null {
  return live() && rateLimited() ? rateLimit.resetAt : null;
}

/**
 * How often open pages re-read GitHub in the background, in seconds.
 * STAGEDIRECTOR_POLL_SECONDS (default 60, minimum 15). Only a visible page polls; the server never calls GitHub on its own. Clicks and the
 * Refresh button still update at once; a run that is going is followed every 2 s.
 */
export function pollSeconds(): number {
  const n = Number(process.env.STAGEDIRECTOR_POLL_SECONDS);
  return Number.isFinite(n) && n > 0 ? Math.max(15, n) : 60;
}

/** Timed poll / Refresh button: fetch fresh GitHub data into the cache before the page re-renders. */
export async function refreshFromGithub(): Promise<void> {
  if (live()) await asCaller("poll", () => revalidateAll());
}

/** For /usage: our GitHub calls in the last hour and the remaining hourly budget. */
export function apiUsage() {
  return { identity: githubIdentity(), ...gateway.summary(), wire: pool.summary() };
}

export function isDemo(): boolean {
  return !live();
}

/**
 * The technical log for the Updating screen: the newest run on that stage
 * (GitHub mode), or the built-in sample log.
 */
export async function getRunLog(repoSlug?: string, stageId?: string): Promise<{ lines: string[]; url: string | null; sample: boolean }> {
  if (!live() || !repoSlug || !stageId) return { lines: await mock.getRunLog(), url: null, sample: true };
  // Kept 15 s and shared by every open log window; a held-back call keeps the last log.
  return swr(`log:${repoSlug}:${stageId}`, 15_000, () => asCaller("runs", () => readRunLog(repoSlug, stageId)));
}

async function readRunLog(repoSlug: string, stageId: string): Promise<{ lines: string[]; url: string | null; sample: boolean }> {
  const run = await runs.latestRunFor(slugToRepo(repoSlug), stageId);
  if (!run) return { lines: ["No run on this stage yet."], url: null, sample: false };
  const lines = await runs.runLogLines(slugToRepo(repoSlug), run.id);
  return { lines: lines.length ? lines : ["The log is not ready yet. It appears a few seconds after each step."], url: run.url, sample: false };
}

// Runs: in GitHub mode the run window, overlay and Updating screen follow the
// real workflow run (polled through src/lib/github/runs.ts). Without
// credentials they use the 20-second demo run from ./mock.
export async function getActiveRuns(): Promise<mock.ActiveRun[]> {
  return live() ? asCaller("runs", () => runs.activeRuns()) : mock.getActiveRuns();
}

/** Stops a run. Returns an error message, or null when it was stopped. */
export async function stopRun(runId: string): Promise<string | null> {
  if (!live()) {
    await mock.stopRun(runId);
    return null;
  }
  const login = await gh.currentLogin();
  if (!login) return "Sign in with GitHub first";
  const r = await runs.findRun(runId);
  const id = runs.runIdOf(runId);
  if (!r || !id) return "That run has not started on GitHub yet; try again in a few seconds";
  const res = await gh.performAction(login, { repo: r.repo, stageId: r.stageId, action: "stop", runId: id });
  runs.forgetRuns(r.repo);
  return res.ok ? null : res.error;
}

/** App projects: release tags the beta can be built from, newest first (none in sample mode). */
export async function releaseCandidates(repo: string, branch: string): Promise<{ tag: string; commit: string }[]> {
  if (!live()) return [];
  return swr(`release-candidates:${repo}`, 60_000, () => gh.getReleaseCandidates(repo, branch)).catch(() => []);
}

/**
 * A stage's link, fixed for an app whose last stage points at GitHub's latest release: while the repo has
 * none (GitHub answers 404) the releases list is shown instead.
 */
export async function stageLink(url: string): Promise<string> {
  const repo = latestReleaseRepo(url);
  if (!repo || !live()) return url;
  const has = await swr(`latest-release:${repo}`, 60_000, () => gh.getHasLatestRelease(repo)).catch(() => null);
  return releaseLink(url, has);
}

/** `commit`: build this exact commit (an app's chosen release tag); default: what the stage before holds, or the branch head. */
export async function startRun(repo: string, stageId: string, kind: mock.RunKind, commit?: string, overwrite = false): Promise<mock.ActiveRun | { error: string }> {
  if (!live()) return mock.startRun(repo, stageId, kind);
  if (commit !== undefined && !/^[0-9a-f]{40}$/.test(commit)) return { error: "That is not a commit id" };
  const login = await gh.currentLogin();
  if (!login) return { error: "Sign in with GitHub first" };
  const full = whyCannotQueue(await runs.activeRuns(), repo);
  if (full) return { error: full.text };
  // Apply needs the preview it applies; it has its own path (applyContent), never the generic one.
  if (kind === "content-apply") return { error: "Apply content from the Push content page, on the preview you looked at" };
  const action = kind === "undo" ? "rollback" : kind === "clear-cache" ? "clear-cache" : kind === "snapshot" ? "snapshot" : kind === "copy-live" || kind === "content-preview" || kind === "preflight" ? kind : "deploy";
  const r = await gh.performAction(login, { repo, stageId, action, ...(commit && action === "deploy" ? { commit } : {}), ...(overwrite && kind === "update" ? { overwrite: true } : {}) });
  if (!r.ok) return { error: r.error };
  if (r.recordedAs === "request") return { error: "Saved as a request; a person needs to OK it" };
  return runs.notePending(repo, stageId, kind, login);
}

/**
 * "Put live with this content": Put live (the approved commit) and, in the same run after the code, the
 * pages and posts a passed preview showed. A code owner, in person. Same gates as Put live and as Apply.
 */
export async function putLiveWithContent(repo: string, stageId: string, previewRun: number, contentIds = ""): Promise<mock.ActiveRun | { error: string }> {
  if (!live()) return { error: "Sample mode: nothing to put live" };
  if (!Number.isInteger(previewRun) || previewRun <= 0) return { error: "Run a preview first" };
  const login = await gh.currentLogin();
  if (!login) return { error: "Sign in with GitHub first" };
  const full = whyCannotQueue(await runs.activeRuns(), repo);
  if (full) return { error: full.text };
  const r = await gh.performAction(login, { repo, stageId, action: "deploy", previewRun, ...(contentIds ? { contentIds } : {}) });
  if (!r.ok) return { error: r.error };
  if (r.recordedAs === "request") return { error: "Saved as a request; a code owner needs to press it in person" };
  return runs.notePending(repo, stageId, "put-live", login);
}

/** Pin or unpin a stage. Pinned stages take no updates or undos until unpinned (same rule as the workflow). */
export async function pinStage(repo: string, stageId: string, pin: boolean): Promise<string | null> {
  if (!live()) {
    const viewer = await mock.getViewer();
    return (await mock.pinStage(repo, stageId, pin, viewer.role))?.error ?? null;
  }
  const login = await gh.currentLogin();
  if (!login) return "Sign in with GitHub first";
  const r = await gh.performAction(login, { repo, stageId, action: pin ? "pin" : "unpin" });
  if (!r.ok) return r.error;
  // Shown in the run window like any run, so the page refreshes the moment the pin has landed.
  await runs.notePending(repo, stageId, pin ? "pin" : "unpin", login);
  return null;
}

/**
 * Runs the project's checks on one stage and stores the result as a `check`
 * activity event. `when` = "before" (review step) or "after" (a finished run).
 */
export async function runStageChecks(repoSlug: string, stageId: string, when: "before" | "after"): Promise<{ results: CheckResult[]; error?: string }> {
  const p = await getProject(repoSlug);
  if (!p) return { results: [], error: "No such project" };
  const stage = p.config.stages.find((s) => s.id === stageId);
  if (!stage?.url) return { results: [], error: "This stage has no address to check" };
  const checks = checksFor(p.config, stageId);
  if (!checks.length) return { results: [] };
  const isLast = p.config.stages.at(-1)?.id === stageId;
  let results: CheckResult[];
  let actor: string;
  if (!live()) {
    // Demo: no network. Everything passes unless the sample project is the "failing" one.
    results = checks.map((c) => ({ name: c.name, ok: !p.extras.failedCheck, detail: p.extras.failedCheck ? `${c.pages[0]} answered 500` : `${c.pages.length} ${c.pages.length === 1 ? "page" : "pages"} fine` }));
    actor = (await mock.getViewer()).login;
  } else {
    results = await runChecks(stage.url, checks, isLast);
    actor = (await gh.currentLogin()) ?? "auto";
  }
  const event: Omit<ActivityEvent, "id"> = {
    at: new Date().toISOString(),
    actor,
    action: "check",
    stageId,
    commit: p.stages.find((s) => s.stageId === stageId)?.commit ?? undefined,
    result: results.every((r) => r.ok) ? "passed" : "failed",
    note: summarizeResults(stage.name, results, when),
  };
  await (live() ? gh.recordEvent(p.repo, event) : mock.recordEvent(p.repo, event)).catch(() => undefined);
  return { results };
}

/** Every project's activity, newest first, filtered. `repo` in the filter limits it to one project. */
export async function getAllActivity(filter: ActivityFilter = {}): Promise<ActivityRow[]> {
  const projects = (await listProjects()).filter((p) => !filter.repo || p.repo === filter.repo);
  const lists = await Promise.all(
    projects.map(async (p) => {
      const events = live() ? await gh.getActivity(p.repo, 100).catch(() => []) : await mock.getActivity(p.repo.replace("/", "~"));
      return events.map((e) => ({ ...e, repo: p.repo, project: p.config.name }));
    }),
  );
  return applyFilter(lists.flat(), filter).sort((a, b) => b.at.localeCompare(a.at));
}

/** A person OKs or declines a Claude session's request. Never callable as a Claude session. */
export async function answerRequest(repo: string, requestId: string, ok: boolean): Promise<string | null> {
  if (!live()) {
    const v = await mock.getViewer();
    return mock.answerDemoRequest(repo, requestId, v.login, v.role, ok);
  }
  const login = await gh.currentLogin();
  if (!login) return "Sign in with GitHub first";
  const r = await gh.answerRequest(login, repo, requestId, ok);
  return r.ok ? null : r.error;
}

/** A code owner approves the exact commit now on the stage before the last one. */
export async function approve(repo: string, commit: string): Promise<string | null> {
  if (!live()) return null; // demo: the review screen shows the approval without storing it
  const login = await gh.currentLogin();
  if (!login) return "Sign in with GitHub first";
  const p = await gh.getProject(repo, login);
  const last = p?.config.stages.at(-1);
  if (!p || !last) return "No such project";
  const r = await gh.performAction(login, { repo, stageId: last.id, action: "approve", commit });
  if (!r.ok) return r.error;
  return r.recordedAs === "request" ? "Saved as a request; a code owner needs to OK it" : null;
}

/** True when the dashboard reads real GitHub data (credentials set). */
export async function dataIsLive(): Promise<boolean> {
  return live();
}

export type { RunnerHealth, RunnerState } from "./github/runners";

/**
 * Health of each runner label the given projects use, keyed by label. Never throws:
 * when GitHub won't say (no Administration: read), labels come back "unknown".
 * Demo mode: every runner online.
 */
export async function runnerStatus(projects: { repo: string; config: { stages: { runner?: string }[] } }[]): Promise<Record<string, import("./github/runners").RunnerHealth>> {
  const out: Record<string, import("./github/runners").RunnerHealth> = {};
  const per = await Promise.all(
    projects.map(async (p) => {
      const labels = p.config.stages.map((s) => s.runner).filter((l): l is string => !!l);
      if (!labels.length) return {};
      if (!live()) return Object.fromEntries(labels.map((l) => [l, { label: l, state: "online" as const, names: [`${l}-runner`] }]));
      return runnersMod.runnerHealth(p.repo, labels).catch(() => ({}));
    }),
  );
  for (const m of per) for (const [label, h] of Object.entries(m)) if (!out[label] || out[label].state === "unknown") out[label] = h;
  return out;
}

export type { GhRunner, RunnerWarning } from "./github/runners";

/** One project's self-hosted runners (null = GitHub would not list them) and what is wrong with where its jobs run. */
export interface ProjectRunners {
  repo: string;
  name: string;
  runners: import("./github/runners").GhRunner[] | null;
  warnings: import("./github/runners").RunnerWarning[];
}

/** Sample runners for demo mode: host1 is up, but nothing carries sd-gate, so the warning shows. */
function demoRunners(p: { config: { stages: { runner?: string }[] } }): import("./github/runners").GhRunner[] {
  const labels = [...new Set(p.config.stages.map((s) => s.runner).filter((l): l is string => !!l && l !== runnersMod.GITHUB_HOSTED))];
  return labels.map((l) => ({ name: `${l}-runner`, status: "online", busy: false, labels: ["self-hosted", "Linux", "X64", l].map((name) => ({ name })) }));
}

/** Runners and warnings for each project. Read-only; never throws. */
export async function runnerReport(projects: { repo: string; config: import("./types").ProjectConfig }[]): Promise<ProjectRunners[]> {
  return Promise.all(
    projects.map(async (p) => {
      const runners = live() ? await runnersMod.listRunners(p.repo).catch(() => null) : demoRunners(p);
      return { repo: p.repo, name: p.config.name, runners, warnings: runnersMod.runnerWarnings(p.config, runners) };
    }),
  );
}

export type { ScreenSet, Shot } from "./github/screens";
/** Newest review screenshots for a stage (taken by the workflow after a deploy). Null in demo mode or when none exist. */
export async function getScreens(repoSlug: string, stageId: string): Promise<import("./github/screens").ScreenSet | null> {
  if (!live()) return null;
  const repo = slugToRepo(repoSlug);
  const { latestScreens } = await import("./github/screens");
  return swr(`screens:${repo}:${stageId}`, 5 * 60_000, () => latestScreens(repo, stageId)).catch(() => null);
}

/** Push content page: the newest preview on the last stage (null in sample mode or when none ran yet). */
export async function getContentPreview(repo: string, stageId: string, demo?: string) {
  if (!live()) return mock.sampleContentPreview(repo, stageId, demo);
  return gh.getContentPreview(repo, stageId).catch(() => null);
}

/** Starts a content preview when none is fresh (see github/data autoPreview). Quiet: "skipped" for anything it may not do. */
export async function autoContentPreview(repo: string): Promise<"started" | "skipped"> {
  if (!live()) return "skipped";
  const login = await gh.currentLogin();
  if (!login) return "skipped";
  if (whyCannotQueue(await runs.activeRuns(), repo)) return "skipped";
  const r = await gh.autoPreview(login, repo).catch(() => "skipped" as const);
  if (r === "started") await runs.notePending(repo, (await gh.getProjectFresh(repo, login))!.config.stages.at(-1)!.id, "content-preview", login);
  return r;
}

/** The newest go-live check on the last stage (tools.preflight), or null. */
export async function getGoLiveCheck(repo: string, stageId: string) {
  if (!live()) return mock.sampleGoLiveCheck(repo, stageId);
  return gh.getGoLiveCheck(repo, stageId).catch(() => null);
}

/** Starts the go-live check when what is on staging has none (see github/data autoGoLiveCheck). Quiet, and only when no run is going. */
export async function autoGoLiveCheck(repo: string): Promise<"started" | "skipped"> {
  if (!live()) return "skipped";
  const login = await gh.currentLogin();
  if (!login) return "skipped";
  if ((await runs.activeRuns()).some((r) => r.repo === repo && r.state === "running")) return "skipped";
  const r = await gh.autoGoLiveCheck(login, repo).catch(() => "skipped" as const);
  if (r === "started") await runs.notePending(repo, (await gh.getProjectFresh(repo, login))!.config.stages.at(-1)!.id, "preflight", login);
  return r;
}

/**
 * Apply the preview `previewRun` to the last stage. Only a code owner, as a person, on the newest, passed,
 * recent, unused preview (src/lib/auth/permissions.ts decide, checked again by the workflow's gate).
 */
export async function applyContent(repo: string, stageId: string, previewRun: number, contentIds = ""): Promise<mock.ActiveRun | { error: string }> {
  if (!live()) return { error: "Sample mode: nothing to apply" };
  if (!Number.isInteger(previewRun) || previewRun <= 0) return { error: "Run a preview first" };
  const login = await gh.currentLogin();
  if (!login) return { error: "Sign in with GitHub first" };
  const full = whyCannotQueue(await runs.activeRuns(), repo);
  if (full) return { error: full.text };
  const r = await gh.performAction(login, { repo, stageId, action: "content-apply", previewRun, ...(contentIds ? { contentIds } : {}) });
  if (!r.ok) return { error: r.error };
  if (r.recordedAs === "request") return { error: "Saved as a request; a code owner needs to press Apply" };
  return runs.notePending(repo, stageId, "content-apply", login);
}

/**
 * Push content page: the newest finished run on the project, when it failed (reason, link, whether the gate
 * stopped it before anything was written). Null when it passed, or something is queued or running.
 */
export async function getLatestFailure(repo: string, demo?: string): Promise<import("./runFailure").RunFailure | null> {
  if (!live()) return mock.sampleFailure(demo);
  return swr(`failure:${repo}`, 15_000, () => asCaller("runs", () => runs.latestFailure(repo))).catch(() => null);
}
