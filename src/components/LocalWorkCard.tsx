import type { LocalWork } from "@/lib/local/parse";
import { CopyButton } from "./CopyButton";
import { Chevron } from "./ui";

const STATE_LABEL: Record<string, string> = { changed: "changed", added: "added", deleted: "deleted", new: "new", renamed: "renamed", conflict: "conflict" };

/** Anchor on the file list; following a link to it opens the folded row or section around it. */
const LOCAL_FILES_ID = "local-files";

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Something on this computer needs the owner now: commits GitHub (and so staging) can't see yet,
 * or a merge conflict. Uncommitted files on their own are everyday work and stay folded.
 */
export function localNeedsLook(work: LocalWork): boolean {
  return work.unpushed.length > 0 || work.files.some((f) => f.state === "conflict");
}

/** "14 uncommitted files · 2 commits not pushed", or null when everything is pushed. */
function pendingText(work: LocalWork): string | null {
  const n = work.files.length;
  const u = work.unpushed.length;
  const parts = [n > 0 && plural(n, "uncommitted file", "uncommitted files"), u > 0 && `${plural(u, "commit", "commits")} not pushed`].filter(Boolean);
  return parts.length ? parts.join(" · ") : null;
}

function BranchLine({ work, mainBranch }: { work: LocalWork; mainBranch: string }) {
  return (
    <>
      Branch <b className="font-mono font-medium text-ink">{work.branch}</b> · <span className="font-mono">{work.head.slice(0, 7)}</span>
      {work.behind > 0 && <> · {work.behind} behind {work.upstream ?? `origin/${mainBranch}`}</>}
    </>
  );
}

function FileList({ work }: { work: LocalWork }) {
  const n = work.files.length;
  return (
    <ul id={LOCAL_FILES_ID} className="flex flex-col gap-1 text-[15px]">
      {work.files.slice(0, 40).map((f) => (
        <li key={f.path} className="flex gap-2">
          <span className={`w-20 shrink-0 font-medium ${f.state === "conflict" ? "text-amber-fg" : "text-muted"}`}>{STATE_LABEL[f.state]}</span>
          <span className="break-all">{f.path}</span>
        </li>
      ))}
      {n > 40 && <li className="text-muted">…and {n - 40} more</li>}
    </ul>
  );
}

function Unpushed({ work }: { work: LocalWork }) {
  const u = work.unpushed.length;
  return (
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
  );
}

function PathNote({ work }: { work: LocalWork }) {
  return <p className="text-sm text-muted">Read from {work.path}. Shown only when Stage Director runs on this computer.</p>;
}

/**
 * Full card, for when something here needs a look (see localNeedsLook): shown near the top of the
 * project page. Only rendered in local mode (dashboard on localhost + a checkout path for this repo).
 */
export function LocalWorkCard({ work, mainBranch }: { work: LocalWork; mainBranch: string }) {
  const n = work.files.length;
  const pending = pendingText(work);
  return (
    <section id="local-work" aria-labelledby="local-title" className="flex flex-col gap-3.5 rounded-xl bg-card p-5 border border-line">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 id="local-title" className="text-xl font-semibold">On this computer</h2>
          <p className="text-[15px] text-muted"><BranchLine work={work} mainBranch={mainBranch} /></p>
        </div>
        <span className={`rounded-full px-3.5 py-2 text-[15px] font-medium ${pending ? "bg-amber-soft text-amber-ink" : "bg-teal-soft text-teal-ink"}`}>
          {pending ?? "Everything is pushed"}
        </span>
      </div>

      {work.unpushed.length > 0 && <Unpushed work={work} />}

      {n > 0 && (
        <details className="rounded-xl bg-chip">
          <summary className="flex min-h-11 items-center gap-3 px-4 font-medium">
            <span className="flex-1">{plural(n, "uncommitted file", "uncommitted files")} — commit them to include them</span>
            <Chevron />
          </summary>
          <div className="px-4 pb-4"><FileList work={work} /></div>
        </details>
      )}
      <PathNote work={work} />
    </section>
  );
}

/**
 * One folded line, for the quiet case: what is on this computer is everyday work (uncommitted
 * files, or nothing at all). Sits low on the project page; opening it shows the same details.
 */
export function LocalWorkFolded({ work, mainBranch }: { work: LocalWork; mainBranch: string }) {
  const n = work.files.length;
  const pending = pendingText(work);
  return (
    <details id="local-work" className="flex flex-col gap-3 rounded-xl bg-card px-5 py-3 border border-line">
      <summary className="flex min-h-12 cursor-pointer items-center justify-between gap-3">
        <span className="min-w-0 font-semibold">
          On this computer <span className="font-medium text-muted">· <span className="font-mono">{work.branch}</span> · {pending ?? "everything is pushed"}</span>
        </span>
        <Chevron />
      </summary>
      <div className="flex flex-col gap-3.5 pb-2 pt-1">
        <p className="text-[15px] text-muted"><BranchLine work={work} mainBranch={mainBranch} /></p>
        {n > 0 && (
          <div className="flex flex-col gap-2 rounded-xl bg-chip p-4">
            <p className="font-medium">{plural(n, "uncommitted file", "uncommitted files")} — commit and push them to include them</p>
            <FileList work={work} />
          </div>
        )}
        <PathNote work={work} />
      </div>
    </details>
  );
}

/**
 * One quiet line under an update button: says, in the moment it matters, that work on this
 * computer is not part of the run. Renders nothing when everything here is committed and pushed.
 */
export function LocalWorkNote({ work, mainBranch }: { work: LocalWork; mainBranch: string }) {
  const pending = pendingText(work);
  if (!pending) return null;
  return (
    <p className="text-center text-[15px] text-muted">
      Updates use the <span className="font-mono">{mainBranch}</span> branch on GitHub. Not included: {pending} on this computer
      {work.branch !== mainBranch && <> (branch <span className="font-mono">{work.branch}</span>)</>}.{" "}
      <a href={work.files.length > 0 ? `#${LOCAL_FILES_ID}` : "#local-work"} className="font-medium text-ink underline underline-offset-2">See {work.files.length > 0 ? "files" : "commits"}</a>
    </p>
  );
}
