import { describe, expect, it } from "vitest";
import { parsePreflight, rehearsalState, type RehearsalFacts } from "./rehearsal";

const NOW = Date.parse("2026-12-30T12:00:00Z");
const NEW = "a".repeat(40);
const OLD = "b".repeat(40);
const base: RehearsalFacts = {
  staging: { commit: NEW, deployedAt: "2026-12-30T11:00:00Z", behindBy: 0 },
  live: { commit: OLD, pinned: false },
  check: { at: "2026-12-30T11:05:00Z", commit: NEW, state: "passed", checks: [] },
};
const state = (f: Partial<RehearsalFacts>) => rehearsalState({ ...base, ...f }, NOW);
const check = (c: Partial<NonNullable<RehearsalFacts["check"]>>) => state({ check: { ...base.check!, ...c } });

describe("parsePreflight", () => {
  it("reads one line per check and ignores everything else", () => {
    expect(parsePreflight([
      "STAGEDIRECTOR_PREFLIGHT=staging\tok\tmatches", "STAGEDIRECTOR_PREFLIGHT_RESULT=not-ready", "noise",
      "STAGEDIRECTOR_PREFLIGHT=parity\twarn\tdiffer: a\tb", "STAGEDIRECTOR_PREFLIGHT=live\tfail\tedits\r",
      "grep '^STAGEDIRECTOR_PREFLIGHT=x\tok\ty'", "STAGEDIRECTOR_PREFLIGHT=odd\tmaybe\tz",
    ])).toEqual([
      { name: "staging", status: "ok", detail: "matches" },
      { name: "parity", status: "warn", detail: "differ: a\tb" },
      { name: "live", status: "fail", detail: "edits" },
    ]);
  });
  it("counts a check named twice once", () => {
    expect(parsePreflight(["STAGEDIRECTOR_PREFLIGHT=a\tfail\tx", "STAGEDIRECTOR_PREFLIGHT=a\tok\ty"])).toEqual([{ name: "a", status: "ok", detail: "y" }]);
  });
});

describe("rehearsalState", () => {
  it("is off when there is nothing to rehearse", () => {
    expect(state({ live: { commit: NEW, pinned: false } })).toBe("off");
    expect(state({ live: { commit: OLD, pinned: true } })).toBe("off");
    expect(state({ staging: { ...base.staging!, behindBy: 1 } })).toBe("off");
    expect(state({ staging: { ...base.staging!, commit: null } })).toBe("off");
    expect(state({ staging: null })).toBe("off");
  });
  it("is due with no check, one of another commit, one older than the deploy, or one over a day old", () => {
    expect(state({ check: null })).toBe("due");
    expect(check({ commit: OLD })).toBe("due");
    expect(check({ at: "2026-12-30T10:59:00Z" })).toBe("due");
    expect(state({ staging: { ...base.staging!, deployedAt: "2026-12-28T00:00:00Z" }, check: { ...base.check!, at: "2026-12-29T11:59:00Z" } })).toBe("due");
  });
  it("shows a finished check and does not ask for a failed or stopped one again", () => {
    expect(check({})).toBe("ready");
    expect(check({ state: "failed", checks: [{ name: "live", status: "fail", detail: "" }] })).toBe("not-ready");
    expect(check({ state: "failed" })).toBe("unfinished");
    expect(check({ state: "stopped" })).toBe("unfinished");
    expect(check({ state: "queued" })).toBe("running");
  });
});
