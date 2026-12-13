"use client";

import { nextLabel, whyCannotQueue } from "@/lib/runBlock";
import { useRuns } from "./RunsProvider";

/**
 * The line of runs on a project, for a run button. A run going never turns a button off: the press waits in line
 * behind it and GitHub starts it when that one ends. Only when one run already waits is the button off, because
 * GitHub holds one waiting run and would silently replace it (`refusal` says so).
 */
export function useQueue(repo: string) {
  const { runs, lineFor } = useRuns();
  const line = lineFor(repo);
  return { ...line, refusal: whyCannotQueue(runs, repo) };
}

/**
 * One calm line under a run button while something is going. Says only what the person needs here: they can
 * still press, and when it will start. Who started what, and the GitHub link, live in the run window's details.
 */
export function QueueNote({ repo, className = "text-center" }: { repo: string; className?: string }) {
  const { active, waiting } = useQueue(repo);
  if (!active) return null;
  const text = waiting
    ? `Busy right now, and ${nextLabel(waiting.kind)} is already up next. Press again once that one has started.`
    : "Busy right now. You can still press: yours starts as soon as the current run ends.";
  return <p role="status" className={`text-[15px] text-muted ${className}`}>{text}</p>;
}
