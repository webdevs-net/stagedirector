import type { LocalWork } from "@/lib/local/parse";
import { Banner } from "@/components/Banner";
import { GoLiveCheckBanner } from "@/components/GoLiveCheckBanner";
import { LocalWorkCard, LocalWorkFolded, LocalWorkNote } from "@/components/LocalWorkCard";
import { StagingCard } from "@/components/StagingCard";
import { UnsavedWorkBanner } from "@/components/UnsavedWorkBanner";
import { BackLink, Button, Card, Eyebrow, Page } from "@/components/ui";
import { Icon } from "@/components/ui";

/** Demo data: every status colour on the project page, side by side. Nothing here runs anything. */
export default function StatesPage() {
  const ago = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();
  const local: LocalWork = { path: "/Users/you/Sites/site", branch: "main", head: "ea92dd0abc", upstream: "origin/main", files: [], unpushed: [], behind: 0, pushCommand: "git push" };
  return (
    <Page>
      <BackLink href="/" label="All projects" />
      <h1 className="text-3xl font-semibold">Status colours</h1>
      <Eyebrow>Demo data · what each colour means</Eyebrow>
      <Card className="flex flex-col gap-2 text-[15px]">
        <p><b className="text-teal-ink">Green</b> · done, nothing to do.</p>
        <p><b className="text-amber-fg">Amber</b> · waiting on someone: changes not on live yet, behind main, not pushed, pinned.</p>
        <p><b className="text-orange">Orange</b> · out of sync: something changed outside Stage Director.</p>
        <p><b className="text-red-fg">Red</b> · failed or undone.</p>
        <p><b className="text-blue-fg">Blue</b> · running now, and the main action button.</p>
        <p><b className="text-soft">Grey</b> · information only.</p>
      </Card>

      <h2 className="text-xl font-semibold">Banners</h2>
      <div className="flex flex-col gap-3">
        <Banner kind="pending" title="Staging is ready to look at" detail="9 changes not on live site yet" action={{ label: "Open", href: "#" }} />
        {/* Demo repo: not configured, so "Overwrite anyway" here is refused and starts nothing. */}
        <UnsavedWorkBanner repo="demo/not-a-project" stageId="staging" stageName="Staging" historyHref="#" canOverwrite
          work={{ files: ["wp-content/themes/ExampleSite/header.php", "wp-content/themes/ExampleSite/functions.php", "wp-content/themes/ExampleSite/inc/assets/css/custom-style.css", "wp-content/themes/ExampleSite/inc/assets/js/theme-script.js"] }} />
        <GoLiveCheckBanner repo="demo/not-a-project" stageId="live" stageName="Live site" historyHref="#" canOverride failure={{ failed: ["parity"] }} />
        <Banner kind="ready" title="Staging is ready to look at" detail="Live matches staging" />
        <Banner kind="busy" title="Alex is updating staging" detail="Other buttons wait until it's done · about 1 min" />
        <Banner kind="sync" title="Out of sync" detail="Someone changed 1 file on the live site directly" />
        <Banner kind="undid" title="Safety net undid an update" detail="The login page stopped loading, so staging was put back" />
        <Banner kind="quiet" title="Quiet hours" detail="Live updates are paused until Monday 8 am" />
      </div>

      <h2 className="text-xl font-semibold">On this computer</h2>
      <p className="text-[15px] text-muted">Quiet case (nothing, or only uncommitted files): one folded line low on the page, plus a note under the update button.</p>
      <LocalWorkFolded work={local} mainBranch="main" />
      <LocalWorkFolded work={{ ...local, branch: "feat/new-gallery", files: [{ path: "wp-content/themes/site/header.php", state: "changed" }, { path: "notes.md", state: "new" }] }} mainBranch="main" />
      <LocalWorkNote work={{ ...local, branch: "feat/new-gallery", files: [{ path: "wp-content/themes/site/header.php", state: "changed" }, { path: "notes.md", state: "new" }] }} mainBranch="main" />
      <p className="text-[15px] text-muted">Needs a look (commits not pushed, or a conflict): the full card near the top.</p>
      <LocalWorkCard work={{ ...local, unpushed: [{ sha: "1234567abc", subject: "Fix the footer" }, { sha: "89abcdef12", subject: "New hub page" }] } as never} mainBranch="main" />

      <h2 className="text-xl font-semibold">Staging card</h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <StagingCard name="Staging" branch="main" running={null} behindBy={0} commit="ea92dd0" deployedAt={ago(17)} />
        <StagingCard name="Staging" branch="main" running={null} behindBy={3} commit="ea92dd0" deployedAt={ago(40)} />
        <StagingCard name="Staging" branch="main" running={{ commit: "abc1234", at: ago(0.1), by: "Alex", source: "terminal", ref: "feature/x", behindBy: 0, onBranch: false }} behindBy={0} commit="ea92dd0" deployedAt={ago(17)} />
        <StagingCard name="Staging" branch="main" running={null} behindBy={0} commit="ea92dd0" deployedAt={ago(17)} pinned />
      </div>

      <h2 className="text-xl font-semibold">Pills and buttons</h2>
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap gap-2.5">
          <span className="rounded-full bg-chip px-3.5 py-2 text-[15px] font-medium text-soft">Staging updates by itself when the main branch changes</span>
        </div>
        <Button tone="blue" className="min-h-[60px] w-full rounded-xl text-[21px]">
          <Icon name="refresh" size={24} /> Update staging from the main branch (demo, does nothing)
        </Button>
      </Card>
    </Page>
  );
}
