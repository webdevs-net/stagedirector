import "server-only";
import type { Octokit } from "@octokit/rest";
import type { GhJob } from "./progress";
import { getOctokit, splitRepo } from "./client";
import { swr } from "./swr";
import { readOnDemandRunners } from "./ondemand";
import { readStarterRunners } from "./starter";

// Health of the self-hosted runners a project's stages need (stagedirector.yml
// `runner:` labels, e.g. "host1"). Read from GET /repos/{owner}/{repo}/actions/runners.
// That endpoint needs Administration: read; without it GitHub answers 403/404 and
// every runner is "unknown". Nothing here ever throws to a page.

/** The `runner:` value that means a GitHub-hosted job (engine/contract.md). */
export const GITHUB_HOSTED = "github";

export type RunnerState = "online" | "offline" | "busy" | "unknown";

export interface RunnerHealth {
  label: string;
  state: RunnerState;
  /** Names of the registered runners carrying this label. */
  names: string[];
  /** When the dashboard first saw this label offline (ISO), if it is offline. */
  offlineSince?: string | null;
}

/** The parts of a GitHub runner this file reads. */
export interface GhRunner {
  name: string;
  status: string; // "online" | "offline"
  busy: boolean;
  labels: { name: string }[];
}

const RUNNERS_TTL = 60_000;

const g = globalThis as unknown as { __sdOfflineSince?: Map<string, string> };
const offlineSince = (g.__sdOfflineSince ??= new Map());

/**
 * Pure: the state of each label given the repo's runners (null = could not read them).
 * Online when any runner with the label is online and idle; busy when all online ones
 * are busy; offline when every runner with the label is offline or none has it.
 */
export function classifyRunners(runners: GhRunner[] | null, labels: string[]): Record<string, RunnerHealth> {
  const out: Record<string, RunnerHealth> = {};
  for (const label of labels) {
    // `runner: github` = GitHub-hosted (ubuntu-latest): nothing of ours to be offline.
    if (label.toLowerCase() === GITHUB_HOSTED) {
      out[label] = { label, state: "online", names: ["GitHub-hosted"] };
      continue;
    }
    if (!runners) {
      out[label] = { label, state: "unknown", names: [] };
      continue;
    }
    const mine = runners.filter((r) => r.labels.some((l) => l.name.toLowerCase() === label.toLowerCase()));
    const online = mine.filter((r) => r.status === "online");
    const state: RunnerState = online.some((r) => !r.busy) ? "online" : online.length ? "busy" : "offline";
    out[label] = { label, state, names: mine.map((r) => r.name) };
  }
  return out;
}

/**
 * The repo's runners, or null when GitHub will not tell us (403/404, no access). Never throws.
 * Includes the on-demand launcher's labels (./ondemand.ts) as one idle runner named "on demand"
 * while its file is fresh: between jobs no on-demand runner is registered on GitHub.
 */
export async function fetchRunners(gh: Octokit, repo: string): Promise<GhRunner[] | null> {
  try {
    const { data } = await gh.rest.actions.listSelfHostedRunnersForRepo({ ...splitRepo(repo), per_page: 100 });
    return [
      ...data.runners.map((r) => ({ name: r.name, status: r.status, busy: r.busy, labels: r.labels.map((l) => ({ name: l.name })) })),
      ...readOnDemandRunners(repo),
      ...readStarterRunners(repo),
    ];
  } catch {
    return null;
  }
}

function stampOffline(repo: string, health: Record<string, RunnerHealth>, now = Date.now()) {
  for (const h of Object.values(health)) {
    const key = `${repo}|${h.label}`;
    if (h.state === "offline") {
      if (!offlineSince.has(key)) offlineSince.set(key, new Date(now).toISOString());
      h.offlineSince = offlineSince.get(key) ?? null;
    } else if (h.state !== "unknown") {
      offlineSince.delete(key);
    }
  }
  return health;
}

/** Runner health for one repo's labels, cached about a minute. Sample mode: every runner online. */
export async function runnerHealth(repo: string, labels: string[]): Promise<Record<string, RunnerHealth>> {
  const uniq = [...new Set(labels.filter(Boolean))];
  if (!uniq.length) return {};
  const gh = getOctokit();
  if (!gh) return Object.fromEntries(uniq.map((l) => [l, { label: l, state: "online" as const, names: [`${l}-runner`] }]));
  try {
    const runners = await swr(`runners:${repo}`, RUNNERS_TTL, () => fetchRunners(gh, repo));
    return stampOffline(repo, classifyRunners(runners, uniq));
  } catch {
    return classifyRunners(null, uniq);
  }
}

