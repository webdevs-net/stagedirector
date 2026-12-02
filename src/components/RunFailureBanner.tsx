import type { RunFailure } from "@/lib/runFailure";
import { failureSentence, failureTitle, NOTHING_WRITTEN } from "@/lib/runFailure";
import { Icon } from "./ui";
import { LocalTime } from "./LocalTime";

/** A run Stage Director started ended in failure: red, with the reason, the run link, and whether anything reached live. */
export function RunFailureBanner({ failure }: { failure: RunFailure }) {
  return (
    <div role="alert" className="flex flex-wrap items-start gap-3.5 rounded-xl bg-red-soft px-4 py-3.5">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-red-dot text-white"><Icon name="alert" /></span>
      <span className="flex min-w-[200px] flex-1 flex-col gap-0.5">
        <span className="text-[17px] font-semibold text-red-fg">{failureTitle(failure)}</span>
        <span className="text-[15px] text-ink">{failureSentence(failure)}</span>
        {failure.nothingWritten ? <span className="text-[15px] font-medium text-ink">{NOTHING_WRITTEN} It stopped at {failure.job ?? "the rules check"}, before any deploy step.</span> : null}
        <span className="text-[15px] text-muted">
          <a className="text-blue-fg underline" href={failure.url} target="_blank" rel="noreferrer">Run #{failure.runId} on GitHub</a> · <LocalTime value={failure.at} />
        </span>
      </span>
    </div>
  );
}
