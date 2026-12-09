import type { Octokit } from "@octokit/rest";
import type { Change, ProjectConfig, RunningCommit, RunState, StageStatus } from "@/lib/types";
import { safeParseConfig } from "@/lib/config";
import type { RoleSource } from "@/lib/auth/roles";
import { localGit, prFromMessage, type LocalGit } from "./localgit";
import { GatewayBusy } from "./gateway";
import { CONFIG_FILE, WORKFLOW_FILE, splitRepo } from "./client";
import { summarize, summariesEnabled } from "./summary";

// Contract with the engine's workflow (.github/workflows/stagedirector.yml):
//  - workflow_dispatch inputs: stage, commit, action, requested_by
//  - run-name: "stagedirector <action> <stage> <commit> by <requested_by>"
//  - a deploy creates a GitHub Deployment with environment = stage id and
//    ref = commit, payload { stagedirector: 1, actor, outOfSync?: string[] },
//    and sets its status to success / failure.

export type RunAction = "deploy" | "rollback" | "pin" | "unpin" | "clear-cache" | "snapshot" | "copy-live" | "content-preview" | "content-apply" | "preflight";

export async function readFile(gh: Octokit, repo: string, path: string, ref?: string): Promise<string | null> {
  // Page views read the default branch from the local copy (no API). Actions (and refs) ask GitHub.
  if (!ref) {
    const lg = await localGit(gh, repo);
    const branch = lg ? await defaultBranchName(gh, repo, lg) : null;
    if (lg && branch) return lg.readFile(branch, path);
  }
  try {
    const { data } = await gh.rest.repos.getContent({ ...splitRepo(repo), path, ref });
    if (Array.isArray(data) || data.type !== "file" || !("content" in data)) return null;
    return Buffer.from(data.content, "base64").toString("utf8");
  } catch (e) {
    if ((e as { status?: number }).status === 404) return null;
    throw e;
  }
}

export async function readConfig(gh: Octokit, repo: string) {
  const text = await readFile(gh, repo, CONFIG_FILE);
  if (text == null) return null;
  return safeParseConfig(text);
}

export function roleSource(gh: Octokit): RoleSource {
  return {
    readFile: (repo, path) => readFile(gh, repo, path),
    permission: async (repo, login) => {
      try {
        const { data } = await gh.rest.repos.getCollaboratorPermissionLevel({ ...splitRepo(repo), username: login });
        return data.permission;
      } catch (e) {
        if ((e as { status?: number }).status === 404) return "none";
        throw e;
      }
    },
    inTeam: async (org, team_slug, username) => {
      try {
        const { data } = await gh.rest.teams.getMembershipForUserInOrg({ org, team_slug, username });
        return data.state === "active";
      } catch {
        return false;
      }
    },
  };
}

/** Pinned = the git ref refs/stagedirector/pins/<stage> exists (the workflow creates and deletes it). */
export async function pinRefExists(gh: Octokit, repo: string, stageId: string): Promise<boolean> {
  const lg = await localGit(gh, repo);
  if (lg) return lg.hasRef(`refs/stagedirector/pins/${stageId}`);
  try {
    await gh.rest.git.getRef({ ...splitRepo(repo), ref: `stagedirector/pins/${stageId}` });
    return true;
  } catch (e) {
    if ((e as { status?: number }).status === 404) return false;
    throw e;
  }
}

/**
 * A person's OK to replace work that exists only on a stage (edits made on its server, or a branch
 * put there), for one deploy of exactly `commit`. The workflow reads and deletes it (one-shot) and
 * never honours it on the last stage. See engine/contract.md "Overwrite OK".
 */
export async function setOverwriteRef(gh: Octokit, repo: string, stageId: string, commit: string): Promise<void> {
  const ref = `stagedirector/overwrite/${stageId}`;
  try {
    await gh.rest.git.updateRef({ ...splitRepo(repo), ref, sha: commit, force: true });
  } catch (e) {
    if ((e as { status?: number }).status !== 422 && (e as { status?: number }).status !== 404) throw e;
    await gh.rest.git.createRef({ ...splitRepo(repo), ref: `refs/${ref}`, sha: commit });
  }
}

