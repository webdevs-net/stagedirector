import { describe, expect, it } from "vitest";
import { extraStages } from "./extraStages";

const s = (id: string, pushers: "developers" | "code-owners" | "none", trigger: "auto" | "manual", deploy?: string) =>
  ({ id, name: id, pushers, trigger, ...(deploy ? { deploy } : {}) }) as Parameters<typeof extraStages>[0][number];

describe("extraStages", () => {
  it("is empty for the usual three-stage project", () => {
    expect(extraStages([s("local", "none", "auto"), s("staging", "developers", "manual", "x"), s("live", "code-owners", "manual", "x")])).toEqual([]);
  });
  it("returns manual developer stages between the first and the middle stage", () => {
    const stages = [
      s("local", "none", "auto"),
      s("test", "none", "auto"),
      s("preview", "developers", "auto", "x"),
      s("site-staging", "developers", "manual", "x"),
      s("release", "code-owners", "manual", "x"),
      s("site-live", "code-owners", "manual", "x"),
    ];
    expect(extraStages(stages).map((x) => x.id)).toEqual(["site-staging"]);
  });
  it("never includes the middle or last stage", () => {
    const stages = [s("a", "none", "auto"), s("b", "developers", "manual", "x"), s("c", "developers", "manual", "x"), s("d", "developers", "manual", "x")];
    expect(extraStages(stages).map((x) => x.id)).toEqual(["b"]);
  });
});
