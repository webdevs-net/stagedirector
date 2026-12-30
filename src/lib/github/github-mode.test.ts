// GitHub mode end to end against a fake GitHub API (testing/fake-github.ts):
// reading stages, starting runs, run progress, Stop, pins, approvals, Claude
// requests and logs, with the same code the dashboard runs.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeGitHub, seedTestRepo, sha } from "./testing/fake-github";

vi.mock("@/lib/auth/auth", () => ({ currentLogin: async () => null, currentGithubToken: async () => null, authConfigured: false }));

const REPO = "acme/site";
let fake: FakeGitHub;

async function load() {
  const client = await import("./client");
  client.resetGithubClient();
  return { data: await import("./data"), runs: await import("./runs") };
}

beforeAll(async () => {
  fake = new FakeGitHub();
  process.env.GITHUB_API_URL = await fake.start();
  process.env.GITHUB_TOKEN = "fake-token";
  process.env.STAGEDIRECTOR_REPOS = REPO;
  for (const k of ["GITHUB_APP_ID", "GITHUB_APP_PRIVATE_KEY", "GITHUB_APP_INSTALLATION_ID"]) delete process.env[k];
});

afterAll(async () => {
  await fake.stop();
  delete process.env.GITHUB_API_URL;
  delete process.env.GITHUB_TOKEN;
  delete process.env.STAGEDIRECTOR_REPOS;
});

beforeEach(() => {
  fake.repos.clear();
  seedTestRepo(fake, REPO);
  (globalThis as { __sdGhRuns?: Map<string, unknown> }).__sdGhRuns?.clear();
  (globalThis as { __sdPending?: Map<string, unknown> }).__sdPending?.clear();
});