/** The default branch, from the local copy's HEAD (set at first fetch), else the API. */
async function defaultBranchName(gh: Octokit, repo: string, lg: LocalGit): Promise<string | null> {
  return lg.defaultBranch();
}

export async function defaultBranchHead(gh: Octokit, repo: string, branch: string): Promise<string> {
  const { data } = await gh.rest.repos.getBranch({ ...splitRepo(repo), branch });
  return data.commit.sha;
}

interface Deployed {
  commit: string;
  at: string;
  by: string | null;
  outOfSync: string[];
}

async function latestSuccessfulDeployment(gh: Octokit, repo: string, stageId: string): Promise<Deployed | null> {
  const { data } = await gh.rest.repos.listDeployments({ ...splitRepo(repo), environment: stageId, per_page: 10 });
  for (const d of data) {
    const { data: statuses } = await gh.rest.repos.listDeploymentStatuses({ ...splitRepo(repo), deployment_id: d.id, per_page: 1 });
    const s = statuses[0];
    // "inactive" = superseded by a newer deploy; failures never count as on the stage.
    if (s?.state === "success") {
      const payload = (d.payload ?? {}) as { actor?: string; outOfSync?: unknown };
      return {
        commit: d.sha,
        at: s.created_at,
        by: payload.actor ?? d.creator?.login ?? null,
        outOfSync: Array.isArray(payload.outOfSync) ? payload.outOfSync.map(String) : [],
      };
    }
  }
  return null;
}

/**
 * Did `commit` land on the stage at or after `since`? True when a deployment of it in the stage's
 * environment, made since then, ended in success (or success later undone: "inactive"). A refused
 * or failed release ends in failure/error and does not count. Used to tell whether an approval is
 * used up.
 */
export async function landedSince(gh: Octokit, repo: string, stageId: string, commit: string, since: string): Promise<boolean> {
  const from = Math.floor(Date.parse(since) / 1000) * 1000; // GitHub times have whole seconds
  const { data } = await gh.rest.repos.listDeployments({ ...splitRepo(repo), environment: stageId, sha: commit, per_page: 10 });
  for (const d of data) {
    if (d.sha !== commit || Date.parse(d.created_at) < from) continue;
    const { data: statuses } = await gh.rest.repos.listDeploymentStatuses({ ...splitRepo(repo), deployment_id: d.id, per_page: 1 });
    if (statuses[0]?.state === "success" || statuses[0]?.state === "inactive") return true;
  }
  return false;
}

/** Does the repo have a latest release? GitHub answers 404 until one is published (pre-releases do not count). */
export async function hasLatestRelease(gh: Octokit, repo: string): Promise<boolean> {
  try {
    await gh.rest.repos.getLatestRelease(splitRepo(repo));
    return true;
  } catch (e) {
    if ((e as { status?: number }).status === 404) return false;
    throw e;
  }
}

/** A stage deployment made outside Stage Director's own workflow (an automatic beta, a hand-started release). */
export interface OutsideDeploy {
  id: number;
  stageId: string;
  commit: string;
  at: string;
  by: string;
  state: RunState;
  runUrl: string;
  /** The release or page the deploy points at (its status's environment_url), when given. */
  url: string | null;
}

/** Finished deployment states never change: remember them so History asks GitHub once per deployment. */
const deployStateMemo = new Map<number, { state: RunState; url: string | null }>();

function deployState(s: string | undefined): RunState {
  if (s === "success" || s === "inactive") return "passed"; // inactive = a later deploy replaced it
  if (s === "failure" || s === "error") return "failed";
  return "running";
}

