import { describe, expect, it } from "vitest";
import { newestFinished, runEndedSinceLastLook } from "./runEnd";

const run = (id: string, state: string, finishedAt: number | null) => ({ id, state, finishedAt });

describe("a run that ends drops the project's cached page reads", () => {
  it("names the newest finished run", () => {
    expect(newestFinished([run("1", "passed", 10), run("2", "failed", 20), run("3", "running", null)])).toBe("2:failed");
    expect(newestFinished([run("3", "running", null)])).toBe("");
  });
  it("says so once when a new run has finished, never on the first look", () => {
    const repo = `o/r-${Math.random()}`;
    expect(runEndedSinceLastLook(repo, [run("1", "passed", 10), run("2", "running", null)])).toBe(false);
    expect(runEndedSinceLastLook(repo, [run("1", "passed", 10), run("2", "running", null)])).toBe(false);
    expect(runEndedSinceLastLook(repo, [run("1", "passed", 10), run("2", "passed", 30)])).toBe(true);
    expect(runEndedSinceLastLook(repo, [run("1", "passed", 10), run("2", "passed", 30)])).toBe(false);
  });
  it("counts the first run that ends after a look with none finished", () => {
    const repo = `o/r-${Math.random()}`;
    expect(runEndedSinceLastLook(repo, [run("1", "running", null)])).toBe(false);
    expect(runEndedSinceLastLook(repo, [run("1", "passed", 10)])).toBe(true);
  });
  it("does not count finished runs ageing out of the list", () => {
    const repo = `o/r-${Math.random()}`;
    runEndedSinceLastLook(repo, [run("1", "passed", 10)]);
    expect(runEndedSinceLastLook(repo, [])).toBe(false);
    expect(runEndedSinceLastLook(repo, [run("1", "passed", 10)])).toBe(false);
  });
});
