import "server-only";
import type { Octokit } from "@octokit/rest";
import type { ActivityEvent, Approval, ProjectConfig, ProjectSummary, PushRequest, Role, StageStatus } from "@/lib/types";
import { decide, getRole, approvalValid, type StageAction } from "@/lib/auth";
import { mayAnswer, openRequestsOf } from "@/lib/auth/permissions";
import { configuredRepos, dashboardIsApp, getOctokit, personOctokit, selfLogin, splitRepo } from "./client";
import * as authMod from "@/lib/auth/auth";
import { changesBetween, defaultBranchHead, landedSince, readConfig, recentRuns, releaseCandidates, resolveRunStage, stageDeployments, hasLatestRelease, runFailureReason, startRunRefusal, roleSource, stageStatuses, pinRefExists, setOverwriteRef, startRun, cancelRun, runLog, type RunAction, type RunInfo } from "./repo";
import { DeploymentStore, MemoryStore, type EventStore } from "./store";
import { sampleActivity, sampleProjects } from "./sample";
import { invalidate, swr } from "./swr";
import { asCaller } from "./gateway";
import { refusalOfRun } from "./runs";
import { noteHasOwnBanner, refusalFromNote, refusalNote } from "@/lib/refusal";
import { runnerStateNow } from "./runners";
import { launchStarter } from "./starter";
import { runLabels, wantRunners } from "./ondemandWant";
import { parsePreflight, rehearsalState, type GoLiveCheckView } from "@/lib/rehearsal";
import { parseApplyResult, parseContentPreview, previewState, SELECTABLE_KINDS, type ApplyResult, type ContentPreview, type PreviewRef } from "@/lib/contentPush";

/** Page reads newer than this are served as is; older ones are served and refreshed behind. */
const FRESH_MS = 20_000;

/** "github" when credentials are set, "sample" when running on built-in sample data. */
export function dataSource(): "github" | "sample" {
  return getOctokit() ? "github" : "sample";
}

let memory: MemoryStore | undefined;
function storeFor(gh: Octokit | null): EventStore {
  if (!gh) return (memory ??= new MemoryStore());
  return new DeploymentStore(
    gh,
    () => selfLogin(gh),
    async (repo) => (await gh.rest.repos.get(splitRepo(repo))).data.default_branch,
  );
}

async function loadConfig(gh: Octokit, repo: string): Promise<ProjectConfig | null> {
  // A missing or invalid file means "no project"; a GitHub error (rate limit, network) throws,
  // so cached reads keep the last good answer instead of showing the project as gone.
  const r = await readConfig(gh, repo);
  return r && r.ok ? r.config : null;
}

async function summarize(gh: Octokit, repo: string, config: ProjectConfig, login: string | null): Promise<ProjectSummary> {
  const store = storeFor(gh);
  const [stages, runs] = await Promise.all([
    stageStatuses(gh, repo, config, (id) => pinRefExists(gh, repo, id).catch(() => store.pinned(repo, id))),
    recentRuns(gh, repo, 10),
  ]);
  const n = stages.length;
  const last = stages[n - 1];
  const prev = n > 1 ? stages[n - 2] : null;
  // Live's base: what was seen running on the server when that is newer than Stage Director's own deploy, else the
  // deploy record. With neither, nothing is known about live (lastKnown null): the page says "not checked", never "matches".
  const lastKnown = last.running ? { commit: last.running.commit, source: "observed" as const }
    : last.commit ? { commit: last.commit, source: "deploy" as const } : null;
  // Live unknown: list staging's latest changes (up to 20) so a code owner can still review, approve and put staging
  // live; the page says live was never checked, so this is not presented as an exact difference.
  const waiting = prev ? await changesBetween(gh, repo, lastKnown?.commit ?? null, prev.commit).catch(() => []) : [];
  const active = runs.find((r) => r.state === "running" || r.state === "queued");
  let needsMe = false;
  if (login && waiting.length && config.stages[n - 1].pushers === "code-owners") {
    const role = await getRole(roleSource(gh), repo, login).catch(() => "viewer" as Role);
    const approval = await store.latestApproval(repo, last.stageId);
    needsMe = role === "code-owner" && !approvalValid(approval, last.stageId, prev?.commit ?? undefined, prev?.commit);
  }
  return {
    repo,
    config,
    stages,
    waiting,
    lastKnown,
    needsMe,
    busy: active ? { by: active.by ?? "someone", stageId: resolveRunStage(config, active.stageId) ?? "" } : null,
  };
}

