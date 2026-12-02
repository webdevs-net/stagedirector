import { describe, expect, it } from "vitest";
import type { ProjectConfig } from "@/lib/types";
import { deployOwners, ownersFor, parseCodeowners } from "./codeowners";
import { getRole, type RoleSource } from "./roles";
import { approvalValid, decide, mayAnswer, openRequestsOf } from "./permissions";

const CO = `# owners
*            @ryan @acme/leads
/docs/       @writer
*.css        @designer   # styles
`;

function fakeSource(files: Record<string, string>, perms: Record<string, string>, teams: Record<string, string[]> = {}): RoleSource {
  return {
    readFile: async (_r, p) => files[p] ?? null,
    permission: async (_r, l) => perms[l.toLowerCase()] ?? "none",
    inTeam: async (o, t, l) => (teams[`${o}/${t}`] ?? []).includes(l),
  };
}

describe("codeowners", () => {
  const rules = parseCodeowners(CO);
  it("last match wins", () => {
    expect(ownersFor(rules, "docs/a.md")).toEqual(["@writer"]);
    expect(ownersFor(rules, "src/x/y.css")).toEqual(["@designer"]);
    expect(ownersFor(rules, "stagedirector.yml")).toEqual(["@ryan", "@acme/leads"]);
  });
  it("splits users and teams", () => {
    expect(deployOwners(rules)).toEqual({ users: ["ryan"], teams: ["acme/leads"] });
  });
});

describe("getRole", () => {
  const perms = { ryan: "admin", dev: "write", reader: "read", lead: "write", gone: "none" };
  it("reads .github/CODEOWNERS", async () => {
    const src = fakeSource({ ".github/CODEOWNERS": CO }, perms, { "acme/leads": ["lead"] });
    expect(await getRole(src, "o/r", "ryan")).toBe("code-owner");
    expect(await getRole(src, "o/r", "Ryan")).toBe("code-owner");
    expect(await getRole(src, "o/r", "lead")).toBe("code-owner");
    expect(await getRole(src, "o/r", "dev")).toBe("developer");
    expect(await getRole(src, "o/r", "reader")).toBe("viewer");
    expect(await getRole(src, "o/r", "stranger")).toBe("viewer");
  });
  it("falls back to root and docs/ CODEOWNERS", async () => {
    expect(await getRole(fakeSource({ CODEOWNERS: "* @dev" }, perms), "o/r", "dev")).toBe("code-owner");
    expect(await getRole(fakeSource({ "docs/CODEOWNERS": "* @dev" }, perms), "o/r", "dev")).toBe("code-owner");
  });
  it("owner without push access is a viewer", async () => {
    expect(await getRole(fakeSource({ CODEOWNERS: "* @gone" }, perms), "o/r", "gone")).toBe("viewer");
  });
  it("claude sessions get their person's role", async () => {
    const src = fakeSource({ CODEOWNERS: CO }, perms);
    expect(await getRole(src, "o/r", "claude:ryan")).toBe("code-owner");
  });
});

const config: ProjectConfig = {
  version: 1,
  name: "T",
  branch: "main",
  stages: [
    { id: "local", name: "Local", pushers: "none", trigger: "manual" },
    { id: "staging", name: "Staging", pushers: "developers", trigger: "auto", deploy: "d" },
    { id: "live", name: "Live", pushers: "code-owners", trigger: "manual", deploy: "d" },
  ],
  tools: { clearCache: "c" },
};
const A = "a".repeat(40);
const B = "b".repeat(40);
const approval = { commit: A, stageId: "live", by: "ryan", at: "2026-01-01T00:00:00Z" };

