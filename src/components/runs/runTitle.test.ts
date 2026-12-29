import { describe, expect, it } from "vitest";
import type { ActiveRun } from "@/lib/data";
import { runTitle } from "./runTitle";

const failed = (reason: string) =>
  ({ kind: "update", state: "failed", stageName: "Live site", failure: { reason, job: null, step: null, nothingWritten: false } }) as unknown as ActiveRun;

describe("runTitle", () => {
  it("names the go-live check, and does not claim something was undone", () => {
    const r = failed("Go-live check failed for live, so nothing was put live. Failed: parity");
    expect(runTitle(r)).toBe("Not put live: the go-live check failed");
    expect(runTitle(r, true)).toBe("Not put live");
  });
  it("keeps the usual words for a real failure", () => {
    expect(runTitle(failed("Smoke test failed"))).toBe("Something went wrong — undone");
  });
});
