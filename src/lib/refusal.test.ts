import { describe, expect, it } from "vitest";
import { isRefusedNote, noteHasOwnBanner, refusalFromLog, refusalFromNote, refusalNote, refusedTitle } from "./refusal";
import { failureText } from "./github/repo";
import { resultDot, verbOf } from "./runResult";
import type { ActivityEvent } from "./types";

// What a live deploy refused by the project's deploy script looks like in the run log
// (src/lib/github/runs.ts runLogLines: timestamps removed, one "=== job ===" header per job).
const REFUSED_LOG = [
  "=== Check rules ===",
  "Rules passed: owner may deploy 1234567 to live.",
  "=== deploy live ===",
  "##[group]deploy: scripts/deploy.sh live overwrite",
  "Checking live for changes made on the server…",
  "  M wp-content/themes/site/header.php",
  "ERROR: LIVE has server edits that are not in git (see above). Stage Director will not overwrite them; run scripts/deploy.sh live at a terminal, or put those edits in git first.",
  "##[endgroup]",
  "Deploy command refused (exit 2). Nothing on live changed.",
  "##[error]Process completed with exit code 1.",
];

describe("refusalFromLog", () => {
  it("reads a deploy command that exited 2, with the command's own reason", () => {
    expect(refusalFromLog(REFUSED_LOG)).toEqual({
      reason: "LIVE has server edits that are not in git (see above). Stage Director will not overwrite them; run scripts/deploy.sh live at a terminal, or put those edits in git first.",
    });
  });

  it("still knows it was refused when the command printed no ERROR line", () => {
    expect(refusalFromLog(["=== deploy live ===", "Deploy command refused (exit 2). Nothing on live changed."])).toEqual({ reason: null });
  });

  it("reads a refusal over work not in git (the sentence, not the long file list)", () => {
    const r = refusalFromLog([
      "=== deploy staging ===",
      "##[error]staging has work that is not in 986e833, so nothing was replaced. Files: a.php,b.php",
      "staging has work that is not in 986e833 (edited on the server, or a branch put there). Nothing changed.",
    ]);
    expect(r).toEqual({ reason: "staging has work that is not in 986e833 (edited on the server, or a branch put there)." });
  });

  it("reads the Check rules gate refusing (pinned, no approval)", () => {
    expect(refusalFromLog(["=== Check rules ===", "##[error]Commit 1234567 has no approval for live.", "##[error]Process completed with exit code 1."])).toEqual({
      reason: "Commit 1234567 has no approval for live.",
    });
  });

  it("ignores the step's own script, which GitHub prints in every log", () => {
    const script = '    say "Deploy command refused (exit 2). Nothing on $STAGE changed."; exit 1';
    expect(refusalFromLog(["=== deploy live ===", `\u001b[36;1m${script}\u001b[0m`, "##[error]Process completed with exit code 1."])).toBeNull();
    expect(refusalFromLog(["=== deploy live ===", script, "##[error]Process completed with exit code 1."])).toBeNull();
  });
  it("does not call a real failure a refusal", () => {
    // The deploy ran, the smoke test failed, the safety net put the old version back.
    expect(refusalFromLog([
      "=== Check rules ===",
      "Rules passed.",
      "=== deploy live ===",
      "ERROR: smoke test: / answered 500",
      "Deploy or smoke test FAILED on live (exit 1).",
      "Safety net: restored backup b-1. live is back on its previous version.",
      "##[error]Process completed with exit code 1.",
    ])).toBeNull();
    expect(refusalFromLog([])).toBeNull();
  });
});

describe("refusalFromNote (the workflow's 'Deploy refused' annotation)", () => {
  const long = "LIVE has server edits that are not in git (see above). Stage Director will not overwrite them; run scripts/deploy.sh live at a terminal, or put those edits in git first.";

  it("reads the reason whole, through failureText (not cut at 240 characters)", () => {
    const note = failureText("deploy live", `Refused before changing anything on live: ${long} ${long}`, null);
    expect(refusalFromNote(note)).toEqual({ reason: `${long} ${long}` });
  });

  it("a refusal without a reason is still a refusal", () => {
    expect(refusalFromNote(failureText("deploy live", "Refused before changing anything on live", null))).toEqual({ reason: null });
  });

  it("other failures are not refusals", () => {
    expect(refusalFromNote('deploy live: the step "Run deploy" failed.')).toBeNull();
    expect(refusalFromNote(null)).toBeNull();
  });
});

describe("refused runs in words", () => {
  it("notes with their own button banner are left alone", () => {
    expect(noteHasOwnBanner("deploy live: Go-live check failed for live, so nothing was put live. Failed: parity")).toBe(true);
    expect(noteHasOwnBanner("Refused before changing anything.")).toBe(false);
    expect(noteHasOwnBanner(null)).toBe(false);
  });
  it("titles say nothing changed, for live and for other stages", () => {
    expect(refusedTitle("put-live", "Live site")).toBe("Not put live: Stage Director stopped before changing anything");
    expect(refusedTitle("update", "Staging")).toBe("Staging not updated: Stage Director stopped before changing anything");
    expect(refusedTitle("put-live", "Live site", true)).toBe("Not put live — nothing changed");
  });

  it("History says 'update refused' with an amber dot, not a red failure", () => {
    const ev = (note: string): ActivityEvent => ({ id: "x", at: "2026-12-01T20:00:00Z", actor: "owner", action: "push", stageId: "live", result: "failed", note });
    const refused = ev(refusalNote(refusalFromLog(REFUSED_LOG)!));
    expect(refused.note).toMatch(/^Refused before changing anything: LIVE has server edits/);
    expect(verbOf(refused)).toBe("update refused");
    expect(resultDot(refused)).toBe("bg-amber-dot");
    // Work not in git keeps its own note (its banner reads the file list) and still reads as refused.
    const unsaved = ev(failureText("deploy live", "live has work that is not in 986e833, so nothing was replaced. Files: a.php", null)!);
    expect(isRefusedNote(unsaved.note)).toBe(true);
    expect(verbOf(unsaved)).toBe("update refused");
    // A real failure stays red.
    const failed = ev('deploy live: the step "Run deploy" failed.');
    expect(verbOf(failed)).toBe("update failed");
    expect(resultDot(failed)).toBe("bg-red-dot");
  });
});
