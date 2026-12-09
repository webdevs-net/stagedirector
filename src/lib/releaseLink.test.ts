import { describe, expect, it } from "vitest";
import { latestReleaseRepo, releaseLink } from "./releaseLink";

describe("release link", () => {
  const latest = "https://github.com/webdevs-net/loquio/releases/latest";

  it("spots a GitHub latest-release link", () => {
    expect(latestReleaseRepo(latest)).toBe("webdevs-net/loquio");
    expect(latestReleaseRepo(`${latest}/`)).toBe("webdevs-net/loquio");
    expect(latestReleaseRepo("https://github.com/webdevs-net/loquio/releases")).toBeNull();
    expect(latestReleaseRepo("https://example.com/releases/latest")).toBeNull();
    expect(latestReleaseRepo(undefined)).toBeNull();
  });

  it("links to the releases list while there is no latest release", () => {
    expect(releaseLink(latest, false)).toBe("https://github.com/webdevs-net/loquio/releases");
  });

  it("keeps the link when a latest release exists or GitHub could not say", () => {
    expect(releaseLink(latest, true)).toBe(latest);
    expect(releaseLink(latest, null)).toBe(latest);
    expect(releaseLink("https://example.com", false)).toBe("https://example.com");
  });
});
