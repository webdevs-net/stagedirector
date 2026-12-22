import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig, safeParseConfig } from "./parse";

const example = readFileSync(join(process.cwd(), "examples/example-site.stagedirector.yml"), "utf8");

describe("parseConfig", () => {
  it("parses the Example Site example", () => {
    const cfg = parseConfig(example);
    expect(cfg.name).toBe("Example Site");
    expect(cfg.branch).toBe("main");
    expect(cfg.stages.map((s) => s.id)).toEqual(["local", "staging", "live"]);
    expect(cfg.stages[2].pushers).toBe("code-owners");
    expect(cfg.stages[1].smokeTest).toContain("/login/");
    expect(cfg.tools?.clearCache).toBe("scripts/clear-cache.sh");
  });

  it("reads a project's own Push content labels and line, and refuses empty ones", () => {
    const base = `version: 1\nname: X\nstages:\n  - {id: local, name: Local, pushers: none, trigger: manual}\n`;
    const cfg = parseConfig(
      `${base}tools:\n  pushContent:\n    preview: a\n    apply: b\n    description: Photo details and gallery text.\n    previewSteps: [Reading photos, Comparing with live]\n    applySteps: [Checking, Writing]\n`,
    );
    expect(cfg.tools?.pushContent).toEqual({ preview: "a", apply: "b", description: "Photo details and gallery text.", previewSteps: ["Reading photos", "Comparing with live"], applySteps: ["Checking", "Writing"] });
    expect(parseConfig(`${base}tools:\n  pushContent: {preview: a, apply: b}\n`).tools?.pushContent?.previewSteps).toBeUndefined();
    expect(safeParseConfig(`${base}tools:\n  pushContent: {preview: a, apply: b, previewSteps: []}\n`).ok).toBe(false);
    expect(safeParseConfig(`${base}tools:\n  pushContent: {preview: a, apply: b, applySteps: [""]}\n`).ok).toBe(false);
    expect(safeParseConfig(`${base}tools:\n  pushContent: {preview: a, apply: b, steps: [x]}\n`).ok).toBe(false);
  });

  it("defaults branch to main", () => {
    const cfg = parseConfig(`version: 1\nname: X\nstages:\n  - {id: local, name: Local, pushers: none, trigger: manual}\n`);
    expect(cfg.branch).toBe("main");
  });

  it("rejects bad YAML", () => {
    expect(() => parseConfig("version: [1")).toThrow(ConfigError);
  });

  it("rejects unknown version, keys and duplicate stages", () => {
    const r = safeParseConfig(
      `version: 2\nname: X\nbranch: main\nfoo: 1\nstages:\n  - {id: a, name: A, pushers: none, trigger: manual}\n  - {id: a, name: B, pushers: none, trigger: manual}\n`,
    );
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues.join("\n")).toMatch(/version/);
      expect(r.issues.join("\n")).toMatch(/foo/);
    }
    const d = safeParseConfig(
      `version: 1\nname: X\nstages:\n  - {id: a, name: A, pushers: none, trigger: manual}\n  - {id: a, name: B, pushers: none, trigger: manual}\n`,
    );
    expect(!d.ok && d.issues.join("\n")).toMatch(/duplicate stage id/);
  });

  it("refuses a last stage that developers can push", () => {
    const r = safeParseConfig(
      `version: 1\nname: X\nbranch: main\nstages:\n  - {id: staging, name: S, pushers: developers, trigger: auto, deploy: d}\n  - {id: live, name: L, pushers: developers, trigger: manual, deploy: d}\n`,
    );
    expect(r.ok).toBe(false);
  });

  it("requires a deploy command on pushable stages", () => {
    const r = safeParseConfig(
      `version: 1\nname: X\nbranch: main\nstages:\n  - {id: live, name: L, pushers: code-owners, trigger: manual}\n`,
    );
    expect(r.ok).toBe(false);
  });

  it("parses the Example App app example (type app, no host, longer runs)", () => {
    const cfg = parseConfig(readFileSync(join(process.cwd(), "examples/example-app.stagedirector.yml"), "utf8"));
    expect(cfg.type).toBe("app");
    expect(cfg.host).toBe("none");
    expect(cfg.timeoutMinutes).toBe(300);
    expect(cfg.stages.map((s) => s.name)).toEqual(["Example App Dev", "Beta", "Released"]);
  });

  it("parses the Afterword example (staging wired, live present but pushable by nobody)", () => {
    const cfg = parseConfig(
      readFileSync(join(process.cwd(), "engine/examples/afterword/stagedirector.yml"), "utf8"),
    );
    expect(cfg.stages.map((s) => s.id)).toEqual(["local", "staging", "live"]);
    const staging = cfg.stages[1];
    expect(staging.pushers).toBe("developers");
    expect(staging.runner).toBe("afterword-staging");
    expect(staging.deploy).toBeTruthy();
    // Owner, 2026-12-21: a subdomain on kamatera1. The smoke test needs the url, and
    // the stage sits behind Basic auth, so STAGEDIRECTOR_BASIC_AUTH must be set for it.
    expect(staging.url).toBe("https://staging.ernestholmes.us/");
    expect(staging.smokeTest).toEqual(["/", "/api/health"]);
    // Live exists so the dashboard shows the whole path, but nothing can be pushed to
    // it: the gate refuses every deploy, rollback and pin into a `pushers: none` stage.
    const live = cfg.stages[2];
    expect(live.pushers).toBe("none");
    expect(live.deploy).toBeUndefined();
  });

  it("refuses an unknown host, type or a timeout over 6 hours", () => {
    const base = `version: 1\nname: X\nstages:\n  - {id: local, name: Local, pushers: none, trigger: manual}\n`;
    expect(safeParseConfig(base + "host: host1\n").ok).toBe(false);
    expect(safeParseConfig(base + "type: game\n").ok).toBe(false);
    expect(safeParseConfig(base + "timeoutMinutes: 400\n").ok).toBe(false);
    expect(safeParseConfig(base + "timeoutMinutes: 360\n").ok).toBe(true);
  });
});
