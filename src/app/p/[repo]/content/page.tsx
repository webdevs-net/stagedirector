import { loadProject, type PageProps } from "@/components/load";
import { ProjectNav } from "@/components/ProjectNav";
import { ButtonLink, Eyebrow, Page } from "@/components/ui";
import { ContentPushButtons } from "@/components/ContentPushButtons";
import { getContentPreview, getLatestFailure } from "@/lib/data";
import { RunFailureBanner } from "@/components/RunFailureBanner";
import { previewProblem } from "@/lib/contentPush";

/**
 * Push content (pages and posts) from staging to live. Step 1, Preview: export staging, dry run on live.
 * Step 2, Apply: a code owner writes exactly that export to live. Nothing here changes live but Apply.
 */
export default async function ContentPushPage({ params, searchParams }: PageProps) {
  const { project: p, viewer, base, q } = await loadProject(params, searchParams);
  const live = p.config.stages[p.config.stages.length - 1];
  const has = !!p.config.tools?.pushContent;
  const found = has ? await getContentPreview(p.repo, live.id) : null;
  const failure = has ? await getLatestFailure(p.repo) : null;
  const problem = previewProblem(found?.ref, live.id);
  const isOwner = viewer.role === "code-owner";

  return (
    <Page width="max-w-[960px]">
      <ProjectNav name={p.config.name} base={base} q={q} active="toolbox" />
      <h1 className="text-3xl font-semibold">Push content to {live.name.toLowerCase()}</h1>
      <p className="text-muted">
        Pages and posts move from the stage before {live.name} to {live.name}. Members, sign-ups and form entries on {live.name} are never touched.
        First a preview shows what would change; then a code owner applies exactly that preview. Every row the apply changes is backed up first.
      </p>

      {!has ? (
        <p className="rounded-xl bg-card p-5 border border-line">This project has no push-content commands. Add <code className="font-mono">tools.pushContent</code> (preview and apply) to stagedirector.yml.</p>
      ) : (
        <>
          {failure ? <RunFailureBanner failure={failure} /> : null}
          <ContentPushButtons
            repo={p.repo}
            stageId={live.id}
            previewRun={found?.ref.runId ?? null}
            canApply={isOwner && !problem}
            applyNote={!isOwner ? "Only a code owner can apply." : problem}
            changes={found ? (found.preview.counts.update ?? 0) + (found.preview.counts.create ?? 0) + (found.preview.counts["type-clash"] ?? 0) : 0}
            items={found?.preview.items ?? []}
            previewHeader={found ? (
              <>
                <Eyebrow><span id="pv-title">Latest preview</span></Eyebrow>
                <div className="rounded-xl bg-card p-5 border border-line text-[15px]">
                  <p>Run <a className="font-mono text-blue-fg underline" href={found.url} target="_blank" rel="noreferrer">#{found.ref.runId}</a> · {new Date(found.ref.at).toLocaleString()} · {found.ref.passed ? "finished" : "did not finish"}{found.ref.applied ? " · already applied" : ""}</p>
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