/** Every configured repo that has a valid stagedirector.yml. `login` drives needsMe. */
export async function getProjects(login: string | null = null, waitMs = 0): Promise<ProjectSummary[]> {
  const gh = getOctokit();
  if (!gh) return sampleProjects;
  const repos = configuredRepos();
  const results = await Promise.all(
    repos.map((repo) => swr(`project:${repo}:${login}`, FRESH_MS, () => getProjectFresh(repo, login), waitMs).catch(() => null)),
  );
  return results.filter((p): p is ProjectSummary => p !== null);
}

/** For page renders: answers at once from the last read, refreshing in the background (src/lib/github/swr.ts). */
export async function getProject(repo: string, login: string | null = null, waitMs = 0): Promise<ProjectSummary | null> {
  if (!getOctokit() || !configuredRepos().includes(repo)) return getProjectFresh(repo, login);
  return swr(`project:${repo}:${login}`, FRESH_MS, () => getProjectFresh(repo, login), waitMs);
}

/** Straight from GitHub. Permission checks use this, never the cached read. */
export async function getProjectFresh(repo: string, login: string | null = null): Promise<ProjectSummary | null> {
  const gh = getOctokit();
  if (!gh) return sampleProjects.find((p) => p.repo === repo) ?? null;
  if (!configuredRepos().includes(repo)) return null;
  const config = await loadConfig(gh, repo);
  return config ? summarize(gh, repo, config, login) : null;
}

/** Newest first: dashboard records (approvals, requests, pins…) merged with workflow runs. */
export async function getActivity(repo: string, limit = 50): Promise<ActivityEvent[]> {
  if (getOctokit() && configuredRepos().includes(repo)) return swr(`activity:${repo}:${limit}`, FRESH_MS, () => getActivityFresh(repo, limit));
  return getActivityFresh(repo, limit);
}