/**
 * Deployments on the given stages that carry a run link (payload.runUrl), as written by the engine's
 * workflow and by a project's own scripts (Loquio's `scripts/stagedirector.sh record-beta` for automatic
 * betas). Deployments without one (GitHub's own job-environment records, test seeds) are left out.
 * Newest first, at most `limit` per stage; statuses are read for the newest `limit` only.
 */
export async function stageDeployments(gh: Octokit, repo: string, stageIds: string[], limit = 20): Promise<OutsideDeploy[]> {
  const per = await Promise.all(stageIds.map(async (stageId) => {
    const { data } = await gh.rest.repos.listDeployments({ ...splitRepo(repo), environment: stageId, per_page: Math.min(limit, 100) });
    const out: OutsideDeploy[] = [];
    for (const d of data) {
      const payload = (d.payload ?? {}) as { requestedBy?: unknown; actor?: unknown; runUrl?: unknown };
      if (typeof payload.runUrl !== "string" || !payload.runUrl) continue;
      let known = deployStateMemo.get(d.id);
      if (!known) {
        const { data: statuses } = await gh.rest.repos.listDeploymentStatuses({ ...splitRepo(repo), deployment_id: d.id, per_page: 1 });
        const s = statuses[0] as { state?: string; environment_url?: string } | undefined;
        known = { state: deployState(s?.state), url: s?.environment_url || null };
        if (known.state !== "running") deployStateMemo.set(d.id, known);
      }
      const by = typeof payload.requestedBy === "string" && payload.requestedBy ? payload.requestedBy
        : typeof payload.actor === "string" && payload.actor ? payload.actor : d.creator?.login ?? "auto";
      out.push({ id: d.id, stageId, commit: d.sha, at: d.created_at, by, state: known.state, runUrl: payload.runUrl, url: known.url });
    }
    return out;
  }));
  return per.flat().sort((a, b) => b.at.localeCompare(a.at));
}

/** GitHub environment for outside-deploy records. Never equal to a stage id, so the live gate ignores it. */
export const observedEnvironment = (stageId: string) => `observed-${stageId}`;

export interface Observed {
  commit: string;
  at: string;
  by: string | null;
  source: RunningCommit["source"];
  ref?: string;
}

/** Newest outside-deploy record for a stage (written by engine/kits/report-deploy.sh or the observe workflow). */
export async function latestObserved(gh: Octokit, repo: string, stageId: string): Promise<Observed | null> {
  const { data } = await gh.rest.repos.listDeployments({ ...splitRepo(repo), environment: observedEnvironment(stageId), per_page: 1 });
  const d = data[0];
  if (!d) return null;
  const payload = (d.payload ?? {}) as { actor?: string; source?: string; ref?: string };
  return {
    commit: d.sha,
    at: d.created_at,
    by: payload.actor ?? d.creator?.login ?? null,
    source: payload.source === "version-check" ? "version-check" : "terminal",
    ref: payload.ref ?? (d.ref !== d.sha ? d.ref : undefined),
  };
}

/** The outside record wins when it is newer than Stage Director's own deploy and names a different commit. */
export function pickRunning(own: { commit: string; at: string } | null, seen: Observed | null): Observed | null {
  if (!seen) return null;
  if (own && seen.commit === own.commit) return null;
  if (own && Date.parse(seen.at) <= Date.parse(own.at)) return null;
  return seen;
}

async function behind(gh: Octokit, repo: string, base: string | null, head: string | null, lg: LocalGit | null = null): Promise<number> {
  if (!base || !head || base === head) return 0;
  const local = lg ? await lg.aheadBehind(base, head) : null;
  if (local) return local.ahead;
  const { data } = await gh.rest.repos.compareCommitsWithBasehead({ ...splitRepo(repo), basehead: `${base}...${head}`, per_page: 1 });
  return data.ahead_by;
}

