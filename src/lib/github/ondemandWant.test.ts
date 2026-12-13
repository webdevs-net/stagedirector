import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { projectLabels, runLabels, wantBody, wantHandshake } from "./ondemandWant";
import type { ProjectConfig } from "@/lib/types";

const cfg = {
  version: 1, name: "P", branch: "main",
  stages: [
    { id: "local", name: "Local", pushers: "none", trigger: "manual" },
    { id: "staging", name: "Staging", pushers: "developers", trigger: "auto", deploy: "d", runner: "photosurgeon-mac" },
    { id: "live", name: "Live", pushers: "code-owners", trigger: "manual", deploy: "d", runner: "photosurgeon-mac" },
  ],
} as ProjectConfig;

const now = Date.parse("2026-12-13T05:00:00Z");
const hb = (extra: object = {}) => JSON.stringify({ version: 1, updatedAt: "2026-12-13T04:59:30Z", repos: { "webdevs-net/photosurgeon-wp": ["photosurgeon-mac", "sd-gate"] }, ...extra });

describe("runLabels / projectLabels", () => {
  it("gate first, then the stage's runner", () => {
    expect(runLabels(cfg, "live")).toEqual(["sd-gate", "photosurgeon-mac"]);
    expect(runLabels({ ...cfg, gateRunner: "github" }, "live")).toEqual(["photosurgeon-mac"]);
    expect(runLabels(cfg, "local")).toEqual(["sd-gate"]);
    expect(projectLabels(cfg)).toEqual(["sd-gate", "photosurgeon-mac"]);
  });
});

describe("wantHandshake", () => {
  it("needs a launcher that names its want dir", () => {
    expect(wantHandshake(hb(), "webdevs-net/photosurgeon-wp", now)).toBeNull();
    const h = wantHandshake(hb({ wants: "/Users/x/.stagedirector/ondemand-want", kick: "gui/501/net.webdevs.stagedirector-ondemand" }), "webdevs-net/photosurgeon-wp", now)!;
    expect(h.dir).toBe("/Users/x/.stagedirector/ondemand-want");
    expect(h.kick).toBe("gui/501/net.webdevs.stagedirector-ondemand");
  });
  it("ignores a stale heartbeat, an unserved repo, a relative dir and an odd kick", () => {
    const ok = { wants: "/w", kick: "gui/501/x" };
    expect(wantHandshake(hb(ok), "webdevs-net/photosurgeon-wp", now + 10 * 60_000)).toBeNull();
    expect(wantHandshake(hb(ok), "other/repo", now)).toBeNull();
    expect(wantHandshake(hb({ wants: "rel/dir" }), "webdevs-net/photosurgeon-wp", now)).toBeNull();
    expect(wantHandshake(hb({ wants: "/w", kick: "gui/501/x; rm -rf /" }), "webdevs-net/photosurgeon-wp", now)!.kick).toBeNull();
  });
});

describe("wantBody", () => {
  it("keeps served labels only and sets the window", () => {
    const b = wantBody("webdevs-net/photosurgeon-wp", ["sd-gate", "photosurgeon-mac", "other"], ["photosurgeon-mac", "SD-GATE"], "dispatch", now)!;
    expect(b.labels).toEqual(["sd-gate", "photosurgeon-mac"]);
    expect(b.until).toBe("2026-12-13T05:10:00.000Z");
    expect(wantBody("r/x", ["a"], ["b"], "prewarm", now)).toBeNull();
  });
});
