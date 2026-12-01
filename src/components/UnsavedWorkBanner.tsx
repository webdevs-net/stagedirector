import { ActionButton } from "./ActionButton";
import { Icon } from "./ui";
import { shortFileList, type UnsavedWork } from "@/lib/unsavedWork";

/**
 * An update was refused because the stage holds work that is not in git (edited on its server,
 * or a branch someone put there). Amber, not red: nothing broke and nothing changed; a person decides.
 */
export function UnsavedWorkBanner({ repo, stageId, stageName, work, historyHref, canOverwrite }: {
  repo: string; stageId: string; stageName: string; work: UnsavedWork; historyHref: string; canOverwrite: boolean;
}) {
  const n = work.files.length;
  return (
    <div role="alert" className="flex flex-col gap-3 rounded-xl bg-amber-soft px-4 py-3.5">
      <div className="flex items-center gap-3.5">
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-amber text-white"><Icon name="alert" /></span>
        <span className="flex flex-col">
          <span className="text-[17px] font-semibold">{stageName} has work that isn&apos;t in git</span>
          <span className="text-[15px] text-soft">
            {n === 1 ? "1 file was" : `${n} files were`} changed on {stageName.toLowerCase()} by hand or by another branch: {shortFileList(work.files)}. The update stopped, so nothing was replaced.
          </span>
        </span>
      </div>
      <details className="rounded-lg bg-card px-3.5 py-2 text-[15px]">
        <summary className="font-medium">Show the {n === 1 ? "file" : `${n} files`}</summary>
        <ul className="mt-1.5 flex flex-col gap-0.5">{work.files.map((f) => <li key={f}><code className="break-all">{f}</code></li>)}</ul>
      </details>
      <p className="text-[15px] text-soft">
        Best: save that work in git first (commit it to its branch and merge it), then update again. Or replace it; the update keeps a backup copy of every file it replaces.
      </p>
      <div className="flex flex-wrap items-center gap-2.5">
        {canOverwrite && (
          <ActionButton act="run" repo={repo} stageId={stageId} kind="update" overwrite className="bg-card text-amber-ink ring-1 ring-line-strong">
            Overwrite anyway
          </ActionButton>
        )}
        <a href={historyHref} className="font-medium text-blue-fg underline">See the run</a>
      </div>
    </div>
  );
}