/** Newest version tag (`v1.2.3`, `v2.0.0-beta.1`) per commit. Asked for app projects only; kept 5 min. */
const tagsMemo = new Map<string, { at: number; byCommit: Map<string, string>; tags: { name: string; sha: string }[] }>();
export async function versionTags(gh: Octokit, repo: string, now = Date.now()): Promise<Map<string, string>> {
  const hit = tagsMemo.get(repo);
  if (hit && now - hit.at < 5 * 60_000) return hit.byCommit;
  const tags = await allTags(gh, repo);
  const byCommit = versionsByCommit(tags);
  tagsMemo.set(repo, { at: now, byCommit, tags });
  return byCommit;
}

/** Every tag (GitHub lists them by name, not date, so read all pages; at most 1,000). */
async function allTags(gh: Octokit, repo: string): Promise<{ name: string; sha: string }[]> {
  const out: { name: string; sha: string }[] = [];
  for await (const page of gh.paginate.iterator(gh.rest.repos.listTags, { ...splitRepo(repo), per_page: 100 })) {
    for (const t of page.data) out.push({ name: t.name, sha: t.commit.sha });
    if (out.length >= 1000) break;
  }
  return out;
}

/** Release tags an app's first stage can be built from: the newest `v*` tags (not `-dev`) on the branch. */
export interface ReleaseCandidate { tag: string; commit: string }
export async function releaseCandidates(gh: Octokit, repo: string, branch: string, limit = 5): Promise<ReleaseCandidate[]> {
  await versionTags(gh, repo);
  const tags = tagsMemo.get(repo)?.tags ?? [];
  const newestFirst = sortVersionsDesc(tags.filter((t) => isVersionTag(t.name) && !t.name.endsWith("-dev")));
  const out: ReleaseCandidate[] = [];
  for (const t of newestFirst.slice(0, limit * 2)) {
    // On the branch = the branch is identical to or ahead of the tag.
    const onBranch = await gh.rest.repos
      .compareCommitsWithBasehead({ ...splitRepo(repo), basehead: `${t.sha}...${branch}`, per_page: 1 })
      .then((r) => r.data.status === "identical" || r.data.status === "ahead")
      .catch(() => false);
    if (onBranch) out.push({ tag: t.name, commit: t.sha });
    if (out.length >= limit) break;
  }
  return out;
}

const VERSION_RE = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.]+))?$/;
function isVersionTag(n: string) { return VERSION_RE.test(n); }
/** a newer than b? (1.10.0 > 1.9.9; 1.4.0 > 1.4.0-beta.1) */
function newerVersion(a: string, b: string): boolean {
  const x = VERSION_RE.exec(a)!, y = VERSION_RE.exec(b)!;
  for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) > Number(y[i]);
  if (!x[4] !== !y[4]) return !x[4];
  return (x[4] ?? "") > (y[4] ?? "");
}
export function sortVersionsDesc<T extends { name: string }>(tags: T[]): T[] {
  return [...tags].sort((a, b) => (a.name === b.name ? 0 : newerVersion(a.name, b.name) ? -1 : 1));
}

/** Map commit -> highest `v*` version tag on it (a release beats its own pre-release). */
export function versionsByCommit(tags: { name: string; sha: string }[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const t of tags) {
    if (!isVersionTag(t.name)) continue;
    const had = out.get(t.sha);
    if (!had || newerVersion(t.name, had)) out.set(t.sha, t.name);
  }
  return out;
}

