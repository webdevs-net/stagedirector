import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { startRun } from "./repo";
import { projectConfigSchema } from "../config/schema";

function fakeGh() {
  const calls: unknown[] = [];
  const gh = { rest: { actions: { createWorkflowDispatch: async (a: unknown) => { calls.push(a); } } } };
  return { gh: gh as never, calls };
}

describe("gate runner setting", () => {
  it("sends self-hosted unless the project opts in to github", async () => {
    const a = fakeGh();
    await startRun(a.gh, "acme/site", "main", { stage: "staging", commit: "a".repeat(40), action: "deploy", requestedBy: "owner" });
    expect((a.calls[0] as { inputs: Record<string, string> }).inputs.gate_runner).toBe("self-hosted");

    const b = fakeGh();
    await startRun(b.gh, "acme/site", "main", { stage: "staging", commit: "a".repeat(40), action: "deploy", requestedBy: "owner", gateRunner: "github" });
    expect((b.calls[0] as { inputs: Record<string, string> }).inputs.gate_runner).toBe("github");
  });

  it("starts an older workflow without gate_runner when it refuses the input", async () => {
    const calls: Record<string, string>[] = [];
    const gh = { rest: { actions: { createWorkflowDispatch: async (a: { inputs: Record<string, string> }) => {
      calls.push(a.inputs);
      if ("gate_runner" in a.inputs) throw Object.assign(new Error('Unexpected inputs provided: ["gate_runner"]'), { status: 422 });
    } } } };
    await startRun(gh as never, "acme/site", "main", { stage: "staging", commit: "a".repeat(40), action: "deploy", requestedBy: "owner" });
    expect(calls).toHaveLength(2);
    expect(calls[1]).not.toHaveProperty("gate_runner");
  });

  it("accepts github or self-hosted only", () => {
    const base = { version: 1, name: "X", branch: "main", stages: [{ id: "staging", name: "Staging", pushers: "developers", trigger: "manual", deploy: "x" }] };
    expect(projectConfigSchema.safeParse({ ...base, gateRunner: "self-hosted" }).success).toBe(true);
    expect(projectConfigSchema.safeParse({ ...base, gateRunner: "example-stack-live" }).success).toBe(false);
  });
});
