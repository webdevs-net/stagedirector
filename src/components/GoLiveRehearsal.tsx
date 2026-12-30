"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { autoGoLiveCheckAction } from "@/app/actions";
import { ageText } from "@/lib/localTime";
import type { GoLiveCheckView, RehearsalState } from "@/lib/rehearsal";
import { ActionButton } from "./ActionButton";
import { useRuns } from "./runs/RunsProvider";

const HEAD: Record<Exclude<RehearsalState, "off">, string> = {
  due: "Go-live check: not run yet for this update",
  running: "Go-live check: running now",
  ready: "Go-live check passed",
  "not-ready": "Go-live check found a problem",
  unfinished: "The go-live check did not finish",
};

/**
 * The result of the automatic go-live check, beside Put live. It asks the server for a check when none is fresh;
 * the server decides (code owner only, and never while another run is going or waiting).
 */
export function GoLiveRehearsal({ repo, stageId, state, view, askKey, canRun, hold }: {
  repo: string; stageId: string; state: Exclude<RehearsalState, "off">; view: GoLiveCheckView | null;
  /** What is on staging: ask once per update. */
  askKey: string;
  canRun: boolean;
  /** A content preview is about to start: the check follows when that run ends (RunsProvider). */
  hold: boolean;
}) {
  const router = useRouter();
  const { runs, refresh } = useRuns();
  const going = runs.some((r) => r.repo === repo && r.kind === "preflight" && r.state === "running");
  const asked = useRef("");
  useEffect(() => {
    if (!canRun || hold || state !== "due" || asked.current === askKey) return;
    asked.current = askKey;
    autoGoLiveCheckAction(repo).then((r) => { if (r === "started") { refresh(); router.refresh(); } }).catch(() => undefined);
  }, [canRun, hold, state, askKey, repo, refresh, router]);

  const shown = going ? "running" : state;
  const finished = shown === "ready" || shown === "not-ready" || shown === "unfinished";
  const notes = finished ? view?.checks.filter((c) => c.status !== "ok") ?? [] : [];
  const tone = shown === "ready" ? "bg-teal-soft" : shown === "not-ready" || shown === "unfinished" ? "bg-amber-soft" : "bg-chip";
  return (
    <div role="status" className={`flex flex-col gap-2 rounded-xl px-4 py-3.5 ${tone}`}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className="font-semibold">{HEAD[shown]}</span>
        {finished && view && (
          <span className="text-[15px] text-soft">
            <span suppressHydrationWarning>{ageText(view.at)}</span> · <a href={view.url} className="font-medium text-blue-fg underline">See the checks</a>
          </span>
        )}
      </div>
      {notes.length > 0 && (
        <ul className="flex flex-col gap-1 text-[15px] text-soft">
          {notes.map((c) => <li key={c.name} className="break-words"><span className="font-medium">{c.status === "fail" ? "Problem" : "Note"}, {c.name}:</span> {c.detail}</li>)}
        </ul>
      )}
      {(shown === "not-ready" || shown === "unfinished") && canRun && (
        <div className="flex flex-wrap items-center gap-2.5">
          <ActionButton act="run" repo={repo} stageId={stageId} kind="preflight" className="bg-card text-amber-ink ring-1 ring-line-strong">Check again</ActionButton>
        </div>
      )}
    </div>
  );
}