/** Status of every stage. Stages with nothing deployed (e.g. local) have commit null. */
export async function stageStatuses(
  gh: Octokit,
  repo: string,
  config: ProjectConfig,
  pinned: (stageId: string) => Promise<boolean>,
): Promise<StageStatus[]> {
  const lg = await localGit(gh, repo);
  const head = (lg ? await lg.head(config.branch) : null) ?? (await defaultBranchHead(gh, repo, config.branch).catch(() => null));
  const tags = config.type === "app" ? await versionTags(gh, repo).catch(() => null) : null;
  const [deployed, observed] = await Promise.all([
    Promise.all(config.stages.map((s) => (s.pushers === "none" ? Promise.resolve(null) : latestSuccessfulDeployment(gh, repo, s.id)))),
    Promise.all(config.stages.map((s) => (s.pushers === "none" ? Promise.resolve(null) : latestObserved(gh, repo, s.id).catch(() => null)))),
  ]);
  return Promise.all(
    config.stages.map(async (s, i) => {
      const d = deployed[i];
      const seen = pickRunning(d, observed[i]);
      let running: RunningCommit | null = null;
      if (seen && head) {
        const local = lg ? await lg.aheadBehind(seen.commit, head) : null;
        const cmp = local
          ? { ahead_by: local.ahead, behind_by: local.behind }
          : await gh.rest.repos
              .compareCommitsWithBasehead({ ...splitRepo(repo), basehead: `${seen.commit}...${head}`, per_page: 1 })
              .then((r) => r.data)
              .catch(() => null);
        running = { ...seen, behindBy: cmp?.ahead_by ?? 0, onBranch: cmp ? cmp.behind_by === 0 : false };
      }
      // Compare with the previous stage that has a commit, or the branch head.
      let prev: string | null = head;
      for (let j = i - 1; j >= 0; j--) if (deployed[j]) { prev = deployed[j]!.commit; break; }
      return {
        stageId: s.id,
        commit: d?.commit ?? null,
        deployedAt: d?.at ?? null,
        deployedBy: d?.by ?? null,
        behindBy: d ? await behind(gh, repo, d.commit, prev, lg).catch(() => 0) : 0,
        outOfSync: d?.outOfSync ?? [],
        pinned: s.pushers === "none" ? false : await pinned(s.id),
        ...(tags ? { version: d ? tags.get(d.commit) ?? null : null } : {}),
        running,
      };
    }),
  );
}

function plainSummary(body: string | null | undefined, title: string): string {
  const line = (body ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*|^[-*]\s*/, "").trim())
    .find((l) => l && !l.startsWith("<!--") && !looksTechnical(l));
  return (line ?? title).slice(0, 240);
}

/** A line meant for developers (file names, paths, code, markup): not a summary for the owner. */
function looksTechnical(l: string): boolean {
  return /`|~\/|<[a-z/]|\b[\w-]+\.(php|ts|tsx|js|sh|json|ya?ml|css|md|sql)\b|\b[A-Z][A-Z0-9]*_[A-Z0-9_]+\b|^\||^```/.test(l);
}

// Files of a merged PR do not change: remember them per PR + merge commit.
const filesMemo = new Map<string, string[]>();
async function prFiles(gh: Octokit, repo: string, pr: number, sha: string): Promise<{ filename: string }[]> {
  const key = `${repo}#${pr}@${sha}`;
  let names = filesMemo.get(key);
  if (!names) {
    const files = await gh.paginate(gh.rest.pulls.listFiles, { ...splitRepo(repo), pull_number: pr, per_page: 100 }).catch(() => null);
    if (!files) return [];
    names = files.map((f) => f.filename);
    if (filesMemo.size > 2000) filesMemo.clear();
    filesMemo.set(key, names);
  }
  return names.map((filename) => ({ filename }));
}

// Which PRs a commit came from hardly ever changes once merged, so remember it (10 min)
// instead of asking GitHub again for every commit on every read.
type PrList = Awaited<ReturnType<Octokit["rest"]["repos"]["listPullRequestsAssociatedWithCommit"]>>["data"];
const prMemo = new Map<string, { at: number; prs: PrList }>();
async function prsForCommit(gh: Octokit, repo: string, sha: string): Promise<PrList> {
  const key = `${repo}@${sha}`;
  const hit = prMemo.get(key);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.prs;
  const { data } = await gh.rest.repos.listPullRequestsAssociatedWithCommit({ ...splitRepo(repo), commit_sha: sha });
  if (prMemo.size > 5000) prMemo.clear();
  prMemo.set(key, { at: Date.now(), prs: data });
  return data;
}

