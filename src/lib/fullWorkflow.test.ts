import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";

describe("engine/workflow/stagedirector-full.yml", () => {
  it("matches the short file's header plus the shared jobs (run scripts/build-full-workflow.sh)", () => {
    expect(() => execFileSync("bash", ["scripts/build-full-workflow.sh", "--check"], { stdio: "pipe" })).not.toThrow();
  });
});
