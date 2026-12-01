"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { approveForLive } from "@/app/actions";
import type { RunKind } from "@/lib/data";
import { useRuns } from "./runs/RunsProvider";

type Props = {
  repo: string;
  next?: string;
  className?: string;
  children: ReactNode;
} & ({ act: "approve"; arg: string } | { act: "run"; stageId: string; kind: RunKind; overwrite?: boolean } | { act: "stop" });

export function ActionButton(props: Props) {
  const { repo, next, className = "", children } = props;
  const router = useRouter();
  const { start, stop, runFor } = useRuns();
  const [pending, startT] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const busy = props.act === "run" && !!runFor(repo);

  const run = async () => {
    setErr(null);
    if (props.act === "approve") {
      const r = await approveForLive(repo, props.arg);
      if (!r.ok) return setErr(r.error ?? "Could not approve");
    }
    if (props.act === "run") {
      const e = await start(repo, props.stageId, props.kind, undefined, props.overwrite);
      if (e) return setErr(e);
    }
    if (props.act === "stop") {
      const r = runFor(repo);
      const e = r ? await stop(r.id) : null;
      if (e) return setErr(e);
    }
    if (next) router.push(next);
  };
  return (
    <>
      <button type="button" disabled={pending || busy} aria-busy={pending} onClick={() => startT(run)} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 font-semibold disabled:opacity-60 ${className}`}>
        {pending ? "Starting…" : busy ? "Busy — one run at a time" : children}
      </button>
      {err && <p role="alert" className="font-medium text-red-fg">{err}</p>}
    </>
  );
}