/**
 * What is in `to` but not yet in `from` (e.g. staging vs live): merged PRs, plus
 * commits made straight to the branch with no PR. `from` null = the stage was
 * never pushed: the newest commits up to `to` (at most 20).
 */
export async function changesBetween(gh: Octokit, repo: string, from: string | null, to: string | null): Promise<Change[]> {
  if (!to || from === to) return [];
  let commits: { sha: string; commit: { message: string }; html_url: string }[];
  const lg = await localGit(gh, repo);
  const local = lg ? await lg.commits(from, to, from ? 50 : 20) : null;
  if (local) {
    commits = local.map((c) => ({ sha: c.sha, commit: { message: c.message }, html_url: `https://github.com/${repo}/commit/${c.sha}` }));
  } else if (from) {
    const { data } = await gh.rest.repos.compareCommitsWithBasehead({ ...splitRepo(repo), basehead: `${from}...${to}`, per_page: 100 });
    commits = data.commits.slice(-50);
  } else {
    const { data } = await gh.rest.repos.listCommits({ ...splitRepo(repo), sha: to, per_page: 20 });
    commits = data.slice().reverse();
  }
  const seen = new Map<number, Change>();
  const direct: Change[] = [];
  const bodies = new Map<number, { body: string | null; sha: string }>();
  // One request per commit, all at once (they were sequential: ~8 s for 50 commits). Order is kept below.
  // With a local copy, merge/squash messages name the PR, so no API call per commit.
  const prLists = await Promise.all(
    commits.map(async (c) => {
      const named = prFromMessage(c.commit.message);
      if (named) {
        return [{ number: named.pr, title: named.title, body: named.body, merged_at: "merged", html_url: `https://github.com/${repo}/pull/${named.pr}`, merge_commit_sha: c.sha, head: { sha: c.sha } }] as unknown as PrList;
      }
      return local ? ([] as unknown as PrList) : prsForCommit(gh, repo, c.sha);
    }),
  );
  for (const [i, c] of commits.entries()) {
    const prs = prLists[i];
    const merged = prs.filter((pr) => pr.merged_at);
    if (merged.length === 0 && !/^Merge (pull request|branch)/.test(c.commit.message)) {
      const [title, ...rest] = c.commit.message.split("\n");
      direct.push({ pr: 0, commit: c.sha, title: title.slice(0, 200), summary: plainSummary(rest.join("\n"), title), url: c.html_url });
    }
    for (const pr of merged) {
      if (!pr.merged_at || seen.has(pr.number)) continue;
      const pages = (pr.body ?? "").match(/(?<=\bpages?:\s*)(\/[^\s,]*(?:[\s,]+\/[^\s,]*)*)/i)?.[0].split(/[\s,]+/);
      seen.set(pr.number, { pr: pr.number, title: pr.title, summary: plainSummary(pr.body, pr.title), url: pr.html_url, ...(pages ? { pages } : {}) });
      bodies.set(pr.number, { body: pr.body, sha: pr.merge_commit_sha ?? pr.head.sha });
    }
  }
  // "What this update does": Claude's plain summary when ANTHROPIC_API_KEY is set (cached per PR), else the first line of the description.
  if (summariesEnabled()) {
    await Promise.all(
      [...seen.values()].map(async (ch) => {
        const b = bodies.get(ch.pr)!;
        const files = await prFiles(gh, repo, ch.pr, b.sha);
        ch.summary = await summarize({ repo, number: ch.pr, title: ch.title, body: b.body, sha: b.sha, files: files.map((f) => f.filename) });
      }),
    );
  }
  return [...[...seen.values()].sort((a, b) => a.pr - b.pr), ...direct];
}

export interface RunInfo {
  id: number;
  action: string | null;
  stageId: string | null;
  commit: string | null;
  by: string | null;
  state: RunState;
  url: string;
  startedAt: string;
  updatedAt?: string;
}

