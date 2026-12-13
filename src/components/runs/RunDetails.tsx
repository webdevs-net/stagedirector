"use client";

import { RUN_STEPS } from "@/lib/shared";
import { ActionButton } from "../ActionButton";
import { CheckPanel } from "../CheckPanel";
import { Icon } from "../ui";
import { runTitle } from "./RunWindow";
import { waitingText } from "./waiting";
import { notStartedText, runClock } from "@/lib/runBlock";
import { useRuns } from "./RunsProvider";

export function RunDetails({ repo, stageId, stageName, demo, checkable }: { repo: string; stageId?: string; stageName: string; demo?: boolean; checkable?: boolean }) {
  const { runs } = useRuns();
  const r = [...runs].reverse().find((x) => x.repo === repo && (!stageId || x.stageId === stageId));
  const steps = r?.steps ?? RUN_STEPS;
  // A refused run stops at its step (the check that refused): nothing after it is ticked.
  // Not started (waiting behind another run, or for a runner): no step is current yet.
  const current = r ? (r.notStarted && r.state === "running" ? -1 : r.state === "running" || r.state === "refused" ? r.step : steps.length) : 2;
  const pct = r?.progress ?? 60;
  const running = !r || r.state === "running";
  // Refused: Stage Director stopped while checking, before it changed anything (src/lib/refusal.ts).
  const refused = r?.state === "refused";
  // Checks after the update only for a run that really changed the stage.
  const finished = !!r && (r.state === "passed" || r.state === "failed") && r.kind !== "clear-cache" && r.kind !== "snapshot" && r.kind !== "copy-live" && r.kind !== "content-preview" && r.kind !== "content-apply" && r.kind !== "preflight";
  return (
    <>
    <section className="flex flex-col items-center gap-4 rounded-xl bg-card p-6 text-center border border-line sm:p-9">
      <div className={`flex h-[88px] w-[88px] items-center justify-center rounded-full ${r?.state === "failed" ? "bg-red-soft text-red-fg" : refused ? "bg-amber-soft text-amber-fg" : running ? "bg-blue-soft text-blue-fg" : "bg-teal-soft text-teal-fg"}`}>
        <Icon name={running ? "refresh" : r?.state === "failed" || refused ? "alert" : "check"} size={40} className={running ? "run-spin" : ""} />
      </div>
      <h1 className="text-3xl font-semibold">{r ? runTitle(r) : `Updating ${stageName.toLowerCase()}…`}</h1>
      {r?.notStarted && r.state === "running" && r.waitingBehind && <p role="status" className="rounded-lg bg-blue-soft px-4 py-3 text-[17px] font-medium">{notStartedText(r)} · {runClock(r, Date.now())}. It starts by itself, or press Stop.</p>}
      {r?.waitingForRunner && <p role="status" className="rounded-lg bg-amber-soft px-4 py-3 text-[17px] font-medium">{waitingText(r.waitingForRunner, r.startedAt)}. It starts by itself once the runner is back, or press Stop.</p>}
      {!r && <p className="text-sm font-medium text-muted">{demo ? "(Sample run — press Update on the project page to start a real one.)" : "(Nothing is running on this stage right now.)"}</p>}
      {refused && r && (
        <div className="flex w-full flex-col gap-1.5 rounded-lg bg-amber-soft px-4 py-3 text-left text-[17px]">
          {r.refusedReason && <p className="font-medium">{r.refusedReason}</p>}
          <p className="text-soft">Nothing on {r.stageName.toLowerCase()} was copied or changed. The technical log below has the details.</p>
        </div>
      )}
      {running && <p className="text-[17px] text-muted">{demo ? "About 20 seconds." : "Usually a minute or two."} You can leave this page; the little window at the bottom keeps you posted.</p>}
      {(running || r?.state === "passed") && <div role="progressbar" aria-label="Progress" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} className="h-3.5 w-full overflow-hidden rounded-full bg-track">
        <div className="h-full rounded-full bg-blue transition-[width] duration-700" style={{ width: `${pct}%` }} />
      </div>}
      <ol aria-live="polite" className="flex w-full flex-col gap-2.5 text-left text-[17px]">
        {steps.map((s, i) => (
          <li key={s} aria-current={i === current ? "step" : undefined} className={`flex items-center gap-3 ${i === current ? "font-semibold" : ""} ${i > current ? "text-muted" : ""}`}>
            {i < current && <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-teal-soft text-teal-ink"><Icon name="check" size={16} /></span>}
            {i === current && refused && <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-amber-soft text-amber-fg"><Icon name="alert" size={16} /></span>}
            {i === current && !refused && <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-blue"><span className="run-dot h-2.5 w-2.5 rounded-full bg-card" /></span>}
            {i > current && <span className="h-[30px] w-[30px] rounded-full border border-line" />}
            {s}{i === current && r?.stepDetail ? <span className="font-normal text-muted"> ({r.stepDetail})</span> : null}
            <span className="sr-only">{i < current ? "(done)" : i === current ? (refused ? "(stopped here)" : "(in progress)") : refused ? "(not done)" : "(waiting)"}</span>
          </li>
        ))}
      </ol>
      {r?.state === "running" && <ActionButton act="stop" repo={repo} className="min-h-14 rounded-xl bg-chip px-7 text-lg text-ink">Stop</ActionButton>}
    </section>
    {finished && checkable && stageId && r && <CheckPanel key={r.id} repoSlug={repo.replace("/", "~")} stageId={stageId} stageName={stageName} when="after" auto />}
    </>
  );
}