export async function getActivityFresh(repo: string, limit: number): Promise<ActivityEvent[]> {
  const gh = getOctokit();
  if (!gh) {
    const extra = await storeFor(null).list(repo, limit);
    return [...extra, ...(sampleActivity[repo] ?? [])].slice(0, limit);
  }
  if (!configuredRepos().includes(repo)) return [];
  const [records, rawRuns, config] = await Promise.all([storeFor(gh).list(repo, limit), recentRuns(gh, repo, limit), loadConfig(gh, repo)]);
  const runs = rawRuns.map((r) => ({ ...r, stageId: config ? resolveRunStage(config, r.stageId) : r.stageId }));
  const fromRuns: ActivityEvent[] = runs.map((r) => ({
    id: `run-${r.id}`,
    at: r.startedAt,
    actor: r.by ?? "auto",
    action: r.action === "rollback" ? "undo" : r.action === "deploy" || !r.action ? "push" : (r.action as ActivityEvent["action"]),
    stageId: r.stageId ?? undefined,
    commit: r.commit ?? undefined,
    result: r.state,
    note: r.url,
    runId: r.id,
  }));
  // Pin/unpin/clear-cache runs are already logged by the dashboard record; keep runs for pushes, undos and
  // content previews and applies (a failed apply used to leave no trace in History).
  const HISTORY_RUNS = new Set<ActivityEvent["action"]>(["push", "undo", "content-preview", "content-apply"]);
  const runEvents = fromRuns.filter((e) => HISTORY_RUNS.has(e.action));
  // Say why the newest failed runs failed (a few, and each run only once: finished runs never change).
  await Promise.all(
    runEvents.filter((e) => e.result === "failed" && e.runId).slice(0, 5).map(async (e) => {
      const why = await runFailureReason(gh, repo, e.runId!).catch(() => null);
      if (why) e.note = why;
      // Refused before it changed anything (deploy command exit 2, pinned, no approval…): say so,
      // so History reads "update refused", not a failure. Work not in git and a failed go-live check keep their own
      // note: their banners read it, and "Put live anyway" only shows when that note is intact.
      if (noteHasOwnBanner(why) || e.action.startsWith("content-")) return; // a content run is never "refused" like a deploy
      // The workflow's "Deploy refused" annotation says it; older workflow copies only say it in the log.
      const refusal = refusalFromNote(why) ?? (await refusalOfRun(repo, e.runId!).catch(() => null));
      if (refusal) e.note = refusalNote(refusal);
    }),
  );
  // A dashboard push/undo record and its workflow run describe the same thing; keep the run (it has the result).
  const key = (e: ActivityEvent) => `${e.action}|${e.stageId}|${e.action.startsWith("content-") ? "" : e.commit}|${e.actor}`;
  const runKeys = new Set(runEvents.map(key));
  const kept = records.filter((e) => !(HISTORY_RUNS.has(e.action) && runKeys.has(key(e))));
  // Deploys made outside the dashboard (Loquio's automatic betas, recorded by its record-beta script) are only
  // GitHub Deployments on the stage. A deployment the engine wrote for one of the runs above is the same update: skip it.
  const runUrls = new Set(rawRuns.map((r) => r.url));
  const deployStages = config ? config.stages.slice(1).filter((s) => s.pushers !== "none").map((s) => s.id) : [];
  const outside = await stageDeployments(gh, repo, deployStages, Math.min(limit, 30)).catch(() => []);
  const fromDeploys: ActivityEvent[] = outside.filter((d) => !runUrls.has(d.runUrl)).map((d) => {
    const runId = Number(/\/actions\/runs\/(\d+)/.exec(d.runUrl)?.[1]) || undefined;
    const release = d.url ? /\/releases\/tag\/([^/?#]+)/.exec(d.url)?.[1] : undefined;
    return {
      id: `deploy-${d.id}`,
      at: d.at,
      actor: d.by,
      action: "push",
      stageId: d.stageId,
      commit: d.commit,
      result: d.state,
      note: `Published outside Stage Director${release ? `: ${decodeURIComponent(release)}` : ""}.`,
      runId,
    };
  });
  return [...kept, ...runEvents, ...fromDeploys].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit);
}

export async function getRoleFor(repo: string, login: string | null): Promise<Role> {
  const gh = getOctokit();
  if (!login) return "viewer";
  if (!gh) return process.env.NODE_ENV !== "production" ? "code-owner" : "viewer"; // sample mode: let local dev try every button
  return getRole(roleSource(gh), repo, login);
}

export type ActionInput = {
  repo: string;
  stageId: string;
  action: StageAction;
  commit?: string;
  runId?: number;
  note?: string;
  /** Id of the Claude request this action answers. */
  answers?: string;
  /** Deploy only: a person OK'd replacing work that exists only on this stage. */
  overwrite?: boolean;
  /** content-apply, or deploy on the last stage ("Put live with this content"): the preview run the person looked at. */
  previewRun?: number;
  /** content-apply / Put live with content: the ticked rows, comma-separated ids ('' = every update and create). Checked against the preview here and again by the workflow's gate. */
  contentIds?: string;
};

export type ActionResult =
  | { ok: true; recordedAs: "action" | "request"; event: ActivityEvent }
  | { ok: false; status: number; error: string };

const RUN_ACTIONS: Record<Exclude<StageAction, "approve" | "stop">, RunAction> = {
  deploy: "deploy",
  rollback: "rollback",
  pin: "pin",
  unpin: "unpin",
  "clear-cache": "clear-cache",
  snapshot: "snapshot",
  "copy-live": "copy-live",
  "content-preview": "content-preview",
  "content-apply": "content-apply",
  preflight: "preflight",
};
const EVENT_ACTION: Record<StageAction, ActivityEvent["action"]> = {
  deploy: "push",
  rollback: "undo",
  pin: "pin",
  unpin: "unpin",
  "clear-cache": "clear-cache",
  snapshot: "snapshot",
  "copy-live": "copy-live",
  "content-preview": "content-preview",
  "content-apply": "content-apply",
  preflight: "preflight",
  stop: "stop",
  approve: "approve",
};

/**
 * The one place a button press turns into a GitHub call. Checks permission on
 * the server with fresh data from GitHub; never trusts the browser's view.
 * `actor` is the signed-in login, or "claude:<login>" for a Claude session.
 */
export async function performAction(actor: string, input: ActionInput): Promise<ActionResult> {
  try {
    // Button presses are never held back by the per-minute cap (gateway.ts).
    return await asCaller("action", () => performActionFresh(actor, input));
  } finally {
    invalidate(input.repo); // the next page read shows the result of the press
  }
}

async function performActionFresh(actor: string, input: ActionInput): Promise<ActionResult> {
  const gh = getOctokit();
  if (gh && !configuredRepos().includes(input.repo)) return { ok: false, status: 404, error: "unknown project" };
  // Ask the on-demand launcher for this run's runners first, while the checks below talk to GitHub (2-4 s):
  // they come online meanwhile. A press that is then refused only leaves them to idle out (a few minutes).
  let wanted = false;
  if (gh && input.action !== "stop" && input.action !== "approve" && input.action !== "pin" && input.action !== "unpin") {
    wanted = true;
    void loadConfig(gh, input.repo)
      .then((c) => { if (c?.stages.some((s) => s.id === input.stageId)) wantRunners(input.repo, runLabels(c, input.stageId), "dispatch"); else wanted = false; })
      .catch(() => { wanted = false; });
  }
  const person = actor.startsWith("claude:") ? actor.slice(7) : actor;
  const storeEarly = storeFor(gh);
  // Independent reads, side by side instead of one after another.
  const [project, role, approval] = await Promise.all([
    getProjectFresh(input.repo),
    getRoleFor(input.repo, person),
    approvalFor(gh, storeEarly, input.repo, input.stageId) as Promise<Approval | null>,
  ]);
  if (!project) return { ok: false, status: 404, error: "unknown project" };
  const { config, stages } = project;
  const idx = config.stages.findIndex((s) => s.id === input.stageId);
  if (idx < 0) return { ok: false, status: 400, error: "unknown stage" };
  const prev: StageStatus | null = idx > 0 ? stages[idx - 1] : null;
  const store = storeEarly;

  // "Update staging" sends no commit: take what is on the stage before (or the branch head when that is local).
  if (input.action === "deploy" && !input.commit) {
    input = { ...input, commit: prev?.commit ?? (gh ? (await defaultBranchHead(gh, input.repo, config.branch).catch(() => null)) ?? undefined : undefined) };
  }

  if (input.commit && !/^[0-9a-f]{40}$/.test(input.commit)) {
    return { ok: false, status: 400, error: "commit must be a full 40-character SHA" };
  }

  // content-apply: the server finds the preview itself (from GitHub), never trusts the browser's view of it.
  let preview: PreviewRef | null = null;
  const withContent = input.action === "deploy" && !!input.previewRun;
  if (withContent && actor.startsWith("claude:")) return { ok: false, status: 403, error: "A Claude session can never put content live; a code owner must press the button" };
  if (input.action === "content-apply" || withContent) {
    if (!gh) return { ok: false, status: 503, error: "GitHub is not connected (sample mode)" };
    if (!input.previewRun) return { ok: false, status: 400, error: "Run a preview first; Apply only uses an export a preview showed" };
    const found = await contentPreviewFresh(gh, input.repo, input.stageId);
    preview = found?.ref.runId === input.previewRun ? found.ref : found ? { ...found.ref, runId: input.previewRun, newest: false } : null;
    // Apply takes the commit the preview ran at. Put live keeps its own commit, and the preview must match it.
    if (input.action === "content-apply" && preview && preview.runId === found?.ref.runId) input = { ...input, commit: found.commit };
    if (withContent && found && input.commit && found.commit !== input.commit) {
      return { ok: false, status: 409, error: `The preview was made at ${found.commit.slice(0, 7)}, but Put live is for ${input.commit.slice(0, 7)}. Run a new preview.` };
    }
  }

  if (input.contentIds) {
    const known = new Set((gh ? await contentPreviewFresh(gh, input.repo, input.stageId).catch(() => null) : null)?.preview.items.filter((i) => SELECTABLE_KINDS.includes(i.kind)).map((i) => i.id) ?? []);
    const bad = input.contentIds.split(",").find((id) => !known.has(id));
    if (bad || input.contentIds.length > 60_000) return { ok: false, status: 400, error: bad ? `Row ${bad} is not in the preview; run a new preview` : "Too many rows ticked" };
  }

  const decision = decide({
    config,
    stageId: input.stageId,
    action: input.action,
    actor,
    role,
    commit: input.commit,
    previousStageCommit: prev?.commit ?? null,
    approval,
    pinned: stages[idx].pinned,
    preview,
    withContent,
  });
  if (!decision.allowed) return { ok: false, status: 403, error: decision.reason };

  const at = new Date().toISOString();
  const base = { at, actor, stageId: input.stageId, commit: input.commit, note: input.note, ...(input.answers ? { answers: input.answers } : {}) };

  if (decision.recordAs === "request") {
    const event = await store.append(input.repo, {
      ...base,
      action: "request",
      wants: input.action === "stop" ? undefined : input.action,
      commit: input.commit ?? (input.action === "deploy" || input.action === "approve" ? prev?.commit ?? undefined : undefined),
      note: `asks to ${input.action}${input.note ? `: ${input.note}` : ""}`,
    });
    return { ok: true, recordedAs: "request", event };
  }

  // GitHub must see the person for code-owner stages (the engine checks who made the approval
  // and who started the run). Use their own token; the dashboard's identity only when it is
  // itself a person's token (local testing).
  const codeOwnerStage = config.stages[idx].pushers === "code-owners";
  const personToken = codeOwnerStage ? await (authMod.currentGithubToken?.() ?? null) : null;
  const asPerson = personToken ? personOctokit(personToken) : !dashboardIsApp() ? gh : null;
  if (codeOwnerStage && !asPerson && gh && (input.action === "approve" || input.action === "deploy" || input.action === "rollback" || input.action === "content-apply")) {
    return { ok: false, status: 401, error: `Sign out and in again so Stage Director can act as you on ${config.stages[idx].name} (GitHub only accepts it from you, not from the dashboard)` };
  }

  if (input.action === "approve") {
    const a: Approval = { commit: input.commit!, stageId: input.stageId, by: actor, at };
    // The record the engine's live gate checks (engine/contract.md): a commit status made by the code owner.
    if (asPerson) {
      await asPerson.rest.repos.createCommitStatus({
        ...splitRepo(input.repo), sha: input.commit!, state: "success",
        context: `stagedirector/approval/${input.stageId}`, description: `Approved in Stage Director by ${actor}`.slice(0, 140),
      });
    }
    const event = await store.append(input.repo, { ...base, action: "approve" }, a);
    return { ok: true, recordedAs: "action", event };
  }

  if (input.action === "stop") {
    if (!gh) return { ok: false, status: 503, error: "GitHub is not connected" };
    const runs = await recentRuns(gh, input.repo, 20);
    const run = input.runId
      ? runs.find((r) => r.id === input.runId)
      : runs.find((r) => (r.state === "running" || r.state === "queued") && r.stageId === input.stageId);
    if (!run || run.stageId !== input.stageId) return { ok: false, status: 404, error: "no running push on that stage" };
    await cancelRun(gh, input.repo, run.id);
    const event = await store.append(input.repo, { ...base, action: "stop", commit: run.commit ?? undefined, runId: run.id });
    return { ok: true, recordedAs: "action", event };
  }

  if (!gh) return { ok: false, status: 503, error: "GitHub is not connected (sample mode)" };
  // The go-live check is about what Put live would send: the stage before, not what the last stage already has.
  let commit = input.commit ?? (input.action === "preflight" ? prev?.commit : null) ?? stages[idx].commit;
  // A backup, a cache clear or a copy of live content does not move code, so it needs no record of what is on the stage:
  // the workflow only wants a commit to check out its scripts. Use the source branch's tip.
  if (!commit && (input.action === "snapshot" || input.action === "clear-cache" || input.action === "copy-live" || input.action === "content-preview" || input.action === "preflight")) {
    commit = (await gh.rest.repos.getBranch({ ...splitRepo(input.repo), branch: config.branch })).data.commit.sha;
  }
  if (!commit) return { ok: false, status: 400, error: "nothing on that stage yet" };
  // Don't queue a run that can never start: refuse when the stage's runner is known offline.
  // "unknown" (GitHub won't tell us) is allowed.
  const runnerLabel = config.stages[idx].runner;
  if (runnerLabel && (await runnerStateNow(gh, input.repo, runnerLabel)) === "offline") {
    return { ok: false, status: 409, error: `The runner on ${runnerLabel} is offline, so nothing can run on ${config.stages[idx].name} right now. Nothing was started. Try again once it is back.` };
  }
  if (input.overwrite) {
    // On the last stage the usual gate still applies (decide(): code owner, approved commit); this only adds the one-shot OK.
    if (input.action !== "deploy") return { ok: false, status: 400, error: "Overwrite is only for an update" };
    if (actor.startsWith("claude:")) return { ok: false, status: 403, error: "Only a person can OK replacing work on a stage" };
    await setOverwriteRef(gh, input.repo, input.stageId, commit);
  }
  try {
    await startRun(codeOwnerStage && asPerson ? asPerson : gh, input.repo, config.branch, {
      stage: input.stageId,
      commit,
      action: RUN_ACTIONS[input.action as keyof typeof RUN_ACTIONS],
      requestedBy: actor,
      gateRunner: config.gateRunner,
      ...((input.action === "content-apply" || withContent) && preview ? { previewRun: preview.runId, ...(input.contentIds ? { contentIds: input.contentIds } : {}) } : {}),
    });
  } catch (e) {
    const why = startRunRefusal(e, input.repo, config.branch);
    if (why) return { ok: false, ...why };
    if (e instanceof Error && /workflow file is too old to apply/.test(e.message)) return { ok: false, status: 409, error: e.message };
    throw e;
  }
  // A runner that only exists for one job (starters.json): start it now that the run is queued. Nothing polls.
  launchStarter(input.repo, runnerLabel);
  // On-demand launcher: start this run's runners now (Check rules, then the stage's runner warming up
  // meanwhile) instead of on its next once-a-minute look. No-op without a launcher that knows wants.
  if (!wanted) wantRunners(input.repo, runLabels(config, input.stageId), "dispatch");
  const note = input.action === "content-apply" && preview ? `applies preview run ${preview.runId} (export sha ${preview.sha?.slice(0, 12)})${input.contentIds ? `, ${input.contentIds.split(",").length} ticked rows` : ""}` : base.note;
  const event = await store.append(input.repo, { ...base, note, commit, action: EVENT_ACTION[input.action], result: "queued" });
  return { ok: true, recordedAs: "action", event };
}

export interface ContentApplyView {
  runId: number;
  url: string;
  at: string;
  result: ApplyResult;
}

export interface ContentPreviewView {
  ref: PreviewRef;
  preview: ContentPreview;
  commit: string;
  url: string;
  state: RunInfo["state"];
  /** The apply that used this preview and passed, with what its log says it wrote. */
  applied?: ContentApplyView;
}

// A finished run's log never changes: keep the last few in memory instead of downloading them on every page view
// (the newest preview's log alone took 0.7-0.9 s per Photosurgeon overview).
const g = globalThis as unknown as { __sdFinishedLogs?: Map<string, string> };
const finishedLogs = (g.__sdFinishedLogs ??= new Map<string, string>());
async function finishedRunLog(gh: Octokit, repo: string, runId: number): Promise<string> {
  const k = `${repo}#${runId}`;
  const hit = finishedLogs.get(k);
  if (hit !== undefined) return hit;
  const text = await runLog(gh, repo, runId);
  if (!/\(log not available yet\)/.test(text)) {
    finishedLogs.set(k, text);
    while (finishedLogs.size > 12) finishedLogs.delete(finishedLogs.keys().next().value!);
  }
  return text;
}

/** The newest content-preview run on a stage, what its log shows, and whether an apply already used it. */
async function contentPreviewFresh(gh: Octokit, repo: string, stageId: string): Promise<ContentPreviewView | null> {
  const runs = await recentRuns(gh, repo, 50);
  const previews = runs.filter((r) => r.action === "content-preview" && r.stageId === stageId);
  const newest = previews[0];
  if (!newest || !newest.commit) return null;
  const applied = runs.some((r) => r.action === "content-apply" && r.stageId === stageId && r.startedAt > newest.startedAt && r.state !== "failed" && r.state !== "stopped");
  const lines = newest.state === "passed" ? (await finishedRunLog(gh, repo, newest.id).catch(() => "")).split(/\r?\n/).map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, "")) : [];
  const preview = parseContentPreview(lines);
  const usedBy = runs.find((r) => r.action === "content-apply" && r.stageId === stageId && r.startedAt > newest.startedAt && r.state === "passed");
  const appliedView: ContentApplyView | undefined = usedBy
    ? { runId: usedBy.id, url: usedBy.url, at: usedBy.updatedAt ?? usedBy.startedAt, result: parseApplyResult((await finishedRunLog(gh, repo, usedBy.id).catch(() => "")).split(/\r?\n/)) }
    : undefined;
  return {
    ...(appliedView ? { applied: appliedView } : {}),
    state: newest.state,
    ref: { runId: newest.id, stageId, passed: newest.state === "passed", at: newest.startedAt, export: preview.export, sha: preview.sha, newest: true, applied },
    preview,
    commit: newest.commit,
    url: newest.url,
  };
}

