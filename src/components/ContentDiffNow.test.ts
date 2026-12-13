import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ContentDiffSummary } from "./ContentDiffNow";
import type { ContentDiff } from "@/lib/local/contentDiffParse";

const diff: ContentDiff = {
  rows: { "12206": "gallery", "12993": "gallery", "13057": "attachment" },
  titles: { "12206": "Architecture D", "13057": "Women's Quarter (WomensQuarter.jpg)" },
  counts: {},
  filesNeed: 0,
  stagingUpdated: null,
  liveUpdated: null,
};

describe("What differs now", () => {
  it("lists rows by title, with the id as a small detail, and the id alone when no title is known", () => {
    const html = renderToStaticMarkup(createElement(ContentDiffSummary, { d: diff, s: "staging", l: "live", known: {} }));
    expect(html).toContain("2 galleries, 1 photo differ on staging from live");
    expect(html).toContain("Architecture D");
    expect(html).toContain("Women&#x27;s Quarter (WomensQuarter.jpg)");
    expect(html).toMatch(/Architecture D<\/span><span[^>]*>12206</);
    expect(html).toMatch(/title="No title known; this is the row id">12993</);
  });
  it("uses the latest preview's title when compare gives none", () => {
    const html = renderToStaticMarkup(createElement(ContentDiffSummary, { d: diff, s: "staging", l: "live", known: { "12993": "Newest Gallery" } }));
    expect(html).toContain("Newest Gallery");
    expect(html).not.toContain("No title known");
  });
});
