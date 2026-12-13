"use client";

import { useState, useTransition } from "react";
import { Icon } from "./ui";
import { useRuns } from "./runs/RunsProvider";
import { QueueNote, useQueue } from "./runs/QueueNote";

/**
 * App projects: build the first stage (the beta) from a chosen release tag, not from the branch head.
 * The run, its GitHub Deployment, the approval and the later release all use the tag's commit,
 * so other pull requests merged after tagging don't get in the way.
 */
export function BuildFromTag({ repo, stageId, stageName, tags, current }: {
  repo: string;
  stageId: string;
  stageName: string;
  tags: { tag: string; commit: string }[];
  /** Commit already on the stage, so it is marked. */
  current: string | null;
}) {
  const { start } = useRuns();
  const [pick, setPick] = useState(tags.find((t) => t.commit !== current)?.commit ?? tags[0]?.commit ?? "");
  const [err, setErr] = useState<string | null>(null);
  const [pending, startT] = useTransition();
  const full = !!useQueue(repo).refusal;
  if (!tags.length) {
    return (
      <p className="rounded-xl bg-chip p-5 text-center text-soft">
        No release tag on the main branch yet. Tag a release (for Example App: <code>scripts/tag-release.sh</code>), then build the {stageName.toLowerCase()} here.
      </p>
    );
  }
  const chosen = tags.find((t) => t.commit === pick);
  return (
    <div className="flex flex-col gap-2.5">
      <label className="flex flex-wrap items-center gap-3 text-lg font-medium">
        <span>Release tag</span>
        <select value={pick} onChange={(e) => setPick(e.target.value)} className="min-h-12 rounded-xl border border-line-strong bg-card px-3 font-semibold">
          {tags.map((t) => (
            <option key={t.commit} value={t.commit}>
              {t.tag} · {t.commit.slice(0, 7)}{t.commit === current ? ` · on ${stageName.toLowerCase()} now` : ""}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={pending || full || !chosen}
        onClick={() => startT(async () => { setErr(null); const e = await start(repo, stageId, "update", pick); if (e) setErr(e); })}
        className="inline-flex min-h-[60px] w-full items-center justify-center gap-2 rounded-xl bg-blue px-5 text-[21px] font-semibold text-white disabled:opacity-60"
      >
        {pending ? "Starting…" : <><Icon name="refresh" size={24} /> Build the {stageName.toLowerCase()} from {chosen?.tag}</>}
      </button>
      <QueueNote repo={repo} />
      {err && <p role="alert" className="font-medium text-red-fg">{err}</p>}
    </div>
  );
}
