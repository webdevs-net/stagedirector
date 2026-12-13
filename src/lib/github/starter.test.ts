import { describe, expect, it } from "vitest";
import { startersFor, starterRunners } from "./starter";
import { classifyRunners } from "./runners";

const file = (repos: unknown, version: unknown = 1) => JSON.stringify({ version, repos });

describe("press-to-start scripts", () => {
  it("lists label -> script for the repo, ignoring case", () => {
    expect(startersFor(file({ "Aibacus/OpenBroom": { "openbroom-mac": "/x/start.sh" } }), "aibacus/openbroom")).toEqual({ "openbroom-mac": "/x/start.sh" });
    expect(startersFor(file({ "a/b": { x: "/y" } }), "aibacus/openbroom")).toEqual({});
  });
  it("ignores relative paths, broken files and other versions", () => {
    expect(startersFor(file({ "a/b": { x: "start.sh" } }), "a/b")).toEqual({});
    expect(startersFor("{nope", "a/b")).toEqual({});
    expect(startersFor(file({ "a/b": { x: "/y" } }, 2), "a/b")).toEqual({});
    expect(startersFor(null, "a/b")).toEqual({});
  });
  it("makes the label count as online so a press is not refused as offline", () => {
    const r = classifyRunners(starterRunners(["openbroom-mac"]), ["openbroom-mac"]);
    expect(r["openbroom-mac"].state).toBe("online");
    expect(classifyRunners([], ["openbroom-mac"])["openbroom-mac"].state).toBe("offline");
  });
});
