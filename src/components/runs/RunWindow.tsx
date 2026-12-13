"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { ActiveRun } from "@/lib/data";
import { repoToSlug } from "@/lib/shared";
import { Icon } from "../ui";
import { refusedTitle } from "@/lib/refusal";
import { waitingText } from "./waiting";
import { nextLabel, notStartedText, runClock } from "@/lib/runBlock";
import { useRuns } from "./RunsProvider";

const VERB: Record<ActiveRun["kind"], string> = { update: "Updating", "put-live": "Putting live:", undo: "Undoing on", "clear-cache": "Clearing cache on", snapshot: "Backing up", "copy-live": "Copying live into", "content-preview": "Previewing content for", "content-apply": "Pushing content to", preflight: "Checking before going live:", pin: "Pinning", unpin: "Unpinning" };

function elapsed(r: ActiveRun, now: number) {
  return runClock(r, now);
}

/** Headline for a run; `short` for the minimised pill. */
export function runTitle(r: ActiveRun, short = false) {
  if (r.state === "passed") return r.kind === "clear-cache" ? "Cache cleared" : r.kind === "snapshot" ? "Backup saved" : r.kind === "copy-live" ? `Live copied into ${r.stageName}` : r.kind === "preflight" ? "Ready to go live" : r.kind === "content-preview" ? "Content preview ready" : r.kind === "content-apply" ? `Content pushed to ${r.stageName}` : r.kind === "pin" ? `${r.stageName} pinned` : r.kind === "unpin" ? `${r.stageName} unpinned` : `${r.stageName} updated`;
  if (r.state === "refused") return refusedTitle(r.kind, r.stageName, short);
  if (r.state === "failed") {
    if (r.kind === "preflight") return "Not ready to go live: see the checks";
    if (r.kind === "content-preview") return "Preview failed";
    if (r.failure?.nothingWritten) return short ? "Stopped — nothing written" : "Stopped at the rules check — nothing was written";
    if (r.kind === "content-apply") return "Apply failed — read why below";
    return "Something went wrong — undone";
  }
  if (r.state === "stopped") return "Stopped — nothing changed";
  return `${VERB[r.kind]} ${r.stageName.toLowerCase()}…`;
}

/** CSS variable on <html>: how far the run panel reaches up from the bottom of the window, in px. */
export const PANEL_SPACE_VAR = "--run-panel-space";

/**
 * How much of the window's bottom the panel covers: from its top edge down to the bottom of the window.
 * The page reserves that much space below its content (see `main` in app/layout.tsx), so the last button
 * on a page can always be scrolled above the panel and clicked.
 */
export function panelSpace(panelTop: number, windowHeight: number): number {
  return Math.max(0, Math.ceil(windowHeight - panelTop));
}

/** Ref for the panel: keeps PANEL_SPACE_VAR up to date while it is shown, and clears it when it goes. */
function usePanelSpace() {
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);
  return useCallback((el: HTMLElement | null) => {
    stop.current?.();
    stop.current = null;
    const root = document.documentElement;
    if (!el) {
      root.style.removeProperty(PANEL_SPACE_VAR);
      return;
    }
    const update = () => root.style.setProperty(PANEL_SPACE_VAR, `${panelSpace(el.getBoundingClientRect().top, window.innerHeight)}px`);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    window.addEventListener("resize", update);
    stop.current = () => {
      ro.disconnect();
      window.removeEventListener("resize", update);
      root.style.removeProperty(PANEL_SPACE_VAR);
    };
  }, []);
}