/**
 * Starts a content preview by itself when the one on hand is missing or stale (a staging deploy ended, live moved
 * on, a day passed, or it was used). Skips when a preview is already going or queued, or when the newest one
 * failed after the last staging deploy (no retry loop). Returns what it did, never throws on "not allowed".
 */
export async function autoPreview(actor: string, repo: string): Promise<"started" | "skipped"> {
  const project = await getProjectFresh(repo, actor);
  const stages = project?.config.stages ?? [];
  if (!project || stages.length < 2 || !project.config.tools?.pushContent) return "skipped";
  const live = stages[stages.length - 1];
  const before = project.stages.find((s) => s.stageId === stages[stages.length - 2].id);
  const liveState = project.stages.find((s) => s.stageId === live.id);
  const gh0 = getOctokit();
  const view = gh0 ? await contentPreviewFresh(gh0, repo, live.id) : null; // deciding to start a run: fresh, not the page cache
  const st = previewState({
    running: false,
    liveCommit: liveState?.commit ?? null,
    stagingDeployedAt: before?.deployedAt ?? null,
    preview: view ? { passed: view.ref.passed, failed: view.state === "failed", at: view.ref.at, commit: view.commit, empty: view.preview.empty, applied: view.ref.applied } : null,
  });
  if (view && (view.state === "running" || view.state === "queued")) return "skipped";
  if (st !== "none" && st !== "stale") return "skipped";
  const r = await performAction(actor, { repo, stageId: live.id, action: "content-preview" });
  return r.ok && r.recordedAs === "action" ? "started" : "skipped";
}

