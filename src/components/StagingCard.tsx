import type { RunningCommit } from "@/lib/types";
import { runningDetail, runningHeadline } from "./runningText";
import { timeAgo } from "./status";
import { ButtonLink } from "./ui";
import { commitLabel } from "@/lib/wording";

/**
 * The middle-stage card in "Everyday work". Its colour follows its state:
 * green = matches main (nothing to do), amber = behind main or pinned,
 * blue = something else is running on it right now.
 */
export function StagingCard({ name, branch, url, running, behindBy, commit, deployedAt, pinned = false, version = null, openLabel }: {
  name: string;
  branch: string;
  url?: string | null;
  running: RunningCommit | null;
  behindBy: number;
  commit: string | null;
  deployedAt: string | null;
  pinned?: boolean;
  /** Version tag on `commit` (apps), shown next to the short commit. */
  version?: string | null;
  /** Button text; default "Open <name>". */
  openLabel?: string;
}) {
  const label = commitLabel(commit, version);
  const never = !running && !commit;
  const tone = running ? "busy" : never || behindBy > 0 || pinned ? "behind" : "ok";
  const t = {
    ok: { bg: "bg-teal-soft", eyebrow: "text-teal-ink", ink: "text-teal-ink" },
    behind: { bg: "bg-amber-soft", eyebrow: "text-amber-ink", ink: "text-amber-ink" },
    busy: { bg: "bg-blue-soft", eyebrow: "text-blue-ink", ink: "text-blue-ink" },
  }[tone];
  return (
    <div className={`flex flex-col gap-1.5 rounded-xl p-5 ${t.bg}`}>
      <span className={`text-sm font-medium ${t.eyebrow}`}>{name}</span>
      {running ? (
        <>
          <span className="text-xl font-semibold">{runningHeadline(running, branch)}</span>
          <span className={`text-[15px] ${t.ink}`}>{runningDetail(running)}</span>
          <span className="text-sm text-muted">Last push through Stage Director: {label ?? "none"} · {timeAgo(deployedAt)}</span>
        </>
      ) : (
        <>
          <span className="text-xl font-semibold">{never ? "Not deployed yet" : behindBy === 0 ? `Up to date with ${branch}` : `${behindBy} behind ${branch}`}</span>
          <span className={`text-[15px] ${t.ink}`}>{never ? "No update has finished here through Stage Director" : `${label ? `${label} · ` : ""}Updated ${timeAgo(deployedAt)}`}</span>
        </>
      )}
      {url && <ButtonLink href={url} className={`mt-2.5 min-h-14 ${t.ink}`}>{openLabel ?? `Open ${name.toLowerCase()}`}</ButtonLink>}
    </div>
  );
}
