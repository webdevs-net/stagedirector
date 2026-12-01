import type { LocalWork } from "@/lib/local/parse";
import { CopyButton } from "./CopyButton";
import { Chevron } from "./ui";

const STATE_LABEL: Record<string, string> = { changed: "changed", added: "added", deleted: "deleted", new: "new", renamed: "renamed", conflict: "conflict" };

/** Only rendered in local mode (dashboard on localhost + a checkout path for this repo). */
export function LocalWorkCard({ work, mainBranch }: { work: LocalWork; mainBranch: string }) {
  const n = work.files.length;
  const u = work.unpushed.length;
  const clean = n === 0 && u === 0;
  return (
    <section aria-labelledby="local-title" className="flex flex-col gap-3.5 rounded-xl bg-card p-5 border border-line">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="local-title" className="text-xl font-semibold">On this computer</h2>
          <p className="text-[15px] text-muted">
            Branch <b className="text-ink">{work.branch}</b> · {work.head.slice(0, 7)}
            {work.behind > 0 && <> · {work.behind} behind {work.upstream ?? `origin/${mainBranch}`}</>}
          </p>
        </div>
        <span className={`rounded-full px-3.5 py-2 text-[15px] font-medium ${clean ? "bg-teal-soft text-teal-ink" : "bg-amber-soft text-amber-ink"}`}>
          {clean ? "Everything is pushed" : [n && `${n} uncommitted ${n === 1 ? "file" : "files"}`, u && `${u} ${u === 1 ? "commit" : "commits"} not pushed`].filter(Boolean).join(" · ")}
        </span>
      </div>

      {u > 0 && (
        <div className="flex flex-col gap-3 rounded-xl bg-amber-soft p-4">
          <p className="font-medium text-amber-ink">
            GitHub (and so staging) can&apos;t see {u === 1 ? "this commit" : `these ${u} commits`} until you push.
          </p>
          <ul className="flex flex-col gap-1 text-[15px]">
            {work.unpushed.slice(0, 8).map((c) => (
              <li key={c.sha}><code className="text-muted">{c.sha.slice(0, 7)}</code> {c.subject}</li>
            ))}
            {u > 8 && <li className="text-muted">…and {u - 8} more</li>}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <code className="rounded-xl bg-card px-3.5 py-3 text-[15px]">{work.pushCommand}</code>
            <CopyButton text={`cd ${JSON.stringify(work.path)} && ${work.pushCommand}`} label="Copy push command" />
          </div>
        </div>
      )}

      {n > 0 && (
        <details className="rounded-xl bg-chip">
          <summary className="flex min-h-11 items-center gap-3 px-4 font-medium">
            <span className="flex-1">{n} uncommitted {n === 1 ? "file" : "files"} — commit them to include them</span>
            <Chevron />
          </summary>
          <ul className="flex flex-col gap-1 px-4 pb-4 text-[15px]">
            {work.files.slice(0, 40).map((f) => (
              <li key={f.path} className="flex gap-2">
                <span className={`w-20 shrink-0 font-medium ${f.state === "conflict" ? "text-amber-fg" : "text-muted"}`}>{STATE_LABEL[f.state]}</span>
                <span className="break-all">{f.path}</span>
              </li>
            ))}
            {n > 40 && <li className="text-muted">…and {n - 40} more</li>}
          </ul>
        </details>
      )}
      <p className="text-sm text-muted">Read from {work.path}. Shown only when Stage Director runs on this computer.</p>
    </section>
  );
}