describe("decide", () => {
  it("developers push staging but not live", () => {
    expect(decide({ config, stageId: "staging", action: "deploy", actor: "dev", role: "developer", commit: A }).allowed).toBe(true);
    expect(decide({ config, stageId: "staging", action: "stop", actor: "dev", role: "developer" }).allowed).toBe(true);
    expect(decide({ config, stageId: "live", action: "deploy", actor: "dev", role: "developer", commit: A, approval }).allowed).toBe(false);
    expect(decide({ config, stageId: "live", action: "rollback", actor: "dev", role: "developer" }).allowed).toBe(false);
  });
  it("viewers and 'none' stages are refused", () => {
    expect(decide({ config, stageId: "staging", action: "deploy", actor: "v", role: "viewer", commit: A }).allowed).toBe(false);
    expect(decide({ config, stageId: "local", action: "deploy", actor: "ryan", role: "code-owner", commit: A }).allowed).toBe(false);
  });
  it("only code owners approve, tied to the staging commit", () => {
    expect(decide({ config, stageId: "live", action: "approve", actor: "dev", role: "developer", commit: A }).allowed).toBe(false);
    expect(decide({ config, stageId: "live", action: "approve", actor: "ryan", role: "code-owner", commit: A, previousStageCommit: A })).toEqual({ allowed: true, recordAs: "action" });
    expect(decide({ config, stageId: "live", action: "approve", actor: "ryan", role: "code-owner", commit: A, previousStageCommit: B }).allowed).toBe(false);
    expect(decide({ config, stageId: "staging", action: "approve", actor: "ryan", role: "code-owner", commit: A }).allowed).toBe(false);
  });
  it("live push needs a valid approval for the exact commit", () => {
    const base = { config, stageId: "live", action: "deploy" as const, actor: "ryan", role: "code-owner" as const };
    expect(decide({ ...base, commit: A, previousStageCommit: A, approval }).allowed).toBe(true);
    expect(decide({ ...base, commit: A, previousStageCommit: A }).allowed).toBe(false);
    expect(decide({ ...base, commit: B, previousStageCommit: B, approval }).allowed).toBe(false);
    // staging moved since the approval
    expect(decide({ ...base, commit: A, previousStageCommit: B, approval }).allowed).toBe(false);
  });
  it("claude sessions only ever make requests, on every stage", () => {
    expect(decide({ config, stageId: "live", action: "approve", actor: "claude:ryan", role: "code-owner", commit: A })).toEqual({ allowed: true, recordAs: "request" });
    expect(decide({ config, stageId: "live", action: "deploy", actor: "claude:ryan", role: "code-owner", commit: A, previousStageCommit: A, approval })).toEqual({ allowed: true, recordAs: "request" });
    expect(decide({ config, stageId: "staging", action: "deploy", actor: "claude:dev", role: "developer", commit: A })).toEqual({ allowed: true, recordAs: "request" });
  });
  it("an approval by a claude session never counts", () => {
    expect(approvalValid({ ...approval, by: "claude:ryan" }, "live", A, A)).toBe(false);
  });
  it("clear-cache needs a configured command", () => {
    const noTools = { ...config, tools: undefined };
    expect(decide({ config: noTools, stageId: "staging", action: "clear-cache", actor: "dev", role: "developer" }).allowed).toBe(false);
  });
});

describe("pinned stages", () => {
  const config: ProjectConfig = {
    version: 1, name: "t", branch: "main",
    stages: [
      { id: "local", name: "Local", pushers: "none", trigger: "manual" },
      { id: "staging", name: "Staging", pushers: "developers", trigger: "auto" },
      { id: "live", name: "Live", pushers: "code-owners", trigger: "manual" },
    ],
  };
  it("blocks deploy and rollback while pinned, like the workflow", () => {
    expect(decide({ config, stageId: "staging", action: "deploy", actor: "dev", role: "developer", commit: "a".repeat(40), pinned: true }).allowed).toBe(false);
    expect(decide({ config, stageId: "staging", action: "rollback", actor: "dev", role: "developer", pinned: true }).allowed).toBe(false);
    expect(decide({ config, stageId: "staging", action: "unpin", actor: "dev", role: "developer", pinned: true }).allowed).toBe(true);
  });
  it("only code owners pin the last stage", () => {
    expect(decide({ config, stageId: "live", action: "pin", actor: "dev", role: "developer", pinned: false }).allowed).toBe(false);
    expect(decide({ config, stageId: "live", action: "pin", actor: "ryan", role: "code-owner", pinned: false }).allowed).toBe(true);
    expect(decide({ config, stageId: "staging", action: "pin", actor: "dev", role: "developer", pinned: false }).allowed).toBe(true);
  });
});

describe("Claude asks, a person approves", () => {
  const config: ProjectConfig = {
    version: 1, name: "t", branch: "main",
    stages: [
      { id: "staging", name: "Staging", pushers: "developers", trigger: "auto", deploy: "x" },
      { id: "live", name: "Live", pushers: "code-owners", trigger: "manual", deploy: "x" },
    ],
  };
  it("staging requests need a person; live requests a code owner", () => {
    expect(mayAnswer(config, "staging", "dev", "developer").ok).toBe(true);
    expect(mayAnswer(config, "live", "dev", "developer").ok).toBe(false);
    expect(mayAnswer(config, "live", "ryan", "code-owner").ok).toBe(true);
  });
  it("an actor starting claude: can never OK", () => {
    expect(mayAnswer(config, "staging", "claude:ryan", "code-owner").ok).toBe(false);
    expect(mayAnswer(config, "live", "claude:ryan", "code-owner").ok).toBe(false);
  });
  it("a request stays open until something answers it", () => {
    const ev = [
      { id: "2", at: "2", actor: "dev", action: "decline", answers: "1" },
      { id: "1", at: "1", actor: "claude:ryan", action: "request", stageId: "staging", wants: "deploy" },
      { id: "0", at: "0", actor: "claude:ryan", action: "request", stageId: "live", wants: "deploy" },
    ];
    expect(openRequestsOf(ev).map((e) => e.id)).toEqual(["0"]);
  });
});

