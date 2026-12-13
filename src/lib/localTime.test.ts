import { describe, expect, it } from "vitest";
import { ageText, formatLocal } from "./localTime";
import { cardDetail, cardHeadline, cardNext, changesText, type CardFacts } from "./contentCard";

describe("times in the viewer's zone", () => {
  const now = Date.parse("2026-12-02T21:00:00Z");
  it("shows 2:06 PM, never raw UTC, for today", () => {
    expect(formatLocal("2026-12-02T20:06:19Z", now, "America/Denver")).toBe("1:06 PM");
    expect(formatLocal("2026-12-02T20:06:19Z", now, "America/Denver")).not.toMatch(/Z|:19/);
    expect(formatLocal("2026-12-02T20:06:19Z", now, "America/New_York")).toBe("3:06 PM");
  });
  it("adds the date for another day, and leaves words alone", () => {
    expect(formatLocal("2026-12-01T20:06:00Z", now, "America/Denver")).toBe("Dec 1, 1:06 PM");
    expect(formatLocal("the last push", now)).toBe("the last push");
    expect(formatLocal(null)).toBe("");
  });
  it("says how old a preview is", () => {
    expect(ageText("2026-12-02T20:57:00Z", now)).toBe("3 minutes ago");
    expect(ageText("2026-12-02T18:00:00Z", now)).toBe("3 hours ago");
  });
});

describe("Overview content card text", () => {
  const f: CardFacts = { state: "ready", changes: 4, unpublish: 1, stagingName: "Staging", liveName: "Live", at: "2026-12-02T20:57:00Z", emptySince: null };
  const now = Date.parse("2026-12-02T21:00:00Z");
  it("says how many pages changed on staging and not on live", () => {
    expect(cardHeadline(f)).toBe("4 pages and posts changed on staging, not on live");
    expect(cardHeadline({ ...f, changes: 1 })).toBe("1 page or post changed on staging, not on live");
    expect(cardHeadline({ ...f, types: [{ type: "page", n: 3 }, { type: "post", n: 1 }] })).toBe("4 pages and posts changed on staging, not on live");
    expect(cardDetail(f, now)).toMatch(/Last preview 3 minutes ago\. 1 of them would unpublish on live/);
  });
  it("counts other row types by name: photos, galleries, and any type as written", () => {
    const types = [{ type: "attachment", n: 2747 }, { type: "gallery", n: 43 }, { type: "menu", n: 1 }, { type: "image-files", n: 1 }];
    expect(cardHeadline({ ...f, changes: 2792, types })).toBe("2,747 photos, 43 galleries, 1 menu, 1 image-files changed on staging, not on live");
    expect(cardHeadline({ ...f, changes: 2, types: [{ type: "attachment", n: 1 }, { type: "page", n: 1 }] })).toBe("1 photo, 1 page changed on staging, not on live");
    expect(cardHeadline({ ...f, changes: 1, types: [{ type: "gallery", n: 1 }] })).toBe("1 gallery changed on staging, not on live");
  });
  it("sums the smallest types when there are many", () => {
    const types = ["a", "b", "c", "d", "e", "f"].map((type, i) => ({ type, n: 6 - i }));
    expect(changesText(21, types)).toBe("6 a, 5 b, 4 c, 3 d, 3 other rows");
    expect(changesText(18, types.slice(0, 5))).toBe("6 a, 5 b, 4 c, 3 d, 2 e");
  });
  it("says what the button will do when there is no good preview", () => {
    expect(cardDetail({ ...f, state: "stale" }, now)).toMatch(/fresh preview first, then opens the review/);
    expect(cardDetail({ ...f, state: "none", at: null }, now)).toMatch(/preview first/);
    expect(cardHeadline({ ...f, state: "empty" })).toMatch(/Nothing new on staging/);
  });
});

describe("Overview card says where the button leads", () => {
  const f: CardFacts = { state: "ready", changes: 2, unpublish: 0, stagingName: "Staging", liveName: "Live", at: null, emptySince: null };
  it("one line: Put live with this content when code waits, Apply when it does not", () => {
    expect(cardNext({ ...f, codeWaiting: true })).toMatch(/ends with Put live with this content \(one run\)/);
    expect(cardNext({ ...f, codeWaiting: false })).toMatch(/Code is already live.*only the ticked rows/);
  });
});