/** The newest go-live check run on a stage, with what each check said once it has ended. */
async function goLiveCheckFresh(gh: Octokit, repo: string, stageId: string, runs?: RunInfo[]): Promise<GoLiveCheckView | null> {
  const newest = (runs ?? (await recentRuns(gh, repo, 50))).find((r) => r.action === "preflight" && r.stageId === stageId);
  if (!newest?.commit) return null;
  const ended = newest.state === "passed" || newest.state === "failed";
  const lines = ended ? (await finishedRunLog(gh, repo, newest.id).catch(() => "")).split(/\r?\n/).map((l) => l.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z\s?/, "")) : [];
  return { runId: newest.id, url: newest.url, at: newest.startedAt, commit: newest.commit, state: newest.state, checks: parsePreflight(lines) };
}

/** For the Overview: from the page cache. Decisions use goLiveCheckFresh. */
export async function getGoLiveCheck(repo: string, stageId: string): Promise<GoLiveCheckView | null> {
  const gh = getOctokit();
  if (!gh || !configuredRepos().includes(repo)) return null;
  return swr(`go-live-check:${repo}:${stageId}`, FRESH_MS, () => goLiveCheckFresh(gh, repo, stageId));
}

// GitHub lists a new run a few seconds after it is sent: remember what was just asked, so two open tabs start one check.
const asked = ((globalThis as unknown as { __sdAskedChecks?: Map<string, { commit: string; at: number }> }).__sdAskedChecks ??= new Map());
const ASKED_MS = 2 * 60_000;

