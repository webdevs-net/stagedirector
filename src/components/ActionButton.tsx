"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition, type ReactNode } from "react";
import { approveForLive } from "@/app/actions";
import type { RunKind } from "@/lib/data";
import { useRuns } from "./runs/RunsProvider";
import { QueueNote, useQueue } from "./runs/QueueNote";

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
  const line = useQueue(repo);
  const [pending, startT] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  // A run going does not turn the button off: the press waits in line. Only a full line does (GitHub would replace the waiting run).
  const full = props.act === "run" && !!line.refusal;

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
      <button type="button" disabled={pending || full} aria-busy={pending} onClick={() => startT(run)} className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 font-semibold disabled:opacity-60 ${className}`}>
        {pending ? "Starting…" : children}
      </button>
      {props.act === "run" && <QueueNote repo={repo} />}
      {err && <p role="alert" className="font-medium text-red-fg">{err}</p>}
    </>
  );
}