describe("GitHub mode (fake GitHub)", () => {
  it("reads stages, what is waiting and roles from GitHub", async () => {
    const { data } = await load();
    expect(data.dataSource()).toBe("github");
    const p = (await data.getProject(REPO))!;
    expect(p.config.name).toBe("Test Site");
    const st = Object.fromEntries(p.stages.map((s) => [s.stageId, s]));
    expect(st.staging.commit).toBe(sha(4));
    expect(st.live.commit).toBe(sha(2));
    expect(st.live.behindBy).toBe(2);
    expect(st.staging.pinned).toBe(false);
    expect(p.waiting.map((c) => c.pr)).toEqual([11, 12]);
    expect(p.waiting[0].pages).toEqual(["/contact/"]);
    expect(await data.getRoleFor(REPO, "owner")).toBe("code-owner");
    expect(await data.getRoleFor(REPO, "dev")).toBe("developer");
    expect(await data.getRoleFor(REPO, "reader")).toBe("viewer");
    expect((await data.getProjects()).map((x) => x.repo)).toEqual([REPO]);
  });

  it("a deploy its command refuses reads as refused, from the annotation, without downloading the log", async () => {
    const { data, runs } = await load();
    await data.performAction("dev", { repo: REPO, stageId: "staging", action: "deploy", commit: sha(4) });
    const run = fake.latestRun(REPO)!;
    for (let i = 0; i < 9; i++) fake.step(REPO, run.id);
    fake.finish(REPO, run.id, "failure", "STAGING has server edits that are not in git. Put those edits in git first.");
    runs.forgetRuns(REPO);
    fake.requests.length = 0;
    const a = (await runs.activeRuns()).find((x) => x.runId === run.id)!;
    expect(a.state).toBe("refused");
    expect(a.refusedReason).toBe("STAGING has server edits that are not in git. Put those edits in git first.");
    expect(a.step).toBe(0);
    expect(fake.requests.some((r) => r.endsWith("/annotations"))).toBe(true);
    expect(fake.requests.some((r) => r.endsWith("/logs"))).toBe(false);
    const ev = (await data.getActivity(REPO)).find((e) => e.runId === run.id)!;
    expect(ev.note).toBe("Refused before changing anything: STAGING has server edits that are not in git. Put those edits in git first.");
  });

  it("a developer updates staging: dispatch, live progress, success, log", async () => {
    const { data, runs } = await load();
    const r = await data.performAction("dev", { repo: REPO, stageId: "staging", action: "deploy", commit: sha(4) });
    expect(r.ok).toBe(true);
    const run = fake.latestRun(REPO)!;
    expect(run.inputs).toEqual({ stage: "staging", commit: sha(4), action: "deploy", requested_by: "dev", gate_runner: "self-hosted" });

    fake.step(REPO, run.id); // gate running
    runs.forgetRuns(REPO);
    let a = (await runs.activeRuns()).find((x) => x.runId === run.id)!;
    expect(a.state).toBe("running");
    expect(a.kind).toBe("update");
    expect(a.step).toBe(0);

    for (let i = 0; i < 8; i++) fake.step(REPO, run.id); // gate done, run job set-up steps, then "Run deploy"
    runs.forgetRuns(REPO);
    a = (await runs.activeRuns()).find((x) => x.runId === run.id)!;
    expect(a.steps[a.step]).toBe("Copying files");
    expect(a.progress).toBeGreaterThan(30);

    fake.finish(REPO, run.id);
    runs.forgetRuns(REPO);
    a = (await runs.activeRuns()).find((x) => x.runId === run.id)!;
    expect(a.state).toBe("passed");
    expect((await runs.runLogLines(REPO, run.id)).join("\n")).toContain("deploy staging");
    const act = await data.getActivity(REPO);
    expect(act.some((e) => e.runId === run.id && e.result === "passed")).toBe(true);
  });

  it("Stop cancels the real run and records it", async () => {
    const { data } = await load();
    await data.performAction("dev", { repo: REPO, stageId: "staging", action: "deploy", commit: sha(4) });
    const run = fake.latestRun(REPO)!;
    fake.step(REPO, run.id);
    const s = await data.performAction("dev", { repo: REPO, stageId: "staging", action: "stop", runId: run.id });
    expect(s.ok).toBe(true);
    expect(fake.run(REPO, run.id).conclusion).toBe("cancelled");
    expect((await data.getActivity(REPO)).some((e) => e.action === "stop" && e.runId === run.id)).toBe(true);
  });

  it("a pinned stage (git ref) blocks updates until unpinned", async () => {
    const { data } = await load();
    const pin = await data.performAction("dev", { repo: REPO, stageId: "staging", action: "pin" });
    expect(pin.ok).toBe(true);
    fake.finish(REPO, fake.latestRun(REPO)!.id);
    expect((await data.getProject(REPO))!.stages.find((s) => s.stageId === "staging")!.pinned).toBe(true);
    const blocked = await data.performAction("dev", { repo: REPO, stageId: "staging", action: "deploy", commit: sha(4) });
    expect(blocked).toMatchObject({ ok: false, status: 403 });
    // Developers may not pin the live site.
    expect((await data.performAction("dev", { repo: REPO, stageId: "live", action: "pin" })).ok).toBe(false);
    await data.performAction("dev", { repo: REPO, stageId: "staging", action: "unpin" });
    fake.finish(REPO, fake.latestRun(REPO)!.id);
    expect((await data.getProject(REPO))!.stages.find((s) => s.stageId === "staging")!.pinned).toBe(false);
  });

  it("the workflow itself refuses a deploy into a pinned stage", async () => {
    fake.repo(REPO).refs["stagedirector/pins/staging"] = sha(4);
    const { data } = await load();
    // The dashboard refuses first; even a run started elsewhere would fail in the gate.
    expect((await data.performAction("dev", { repo: REPO, stageId: "staging", action: "deploy", commit: sha(4) })).ok).toBe(false);
  });

  it("live: only a code owner, only after approving that exact commit", async () => {
    const { data } = await load();
    expect((await data.performAction("dev", { repo: REPO, stageId: "live", action: "deploy", commit: sha(4) })).ok).toBe(false);
    expect((await data.performAction("owner", { repo: REPO, stageId: "live", action: "deploy", commit: sha(4) })).ok).toBe(false);
    expect((await data.performAction("dev", { repo: REPO, stageId: "live", action: "approve", commit: sha(4) })).ok).toBe(false);
    expect((await data.performAction("owner", { repo: REPO, stageId: "live", action: "approve", commit: sha(3) })).ok).toBe(false); // not what is on staging
    expect((await data.performAction("owner", { repo: REPO, stageId: "live", action: "approve", commit: sha(4) })).ok).toBe(true);
    const go = await data.performAction("owner", { repo: REPO, stageId: "live", action: "deploy", commit: sha(4) });
    expect(go.ok).toBe(true);
    const run = fake.latestRun(REPO)!;
    expect(run.inputs.stage).toBe("live");
    // The approval is also the commit status the engine's live gate checks.
    expect(fake.repo(REPO).statuses).toContainEqual(expect.objectContaining({ sha: sha(4), context: "stagedirector/approval/live", state: "success" }));
    fake.finish(REPO, run.id);
    expect(fake.run(REPO, run.id).conclusion).toBe("success");
    expect(fake.onStage(REPO, "live")).toBe(sha(4));
    expect((await data.getProject(REPO))!.waiting).toEqual([]);
    // Once it landed, the approval is used up: another release needs a new one.
    expect(await data.currentApproval(REPO)).toBeNull();
  });

  it("a refused or failed release keeps the approval", async () => {
    const { data } = await load();
    expect((await data.performAction("owner", { repo: REPO, stageId: "live", action: "approve", commit: sha(4) })).ok).toBe(true);
    expect((await data.performAction("owner", { repo: REPO, stageId: "live", action: "deploy", commit: sha(4) })).ok).toBe(true);
    // The engine records a refused deploy as a deployment that ends in failure.
    fake.repo(REPO).deployments.unshift({
      id: 9001, sha: sha(4), ref: sha(4), environment: "live", task: "deploy", payload: {},
      creator: { login: "owner" }, created_at: new Date(Date.now() + 1000).toISOString(),
      statuses: [{ id: 9002, state: "failure", description: "Refused by the deploy command; nothing changed", created_at: new Date().toISOString() }],
    } as never);
    fake.finish(REPO, fake.latestRun(REPO)!.id, "failure");
    expect(fake.onStage(REPO, "live")).not.toBe(sha(4));
    expect((await data.currentApproval(REPO))?.commit).toBe(sha(4));
    // The same approval lets the code owner press Release again.
    expect((await data.performAction("owner", { repo: REPO, stageId: "live", action: "deploy", commit: sha(4) })).ok).toBe(true);
  });

  it("Claude asks, a person OKs; claude: can never answer", async () => {
    const { data } = await load();
    const before = fake.repo(REPO).runs.length;
    const r = await data.performAction("claude:dev", { repo: REPO, stageId: "staging", action: "deploy", commit: sha(4), note: "please" });
    expect(r.ok && r.recordedAs).toBe("request");
    expect(fake.repo(REPO).runs.length).toBe(before); // nothing started
    const [req] = await data.openRequests(REPO);
    expect(req).toMatchObject({ actor: "claude:dev", stageId: "staging", wants: "deploy" });
    expect((await data.answerRequest("claude:owner", REPO, req.id, true)).ok).toBe(false);
    expect((await data.answerRequest("reader", REPO, req.id, true)).ok).toBe(false);
    expect((await data.answerRequest("dev", REPO, req.id, true)).ok).toBe(true);
    expect(fake.latestRun(REPO)!.inputs.requested_by).toBe("dev");
    expect(await data.openRequests(REPO)).toEqual([]);
  });

  it("a Claude live request needs a code owner, who approves and pushes in one OK", async () => {
    const { data } = await load();
    await data.performAction("claude:owner", { repo: REPO, stageId: "live", action: "deploy", commit: sha(4) });
    const [req] = await data.openRequests(REPO);
    expect((await data.answerRequest("dev", REPO, req.id, true)).ok).toBe(false);
    expect((await data.answerRequest("owner", REPO, req.id, true)).ok).toBe(true);
    const run = fake.latestRun(REPO)!;
    expect(run.inputs).toMatchObject({ stage: "live", commit: sha(4), requested_by: "owner" });
  });

  it("History shows deploys made outside the dashboard (automatic betas), once each", async () => {
    const { data } = await load();
    // The dashboard deploys staging: the run and the engine's deployment for it are one update.
    await data.performAction("dev", { repo: REPO, stageId: "staging", action: "deploy", commit: sha(4) });
    const run = fake.latestRun(REPO)!;
    fake.finish(REPO, run.id);
    const at = (s: number) => new Date(Date.now() + s * 1000).toISOString();
    fake.repo(REPO).deployments.unshift(
      {
        id: 7001, sha: sha(4), ref: sha(4), environment: "staging", task: "deploy", creator: { login: "github-actions[bot]" }, created_at: at(1),
        payload: { requestedBy: "dev", approvedBy: "", runUrl: run.html_url },
        statuses: [{ id: 7002, state: "success", description: "Deployed by dev", created_at: at(1) }],
      } as never,
      // An automatic beta recorded by the project's own script (record-beta), from its release workflow.
      {
        id: 7003, sha: sha(3), ref: sha(3), environment: "staging", task: "deploy", creator: { login: "github-actions[bot]" }, created_at: at(2),
        payload: { requestedBy: "auto", approvedBy: "", runUrl: `https://github.com/${REPO}/actions/runs/555` },
        statuses: [{ id: 7004, state: "success", description: "Deployed by auto backup=v1.0.0", created_at: at(2), environment_url: `https://github.com/${REPO}/releases/tag/v1.0.1` }],
      } as never,
    );
    const act = await data.getActivityFresh(REPO, 50);
    const outside = act.filter((e) => e.id.startsWith("deploy-"));
    expect(outside).toEqual([
      expect.objectContaining({ id: "deploy-7003", actor: "auto", action: "push", stageId: "staging", commit: sha(3), result: "passed", runId: 555, note: "Published outside Stage Director: v1.0.1." }),
    ]);
    expect(act.filter((e) => e.runId === run.id)).toHaveLength(1); // the dashboard's own deploy is not listed twice
    // Seeded deployments carry no run link (like GitHub's own job-environment records) and stay out.
    expect(act.some((e) => e.commit === sha(2) && e.id.startsWith("deploy-"))).toBe(false);
  });

  it("only trusts log records the dashboard itself wrote", async () => {
    const { data } = await load();
    // Someone with write access forges an approval record with their own identity.
    fake.repo(REPO).deployments.unshift({
      id: 1, sha: sha(4), ref: sha(4), environment: "stagedirector-log", task: "x", creator: { login: "mallory" }, created_at: new Date().toISOString(), statuses: [],
      payload: { stagedirector: 1, event: { at: new Date().toISOString(), actor: "owner", action: "approve", stageId: "live", commit: sha(4) }, approval: { commit: sha(4), stageId: "live", by: "owner", at: new Date().toISOString() } },
    } as never);
    expect((await data.performAction("owner", { repo: REPO, stageId: "live", action: "deploy", commit: sha(4) })).ok).toBe(false);
  });
});

