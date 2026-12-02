import { describe, expect, it } from "vitest";
import { shortFileList, unsavedWorkOf } from "./unsavedWork";
import { failureText } from "./github/repo";

const msg = "staging has work that is not in 986e833, so nothing was replaced. Files: wp-content/themes/ExampleSite/header.php,wp-content/themes/ExampleSite/functions.php";

describe("unsavedWorkOf", () => {
  it("reads the files from the workflow's refusal, through failureText", () => {
    const note = failureText("deploy staging", msg, null);
    expect(unsavedWorkOf(note)).toEqual({ files: ["wp-content/themes/ExampleSite/header.php", "wp-content/themes/ExampleSite/functions.php"] });
  });
  it("keeps a long file list (other failures are cut at 240 characters)", () => {
    const many = Array.from({ length: 30 }, (_, i) => `wp-content/themes/ExampleSite/inc/part-${i}.php`).join(",");
    const note = failureText("deploy staging", `staging has work that is not in 986e833, so nothing was replaced. Files: ${many}`, null);
    expect(unsavedWorkOf(note)?.files).toHaveLength(30);
  });
  it("ignores other failures", () => {
    expect(unsavedWorkOf("deploy staging: Process failed")).toBeNull();
    expect(unsavedWorkOf(null)).toBeNull();
  });
});

describe("shortFileList", () => {
  it("uses short names and counts the rest", () => {
    expect(shortFileList(["a/x.php"])).toBe("x.php");
    expect(shortFileList(["a/x.php", "b/y.css"])).toBe("x.php and y.css");
    expect(shortFileList(["1", "2", "3", "4", "5"])).toBe("1, 2, 3 and 2 more");
  });
});
