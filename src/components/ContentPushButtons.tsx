"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { applyContentAction, putLiveWithContentAction } from "@/app/actions";
import { Button } from "./ui";
import { useRuns } from "./runs/RunsProvider";

/** Preview (anyone who may change the project) and Apply (a code owner, on the preview shown). */
export function ContentPushButtons({ repo, stageId, previewRun, canApply, applyNote, changes }: { repo: string; stageId: string; previewRun: number | null; canApply: boolean; applyNote: string | null; changes: number }) {
  const { start, runFor } = useRuns();
  const router = useRouter();
  const busy = !!runFor(repo);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [sure, setSure] = useState(false);
  const [sureLive, setSureLive] = useState(false);

  const preview = async () => {
    setError(null); setWorking(true);
    try { setError(await start(repo, stageId, "content-preview")); } catch { setError("Could not start it. Try again."); } finally { setWorking(false); }
  };
  const apply = async () => {
    if (!previewRun) return;
    setError(null); setWorking(true);
    try {
      const r = await applyContentAction(repo, stageId, previewRun);
      if ("error" in r) setError(r.error); else router.refresh();
    } catch { setError("Could not start it. Try again."); } finally { setWorking(false); setSure(false); }
  };

  const putLive = async () => {
    if (!previewRun) return;
    setError(null); setWorking(true);
    try {
      const r = await putLiveWithContentAction(repo, stageId, previewRun);
      if ("error" in r) setError(r.error); else router.refresh();
    } catch { setError("Could not start it. Try again."); } finally { setWorking(false); setSureLive(false); }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-card p-5 border border-line">
      <div className="flex flex-wrap items-center gap-3">
        <Button tone="blue" disabled={busy || working} onClick={preview}>1. Preview</Button>
        {!sure ? (
          <Button tone="teal" disabled={!canApply || busy || working} onClick={() => setSure(true)}>2. Apply this preview</Button>
        ) : (
          <>
            <Button tone="red" disabled={busy || working} onClick={apply}>Yes, write run #{previewRun} to live</Button>
            <Button onClick={() => setSure(false)}>Cancel</Button>
          </>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        {!sureLive ? (
          <Button tone="teal" disabled={!canApply || busy || working || changes === 0} onClick={() => setSureLive(true)}>3. Put live with this content</Button>
        ) : (
          <>
            <Button tone="red" disabled={busy || working} onClick={putLive}>Yes, put the approved update live, then write run #{previewRun}</Button>
            <Button onClick={() => setSureLive(false)}>Cancel</Button>
          </>
        )}
        <span className="text-[15px] text-muted">{changes === 0 ? "This preview changes no pages or posts, so there is no content to put live. Use Put live for the code." : "One run: the go-live check, then the code and this content. Each step that has nothing to do is skipped. Needs the approved update."}</span>
      </div>
      {applyNote ? <p className="text-[15px] text-muted">{applyNote}</p> : null}
      {error ? <p role="alert" className="text-[15px] font-medium text-amber-ink">{error}</p> : null}
    </div>
  );
}
