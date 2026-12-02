import { ActionButton } from "./ActionButton";
import { Icon } from "./ui";
import type { GoLiveCheckFailure } from "@/lib/goLiveCheck";

/**
 * Put live was stopped by the project's go-live check (tools.preflight) before it changed anything.
 * Amber, not red: nothing broke and nothing changed; a code owner decides. "Put live anyway" is the
 * same one-shot OK as "Overwrite anyway": it counts once, for this commit.
 */
export function GoLiveCheckBanner({ repo, stageId, stageName, failure, historyHref, canOverride }: {
  repo: string; stageId: string; stageName: string; failure: GoLiveCheckFailure; historyHref: string; canOverride: boolean;
}) {
  const names = failure.failed.length ? failure.failed.join(", ") : "see the run";
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl bg-amber-soft px-4 py-3.5">
      <div className="flex items-center gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber text-white"><Icon name="alert" /></span>
        <span className="flex flex-col">
          <span className="text-[17px] font-semibold">Not put live: the go-live check failed</span>
          <span className="text-[15px] text-soft">Failed: {names}. Nothing on {stageName.toLowerCase()} changed.</span>
        </span>
      </div>
      <p className="text-[15px] text-soft">
        Best: fix what failed, then put live again. Or put it live anyway. That OK counts once, for this update, and also lets it replace edits made on the live server (the update keeps a backup of every file it replaces).
      </p>
      <div className="flex flex-wrap items-center gap-2.5">
        {canOverride && (
          <ActionButton act="run" repo={repo} stageId={stageId} kind="update" overwrite className="bg-card text-amber-ink ring-1 ring-line-strong">
            Put live anyway
          </ActionButton>
        )}
        <a href={historyHref} className="font-medium text-blue-fg underline">See the checks</a>
      </div>
    </div>
  );
}