describe("Save a backup (snapshot)", () => {
  const withSnap: ProjectConfig = { ...config, tools: { ...config.tools, snapshot: "scripts/deploy.sh backup {stage}" } };
  it("needs a tools.snapshot command", () => {
    expect(decide({ config, stageId: "live", action: "snapshot", actor: "ryan", role: "code-owner" }).allowed).toBe(false);
  });
  it("follows who may push into the stage, no approval needed, allowed while pinned", () => {
    expect(decide({ config: withSnap, stageId: "live", action: "snapshot", actor: "ryan", role: "code-owner", pinned: true })).toEqual({ allowed: true, recordAs: "action" });
    expect(decide({ config: withSnap, stageId: "live", action: "snapshot", actor: "dev", role: "developer" }).allowed).toBe(false);
    expect(decide({ config: withSnap, stageId: "live", action: "snapshot", actor: "claude:ryan", role: "code-owner" })).toEqual({ allowed: true, recordAs: "request" });
  });
});

describe("copy live to staging", () => {
  const withCopy: ProjectConfig = { ...config, tools: { ...config.tools, copyLiveToStaging: "scripts/copy-live-to-staging.sh --apply" } };
  const base = { action: "copy-live" as const, actor: "dev", role: "developer" as const };
  it("runs on the staging stage for a developer when the command exists", () => {
    expect(decide({ ...base, config: withCopy, stageId: "staging" })).toEqual({ allowed: true, recordAs: "action" });
  });
  it("never runs on live or the first stage, without the command, or while pinned", () => {
    expect(decide({ ...base, config: withCopy, stageId: "live", role: "code-owner", actor: "ryan" }).allowed).toBe(false);
    expect(decide({ ...base, config: withCopy, stageId: "local", role: "code-owner", actor: "ryan" }).allowed).toBe(false);
    expect(decide({ ...base, config, stageId: "staging" }).allowed).toBe(false);
    expect(decide({ ...base, config: withCopy, stageId: "staging", pinned: true }).allowed).toBe(false);
    expect(decide({ ...base, config: withCopy, stageId: "staging", role: "viewer", actor: "v" }).allowed).toBe(false);
  });
});

describe("push content (preview, then apply)", () => {
  const withPush: ProjectConfig = { ...config, tools: { ...config.tools, pushContent: { preview: "scripts/content-push.sh preview", apply: "scripts/content-push.sh apply" } } };
  const NOW = Date.parse("2026-12-01T12:00:00Z");
  const good = { runId: 7, stageId: "live", passed: true, at: "2026-12-01T11:00:00Z", export: "/home/u/content-sync/export-x.json", sha: "f".repeat(64), newest: true, applied: false };
  const owner = { config: withPush, stageId: "live", action: "content-apply" as const, actor: "ryan", role: "code-owner" as const, now: NOW };

  it("applies for a code owner on a fresh, passed, newest, unused preview", () => {
    expect(decide({ ...owner, preview: good })).toEqual({ allowed: true, recordAs: "action" });
  });
  it("never applies without a preview", () => {
    expect(decide({ ...owner }).allowed).toBe(false);
    expect(decide({ ...owner, preview: null }).allowed).toBe(false);
  });
  it("never applies a preview that failed, printed no export, is old, superseded or already used", () => {
    expect(decide({ ...owner, preview: { ...good, passed: false } }).allowed).toBe(false);
    expect(decide({ ...owner, preview: { ...good, sha: null } }).allowed).toBe(false);
    expect(decide({ ...owner, preview: { ...good, export: null } }).allowed).toBe(false);
    expect(decide({ ...owner, preview: { ...good, at: "2026-11-29T11:00:00Z" } }).allowed).toBe(false);
    expect(decide({ ...owner, preview: { ...good, newest: false } }).allowed).toBe(false);
    expect(decide({ ...owner, preview: { ...good, applied: true } }).allowed).toBe(false);
    expect(decide({ ...owner, preview: { ...good, stageId: "staging" } }).allowed).toBe(false);
  });
  it("never lets a Claude session or a bot apply, not even as a request", () => {
    expect(decide({ ...owner, actor: "claude:ryan", preview: good })).toMatchObject({ allowed: false });
    expect(decide({ ...owner, actor: "stagedirector[bot]", preview: good })).toMatchObject({ allowed: false });
    expect(decide({ ...owner, actor: "auto", preview: good })).toMatchObject({ allowed: false });
  });
  it("never lets a developer apply, nor apply while live is pinned", () => {
    expect(decide({ ...owner, actor: "dev", role: "developer", preview: good }).allowed).toBe(false);
    expect(decide({ ...owner, preview: good, pinned: true }).allowed).toBe(false);
  });
  it("runs only on the last stage and only with the commands", () => {
    expect(decide({ ...owner, stageId: "staging", preview: { ...good, stageId: "staging" } }).allowed).toBe(false);
    expect(decide({ ...owner, config, preview: good }).allowed).toBe(false);
    expect(decide({ config: withPush, stageId: "staging", action: "content-preview", actor: "ryan", role: "code-owner" }).allowed).toBe(false);
  });
  it("preview: a code owner runs it; a Claude session asks; developers and viewers cannot", () => {
    const pv = { config: withPush, stageId: "live", action: "content-preview" as const };
    expect(decide({ ...pv, actor: "dev", role: "developer" }).allowed).toBe(false);
    expect(decide({ ...pv, actor: "ryan", role: "code-owner" })).toEqual({ allowed: true, recordAs: "action" });
    expect(decide({ ...pv, actor: "claude:dev", role: "developer" })).toEqual({ allowed: true, recordAs: "request" });
    expect(decide({ ...pv, actor: "v", role: "viewer" }).allowed).toBe(false);
  });
});

