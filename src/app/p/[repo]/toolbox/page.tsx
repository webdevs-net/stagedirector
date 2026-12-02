import Link from "next/link";
import { loadProject, type PageProps } from "@/components/load";
import { ProjectNav } from "@/components/ProjectNav";
import { Button, ButtonLink, Eyebrow, Icon, Page } from "@/components/ui";
import { ToolTile } from "@/components/ToolTile";
import { wording } from "@/lib/wording";

const svg = (d: React.ReactNode) => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{d}</svg>
);
const ICONS = {
  cache: svg(<><path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M6 6l1 14h10l1-14" /></>),
  backup: svg(<><ellipse cx="12" cy="6" rx="8" ry="3" /><path d="M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6" /><path d="M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" /></>),
  copy: svg(<><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>),
  check: svg(<><path d="M9 12l2 2 4-4" /><circle cx="12" cy="12" r="9" /></>),
  push: svg(<><path d="M12 19V5" /><path d="M5 12l7-7 7 7" /></>),
  plugin: svg(<><path d="M9 3v4M15 3v4" /><path d="M6 7h12v4a6 6 0 0 1-12 0z" /><path d="M12 17v4" /></>),
};

export default async function ToolboxPage({ params, searchParams }: PageProps) {
  const { project: p, base, q } = await loadProject(params, searchParams);
  const live = p.stages[p.stages.length - 1];
  // Copy live to staging runs on the stage just before live (staging), never on live itself.
  const staging = p.config.stages.length > 2 ? p.config.stages[p.config.stages.length - 2] : null;
  const site = wording(p.config).siteTools;
  const tiles = [
    { t: "Clear cache", d: "Show the newest version", on: !!p.config.tools?.clearCache, icon: ICONS.cache, kind: "clear-cache" as const },
    { t: "Save a backup", d: "Whole site, right now", on: site && !!p.config.tools?.snapshot, icon: ICONS.backup, kind: "snapshot" as const },
    { t: "Copy live to staging", d: "New posts and users, keeps staging edits", on: site && !!staging && !!p.config.tools?.copyLiveToStaging, icon: ICONS.copy, kind: "copy-live" as const, stageId: staging?.id },
    { t: "Check before going live", d: "Staging = main, sites match, backup", on: site && !!p.config.tools?.preflight, icon: ICONS.check, kind: "preflight" as const },
    { t: "Update plugins", d: "Staging first, then live", on: p.config.kind?.startsWith("WordPress") ?? false, badge: 3, icon: ICONS.plugin },
  ].filter((x) => x.on);

  return (
    <Page width="max-w-[960px]">
      <ProjectNav name={p.config.name} base={base} q={q} active="toolbox" />
      <h1 className="text-3xl font-semibold">Toolbox</h1>

      <section aria-labelledby="do-title" className="flex flex-col gap-3">
        <Eyebrow><span id="do-title">Do something</span></Eyebrow>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {tiles.map((x) => (
            <ToolTile key={x.t} repo={p.repo} stageId={("stageId" in x && x.stageId) || p.config.stages[p.config.stages.length - 1].id} kind={x.kind} title={x.t} detail={x.d} icon={x.icon} badge={x.badge} />
          ))}
          {site && p.config.tools?.pushContent ? (
            <Link href={`${base}/content${q}`} className="flex min-h-[140px] flex-col items-start justify-between gap-3 rounded-xl bg-card p-5 text-left no-underline border border-line hover:bg-blue-soft">
              <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-blue-soft text-blue-fg">{ICONS.push}</span>
              <span className="flex flex-col"><span className="text-lg font-semibold">Push content to live</span><span className="text-[15px] text-muted">Pages and posts: preview, then a code owner applies</span></span>
            </Link>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="safe-title" className="flex flex-col gap-3">
        <Eyebrow><span id="safe-title">Keeping the site safe</span></Eyebrow>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <SafeCard title="Safety net" body="If an update breaks something, it's undone by itself"><Toggle label="Safety net" on /></SafeCard>
          {site && <SafeCard id="sync" title="Sync check" body={live?.outOfSync.length ? `${live.outOfSync.length} file on live was changed outside git` : p.lastKnown === null ? "Not checked yet: no deploy or check of live on record" : "Live matches git"}>
            {live?.outOfSync.length ? <ButtonLink href={`${base}/history${q}`} tone="amber">Look</ButtonLink> : p.lastKnown === null ? <span className="font-medium text-muted">Not checked</span> : <span className="font-medium text-teal-ink">All good</span>}
          </SafeCard>}
          {site && <SafeCard title="Site watch" body="Live site is up · checked 1 min ago"><span className="flex items-center gap-1.5 font-medium text-teal-ink"><Icon name="check" /> Up</span></SafeCard>}
          {site && <SafeCard title="No-downtime switch" body={p.config.noDowntime ? "Updates swap in one step; Undo takes seconds" : "Off · set noDowntime: true in stagedirector.yml"}>
            <span className={`font-medium ${p.config.noDowntime ? "text-teal-ink" : "text-muted"}`}>{p.config.noDowntime ? "On" : "Off"}</span>
          </SafeCard>}
          <SafeCard title="Quiet hours" body="No live updates Fri 5 pm – Mon 8 am"><Toggle label="Quiet hours" on={false} /></SafeCard>
        </div>
      </section>

      <section aria-labelledby="set-title" className="flex flex-col gap-3">
        <Eyebrow><span id="set-title">Settings</span></Eyebrow>
        <ul className="overflow-hidden rounded-xl bg-card border border-line">
          {[["Alerts", "Email"], ["People", "2"], ["Engine", "Running"]].map(([k, v]) => (
            <li key={k} className="border-t border-chip first:border-0">
              <button type="button" className="flex min-h-[60px] w-full items-center justify-between px-5 text-left">
                <span className="text-lg font-medium">{k}</span><span className="text-muted">{v}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <p className="text-center text-sm text-muted"><Link href="/banners" className="font-medium text-blue-fg underline">See every banner style</Link></p>
    </Page>
  );
}

function SafeCard({ id, title, body, children }: { id?: string; title: string; body: string; children: React.ReactNode }) {
  return (
    <div id={id} className="flex flex-wrap items-center gap-3 rounded-xl bg-card p-5 border border-line">
      <div className="min-w-[180px] flex-1"><h3 className="text-lg font-semibold">{title}</h3><p className="text-[15px] text-muted">{body}</p></div>
      {children}
    </div>
  );
}

function Toggle({ label, on }: { label: string; on: boolean }) {
  return (
    <Button role="switch" aria-checked={on} aria-label={label} className={`rounded-full ${on ? "bg-teal text-white" : "bg-chip text-ink"}`}>
      {on ? "On" : "Off"}
    </Button>
  );
}