const TITLE = /^stagedirector (\S+) (\S+) (\S+) by (\S+)/;
export function parseRunTitle(title: string | null | undefined) {
  const m = TITLE.exec(title ?? "");
  return m ? { action: m[1], stageId: m[2], commit: m[3], by: m[4] } : null;
}

/** A push run's title says "auto" for the stage: that is the first stage with trigger: auto. */
export function resolveRunStage(config: ProjectConfig, stageId: string | null): string | null {
  if (stageId !== "auto") return stageId;
  return config.stages.find((s) => s.trigger === "auto" && s.pushers !== "none")?.id ?? null;
}

export function runState(status: string | null, conclusion: string | null): RunState {
  if (status === "queued" || status === "waiting" || status === "pending" || status === "requested") return "queued";
  if (status !== "completed") return "running";
  if (conclusion === "success") return "passed";
  if (conclusion === "cancelled") return "stopped";
  return "failed";
}

export async function recentRuns(gh: Octokit, repo: string, perPage = 20): Promise<RunInfo[]> {
  try {
    const { data } = await gh.rest.actions.listWorkflowRuns({ ...splitRepo(repo), workflow_id: WORKFLOW_FILE, per_page: perPage });
    return data.workflow_runs.map((r) => {
      const t = parseRunTitle(r.display_title);
      return {
        id: r.id,
        action: t?.action ?? null,
        stageId: t?.stageId ?? null,
        commit: t?.commit ?? r.head_sha,
        by: t?.by ?? r.triggering_actor?.login ?? null,
        state: runState(r.status, r.conclusion),
        url: r.html_url,
        startedAt: r.run_started_at ?? r.created_at,
        updatedAt: r.updated_at,
      };
    });
  } catch (e) {
    if ((e as { status?: number }).status === 404) return [];
    throw e;
  }
}

export async function startRun(
  gh: Octokit,
  repo: string,
  branch: string,
  inputs: { stage: string; commit: string; action: RunAction; requestedBy: string; gateRunner?: "github" | "self-hosted"; previewRun?: number; contentIds?: string },
): Promise<void> {
  const base: Record<string, string> = { stage: inputs.stage, commit: inputs.commit, action: inputs.action, requested_by: inputs.requestedBy };
  // content-apply names the preview run it applies (the workflow checks it again). Only sent for that action,
  // so projects whose workflow predates the input keep working for everything else.
  if (inputs.previewRun) base.preview_run = String(inputs.previewRun);
  // The rows the owner ticked. Never dropped silently: a workflow copy without the input would apply EVERYTHING.
  if (inputs.contentIds) base.content_ids = inputs.contentIds;
  // Local first: "Check rules" runs on the project's own runner (sd-gate) unless the project
  // opts in to GitHub's machines with gateRunner: github.
  const sent = { ...base, gate_runner: inputs.gateRunner ?? "self-hosted" };
  try {
    await gh.rest.actions.createWorkflowDispatch({ ...splitRepo(repo), workflow_id: WORKFLOW_FILE, ref: branch, inputs: sent });
  } catch (e) {
    // A workflow copied before gate_runner existed refuses the unknown input: start it without.
    const why = errorText(e);
    if (inputs.contentIds && /unexpected inputs?.*content_ids/i.test(why)) {
      throw new Error("This project's workflow file is too old to apply only the rows you ticked. Copy the current stagedirector.yml into the project, then try again. Nothing was started.");
    }
    if (!/unexpected inputs?.*gate_runner/i.test(why)) throw e;
    await gh.rest.actions.createWorkflowDispatch({ ...splitRepo(repo), workflow_id: WORKFLOW_FILE, ref: branch, inputs: base });
  }
}

function errorText(e: unknown): string {
  const x = e as { status?: number; message?: string; response?: { data?: { message?: string } } };
  return x?.status === 422 ? `${x.message ?? ""} ${x.response?.data?.message ?? ""}` : "";
}

