import { describe, expect, it } from "vitest";
import { goLiveCheckOf } from "./goLiveCheck";
import { isRefusedNote } from "./refusal";

describe("goLiveCheckOf", () => {
  it("reads the failed checks from the workflow's note", () => {
    expect(goLiveCheckOf("Go-live check failed for live, so nothing was put live. Failed: parity, staging")).toEqual({ failed: ["parity", "staging"] });
  });
  it("copes with no names", () => {
    expect(goLiveCheckOf("Go-live check failed for live, so nothing was put live. Failed: unknown")).toEqual({ failed: [] });
  });
  it("ignores other notes", () => {
    expect(goLiveCheckOf("Something else failed")).toBeNull();
    expect(goLiveCheckOf(null)).toBeNull();
  });
  it("counts as a refusal (nothing changed)", () => {
    expect(isRefusedNote("Go-live check failed for live, so nothing was put live. Failed: parity")).toBe(true);
  });
});
