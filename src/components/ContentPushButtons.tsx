"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { applyContentAction, putLiveWithContentAction } from "@/app/actions";
import { Button } from "./ui";
import { useRuns } from "./runs/RunsProvider";
import { contentBlock, PREVIEW_HELP, type ContentButton } from "@/lib/runBlock";

/** Preview (anyone who may change the project) and Apply (a code owner, on the preview shown). */
export function ContentPushButtons({ repo, stageId, previewRun, canApply, applyNote, changes }: { repo: string; stageId: string; previewRun: number | null; canApply: boolean; applyNote: string | null; changes: number }) {
  const { start, runFor, refresh } = useRuns();
  const router = useRouter();
  const run = runFor(repo);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [sure, setSure] = useState(false);
  const [sureLive, setSureLive] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    // "started 3 minutes ago" stays true while the page sits open.
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);

  const state = { run, working, canApply, applyNote, changes, hasPreview: !!previewRun };
  const why = (b: ContentButton) => contentBlock(b, state, now);
  const off = (b: ContentButton) => !!why(b);

  // "Something is already running" is not a failure: it blocks, and the reason sits beside the button.
  const line = (key: string, lead: string, w: { text: string; url?: string; linkLabel?: string }) => (
    <p key={key} role="status" className="text-[15px] text-muted">
      <span className="font-medium text-ink">{lead}</span> {w.text}{" "}
      {w.url ? <a className="text-blue-fg underline" href={w.url} target="_blank" rel="noreferrer">{w.linkLabel}</a> : null}
    </p>
  );
  // While a run is going (or a press is being sent) every button waits for the same reason: say it once.
  const shared = run || working ? why("preview") : null;
  const reasonLine = (b: ContentButton, label: string) => {
    if (shared) return null;
    const w = why(b);
    return w ? line(b, `${label} is off.`, w) : null;
  };

  const preview = async () => {
    setError(null); setWorking(true);
    try { setError(await start(repo, stageId, "content-preview")); } catch { setError("Could not start it. Try again."); } finally { setWorking(false); refresh(); }
  };
  const apply = async () => {
    if (!previewRun) return;
    setError(null); setWorking(true);
    try {
      const r = await applyContentAction(repo, stageId, previewRun);
      if ("error" in r) setError(r.error); else router.refresh();
    } catch { setError("Could not start it. Try again."); } finally { setWorking(false); setSure(false); refresh(); }
  };

  const putLive = async () => {
    if (!previewRun) return;
    setError(null); setWorking(true);
    try {
      const r = await putLiveWithContentAction(repo, stageId, previewRun);
      if ("error" in r) setError(r.error); else router.refresh();
    } catch { setError("Could not start it. Try again."); } finally { setWorking(false); setSureLive(false); refresh(); }
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl bg-card p-5 border border-line">
      <div className="flex flex-wrap items-center gap-3">
        <Button tone="blue" disabled={off("preview")} onClick={preview}>1. Preview</Button>
        {!sure ? (
          <Button tone="teal" disabled={off("apply")} onClick={() => setSure(true)}>2. Apply this preview</Button>
        ) : (
          <>
            <Button tone="red" disabled={off("confirm")} onClick={apply}>Yes, write run #{previewRun} to live</Button>
            <Button onClick={() => setSure(false)}>Cancel</Button>
          </>
        )}
      </div>
      <p className="text-[15px] text-muted"><span className="font-medium text-ink">Preview</span> {PREVIEW_HELP}</p>
      {shared ? line("shared", "The buttons are off while this runs.", shared) : null}
      {reasonLine("preview", "Preview")}
      {!sure ? reasonLine("apply", "Apply") : reasonLine("confirm", "The red button")}
      <div className="flex flex-wrap items-center gap-3">
        {!sureLive ? (
          <Button tone="teal" disabled={off("put-live")} onClick={() => setSureLive(true)}>3. Put live with this content</Button>
        ) : (
          <>
            <Button tone="red" disabled={off("confirm")} onClick={putLive}>Yes, put the approved update live, then write run #{previewRun}</Button>
            <Button onClick={() => setSureLive(false)}>Cancel</Button>
          </>
        )}
        <span className="text-[15px] text-muted">One run: the go-live check, then the code and this content. Each step that has nothing to do is skipped. Needs the approved update.</span>
      </div>
      {!sureLive ? reasonLine("put-live", "Put live with this content") : null}
      {error && !(run && /already running/i.test(error)) ? <p role="alert" className="text-[15px] font-medium text-amber-ink">{error}</p> : null}
    </div>
  );
}