export async function cancelRun(gh: Octokit, repo: string, runId: number): Promise<void> {
  await gh.rest.actions.cancelWorkflowRun({ ...splitRepo(repo), run_id: runId });
}

/** Plain-text log of every job in a run (GitHub redirects to a signed URL). */
export async function runLog(gh: Octokit, repo: string, runId: number): Promise<string> {
  const { data } = await gh.rest.actions.listJobsForWorkflowRun({ ...splitRepo(repo), run_id: runId });
  const parts: string[] = [];
  for (const job of data.jobs) {
    try {
      const res = await gh.rest.actions.downloadJobLogsForWorkflowRun({ ...splitRepo(repo), job_id: job.id });
      parts.push(`=== ${job.name} ===\n${String(res.data)}`);
    } catch (e) {
      if (e instanceof GatewayBusy) throw e; // held back: keep the last log instead of a blank one
      parts.push(`=== ${job.name} ===\n(log not available yet)`);
    }
  }
  return parts.join("\n\n");
}

/** Plain words for GitHub refusing to start the workflow. Nothing was started in each case. */
export function startRunRefusal(e: unknown, repo: string, branch: string): { status: number; error: string } | null {
  const status = (e as { status?: number }).status;
  const msg = String((e as { message?: string }).message ?? "");
  if (status === 404) {
    return { status: 409, error: `GitHub could not find Stage Director's workflow (.github/workflows/${WORKFLOW_FILE}) on ${branch} in ${repo}. Merge it into ${branch} first. Nothing was started.` };
  }
  if (status === 422 && /disabled/i.test(msg)) {
    return { status: 409, error: `Stage Director's workflow is turned off in ${repo} (Actions → Stage Director → Enable). Nothing was started.` };
  }
  if (status === 403) {
    return { status: 403, error: `GitHub refused to start the workflow in ${repo} (${msg || "no permission"}). Nothing was started.` };
  }
  return null;
}

/**
 * Why a finished run failed, in GitHub's words: the first failure annotation of a failed job
 * (e.g. "The job was not started because recent account payments have failed…"), else the
 * name of the failed step. Finished runs never change, so each is asked once.
 */
const failMemo = new Map<number, string | null>();
export async function runFailureReason(gh: Octokit, repo: string, runId: number): Promise<string | null> {
  if (failMemo.has(runId)) return failMemo.get(runId)!;
  const { data } = await gh.rest.actions.listJobsForWorkflowRun({ ...splitRepo(repo), run_id: runId, per_page: 20 });
  let reason: string | null = null;
  for (const j of data.jobs.filter((x) => x.conclusion === "failure")) {
    const notes = await gh.rest.checks.listAnnotations({ ...splitRepo(repo), check_run_id: j.id, per_page: 20 }).then((r) => r.data).catch(() => []);
    const msg = notes.find((a) => a.annotation_level === "failure" && a.message && !/^Process completed with exit code/.test(a.message))?.message;
    const step = (j.steps ?? []).find((s) => s.conclusion === "failure")?.name;
    reason = failureText(j.name, msg ?? null, step ?? null);
    if (reason) break;
  }
  failMemo.set(runId, reason);
  return reason;
}

/** Plain sentence from a failed job: GitHub's own message, else the step that failed. */
export function failureText(job: string, message: string | null, step: string | null): string | null {
  if (message) {
    if (/payments have failed|spending limit/i.test(message)) {
      return "GitHub did not start the run: the account's Actions billing is blocked (failed payment or spending limit). Nothing changed.";
    }
    // A refusal over work only on the stage lists its files at the end (src/lib/unsavedWork.ts): keep them all.
    // A deploy refusal carries the deploy command's own reason (src/lib/refusal.ts): keep it whole.
    const keep = /has work that is not in .*Files: /.test(message) ? 4000 : /^Refused before changing anything on /.test(message) ? 1000 : 240;
    return `${job}: ${message.split("\n")[0].slice(0, keep)}`;
  }
  return step ? `${job}: the step "${step}" failed.` : null;
}
