"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { autoPreviewAction } from "@/app/actions";
import { Button, Card } from "./ui";
import { LocalTime } from "./LocalTime";
import { useRuns } from "./runs/RunsProvider";
import { cardDetail, cardHeadline, cardNext, type CardFacts } from "@/lib/contentCard";
import { describeBlockingRun, queuedTitle, whyCannotQueue } from "@/lib/runBlock";

/**
 * Overview card for pushing content (pages and posts, photos, any rows the site defines). One primary button: it opens the review page when a good preview
 * exists, otherwise it makes the preview (queued behind a run that is going) and opens the review when it ends.
 * Nothing on the card is ever disabled without a sentence beside it.
 */
export function ContentCard({ repo, stageId, reviewHref, facts, canRun, blockedNote }: { repo: string; stageId: string; reviewHref: string; facts: CardFacts; canRun: boolean; blockedNote: string | null }) {
  const router = useRouter();
  const { runs, start, lineFor, refresh } = useRuns();
  const { active, waiting } = lineFor(repo);
  const previews = runs.filter((r) => r.repo === repo && r.kind === "content-preview");
  const goingPreview = previews.find((r) => r.state === "running") ?? null;
  const [waitFor, setWaitFor] = useState<{ id: string | null; since: number } | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const asked = useRef<string>("");

  // Keep a preview ready: ask the server to make one when none is fresh (it decides; viewers and busy lines are skipped).
  useEffect(() => {
    if (!canRun || (facts.state !== "none" && facts.state !== "stale")) return;
    const key = `${facts.state}:${facts.at ?? ""}`;
    if (asked.current === key) return;
    asked.current = key;
    autoPreviewAction(repo).then((r) => { if (r === "started") { refresh(); router.refresh(); } }).catch(() => undefined);
  }, [canRun, facts.state, facts.at, repo, refresh, router]);

  // The press asked for a preview: open the review when that preview has passed.
  useEffect(() => {
    if (!waitFor) return;
    const mine = previews.find((r) => (waitFor.id ? r.id === waitFor.id : r.startedAt >= waitFor.since - 5_000));
    if (!mine) return;
    if (mine.state === "passed") { setWaitFor(null); router.push(reviewHref); }
    else if (mine.state === "failed" || mine.state === "stopped" || mine.state === "refused") { setWaitFor(null); setNote(mine.state === "stopped" ? "The preview was stopped." : "The preview did not finish. The reason is in the run window."); router.refresh(); }
  }, [waitFor, previews, reviewHref, router]);

  const open = facts.state === "ready" || facts.state === "empty";
  const press = async () => {
    setNote(null);
    if (open && !goingPreview) { router.push(reviewHref); return; }
    if (goingPreview) { setWaitFor({ id: goingPreview.id, since: Date.now() }); return; }
    const full = whyCannotQueue(runs, repo);
    if (full) { setNote(full.text); return; }
    const since = Date.now();
    setWaitFor({ id: null, since });
    const err = await start(repo, stageId, "content-preview");
    if (err) { setWaitFor(null); setNote(err); }
  };

  const f: CardFacts = { ...facts, state: goingPreview ? "running" : facts.state };
  const busyLine = active && !goingPreview
    ? `${describeBlockingRun(active).text} ${waiting ? `${queuedTitle(waiting, active)}.` : "A preview you start now waits in line."}`
    : null;
  const label = waitFor ? "Preparing the review…" : "Review and push content";

  return (
    <Card aria-labelledby="content-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="content-title" className="text-2xl font-semibold">Content</h2>
          <p className="mt-1 text-lg font-medium">{cardHeadline(f)}</p>
          <p className="text-[15px] text-muted">
            {cardDetail(f)}{facts.at ? <> Started <LocalTime value={facts.at} />.</> : null}
            {f.state === "empty" && facts.emptySince ? <> Nothing new on {facts.stagingName.toLowerCase()} since <LocalTime value={facts.emptySince} />.</> : null}
          </p>
        </div>
        <Button tone="blue" disabled={!canRun || !!waitFor} onClick={press} className="min-h-14 px-8 text-[17px]">{label}</Button>
      </div>
      {facts.state === "ready" ? <p className="text-[15px] text-muted">{cardNext(facts)}</p> : null}
      {!canRun && blockedNote ? <p role="status" className="text-[15px] text-muted"><span className="font-medium text-ink">The button is off.</span> {blockedNote}</p> : null}
      {waitFor ? <p role="status" className="text-[15px] text-muted"><span className="font-medium text-ink">Working.</span> The review page opens by itself when the preview has finished. You can keep using the dashboard; the run window shows progress.</p> : null}
      {busyLine ? <p role="status" className="text-[15px] text-muted">{busyLine}</p> : null}
      {note ? <p role="status" className="rounded-xl bg-amber-soft px-4 py-3 text-[15px] font-medium">{note}</p> : null}
    </Card>
  );
}