describe("check before going live (preflight)", () => {
  const withPre: ProjectConfig = { ...config, tools: { ...config.tools, preflight: "scripts/preflight.sh" } };
  const last = config.stages[config.stages.length - 1].id;
  const first = config.stages[0].id;
  it("a code owner runs it on the last stage; a Claude session asks", () => {
    expect(decide({ config: withPre, stageId: last, action: "preflight", actor: "ryan", role: "code-owner" })).toEqual({ allowed: true, recordAs: "action" });
    expect(decide({ config: withPre, stageId: last, action: "preflight", actor: "claude:ryan", role: "code-owner" })).toEqual({ allowed: true, recordAs: "request" });
  });
  it("never without the command, on another stage, or for a developer or viewer", () => {
    expect(decide({ config, stageId: last, action: "preflight", actor: "ryan", role: "code-owner" }).allowed).toBe(false);
    expect(decide({ config: withPre, stageId: first, action: "preflight", actor: "ryan", role: "code-owner" }).allowed).toBe(false);
    expect(decide({ config: withPre, stageId: last, action: "preflight", actor: "dev", role: "developer" }).allowed).toBe(false);
    expect(decide({ config: withPre, stageId: last, action: "preflight", actor: "v", role: "viewer" }).allowed).toBe(false);
  });
});

describe("Put live with this content", () => {
  const withPush: ProjectConfig = { ...config, tools: { ...config.tools, pushContent: { preview: "p", apply: "a" } } };
  const last = config.stages[config.stages.length - 1];
  const commit = "a".repeat(40);
  const approval = { stageId: last.id, commit, by: "ryan", at: "2026-12-01T20:00:00Z" } as never;
  const preview = { runId: 5, stageId: last.id, passed: true, export: "/x.json", sha: "b".repeat(64), newest: true, applied: false, at: new Date().toISOString(), commit } as never;
  const base = { config: withPush, stageId: last.id, action: "deploy" as const, commit, approval, previousStageCommit: commit, preview, withContent: true };
  it("a code owner in person, with an approved commit and a good preview", () => {
    expect(decide({ ...base, actor: "ryan", role: "code-owner" })).toEqual({ allowed: true, recordAs: "action" });
  });
  it("never for a Claude session, a developer, a stale preview, or without the commands", () => {
    expect(decide({ ...base, actor: "claude:ryan", role: "code-owner" }).allowed).toBe(true); // recorded as a request, never run
    expect(decide({ ...base, actor: "claude:ryan", role: "code-owner" })).toMatchObject({ recordAs: "request" });
    expect(decide({ ...base, actor: "dev", role: "developer" }).allowed).toBe(false);
    expect(decide({ ...base, actor: "ryan", role: "code-owner", preview: { ...(preview as object), applied: true } as never }).allowed).toBe(false);
    expect(decide({ ...base, actor: "ryan", role: "code-owner", config }).allowed).toBe(false);
  });
});