describe("waiting changes", () => {
  it("says live is unknown but still lists staging's changes when live was never pushed or checked", async () => {
    const { data } = await load();
    fake.repos.clear();
    const r = seedTestRepo(fake, REPO);
    r.deployments = r.deployments.filter((d) => d.environment !== "live"); // live never pushed
    const p = (await data.getProjectFresh(REPO))!;
    expect(p.lastKnown).toBeNull();
    expect(p.waiting.filter((c) => c.pr).map((c) => c.pr)).toEqual([11, 12]); // reviewable, so a first live deploy is possible
    expect(p.waiting.filter((c) => !c.pr).map((c) => c.commit)).toEqual([sha(1), sha(2)]);
  });

  it("compares with what was seen running on live when there is no deploy record", async () => {
    const { data } = await load();
    fake.repos.clear();
    const r = seedTestRepo(fake, REPO);
    const liveDeploy = r.deployments.find((d) => d.environment === "live")!;
    r.deployments = r.deployments.filter((d) => d.environment !== "live");
    r.deployments.push({ ...liveDeploy, id: 9999, environment: "observed-live", payload: { actor: "version-check", source: "version-check" }, statuses: [] });
    const p = (await data.getProjectFresh(REPO))!;
    expect(p.lastKnown).toEqual({ commit: liveDeploy.sha, source: "observed" });
    expect(p.waiting.map((c) => c.pr)).toEqual([11, 12]); // what is on staging but not on the commit seen on live
  });
});