export function RunWindow() {
  const { runs, stop, lineFor } = useRuns();
  const [now, setNow] = useState(() => Date.now());
  const [mini, setMini] = useState<Record<string, boolean>>({});
  const [gone, setGone] = useState<Record<string, boolean>>({});
  const [stopErr, setStopErr] = useState<Record<string, string>>({});
  // Stop pressed: GitHub takes 15-40 s to end a run on a self-hosted runner (it signals the script, then the job's
  // clean-up runs). Show that at once, so the press visibly took and is not pressed again.
  const [stopping, setStopping] = useState<Record<string, boolean>>({});
  const pressStop = async (id: string) => {
    setStopping((m) => ({ ...m, [id]: true }));
    setStopErr((m) => ({ ...m, [id]: "" }));
    const e = await stop(id);
    if (e) setStopping((m) => ({ ...m, [id]: false }));
    setStopErr((m) => ({ ...m, [id]: e ?? "" }));
  };

  const [phone, setPhone] = useState(false);
  const panel = usePanelSpace();

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setPhone(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => {
      clearInterval(t);
      mq.removeEventListener("change", update);
    };
  }, []);

  // Auto-collapse finished runs ~10 s after they end.
  // A failure stays until closed (or until a newer run on the project replaces it): nobody should miss it.
  // A run waiting in line is not a card of its own: it is one "Up next" line on the card of the run it waits for.
  const queuedBehind = (r: ActiveRun) => r.state === "running" && lineFor(r.repo).waiting?.id === r.id && !!lineFor(r.repo).active;
  const visible = runs.filter((r) => !queuedBehind(r) && !gone[r.id] && !(r.finishedAt && r.state !== "failed" && now - r.finishedAt > 10_000) && !(r.state === "failed" && runs.some((o) => o.repo === r.repo && o.startedAt > r.startedAt)));
  if (visible.length === 0) return null;
  // On phones only the newest run is shown in full; the others start as pills.
  const newest = visible.reduce((a, b) => (b.startedAt > a.startedAt ? b : a)).id;
  const isMini = (id: string) => mini[id] ?? (phone && id !== newest);

  return (
    <aside ref={panel} aria-label="Runs in progress" className="fixed inset-x-0 bottom-0 z-40 flex flex-col gap-2 p-3 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:w-[380px] sm:p-0">
      {visible.map((r) => {
        const done = r.state !== "running";
        const ok = r.state === "passed";
        const bad = r.state === "failed";
        const refused = r.state === "refused";
        // The run waiting behind this one, if any: starts by itself when this ends, can be cancelled.
        const line = lineFor(r.repo);
        const next = !done && line.active?.id === r.id ? line.waiting : null;
        const tone = !done ? "bg-card" : ok ? "bg-teal-soft" : bad ? "bg-red-soft" : refused ? "bg-amber-soft" : "bg-chip";
        const base = `/p/${repoToSlug(r.repo)}`;
        if (isMini(r.id)) {
          return (
            <button key={r.id} type="button" onClick={() => setMini({ ...mini, [r.id]: false })}
              className={`ml-auto flex min-h-11 items-center gap-2.5 rounded-full px-5 font-semibold shadow-lg border border-line ${tone}`}>
              {!done && <span className="run-dot h-2.5 w-2.5 rounded-full bg-blue" aria-hidden="true" />}
              <span>{r.projectName} · {done ? runTitle(r, true) : `${r.progress}%${next ? " · 1 up next" : ""}`}</span>
            </button>
          );
        }
        return (
          <section key={r.id} aria-label={`${r.projectName} run`} className={`flex flex-col gap-3 rounded-t-[24px] p-5 shadow-[0_12px_40px_rgba(30,43,58,.22)] sm:rounded-xl ${tone}`}>
            <div className="flex items-start gap-3">
              <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-white ${!done ? "bg-blue" : ok ? "bg-teal" : bad ? "bg-red-dot" : refused ? "bg-amber" : "bg-muted"}`}>
                <Icon name={ok ? "check" : bad || refused ? "alert" : "refresh"} className={!done ? "run-spin" : ""} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-muted">{r.projectName}</p>
                <h2 className="text-lg font-semibold leading-tight">{runTitle(r)}</h2>
              </div>
              <button type="button" aria-label="Minimise" onClick={() => setMini({ ...mini, [r.id]: true })} className="flex h-11 w-11 items-center justify-center rounded-full hover:bg-black/5">
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M5 12h14" /></svg>
              </button>
            </div>
            {!done && (
              <>
                {r.waitingForRunner && <p role="status" className="rounded-xl bg-amber-soft px-3 py-2 font-medium">{waitingText(r.waitingForRunner, r.startedAt)}. Stop it, or it starts by itself once the runner is back.</p>}
                {r.notStarted && !stopping[r.id] ? (
                  <p role="status" aria-live="polite" className="font-medium">{notStartedText(r)} <span className="font-normal text-muted">· {elapsed(r, now)}</span></p>
                ) : stopping[r.id] ? (
                  <p role="status" aria-live="polite" className="font-medium">Stopping. GitHub is ending the run; this can take up to a minute, and nothing further is done meanwhile. <span className="font-normal text-muted">· {elapsed(r, now)}</span></p>
                ) : (
                  <p aria-live="polite" className="font-medium">{r.steps[r.step]}{r.stepDetail ? <span className="font-normal"> ({r.stepDetail})</span> : null} <span className="font-normal text-muted">· {elapsed(r, now)}</span></p>
                )}
                <div role="progressbar" aria-label="Progress" aria-valuenow={r.progress} aria-valuemin={0} aria-valuemax={100} className="h-3 overflow-hidden rounded-full bg-track">
                  <div className="h-full rounded-full bg-blue transition-[width] duration-700" style={{ width: `${r.progress}%` }} />
                </div>
              </>
            )}
            {refused && <p className="text-soft">{r.refusedReason ? `${r.refusedReason} ` : ""}Nothing on {r.stageName.toLowerCase()} changed.</p>}
            {bad && (
              <div role="alert" className="rounded-xl bg-card/70 px-3 py-2 text-[15px]">
                <p className="font-medium text-red-fg">{r.failure?.reason ?? (r.failure?.step ? `The step "${r.failure.step}"${r.failure.job ? ` in ${r.failure.job}` : ""} failed.` : "GitHub gave no reason; the run's log has the detail.")}</p>
                {r.failure?.nothingWritten && <p className="font-medium">Nothing was written to live.</p>}
              </div>
            )}
            {next && (
              <div role="status" className="flex items-center justify-between gap-3 rounded-lg bg-chip pl-3 text-[15px]">
                <span><span className="text-muted">Up next:</span> <span className="font-medium">{nextLabel(next.kind)}</span>, starts by itself <span className="text-muted">· waiting {runClock({ ...next, notStarted: true }, now)}</span></span>
                <button type="button" onClick={async () => { const e = await stop(next.id); setStopErr((m) => ({ ...m, [r.id]: e ?? "" })); }} className="min-h-11 rounded-lg px-3 font-medium text-soft underline">Cancel</button>
              </div>
            )}
            {done && <p aria-live="polite" className="text-soft">Took {elapsed(r, now)}.</p>}
            {stopErr[r.id] && <p role="alert" className="font-medium text-red-fg">{stopErr[r.id]}</p>}
            <div className="flex flex-wrap gap-2">
              {!done && (
                <button type="button" disabled={!!stopping[r.id]} onClick={() => void pressStop(r.id)} className="min-h-11 flex-1 rounded-lg bg-chip px-4 font-semibold disabled:text-muted">{stopping[r.id] ? "Stopping…" : "Stop"}</button>
              )}
              {ok && r.stageUrl && (
                <a href={r.stageUrl} target="_blank" rel="noreferrer" className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-teal px-4 font-semibold text-white">Open {r.stageName.toLowerCase()}</a>
              )}
              <Link href={done ? `${base}/history` : `${base}/updating?stage=${r.stageId}`} className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-card px-4 font-semibold border border-line">
                {done ? "See the log" : "Open details"}
              </Link>
              {bad && r.url && <a href={r.url} target="_blank" rel="noreferrer" className="flex min-h-11 flex-1 items-center justify-center rounded-lg bg-card px-4 font-semibold border border-line">Run on GitHub</a>}
              {done && (
                <button type="button" aria-label="Close" onClick={() => setGone({ ...gone, [r.id]: true })} className="min-h-11 rounded-lg px-4 font-medium text-soft">Close</button>
              )}
            </div>
          </section>
        );
      })}
    </aside>
  );
}
