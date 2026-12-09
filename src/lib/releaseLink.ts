/**
 * A stage link to `https://github.com/<owner>/<repo>/releases/latest` is a 404 until the repo has a
 * latest release (pre-releases do not count). These helpers spot such a link and give the releases list instead.
 */
const LATEST = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\/latest\/?$/;

/** "owner/repo" when `url` is a GitHub latest-release link, else null. */
export function latestReleaseRepo(url: string | undefined | null): string | null {
  return url ? LATEST.exec(url)?.[1] ?? null : null;
}

/** The link to show: the releases list when `url` points at the latest release and there is none yet. */
export function releaseLink(url: string, hasLatest: boolean | null): string {
  const repo = latestReleaseRepo(url);
  return repo && hasLatest === false ? `https://github.com/${repo}/releases` : url;
}
