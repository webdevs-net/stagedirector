import { afterEach, describe, expect, it } from "vitest";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ONDEMAND_FRESH_MS, onDemandLabels, onDemandRunners, readOnDemandRunners } from "./ondemand";
import { classifyRunners, runnerWarnings } from "./runners";

const NOW = Date.parse("2026-12-08T20:00:00Z");
const file = (updatedAt: string, repos: Record<string, unknown>, version: unknown = 1) => JSON.stringify({ version, updatedAt, repos });
const fresh = new Date(NOW - 60_000).toISOString();

describe("on-demand labels file", () => {
  it("lists the labels for the repo, ignoring case", () => {
    expect(onDemandLabels(file(fresh, { "WebDevs-Net/Doormen": ["sd-gate", "doormen-mac"] }), "webdevs-net/doormen", NOW)).toEqual(["sd-gate", "doormen-mac"]);
    expect(onDemandLabels(file(fresh, { "a/b": ["x"] }), "webdevs-net/doormen", NOW)).toEqual([]);
  });

  it("counts for nothing when stale, from the future, broken or an unknown version", () => {
    expect(onDemandLabels(file(new Date(NOW - ONDEMAND_FRESH_MS - 1).toISOString(), { "a/b": ["x"] }), "a/b", NOW)).toEqual([]);
    expect(onDemandLabels(file(new Date(NOW + ONDEMAND_FRESH_MS + 1).toISOString(), { "a/b": ["x"] }), "a/b", NOW)).toEqual([]);
    expect(onDemandLabels("{not json", "a/b", NOW)).toEqual([]);
    expect(onDemandLabels(file(fresh, { "a/b": ["x"] }, 2), "a/b", NOW)).toEqual([]);
    expect(onDemandLabels(file("yesterday", { "a/b": ["x"] }), "a/b", NOW)).toEqual([]);
    expect(onDemandLabels(file(fresh, { "a/b": "x" }), "a/b", NOW)).toEqual([]);
    expect(onDemandLabels(null, "a/b", NOW)).toEqual([]);
  });

  it("makes the labels online and quiets the missing-runner warning", () => {
    const runners = onDemandRunners(["sd-gate", "doormen-mac"]);
    const h = classifyRunners(runners, ["doormen-mac"]);
    expect(h["doormen-mac"]).toMatchObject({ state: "online", names: ["on demand"] });
    expect(runnerWarnings({ stages: [{ name: "Test build", runner: "doormen-mac", deploy: "x", pushers: "developers" }] }, runners)).toEqual([]);
    expect(onDemandRunners([])).toEqual([]);
  });

  describe("reading the file", () => {
    const before = process.env.STAGEDIRECTOR_ONDEMAND_FILE;
    afterEach(() => { process.env.STAGEDIRECTOR_ONDEMAND_FILE = before; });

    it("reads STAGEDIRECTOR_ONDEMAND_FILE; a missing file or \"off\" means no runner", () => {
      const dir = mkdtempSync(join(tmpdir(), "sd-ondemand-"));
      const path = join(dir, "ondemand.json");
      writeFileSync(path, file(fresh, { "a/b": ["sd-gate"] }));
      process.env.STAGEDIRECTOR_ONDEMAND_FILE = path;
      expect(readOnDemandRunners("a/b", NOW)).toEqual([{ name: "on demand", status: "online", busy: false, labels: [{ name: "sd-gate" }] }]);
      process.env.STAGEDIRECTOR_ONDEMAND_FILE = join(dir, "missing.json");
      expect(readOnDemandRunners("a/b", NOW)).toEqual([]);
      process.env.STAGEDIRECTOR_ONDEMAND_FILE = "off";
      expect(readOnDemandRunners("a/b", NOW)).toEqual([]);
    });
  });
});