/**
 * Starts the go-live check by itself when an update waits on the stage before the last one and no check of it is
 * fresh. As the signed-in code owner, never as a Claude session. Skips while any run of the project is going or
 * queued (GitHub holds one waiting run; that place is for a person's press), and never repeats a failed check.
 */
export async function autoGoLiveCheck(actor: string, repo: string): Promise<"started" | "skipped"> {
  const gh = getOctokit();
  if (!gh || actor.startsWith("claude:")) return "skipped";
  const project = await getProjectFresh(repo, actor);
  const stages = project?.config.stages ?? [];
  if (!project || stages.length < 2 || !project.config.tools?.preflight) return "skipped";
  if ((await getRoleFor(repo, actor)) !== "code-owner") return "skipped";
  const live = stages[stages.length - 1];
  const staging = project.stages.find((s) => s.stageId === stages[stages.length - 2].id) ?? null;
  const runs = await recentRuns(gh, repo, 50);
  if (runs.some((r) => r.state === "running" || r.state === "queued")) return "skipped";
  const check = await goLiveCheckFresh(gh, repo, live.id, runs);
  if (rehearsalState({ staging, live: project.stages.find((s) => s.stageId === live.id) ?? null, check }) !== "due" || !staging?.commit) return "skipped";
  const last = asked.get(repo);
  if (last && last.commit === staging.commit && Date.now() - last.at < ASKED_MS) return "skipped";
  asked.set(repo, { commit: staging.commit, at: Date.now() });
  const r = await performAction(actor, { repo, stageId: live.id, action: "preflight", commit: staging.commit });
  return r.ok && r.recordedAs === "action" ? "started" : "skipped";
}

