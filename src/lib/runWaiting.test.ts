import { describe, expect, it } from "vitest";
import { markWaitingBehind, notStartedText, runClock, theRun } from "./runBlock";
import type { ActiveRun } from "./mock";

type R = Pick<ActiveRun, "id" | "repo" | "state" | "kind" | "startedAt" | "notStarted" | "waitingBehind" | "waitingForRunner">;
const t0 = Date.parse("2026-12-13T06:07:00Z");

describe("waiting behind another run", () => {
  it("names the run ahead and drops the runner wait", () => {
    const apply: R = { id: "gh-1", repo: "o/r", state: "running", kind: "content-apply", startedAt: t0 };
    const deploy: R = { id: "gh-2", repo: "o/r", state: "running", kind: "update", startedAt: t0 + 11 * 60_000, notStarted: true, waitingForRunner: "host1" };
    const other: R = { id: "gh-3", repo: "o/x", state: "running", kind: "update", startedAt: t0 + 12 * 60_000, notStarted: true };
    markWaitingBehind([apply, deploy, other]);
    expect(deploy.waitingBehind).toBe("the content apply");
    expect(deploy.waitingForRunner).toBeUndefined();
    expect(notStartedText(deploy)).toBe("Waiting for the content apply to finish");
    expect(other.waitingBehind).toBeUndefined(); // another project: waits for a runner, not a run
    expect(notStartedText(other)).toBe("Waiting for a runner to pick it up");
  });
  it("names runs plainly", () => {
    expect(theRun("content-preview")).toBe("the content preview");
    expect(theRun("preflight")).toBe("the go-live check");
    expect(theRun("put-live")).toBe("put live");
  });
});

describe("runClock", () => {
  const created = Date.parse("2026-12-13T06:18:34Z");
  const job = Date.parse("2026-12-13T06:22:22Z");
  it("counts waiting time while not started, then from the first job", () => {
    expect(runClock({ startedAt: created, finishedAt: null, notStarted: true }, created + 228_000)).toBe("3:48");
    expect(runClock({ startedAt: created, finishedAt: null, jobStartedAt: job }, job + 93_000)).toBe("1:33");
    expect(runClock({ startedAt: created, finishedAt: null }, created + 61_000)).toBe("1:01");
  });
});
