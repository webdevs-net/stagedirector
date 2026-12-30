"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { autoGoLiveCheckAction, autoPreviewAction, listRunsAction, startRunAction, stopRunAction } from "@/app/actions";
import type { ActiveRun, RunKind } from "@/lib/data";
import { announceChange } from "@/components/LiveRefresh";
import { runLine } from "@/lib/runBlock";

interface RunsCtx {
  runs: ActiveRun[];
  start: (repo: string, stageId: string, kind: RunKind, commit?: string, overwrite?: boolean) => Promise<string | null>;
  stop: (runId: string) => Promise<string | null>;
  runFor: (repo: string) => ActiveRun | undefined;
  /** The run going on a project and the one waiting in line behind it (GitHub runs one at a time per project). */
  lineFor: (repo: string) => { active: ActiveRun | null; waiting: ActiveRun | null; full: boolean };
  /** Ask the server for the runs right now (after a press, a finished run, or coming back to the tab). */
  refresh: () => Promise<void>;
  /** Show a run the server just returned at once (the run window opens now, not at the next poll). */
  adopt: (run: ActiveRun) => void;
}

const Ctx = createContext<RunsCtx>({ runs: [], start: async () => null, stop: async () => null, runFor: () => undefined, lineFor: () => ({ active: null, waiting: null, full: false }), refresh: async () => undefined, adopt: () => undefined });

export function useRuns() {
  return useContext(Ctx);
}

export function RunsProvider({ children, idleMs = 60_000 }: { children: ReactNode; idleMs?: number }) {
  const [runs, setRuns] = useState<ActiveRun[]>([]);

  const refresh = useCallback(async () => {
    try {
      setRuns(await listRunsAction());
    } catch {
      /* offline or server restarting: keep last state */
    }
  }, []);

  const anyRunning = runs.some((r) => r.state === "running");
  const wasRunning = useRef(false);
  useEffect(() => {
    if (wasRunning.current && !anyRunning) {
      announceChange(); // a run just ended: re-read stages (and show its failure, if it failed)
      refresh(); // and re-read the runs at once, so no button stays off for a run that is over
    }
    wasRunning.current = anyRunning;
  }, [anyRunning, refresh]);
  // A deploy that just ended: make the content preview, so the Content card is ready. The server decides whether
  // the project has push content, whether the preview is stale, and whether the line has room.
  // The go-live check comes after it: when any run ends and no preview starts, ask for a check. The server starts
  // one only when an update waits on staging unchecked and nothing else is going.
  const seen = useRef(new Map<string, ActiveRun["state"]>());
  useEffect(() => {
    for (const r of runs) {
      const was = seen.current.get(r.id);
      if (was === "running" && r.state !== "running" && r.kind !== "preflight") {
        const deployed = r.state === "passed" && (r.kind === "update" || r.kind === "put-live");
        (deployed ? autoPreviewAction(r.repo).catch(() => "skipped" as const) : Promise.resolve("skipped" as const))
          .then((x) => (x === "started" ? x : autoGoLiveCheckAction(r.repo)))
          .then((x) => { if (x === "started") refresh(); })
          .catch(() => undefined);
      }
      seen.current.set(r.id, r.state);
    }
  }, [runs, refresh]);
  useEffect(() => {
    // Coming back to the tab or window: do not wait for the next poll.
    const onBack = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("focus", onBack);
    document.addEventListener("visibilitychange", onBack);
    return () => {
      window.removeEventListener("focus", onBack);
      document.removeEventListener("visibilitychange", onBack);
    };
  }, [refresh]);
  useEffect(() => {
    refresh();
    // Follow a run closely while one is going; otherwise check rarely, and never in a hidden tab.
    const t = setInterval(() => {
      if (document.visibilityState === "visible") refresh();
    }, anyRunning ? 5000 : idleMs);
    return () => clearInterval(t);
  }, [refresh, anyRunning, idleMs]);

  const start = useCallback(
    async (repo: string, stageId: string, kind: RunKind, commit?: string, overwrite = false) => {
      const r = await startRunAction(repo, stageId, kind, commit, overwrite);
      await refresh();
      announceChange();
      return "error" in r ? r.error : null;
    },
    [refresh],
  );

  const stop = useCallback(
    async (id: string) => {
      const err = await stopRunAction(id);
      await refresh();
      announceChange();
      return err;
    },
    [refresh],
  );

  const adopt = useCallback((run: ActiveRun) => {
    setRuns((cur) => [...cur.filter((r) => r.id !== run.id), run]);
    announceChange();
  }, []);

  const runFor = useCallback((repo: string) => runs.find((r) => r.repo === repo && r.state === "running"), [runs]);

  const lineFor = useCallback((repo: string) => runLine(runs, repo), [runs]);

  return <Ctx.Provider value={{ runs, start, stop, runFor, lineFor, refresh, adopt }}>{children}</Ctx.Provider>;
}