/** For the Push content page and the Overview card: from the page cache (refreshed in the background). Decisions use contentPreviewFresh. */
export async function getContentPreview(repo: string, stageId: string): Promise<ContentPreviewView | null> {
  const gh = getOctokit();
  if (!gh || !configuredRepos().includes(repo)) return null;
  return swr(`content-preview:${repo}:${stageId}`, FRESH_MS, () => contentPreviewFresh(gh, repo, stageId));
}

/** App projects: release tags on the branch that the first deployable stage can be built from (newest first). */
export async function getReleaseCandidates(repo: string, branch: string) {
  const gh = getOctokit();
  if (!gh || !configuredRepos().includes(repo)) return [];
  return releaseCandidates(gh, repo, branch);
}

/** Has the repo a latest (non-pre-release) GitHub release? null when GitHub could not say. */
export async function getHasLatestRelease(repo: string): Promise<boolean | null> {
  const gh = getOctokit();
  if (!gh || !configuredRepos().includes(repo)) return null;
  return hasLatestRelease(gh, repo).catch(() => null);
}

export async function getRunLog(repo: string, runId: number): Promise<string | null> {
  const gh = getOctokit();
  if (!gh || !configuredRepos().includes(repo)) return null;
  return runLog(gh, repo, runId);
}

/** Records a dashboard event (e.g. check results) in the project's activity log. */
export async function recordEvent(repo: string, event: Omit<ActivityEvent, "id">): Promise<ActivityEvent> {
  return storeFor(getOctokit()).append(repo, event);
}

