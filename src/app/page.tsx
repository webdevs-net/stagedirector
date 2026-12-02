import { ProjectBrowser } from "@/components/ProjectBrowser";
import { Button, ButtonLink, Icon, Page } from "@/components/ui";
import { getViewer, isDemo, listProjects, runnerReport } from "@/lib/data";
import { RunnersPanel } from "@/components/RunnerBanner";

export default async function HomePage() {
  const [viewer, projects] = await Promise.all([getViewer(), listProjects()]);
  const runners = await runnerReport(projects).catch(() => []);
  const warned = runners.some((r) => r.warnings.length > 0);
  return (
    <Page width="max-w-[1080px]">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 items-center justify-center rounded-lg bg-teal text-white">
            {/* eslint-disable-next-line @next/next/no-img-element -- static SVG brand mark */}
            <img src="/brand/stage-director-logo-white.svg" alt="Stage Director" width={30} height={30} />
          </div>
          <div>
            <p className="text-base text-muted">Good afternoon, {viewer.name}</p>
            <h1 className="text-[30px] font-semibold">Your projects <span className="text-lg font-medium text-muted">· {projects.length}</span></h1>
          </div>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <ButtonLink href="/activity">Activity record</ButtonLink>
          <Button><Icon name="plus" size={18} /> Add a project</Button>
        </div>
      </header>
      <ProjectBrowser projects={projects} />
      <details open={warned}>
        <summary className="flex min-h-12 items-center justify-center font-medium text-muted">
          Engines and servers{warned ? " · needs a look" : ""}
        </summary>
        <div className="flex flex-col gap-3 rounded-xl bg-card px-5 py-4 text-[15px] text-soft">
          <a href="/usage" className="font-medium text-blue-fg underline">GitHub API usage</a>
          <RunnersPanel reports={runners} />
          {isDemo() && <div>ExampleHost · reached through host1 over SSH (demo)</div>}
        </div>
      </details>
    </Page>
  );
}
