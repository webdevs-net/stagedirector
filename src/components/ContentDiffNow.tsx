"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { LocalTime } from "./LocalTime";
import { typeCount, typeHeading } from "@/lib/contentPush";
import { idsByType, rowsByType, type ContentDiff } from "@/lib/local/contentDiffParse";
import type { ContentDiffView } from "@/lib/local/contentDiff";

/**
 * "What differs now" (tools.contentDiff, local mode): staging's and live's content fingerprints compared on this
 * machine, no GitHub run. Shown at once from the last local copy; a fresh copy is fetched in the background when the
 * page opens or gets focus and the copy is over a minute old. Display only: Preview and Apply below stay the record.
 * Rows show by title: compare's `titles`, else `known` (the latest preview's titles), else the id.
 */
export function ContentDiffNow({ repo, stagingName, liveName, known }: { repo: string; stagingName: string; liveName: string; known?: Record<string, string> }) {
  const [v, setV] = useState<ContentDiffView | null>(null);
  const url = `/api/projects/${repo}/content-diff`;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(
    async (warm: boolean) => {
      if (timer.current) clearTimeout(timer.current);
      try {
        const r = await fetch(url, { method: warm ? "POST" : "GET", cache: "no-store" });
        if (!r.ok) return;
        const next = (await r.json()) as ContentDiffView;
        setV(next);
        // Poll while the background fetch runs (a few seconds), then stop.
        if (next.fetching) timer.current = setTimeout(() => void load(false), 1000);
      } catch {
        /* display only */
      }
    },
    [url],
  );

  useEffect(() => {
    void load(true);
    const onFocus = () => {
      if (document.visibilityState === "visible") void load(true);
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [load]);

  if (!v?.available) return null;
  const s = stagingName.toLowerCase();
  const l = liveName.toLowerCase();

  return (
    <section aria-labelledby="diff-now-title" className="flex flex-col gap-2 rounded-xl border border-line bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <h2 id="diff-now-title" className="text-xl font-semibold">What differs now</h2>
        <p className="text-sm text-muted" aria-live="polite">
          {v.fetching ? "Checking again…" : v.fetchedAt ? <>Checked <LocalTime value={v.fetchedAt} /></> : v.diff ? "From the last copy on this computer" : null}
          {v.fetchMs != null && !v.fetching ? ` · fetch ${(v.fetchMs / 1000).toFixed(1)} s` : ""}
          {v.compareMs != null ? ` · compare ${v.compareMs} ms` : ""}
        </p>
      </div>
      {v.diff ? <ContentDiffSummary d={v.diff} s={s} l={l} known={known} /> : v.fetching ? <p className="text-muted">Getting {s}&apos;s and {l}&apos;s content fingerprints…</p> : null}
      {v.error ? <p className="rounded-lg bg-amber-soft px-3 py-2 text-[15px] text-amber-fg">{v.error}</p> : null}
      <p className="text-sm text-muted">
        A quick check on this computer from each site&apos;s fingerprint file; nothing changes anywhere. The preview below is still what Apply uses.
      </p>
    </section>
  );
}

export function ContentDiffSummary({ d, s, l, known }: { d: ContentDiff; s: string; l: string; known?: Record<string, string> }) {
  const groups = idsByType(d.rows);
  const named = rowsByType(d, known);
  const n = Object.keys(d.rows).length;
  return (
    <>
      {n === 0 && d.filesNeed === 0 ? (
        <p className="text-[15px]">Nothing differs: every row on {s} matches {l}.</p>
      ) : (
        <p className="text-[15px]">
          {n ? <>{groups.map((g) => typeCount(g.type, g.ids.length)).join(", ")} differ{n === 1 ? "s" : ""} on {s} from {l}</> : <>No rows differ</>}
          {d.filesNeed ? <>{n ? "; " : ". "}{d.filesNeed.toLocaleString("en-US")} image {d.filesNeed === 1 ? "file" : "files"} on {l} still {d.filesNeed === 1 ? "needs" : "need"} updating</> : null}.
        </p>
      )}
      {d.stagingUpdated || d.liveUpdated ? (
        <p className="text-sm text-muted">
          Fingerprints updated: {s} {d.stagingUpdated ? <LocalTime value={d.stagingUpdated} /> : "unknown"}, {l} {d.liveUpdated ? <LocalTime value={d.liveUpdated} /> : "unknown"}.
        </p>
      ) : null}
      {named.map((g) => (
        <details key={g.type} className="rounded-lg border border-line-soft px-3 py-2">
          <summary className="cursor-pointer text-[15px] font-medium">{typeHeading(g.type)} ({g.rows.length.toLocaleString("en-US")})</summary>
          <ul className="mt-2 max-h-[240px] overflow-auto text-[15px]">
            {g.rows.map((r) => (
              <li key={r.id} className="flex items-baseline gap-2 py-0.5">
                {r.title ? (
                  <>
                    <span className="min-w-0 flex-1 break-words">{r.title}</span>
                    <span className="shrink-0 font-mono text-xs text-muted" title="Row id">{r.id}</span>
                  </>
                ) : (
                  <span className="min-w-0 flex-1 font-mono text-sm text-muted" title="No title known; this is the row id">{r.id}</span>
                )}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </>
  );
}