/** Requests from Claude sessions that no person has answered yet. */
export async function openRequests(repo: string): Promise<PushRequest[]> {
  const events = await storeFor(getOctokit()).list(repo, 100);
  return openRequestsOf(events).map((e) => ({ id: e.id, at: e.at, actor: e.actor, stageId: e.stageId!, wants: e.wants!, commit: e.commit, note: e.note }));
}

/**
 * A person answers a Claude request. OK runs the asked action as that person
 * (for a code-owner stage deploy: approval of that exact commit, then the push),
 * with every normal permission check. Decline records a "decline". An actor
 * starting "claude:" can never answer.
 */
export async function answerRequest(actor: string, repo: string, requestId: string, ok: boolean): Promise<ActionResult> {
  return asCaller("action", () => answerRequestFresh(actor, repo, requestId, ok));
}

async function answerRequestFresh(actor: string, repo: string, requestId: string, ok: boolean): Promise<ActionResult> {
  const project = await getProjectFresh(repo);
  if (!project) return { ok: false, status: 404, error: "unknown project" };
  const req = (await openRequests(repo)).find((r) => r.id === requestId);
  if (!req) return { ok: false, status: 404, error: "that request is already answered or gone" };
  const role = await getRoleFor(repo, actor.startsWith("claude:") ? actor.slice(7) : actor);
  const may = mayAnswer(project.config, req.stageId, actor, role);
  if (!may.ok) return { ok: false, status: 403, error: may.reason };
  if (!ok) {
    const event = await storeFor(getOctokit()).append(repo, {
      at: new Date().toISOString(), actor, action: "decline", stageId: req.stageId, commit: req.commit, answers: req.id, note: `declined ${req.actor.slice(7)}'s Claude request to ${req.wants}`,
    });
    return { ok: true, recordedAs: "action", event };
  }
  const stage = project.config.stages.find((s) => s.id === req.stageId)!;
  if (stage.pushers === "code-owners" && req.wants === "deploy") {
    if (!req.commit) return { ok: false, status: 400, error: "the request names no commit" };
    const a = await performAction(actor, { repo, stageId: req.stageId, action: "approve", commit: req.commit, answers: req.id, note: `OK for ${req.actor}'s request` });
    if (!a.ok) return a;
  }
  return performAction(actor, { repo, stageId: req.stageId, action: req.wants, commit: req.commit, answers: req.id, note: `asked by ${req.actor}` });
}

/**
 * The newest approval for a stage, unless it is used up: the approved commit has landed on the
 * stage since. A release that was refused or failed leaves it in place, like the engine's gate
 * (which checks the commit status, still there).
 */
async function approvalFor(gh: Octokit | null, store: EventStore, repo: string, stageId: string): Promise<Approval | null> {
  const a = await store.latestApproval(repo, stageId);
  if (!a || !gh) return a;
  return (await landedSince(gh, repo, stageId, a.commit, a.at)) ? null : a;
}

/** The valid approval for putting what is on the stage before onto the last stage, if any. */
export async function currentApproval(repo: string, opts: { cached?: boolean; waitMs?: number } = {}): Promise<Approval | null> {
  if (opts.cached) return swr(`approval:${repo}`, FRESH_MS, () => currentApproval(repo), opts.waitMs);
  const project = await getProjectFresh(repo);
  if (!project || project.stages.length < 2) return null;
  const last = project.stages[project.stages.length - 1];
  const prev = project.stages[project.stages.length - 2];
  const gh = getOctokit();
  const a = await approvalFor(gh, storeFor(gh), repo, last.stageId);
  return approvalValid(a, last.stageId, prev.commit ?? undefined, prev.commit) ? a : null;
}
