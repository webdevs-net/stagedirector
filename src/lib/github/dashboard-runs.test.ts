// The run window's server side (src/lib/data.ts) in GitHub mode: start, poll, stop.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { FakeGitHub, seedTestRepo } from "./testing/fake-github";

vi.mock("@/lib/auth/auth", () => ({ currentLogin: async () => "owner", currentGithubToken: async () => null, authConfigured: false }));

const REPO = "acme/site";
let fake: FakeGitHub;

beforeAll(async () => {
  fake = new FakeGitHub();
  seedTestRepo(fake, REPO);
  process.env.GITHUB_API_URL = await fake.start();
  process.env.GITHUB_TOKEN = "fake-token";
  process.env.STAGEDIRECTOR_REPOS = REPO;
  (await import("./client")).resetGithubClient();
});
afterAll(async () => {
  await fake.stop();
  for (const k of ["GITHUB_API_URL", "GITHUB_TOKEN", "STAGEDIRECTOR_REPOS"]) delete process.env[k];
});

describe("run window in GitHub mode", () => {
  it("Update staging starts a run, shows it, and Stop cancels it", async () => {
    const data = await import("@/lib/data");
    const runs = await import("./runs");
    const started = await data.startRun(REPO, "staging", "update");
    expect("error" in started ? started.error : null).toBeNull();
    let list = await data.getActiveRuns();
    expect(list).toHaveLength(1); // the "starting" placeholder
    const run = fake.latestRun(REPO)!;
    fake.step(REPO, run.id);
    runs.forgetRuns(REPO);
    list = await data.getActiveRuns();
    expect(list.map((r) => r.id)).toEqual([`gh-${run.id}`]); // placeholder replaced by the real run
    expect(await data.stopRun(`gh-${run.id}`)).toBeNull();
    expect(fake.run(REPO, run.id).conclusion).toBe("cancelled");
    expect((await data.getActiveRuns()).find((r) => r.id === `gh-${run.id}`)?.state).toBe("stopped");
  });
});

describe("Put live stopped by the go-live check", () => {
  it("keeps the check's own note in the activity, so the page can offer Put live anyway", async () => {
    const { getActivityFresh } = await import("./data");
    const { goLiveCheckOf } = await import("@/lib/goLiveCheck");
    const data = await import("@/lib/data");
    await data.startRun(REPO, "staging", "update");
    const run = fake.latestRun(REPO)!;
    while (!run.jobs.some((j) => j.steps.some((s) => s.name === "Run deploy"))) fake.step(REPO, run.id);
    fake.finish(REPO, run.id, "failure");
    const job = run.jobs.find((j) => j.steps.some((s) => s.name === "Run deploy"))!;
    job.annotations = [
      { annotation_level: "failure", title: "", message: "Process completed with exit code 1." },
      { annotation_level: "failure", title: "Go-live check failed", message: "Go-live check failed for live, so nothing was put live. Failed: parity" },
    ];
    // A real log also holds a printed refusal (the check's own dry run can print one).
    run.log.push("Deploy command refused (exit 2). Nothing on live changed.");
    const event = (await getActivityFresh(REPO, 50)).find((e) => e.runId === run.id)!;
    expect(goLiveCheckOf(event.note)).toEqual({ failed: ["parity"] });
  });
});