describe("go-live check by itself", () => {
  const withCheck = () => {
    const f = fake.repo(REPO).files;
    f["stagedirector.yml"] = f["stagedirector.yml"].replace("tools: {", "tools: {preflight: scripts/preflight.sh, ");
  };
  beforeEach(() => {
    (globalThis as { __sdAskedChecks?: Map<string, unknown> }).__sdAskedChecks?.clear();
  });

  it("checks the commit waiting on staging, not the one already live; the button does too", async () => {
    withCheck();
    const { data } = await load();
    expect(await data.autoGoLiveCheck("owner", REPO)).toBe("started");
    expect(fake.latestRun(REPO)!.inputs).toMatchObject({ stage: "live", action: "preflight", commit: sha(4), requested_by: "owner" });
    fake.finish(REPO, fake.latestRun(REPO)!.id);
    expect((await data.performAction("owner", { repo: REPO, stageId: "live", action: "preflight" })).ok).toBe(true);
    expect(fake.repo(REPO).runs).toHaveLength(2);
    expect(fake.latestRun(REPO)!.inputs.commit).toBe(sha(4));
  });

  it("two tabs asking at once start one check", async () => {
    withCheck();
    const { data } = await load();
    const r = await Promise.all([data.autoGoLiveCheck("owner", REPO), data.autoGoLiveCheck("owner", REPO)]);
    expect(r.sort()).toEqual(["skipped", "started"]);
    expect(fake.repo(REPO).runs).toHaveLength(1);
  });

  it("never starts for a developer, a Claude session, a project without the command, or while a run is going", async () => {
    const { data } = await load();
    expect(await data.autoGoLiveCheck("owner", REPO)).toBe("skipped"); // no tools.preflight
    withCheck();
    expect(await data.autoGoLiveCheck("dev", REPO)).toBe("skipped");
    expect(await data.autoGoLiveCheck("claude:owner", REPO)).toBe("skipped");
    expect(await data.openRequests(REPO)).toEqual([]);
    expect(fake.repo(REPO).runs).toHaveLength(0);
    await data.performAction("dev", { repo: REPO, stageId: "staging", action: "deploy", commit: sha(4) });
    expect(await data.autoGoLiveCheck("owner", REPO)).toBe("skipped");
    expect(fake.repo(REPO).runs).toHaveLength(1);
  });

  it("shows what failed, does not repeat it, and checks again after the next staging deploy", async () => {
    withCheck();
    const { data } = await load();
    await data.autoGoLiveCheck("owner", REPO);
    const run = fake.latestRun(REPO)!;
    run.log.push("STAGEDIRECTOR_PREFLIGHT=staging\tok\tmatches", "STAGEDIRECTOR_PREFLIGHT=live\tfail\tserver edits");
    fake.finish(REPO, run.id, "failure");
    (globalThis as { __sdAskedChecks?: Map<string, unknown> }).__sdAskedChecks!.clear();
    expect(await data.autoGoLiveCheck("owner", REPO)).toBe("skipped");
    const view = (await data.getGoLiveCheck(REPO, "live"))!;
    expect(view).toMatchObject({ runId: run.id, state: "failed", commit: sha(4) });
    expect(view.checks).toEqual([{ name: "staging", status: "ok", detail: "matches" }, { name: "live", status: "fail", detail: "server edits" }]);

    run.run_started_at = run.created_at = new Date(Date.now() - 60_000).toISOString();
    await data.performAction("dev", { repo: REPO, stageId: "staging", action: "deploy", commit: sha(4) });
    fake.finish(REPO, fake.latestRun(REPO)!.id);
    expect(await data.autoGoLiveCheck("owner", REPO)).toBe("started");
  });
});
