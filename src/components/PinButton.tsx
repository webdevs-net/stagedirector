"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { pinAction } from "@/app/actions";
import { Icon } from "./ui";
import { useRuns } from "./runs/RunsProvider";

/** Pin (freeze) or unpin one stage. The server re-checks who may do it. */
export function PinButton({ repo, stageId, stageName, pinned }: { repo: string; stageId: string; stageName: string; pinned: boolean }) {
  const router = useRouter();
  const { refresh } = useRuns();
  const [pending, startT] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const run = async () => {
    setErr(null);
    const e = await pinAction(repo, stageId, !pinned);
    if (e) return setErr(e);
    await refresh(); // the pin run shows in the run window; its end refreshes the page
    router.refresh();
  };
  return (
    <span className="flex flex-col gap-1">
      <button type="button" disabled={pending} aria-busy={pending} onClick={() => startT(run)}
        className={`inline-flex min-h-11 items-center justify-center gap-2 rounded-lg px-5 font-semibold disabled:opacity-60 ${pinned ? "bg-amber-soft text-amber-ink" : "bg-chip"}`}>
        <Icon name="lock" /> {pending ? "Saving…" : pinned ? `Unpin ${stageName.toLowerCase()}` : `Pin ${stageName.toLowerCase()}`}
      </button>
      {err && <span role="alert" className="font-medium text-red-fg">{err}</span>}
    </span>
  );
}