/** Fresh (uncached) health of one label, for the check before a run starts. Never throws. */
export async function runnerStateNow(gh: Octokit, repo: string, label: string | undefined): Promise<RunnerState> {
  if (!label) return "unknown";
  if (label.toLowerCase() === GITHUB_HOSTED) return "online";
  const runners = await fetchRunners(gh, repo);
  return stampOffline(repo, classifyRunners(runners, [label]))[label].state;
}

/** How long a run may sit without any job starting before we call it stuck. */
export const STUCK_MS = 3 * 60_000;

/**
 * Pure: a run is waiting for a runner when it has been going more than `STUCK_MS`
 * and no job is doing anything yet: the run is queued, or a job is queued and none is in progress.
 */
export function waitingForRunner(state: string, startedAt: number, jobs: GhJob[] | null, now = Date.now(), stuckMs = STUCK_MS): boolean {
  if (now - startedAt < stuckMs) return false;
  if (state === "queued") return true;
  if (state !== "running" || !jobs) return false;
  const inProgress = jobs.some((j) => j.status === "in_progress" && (j.steps ?? []).some((s) => s.status !== "queued"));
  return !inProgress && jobs.some((j) => j.status === "queued" || j.status === "waiting" || j.status === "pending");
}

// ---------------------------------------------------------------------------
// Runners view: every self-hosted runner a project has, and plain warnings when a
// job would wait for a label no online runner carries, or would go to GitHub's machines.

/** The label "Check rules" needs when it runs locally (.github/workflows/stagedirector.yml). */
export const GATE_LABEL = "sd-gate";

/** The parts of stagedirector.yml the runner check reads. */
export interface RunnerNeeds {
  gateRunner?: "github" | "self-hosted";
  stages: { name: string; runner?: string; deploy?: string; pushers?: string }[];
}

export interface RunnerWarning {
  /** no-runner: a needed label has no online runner; github: jobs go to GitHub's machines; no-label: a stage has no runner. */
  kind: "no-runner" | "github" | "no-label";
  text: string;
}

const hasLabel = (r: GhRunner, label: string) => r.labels.some((l) => l.name.toLowerCase() === label.toLowerCase());

/**
 * Pure: what is wrong with where a project's jobs run. `runners` null = GitHub would not
 * list them (no Administration: read), so missing-runner warnings are left out.
 */
export function runnerWarnings(cfg: RunnerNeeds, runners: GhRunner[] | null): RunnerWarning[] {
  const out: RunnerWarning[] = [];
  const needs: { label: string; who: string[] }[] = [];
  const need = (label: string, who: string) => {
    const n = needs.find((x) => x.label.toLowerCase() === label.toLowerCase());
    if (n) n.who.push(who);
    else needs.push({ label, who: [who] });
  };
  // Nothing runs for a project with no stage to push to, so it needs no runners at all.
  if (!cfg.stages.some((s) => s.deploy || (s.runner && s.pushers !== "none"))) return out;
  if (cfg.gateRunner === GITHUB_HOSTED) out.push({ kind: "github", text: `"Check rules" runs on GitHub's machines (gateRunner: github), not on your own runners.` });
  else need(GATE_LABEL, `"Check rules"`);
  for (const s of cfg.stages) {
    if (s.pushers === "none" && !s.runner) continue;
    if (!s.runner) {
      if (s.deploy) out.push({ kind: "no-label", text: `${s.name} has no runner label, so nothing can run on it. Give it the label of one of your runners.` });
      continue;
    }
    if (s.runner.toLowerCase() === GITHUB_HOSTED) out.push({ kind: "github", text: `${s.name} runs on GitHub's machines (runner: github), not on your own runners.` });
    else need(s.runner, s.name);
  }
  if (runners) {
    for (const n of needs) {
      const mine = runners.filter((r) => hasLabel(r, n.label));
      if (mine.some((r) => r.status === "online")) continue;
      const why = mine.length ? `its runner${mine.length > 1 ? "s are" : " is"} offline (${mine.map((r) => r.name).join(", ")})` : "no runner has that label";
      out.push({ kind: "no-runner", text: `${n.who.join(" and ")} need${n.who.length > 1 ? "" : "s"} a runner labelled “${n.label}”, but ${why}. Jobs will wait until one is online.` });
    }
  }
  return out;
}

/** The repo's self-hosted runners, cached about a minute (same cache as runnerHealth). Null = GitHub would not say. */
export async function listRunners(repo: string): Promise<GhRunner[] | null> {
  const gh = getOctokit();
  if (!gh) return null;
  try {
    return await swr(`runners:${repo}`, RUNNERS_TTL, () => fetchRunners(gh, repo));
  } catch {
    return null;
  }
}
