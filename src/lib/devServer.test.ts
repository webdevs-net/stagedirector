import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// STAGEDIRECTOR_DEV_LOGIN signs every visitor in as that person, so a dev server that answers the whole
// network lets anyone on it approve and put live.
describe("local dashboard start commands listen on this computer only", () => {
  const devCommands = (text: string) => text.split("\n").filter((l) => /\bnext dev\b/.test(l) && !l.trimStart().startsWith("#"));

  it("npm run dev", () => {
    const { scripts } = JSON.parse(readFileSync("package.json", "utf8")) as { scripts: Record<string, string> };
    expect(scripts.dev).toContain("next dev -H 127.0.0.1 ");
  });

  it("npm run dev:live, with the app key and with the GitHub CLI login", () => {
    const lines = devCommands(readFileSync("scripts/dev-live.sh", "utf8"));
    expect(lines).toHaveLength(2);
    for (const l of lines) expect(l).toContain("next dev -H 127.0.0.1 ");
  });
});
