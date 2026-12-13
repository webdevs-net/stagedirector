import { loadProject, type PageProps } from "@/components/load";
import { ProjectNav } from "@/components/ProjectNav";
import { ButtonLink, Eyebrow, Page } from "@/components/ui";
import { ContentPushButtons } from "@/components/ContentPushButtons";
import { getContentPreview, getLatestFailure } from "@/lib/data";
import { RunFailureBanner } from "@/components/RunFailureBanner";
import { changeCount, knownTitles, previewProblem, previewState, writtenRows } from "@/lib/contentPush";
import { ContentStepper } from "@/components/ContentStepper";
import { LocalTime } from "@/components/LocalTime";
import { ContentDiffNow } from "@/components/ContentDiffNow";

/**
 * Push content (pages and posts, photos, galleries: any rows the site's scripts define) from staging to live. Step 1, Preview: export staging, dry run on live.
 * Step 2, Apply: a code owner writes exactly that export to live. Nothing here changes live but Apply.
 */
export default async function ContentPushPage({ params, searchParams }: PageProps) {
  const { project: p, viewer, base, q, sp } = await loadProject(params, searchParams);
  const demo = typeof sp.demo === "string" ? sp.demo : undefined; // sample mode only: ?demo=applied | failed
  const live = p.config.stages[p.config.stages.length - 1];
  const has = !!p.config.tools?.pushContent;
  const found = has ? await getContentPreview(p.repo, live.id, demo) : null;
  const failure = has ? await getLatestFailure(p.repo, demo) : null;
  const problem = previewProblem(found?.ref, live.id);
  const isOwner = viewer.role === "code-owner";
  const stages = p.config.stages;
  const before = stages.length > 1 ? stages[stages.length - 2] : null;
  const state = previewState({
    running: false,
    liveCommit: p.stages.find((x) => x.stageId === live.id)?.commit ?? null,
    stagingDeployedAt: before ? p.stages.find((x) => x.stageId === before.id)?.deployedAt ?? null : null,
    preview: found ? { passed: found.ref.passed, failed: found.state === "failed", at: found.ref.at, commit: found.commit, empty: found.preview.empty, applied: found.ref.applied } : null,
  });
  const applied = found?.applied ?? null;
  const steps = [
    { label: "Preview", state: found?.ref.passed && state !== "stale" ? ("done" as const) : applied ? ("done" as const) : ("now" as const), detail: found ? "ready" : "not made yet", at: found?.ref.at },
    { label: "Choose rows", state: applied ? ("done" as const) : state === "ready" ? ("now" as const) : ("later" as const), detail: state === "ready" ? `${changeCount(found!.preview.items)} to choose from` : undefined },
    { label: "Apply", state: applied ? ("done" as const) : ("later" as const), detail: applied ? "written" : undefined, at: applied?.at },
  ];

  return (
    <Page width="max-w-[960px]">
      <ProjectNav name={p.config.name} base={base} q={q} active="toolbox" />
      <h1 className="text-3xl font-semibold">Push content to {live.name.toLowerCase()}</h1>
      <p className="text-muted">
        Content (pages and posts, or whatever rows the site&apos;s scripts list, such as photos and galleries) moves from the stage before {live.name} to {live.name}. Members, sign-ups and form entries on {live.name} are never touched.
        First a preview shows what would change; then a code owner applies exactly that preview. Every row the apply changes is backed up first.
      </p>

      {!has ? (
        <p className="rounded-xl bg-card p-5 border border-line">This project has no push-content commands. Add <code className="font-mono">tools.pushContent</code> (preview and apply) to stagedirector.yml.</p>
      ) : (
        <>
          <ContentStepper steps={steps} />
          {p.config.tools?.contentDiff && before ? <ContentDiffNow repo={p.repo} stagingName={before.name} liveName={live.name} known={knownTitles(found?.preview.items ?? [])} /> : null}
          {failure ? <RunFailureBanner failure={failure} /> : null}
          {applied && found ? (
            <section aria-labelledby="done-title" className="flex flex-col gap-3 rounded-xl bg-teal-soft p-5">
              <h2 id="done-title" className="text-xl font-semibold">Written to {live.name.toLowerCase()} at <LocalTime value={applied.at} /></h2>
              {(() => {
                const rows = writtenRows(found.preview.items, applied.result.ticked);
                return (
                  <>
                    <p className="text-[15px]">{rows.length} {rows.length === 1 ? "row" : "rows"}{applied.result.counts ? ` (${applied.result.counts})` : ""}. Every row it changed was backed up first.</p>
                    {applied.result.backup ? <p className="text-[15px]">Backup: <span className="font-mono break-all">{applied.result.backup}</span> (on the server; <a className="text-blue-fg underline" href={applied.url} target="_blank" rel="noreferrer">the run on GitHub</a> has the full record).</p> : <p className="text-[15px]">The run printed no backup path. <a className="text-blue-fg underline" href={applied.url} target="_blank" rel="noreferrer">See the run on GitHub</a>.</p>}
                    <ul className="max-h-[320px] overflow-auto rounded-xl bg-card px-5 py-2 text-[15px]">
                      {rows.map((i) => <li key={`${i.kind}-${i.id}`} className="flex gap-3 py-1"><span className="w-20 shrink-0 font-mono text-muted">{i.id}</span><span className="w-16 shrink-0 text-muted">{i.type}</span><span className="flex-1">{i.title || "(no title)"}</span><span className="text-muted">{i.kind === "unpublish" ? "unpublished" : i.kind === "create" ? "created" : "updated"}</span></li>)}
                    </ul>
                  </>
                );
              })()}
            </section>
          ) : null}
          {!applied && state === "empty" && found ? (
            <section className="flex flex-col gap-1 rounded-xl bg-card p-5 border border-line">
              <h2 className="text-xl font-semibold">Nothing new on {before?.name.toLowerCase() ?? "staging"} since <LocalTime value={found.preview.empty} /></h2>
              <p className="text-muted">The preview found nothing to push, so there is nothing to apply. Change something on {before?.name.toLowerCase() ?? "staging"} and make a new preview.</p>
            </section>
          ) : null}
          <ContentPushButtons
            repo={p.repo}
            done={!!applied}
            codeWaiting={p.lastKnown !== null && p.waiting.length > 0}
            approved={!!p.extras.approval}
            description={p.config.tools?.pushContent?.description}
            stageId={live.id}
            previewRun={found?.ref.runId ?? null}
            canApply={isOwner && !problem}
            applyNote={!isOwner ? "Only a code owner can apply." : problem}
            changes={found ? changeCount(found.preview.items) : 0}
            items={applied ? [] : found?.preview.items ?? []}
            previewHeader={found ? (
              <>
                <Eyebrow><span id="pv-title">Latest preview</span></Eyebrow>
                <div className="rounded-xl bg-card p-5 border border-line text-[15px]">
                  <p>Run <a className="font-mono text-blue-fg underline" href={found.url} target="_blank" rel="noreferrer">#{found.ref.runId}</a> · <LocalTime value={found.ref.at} /> · {found.ref.passed ? "finished" : "did not finish"}{found.ref.applied ? " · already applied" : ""}</p>
                  {found.preview.export ? <p className="text-muted">Export <span className="font-mono">{found.preview.export}</span> · sha <span className="font-mono">{found.preview.sha?.slice(0, 12)}</span></p> : null}
                </div>
              </>
            ) : null}
          />
        </>
      )}
      <ButtonLink href={`${base}/toolbox${q}`}>Back to toolbox</ButtonLink>
    </Page>
  );
}
